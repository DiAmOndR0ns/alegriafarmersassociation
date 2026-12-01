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

/**
 * Prints a standalone HTML document without inline <script> tags (safe under
 * strict CSP `script-src 'self'`). Opens a dedicated print tab when popups are
 * allowed, and falls back to a hidden same-origin iframe when a popup blocker
 * prevents `window.open`.
 */
export function openPrintDocument(
  html: string,
  options: { features?: string; waitForImages?: boolean } = {}
): boolean {
  const { features, waitForImages = false } = options;
  const printWindow = typeof window !== 'undefined'
    ? (features ? window.open('', '_blank', features) : window.open('', '_blank'))
    : null;

  if (printWindow) {
    try {
      printWindow.document.open();
      printWindow.document.write(html);
      printWindow.document.close();
      triggerPrintWindow(printWindow, waitForImages);
      return true;
    } catch {
      // Fall through to hidden iframe fallback if the popup became unavailable.
    }
  }

  if (typeof document === 'undefined' || !document.body) return false;

  try {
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
    frameDoc.write(html);
    frameDoc.close();

    const cleanup = () => {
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
      window.alert('Please allow popups in your browser to print this document.');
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
