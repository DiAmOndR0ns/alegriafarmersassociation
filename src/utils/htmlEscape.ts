/**
 * HTML-escaping and safe print-window helpers for generated print documents.
 */

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Allows only safe raster image URLs (https/http, local /assets/, or raster data URIs)
 * so print templates never render javascript: or SVG script payloads.
 */
export function safePrintImageUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const url = value.trim();
  if (!url) return null;
  if (/^https?:\/\/[^\s<>"]+$/i.test(url)) return url;
  if (/^\/assets\/[a-z0-9._/-]+\.(png|jpe?g|webp|gif)$/i.test(url) && !url.includes('..')) return url;
  if (/^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(url)) return url;
  return null;
}

/**
 * Triggers printing from the opener window without injecting inline <script>
 * tags into the print document (compatible with strict CSP script-src 'self').
 */
export function triggerPrintWindow(printWindow: Window, waitForImages = false): void {
  const runPrint = () => {
    try {
      printWindow.focus();
      printWindow.print();
    } catch {
      // Ignore if user closed the preview tab before print fired.
    }
  };

  if (!waitForImages) {
    setTimeout(runPrint, 200);
    return;
  }

  const images = Array.from(printWindow.document.images || []);
  Promise.all(images.map((img) => img.decode().catch(() => undefined))).then(() => {
    setTimeout(runPrint, 250);
  });
}

function sanitizePdfTitle(title: string): string {
  return title
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'AFA-Official-Report';
}

function injectPdfPreviewHint(html: string, pdfTitle: string): string {
  const safeName = escapeHtml(`${sanitizePdfTitle(pdfTitle)}.pdf`);
  const bannerStyle =
    '<style>.afa-pdf-hint{font-family:system-ui,-apple-system,sans-serif;background:#1B4332;color:#F4EFE6;padding:10px 16px;font-size:12px;display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:3px solid #F4C76D;}@media print{.afa-pdf-hint{display:none!important;}}</style>';
  const bannerMarkup =
    `<div class="afa-pdf-hint"><span><strong>PDF Export Ready:</strong> Select <em>"Save as PDF"</em> as the Destination in the print dialog to save <strong>${safeName}</strong>.</span></div>`;

  let out = html;
  if (/<\/head>/i.test(out)) {
    out = out.replace(/<\/head>/i, `${bannerStyle}</head>`);
  }
  if (/<body([^>]*)>/i.test(out)) {
    out = out.replace(/<body([^>]*)>/i, `<body$1>${bannerMarkup}`);
  }
  return out;
}

/**
 * Prints a specific DOM element (such as a Financial Statement inside a modal)
 * in a clean, isolated hidden iframe so background dashboard markup, sidebars,
 * and hidden fixed containers never add blank pages or shrink-to-fit the text.
 * Falls back to `exportCurrentPageAsPdf` if iframe creation is unavailable.
 */
export function printElementAsDocument(
  element: HTMLElement | null,
  documentTitle: string,
  options: { orientation?: 'portrait' | 'landscape'; pageSize?: string } = {}
): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (!element) {
    exportCurrentPageAsPdf(documentTitle);
    return false;
  }

  const cleanTitle = sanitizePdfTitle(documentTitle);
  const clone = element.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('.no-print').forEach((node) => node.remove());

  const pageOrientation = options.orientation ?? 'portrait';
  const pageSizeRule = options.pageSize
    ? options.pageSize
    : `letter ${pageOrientation}`;
  const baseHref = window.location?.origin ? `<base href="${escapeHtml(window.location.origin)}/" />` : '';
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  ${baseHref}
  <title>${escapeHtml(cleanTitle)}</title>
  <style>
    @page { size: ${pageSizeRule}; margin: 0.55in 0.6in 0.75in; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      background: #ffffff;
      color: #171717;
      font-family: Arial, Helvetica, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
  </style>
</head>
<body>${clone.outerHTML}</body>
</html>`;

  try {
    const previousTitle = document.title;
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    document.body.appendChild(iframe);

    const frameWin = iframe.contentWindow;
    const frameDoc = iframe.contentDocument || frameWin?.document;
    if (!frameWin || !frameDoc) {
      iframe.remove();
      exportCurrentPageAsPdf(documentTitle);
      return false;
    }

    frameDoc.open();
    frameDoc.write(html);
    frameDoc.close();
    frameDoc.title = cleanTitle;
    document.title = cleanTitle;

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      document.title = previousTitle;
      try {
        frameWin.removeEventListener('afterprint', cleanup);
      } catch {
        // Ignore cleanup errors.
      }
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    };

    frameWin.addEventListener('afterprint', cleanup);
    triggerPrintWindow(frameWin, true);
    setTimeout(cleanup, 60_000);
    return true;
  } catch {
    exportCurrentPageAsPdf(documentTitle);
    return false;
  }
}

/**
 * Triggers the browser's Print / Save as PDF dialog for the current page with a
 * clean suggested PDF filename, restoring `document.title` afterward.
 */
export function exportCurrentPageAsPdf(pdfFilename: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const previousTitle = document.title;
  const cleanTitle = sanitizePdfTitle(pdfFilename);
  let fallbackTimer: ReturnType<typeof setTimeout> | undefined;

  const restore = () => {
    document.title = previousTitle;
    window.removeEventListener('afterprint', restore);
    if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
  };

  document.title = cleanTitle;
  window.addEventListener('afterprint', restore, { once: true });
  fallbackTimer = setTimeout(restore, 60_000);
  window.print();
}

/**
 * Prints or exports a standalone HTML document as PDF without inline <script>
 * tags (safe under strict CSP `script-src 'self'`). Opens a dedicated print tab
 * when popups are allowed, and falls back to a hidden same-origin iframe when a
 * popup blocker prevents `window.open`.
 */
export function openPrintDocument(
  html: string,
  options: { features?: string; waitForImages?: boolean; documentTitle?: string; pdfMode?: boolean } = {}
): boolean {
  const { features, waitForImages = false, documentTitle, pdfMode = false } = options;
  const cleanTitle = documentTitle ? sanitizePdfTitle(documentTitle) : undefined;
  const renderedHtml = pdfMode && cleanTitle ? injectPdfPreviewHint(html, cleanTitle) : html;

  const printWindow = typeof window !== 'undefined'
    ? (features ? window.open('', '_blank', features) : window.open('', '_blank'))
    : null;

  if (printWindow) {
    try {
      printWindow.document.open();
      printWindow.document.write(renderedHtml);
      printWindow.document.close();
      if (cleanTitle) {
        printWindow.document.title = cleanTitle;
      }
      triggerPrintWindow(printWindow, waitForImages);
      return true;
    } catch {
      // Fall through to hidden iframe fallback if the popup became unavailable.
    }
  }

  if (typeof document === 'undefined' || !document.body) return false;

  try {
    const previousTitle = document.title;
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    document.body.appendChild(iframe);

    const frameWin = iframe.contentWindow;
    const frameDoc = iframe.contentDocument || frameWin?.document;
    if (!frameWin || !frameDoc) {
      iframe.remove();
      return false;
    }

    frameDoc.open();
    frameDoc.write(renderedHtml);
    frameDoc.close();
    if (cleanTitle) {
      frameDoc.title = cleanTitle;
      document.title = cleanTitle;
    }

    const cleanup = () => {
      if (cleanTitle) {
        document.title = previousTitle;
      }
      try {
        frameWin.removeEventListener('afterprint', cleanup);
      } catch {
        // Ignore cleanup errors.
      }
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    };

    frameWin.addEventListener('afterprint', cleanup);
    triggerPrintWindow(frameWin, waitForImages);
    // Fallback cleanup in case afterprint does not fire.
    setTimeout(cleanup, 60_000);
    return true;
  } catch {
    if (typeof window !== 'undefined' && typeof window.alert === 'function') {
      window.alert('Please allow popups in your browser to print or export this document as PDF.');
    }
    return false;
  }
}

/**
 * Triggers a reliable client-side file download via Blob URL (avoids `data:`
 * URI size/browser limits) and defers URL revocation so Safari, Firefox, and
 * mobile browsers complete reading the download stream.
 */
export function downloadBlobFile(
  content: BlobPart | BlobPart[],
  filename: string,
  mimeType: string
): void {
  const parts = Array.isArray(content) ? content : [content];
  const blob = new Blob(parts, { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore already-revoked URLs.
    }
  }, 1500);
}
