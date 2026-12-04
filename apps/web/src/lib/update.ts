import { useEffect, useState } from "react";

declare const __CROPOTTER_RELEASE__: string;
const releaseId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function useUpdateReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const installed = __CROPOTTER_RELEASE__;
    if (!installed) return; // Development has no release manifest.
    let pending: AbortController | undefined;
    function check() {
      if (document.visibilityState !== "visible" || pending) return;
      const request = new AbortController();
      pending = request;
      const timeout = window.setTimeout(() => request.abort(), 5000);
      void (async () => {
        try {
          const response = await fetch("/release.json", {
            cache: "no-store",
            signal: request.signal,
          });
          if (!response.ok) return;
          const manifest: unknown = await response.json();
          if (
            !manifest ||
            typeof manifest !== "object" ||
            !("release" in manifest)
          )
            return;
          const release = manifest.release;
          if (
            !request.signal.aborted &&
            typeof release === "string" &&
            releaseId.test(release)
          )
            setReady(release !== installed);
        } catch {
          // Offline or mid-deploy: leave the current session alone.
        } finally {
          window.clearTimeout(timeout);
          pending = undefined;
        }
      })();
    }
    check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", check);
    return () => {
      pending?.abort();
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", check);
    };
  }, []);
  return ready;
}
