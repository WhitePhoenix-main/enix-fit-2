const unavailable = () => new Error("Offline shell unavailable");

export function registerShell() {
  if (
    process.env.NODE_ENV !== "production" ||
    !window.isSecureContext ||
    !("serviceWorker" in navigator)
  )
    return;
  return navigator.serviceWorker.register("/sw.js", {
    scope: "/",
    updateViaCache: "none",
  });
}

// Called only after the user opts in. Registration alone does not prepare a shell.
export async function prepareShell(): Promise<void> {
  const registration = registerShell();
  if (!registration) throw unavailable();
  const channel = new MessageChannel();
  let timer: number | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(unavailable()), 30_000);
  });
  try {
    const reg = await Promise.race([
      registration.then(() => navigator.serviceWorker.ready),
      deadline,
    ]);
    const worker = reg.active;
    // A worker update owns a separate release. Never force it over live tabs
    // or attest availability during the handoff between two installations.
    if (!worker || reg.waiting || reg.installing) throw unavailable();
    const prepared = new Promise<void>((resolve, reject) => {
      channel.port1.onmessage = ({ data }) => {
        if (
          data === true &&
          reg.active === worker &&
          !reg.waiting &&
          !reg.installing
        )
          resolve();
        else reject(unavailable());
      };
      channel.port1.onmessageerror = () => reject(unavailable());
      worker.postMessage("enix:prepare-shell", [channel.port2]);
    });
    await Promise.race([prepared, deadline]);
  } finally {
    window.clearTimeout(timer);
    channel.port1.close();
    channel.port2.close();
  }
}
