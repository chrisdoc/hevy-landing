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

const recorderScript =
  '<script defer src="https://a.chrisdoc.dev/recorder.js" data-website-id="d71bbc62-a277-4668-943c-3b1f23985f9f"></script>';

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

function canRecord(request: CloudflareRequest): boolean {
  const country = request.cf?.country;
  return country != null && !consentRequiredCountries.has(country);
}

export default {
  async fetch(request: CloudflareRequest, env: Env): Promise<Response> {
    const response = await env.ASSETS.fetch(request);
    const contentType = response.headers.get("content-type") ?? "";

    if (!canRecord(request) || !contentType.includes("text/html")) {
      return withSecurityHeaders(response);
    }

    const transformed = new HTMLRewriter()
      .on("body", {
        element(element) {
          element.append(recorderScript, { html: true });
        },
      })
      .transform(response);

    return withSecurityHeaders(transformed);
  },
} satisfies ExportedHandler<Env>;
