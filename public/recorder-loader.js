(() => {
  const currentScript = document.currentScript;
  if (!currentScript) {
    return;
  }

  const recorderSrc = currentScript.getAttribute("data-recorder-src");
  const recorderIntegrity = currentScript.getAttribute(
    "data-recorder-integrity",
  );
  const hostUrl = currentScript.getAttribute("data-host-url");
  const websiteId = currentScript.getAttribute("data-website-id");

  if (!recorderSrc || !recorderIntegrity || !hostUrl || !websiteId) {
    return;
  }

  const normalizedHostUrl = hostUrl.replace(/\/$/, "");
  const configUrl = `${normalizedHostUrl}/api/websites/${websiteId}/recorder`;

  const loadRecorder = async () => {
    try {
      const response = await fetch(configUrl, { credentials: "omit" });
      if (!response || !response.ok) {
        return;
      }

      const config = await response.json();
      if (
        !config ||
        !config.enabled ||
        (config.replayEnabled !== true && config.heatmapEnabled !== true)
      ) {
        return;
      }

      const target = document.body;
      if (!target) {
        return;
      }

      const script = document.createElement("script");
      script.src = recorderSrc;
      script.integrity = recorderIntegrity;
      script.crossOrigin = "anonymous";
      script.async = true;
      script.setAttribute("data-host-url", hostUrl);
      script.setAttribute("data-website-id", websiteId);
      target.appendChild(script);
    } catch {
      return;
    }
  };

  const scheduleLoad = () => {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(
        () => {
          void loadRecorder();
        },
        { timeout: 2000 },
      );
      return;
    }

    window.setTimeout(() => {
      void loadRecorder();
    }, 0);
  };

  if (document.readyState === "complete") {
    scheduleLoad();
  } else {
    window.addEventListener("load", scheduleLoad, { once: true });
  }
})();
