import { useEffect, useMemo, useState } from "react";
import type { PreparedDocument } from "../../../../packages/engine/src/types.js";
import { copyPreparedLabel } from "./batch.js";
import { bytesUrl, downloadName } from "./downloads.js";

export function useLabelPdf(
  prepared: PreparedDocument,
  index: number,
  allowed: boolean,
) {
  const request = useMemo(
    () => ({ prepared, index, allowed }),
    [prepared, index, allowed],
  );
  const [answer, setAnswer] = useState<{
    request: typeof request;
    href?: string;
    failed?: boolean;
  }>();
  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    let href: string | undefined;
    void copyPreparedLabel(prepared, index, controller.signal).then(
      (bytes) => {
        if (controller.signal.aborted) return;
        href = bytesUrl(bytes, "application/pdf");
        setAnswer({ request, href });
      },
      () => {
        if (!controller.signal.aborted) setAnswer({ request, failed: true });
      },
    );
    return () => {
      controller.abort();
      if (href) URL.revokeObjectURL(href);
    };
  }, [request, prepared, index, allowed]);
  return allowed && answer?.request === request ? answer : undefined;
}

export function labelPdfName(name: string, index: number) {
  return `${downloadName(name)}-label-${index + 1}-4x6.pdf`;
}
