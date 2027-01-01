"use client";

type PdfJs = typeof import("pdfjs-dist");

let pdfJsPromise: Promise<PdfJs> | null = null;

export function loadPdfJs(): Promise<PdfJs> {
  if (!pdfJsPromise) {
    pdfJsPromise = import("pdfjs-dist").then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/build/pdf.worker.min.mjs",
        import.meta.url,
      ).toString();
      return pdfjs;
    });
  }
  return pdfJsPromise;
}

/** Opens a PDF from its bytes. pdf.js takes ownership of the buffer it gets, so it gets a copy. */
export async function openPdf(data: ArrayBuffer) {
  const pdfjs = await loadPdfJs();
  return await pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) }).promise;
}
