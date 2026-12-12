"use client";

import { useEffect } from "react";
import { registerShell } from "./offline/shell";

export function Pwa() {
  useEffect(() => {
    // Let the browser activate updates once the previous clients are closed.
    void registerShell()?.catch(() =>
      console.warn("Enix Fit: offline fallback unavailable."),
    );
  }, []);

  return null;
}
