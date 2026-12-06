"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { jpegToPdf } from "@/lib/pdf";
import type { Sale } from "@/lib/types";

/**
 * Draws the receipt (the element `ref` is attached to) into a PNG and a one-page
 * PDF, once, as soon as it is on screen. Shared by the till's receipt sheet and
 * the customer's own receipt page, so the two files are identical.
 */
type Files = { png: Blob; pdf: Blob };

export function useReceiptFiles(sale: Sale) {
  const ref = useRef<HTMLDivElement>(null);
  const [files, setFiles] = useState<Files | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // The capture is heavy, and it runs on the same thread as every animation.
    // Started the instant the receipt opened, it froze the sheet's entrance and
    // left the till looking stuck at billing on an iPad. So: let the sheet
    // finish arriving, wait for a quiet moment, draw only the receipt, and give
    // up after a while rather than hold the share buttons for ever.
    const settle = () =>
      new Promise<void>((resolve) =>
        window.setTimeout(() => {
          const idle = (
            window as Window & {
              requestIdleCallback?: (
                cb: () => void,
                o?: { timeout: number },
              ) => number;
            }
          ).requestIdleCallback;
          if (idle) idle(() => resolve(), { timeout: 1500 });
          else resolve();
        }, 900),
      );
    const deadline = new Promise<never>((_, reject) =>
      window.setTimeout(() => reject(new Error("capture timed out")), 20_000),
    );
    const work = (async () => {
      // Webfonts must be in before the capture or the receipt is set in Times.
      await document.fonts?.ready;
      await settle();
      const html2canvas = (await import("html2canvas")).default;
      const node = ref.current;
      if (cancelled || !node) return;
      const shot = await html2canvas(node, {
        scale: 2,
        // Transparent: the torn edges are cut out of the slip, so the corners
        // must stay clear. It is laid on white below.
        backgroundColor: null,
        logging: false,
        imageTimeout: 5000,
        // html2canvas copies the whole page before drawing. Copying the till
        // behind the receipt (every product photo included) was most of the
        // wait, so only the receipt, what holds it, and the styles come along.
        ignoreElements: (el) =>
          !(
            el.contains(node) ||
            node.contains(el) ||
            el.ownerDocument.head.contains(el)
          ),
      });
      // On white, so the PNG and the PDF look the same in any viewer or chat
      // (a transparent PNG shows up black in some of them).
      const canvas = document.createElement("canvas");
      canvas.width = shot.width;
      canvas.height = shot.height;
      const g = canvas.getContext("2d");
      if (!g) throw new Error("no canvas");
      g.fillStyle = "#ffffff";
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.drawImage(shot, 0, 0);
      const toBlob = (type: string, quality?: number) =>
        new Promise<Blob>((resolve, reject) =>
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error("encode failed"))),
            type,
            quality,
          ),
        );
      const [png, jpeg] = await Promise.all([
        toBlob("image/png"),
        toBlob("image/jpeg", 0.92),
      ]);
      const pdf = jpegToPdf(
        new Uint8Array(await jpeg.arrayBuffer()),
        canvas.width,
        canvas.height,
        sale.invoiceNo,
      );
      if (!cancelled) setFiles({ png, pdf });
    })();
    Promise.race([work, deadline]).catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [sale.id, sale.invoiceNo]);

  const named = useMemo(
    () =>
      files && {
        png: new File([files.png], `${sale.invoiceNo}.png`, {
          type: "image/png",
        }),
        pdf: new File([files.pdf], `${sale.invoiceNo}.pdf`, {
          type: "application/pdf",
        }),
      },
    [files, sale.invoiceNo],
  );

  return { ref, named, failed };
}
