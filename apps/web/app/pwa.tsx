"use client";

import { useEffect } from "react";

export function Pwa() {
  useEffect(() => {
    if (
      process.env.NODE_ENV !== "production" ||
      !window.isSecureContext ||
      !("serviceWorker" in navigator)
    )
      return;

    // Let the browser activate updates once the previous clients are closed.
    void navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .catch(() => console.warn("Enix Fit: offline fallback unavailable."));
  }, []);

  return null;
}
