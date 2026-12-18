interface Fetcher {
  fetch(request: Request): Promise<Response>;
}

interface Env {
  ASSETS: Fetcher;
}

interface CloudflareRequest extends Request {
  cf?: { country?: string | null };
}

interface HTMLRewriterElement {
  append(content: string, options?: { html?: boolean }): void;
}

declare class HTMLRewriter {
  on(
    selector: string,
    handlers: { element(element: HTMLRewriterElement): void },
  ): HTMLRewriter;
  transform(response: Response): Response;
}

type ExportedHandler<TEnv> = {
  fetch(request: CloudflareRequest, env: TEnv): Response | Promise<Response>;
};

// Served from pinned first-party static assets so browsers never load
// unverified remote code (a.chrisdoc.dev also omits CORS headers), while
// deferring the full recorder.js bundle until after window load and idle.
const recorderScript =
  '<script async src="/recorder-loader.js" data-host-url="https://a.chrisdoc.dev" data-website-id="d71bbc62-a277-4668-943c-3b1f23985f9f" data-recorder-src="/recorder.js" data-recorder-integrity="sha384-5g30hWSxsuGkRFIwZI/UlpDESuSxCXWRiSnYzORT6HR8SC3GA8KyAC7zaL+rhRCb" integrity="sha384-OLeKLhHBNvpVIQ6bwwk04eCjceBtGqt7kjUwGNEinJMDyOczHU01ka/YGGYlSINk" crossorigin="anonymous"></script>';

// Keep replay and heatmap collection disabled for EU/EEA, UK, Switzerland, and
// requests without a country signal. Those visitors can be handled by a
// consent mechanism later without accidentally recording before opt-in.
const consentRequiredCountries = new Set([
  "AT",
  "BE",
  "BG",
  "CH",
  "CY",
  "CZ",
  "DE",
  "DK",
  "EE",
  "ES",
  "FI",
  "FR",
  "GB",
  "GR",
  "HR",
  "HU",
  "IE",
  "IS",
  "IT",
  "LI",
  "LT",
  "LU",
  "LV",
  "MT",
  "NL",
  "NO",
  "PL",
  "PT",
  "RO",
  "SE",
  "SI",
  "SK",
  "XI",
]);

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' https://a.chrisdoc.dev https://cdn.eu.amplitude.com",
  "connect-src 'self' https://a.chrisdoc.dev https://api.eu.amplitude.com https://sr-client-cfg.eu.amplitude.com",
  "worker-src 'self' blob:",
].join("; ");

export const securityHeaders: Readonly<Record<string, string>> = {
  "Content-Security-Policy": contentSecurityPolicy,
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
};

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(securityHeaders)) {
    headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

const countryCodePattern = /^[A-Z]{2}$/;

// Cloudflare sentinel codes that do not identify a known country:
// XX = unknown geolocation, T1 = Tor exit node.
const nonCountrySentinelCodes = new Set(["XX", "T1"]);

export function canRecord(request: CloudflareRequest): boolean {
  const rawCountry = request.cf?.country;
  if (typeof rawCountry !== "string") {
    return false;
  }

  const country = rawCountry.trim().toUpperCase();
  if (!countryCodePattern.test(country)) {
    return false;
  }

  return (
    !nonCountrySentinelCodes.has(country) &&
    !consentRequiredCountries.has(country)
  );
}

function isHtmlContentType(contentType: string): boolean {
  return contentType.toLowerCase().includes("text/html");
}

function appendVary(headers: Headers, token: string): void {
  const existing = headers.get("vary");
  if (!existing) {
    headers.set("vary", token);
    return;
  }

  const tokens = existing
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  if (tokens.some((value) => value.toLowerCase() === token.toLowerCase())) {
    return;
  }

  headers.set("vary", [...tokens, token].join(", "));
}

function withoutConditionalHeaders(request: CloudflareRequest): Request {
  const headers = new Headers(request.headers);
  headers.delete("if-none-match");
  headers.delete("if-modified-since");
  return new Request(request, { headers });
}

export default {
  async fetch(request: CloudflareRequest, env: Env): Promise<Response> {
    let response = await env.ASSETS.fetch(request);
    let contentType = response.headers.get("content-type") ?? "";

    if (
      response.status === 304 &&
      (request.headers.has("if-none-match") ||
        request.headers.has("if-modified-since")) &&
      (isHtmlContentType(contentType) || contentType === "")
    ) {
      const uncachedResponse = await env.ASSETS.fetch(
        withoutConditionalHeaders(request),
      );
      const uncachedContentType =
        uncachedResponse.headers.get("content-type") ?? "";

      if (isHtmlContentType(uncachedContentType)) {
        response = uncachedResponse;
        contentType = uncachedContentType;
      } else {
        await uncachedResponse.body?.cancel();
      }
    }

    if (!isHtmlContentType(contentType)) {
      return withSecurityHeaders(response);
    }

    const headers = new Headers(response.headers);
    headers.set("cache-control", "private, no-store");
    headers.delete("etag");
    appendVary(headers, "CF-IPCountry");

    const isolatedResponse = new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });

    if (!canRecord(request)) {
      return withSecurityHeaders(isolatedResponse);
    }

    const transformed = new HTMLRewriter()
      .on("body", {
        element(element) {
          element.append(recorderScript, { html: true });
        },
      })
      .transform(isolatedResponse);

    return withSecurityHeaders(transformed);
  },
} satisfies ExportedHandler<Env>;
