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

// Served from pinned first-party static asset public/recorder.js so browsers
// never load unverified remote code (a.chrisdoc.dev also omits CORS headers).
const recorderScript =
  '<script defer src="/recorder.js" data-host-url="https://a.chrisdoc.dev" data-website-id="d71bbc62-a277-4668-943c-3b1f23985f9f" integrity="sha384-5g30hWSxsuGkRFIwZI/UlpDESuSxCXWRiSnYzORT6HR8SC3GA8KyAC7zaL+rhRCb" crossorigin="anonymous"></script>';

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

function canRecord(request: CloudflareRequest): boolean {
  const country = request.cf?.country;
  return country != null && !consentRequiredCountries.has(country);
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
      return response;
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
      return isolatedResponse;
    }

    return new HTMLRewriter()
      .on("body", {
        element(element) {
          element.append(recorderScript, { html: true });
        },
      })
      .transform(isolatedResponse);
  },
} satisfies ExportedHandler<Env>;
