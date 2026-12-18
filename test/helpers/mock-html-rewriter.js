export class MockHTMLRewriter {
  #handlers = [];
  #recorder;

  constructor(recorder) {
    this.#recorder = recorder;
  }

  on(selector, handler) {
    this.#handlers.push({ selector, handler });
    this.#recorder?.selectors.push(selector);
    return this;
  }

  transform(response) {
    const handlers = this.#handlers;
    const recorder = this.#recorder;
    const headers = new Headers(response.headers);
    const bodyPromise = response.text().then((html) => {
      let result = html;
      for (const { selector, handler } of handlers) {
        if (selector === "body") {
          const appended = [];
          handler.element({
            append(content, options) {
              appended.push(content);
              recorder?.appends.push({ selector, content, options });
            },
          });
          result = result.replace("</body>", `${appended.join("")}</body>`);
        }
      }
      return result;
    });

    const stream = new ReadableStream({
      async start(controller) {
        const html = await bodyPromise;
        controller.enqueue(new TextEncoder().encode(html));
        controller.close();
      },
    });

    return new Response(stream, {
      headers,
      status: response.status,
      statusText: response.statusText,
    });
  }
}

export function createMockHTMLRewriter() {
  const selectors = [];
  const appends = [];
  const recorder = { selectors, appends };

  class RecordedMockHTMLRewriter extends MockHTMLRewriter {
    constructor() {
      super(recorder);
    }
  }

  return {
    MockHTMLRewriter: RecordedMockHTMLRewriter,
    selectors,
    appends,
  };
}
