import { escapeHtml } from './htmlEscape';

export const AFA_LOGO_SRC = '/afa-logo.png';

export const AFA_OFFICIAL_ORG = {
  republic: 'Republic of the Philippines',
  province: 'Province of Cebu',
  municipality: 'Municipality of Tuburan',
  barangay: 'Barangay Alegria',
  name: 'Alegria Farmers Association (AFA)',
  doleReg: 'DOLE Registration No. 2315',
} as const;

/**
 * Shared print-safe CSS for the official AFA letterhead (logo + agency text)
 * embedded inside standalone HTML print / PDF documents.
 */
export const AFA_LETTERHEAD_CSS = `
  .afa-doc-header {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 14px;
    border-bottom: 2px solid #1B4332;
    padding-bottom: 12px;
    margin-bottom: 16px;
    position: relative;
  }
  .afa-doc-header-logo {
    width: 64px;
    height: 64px;
    object-fit: contain;
    flex-shrink: 0;
    border-radius: 8px;
  }
  .afa-doc-header-text {
    text-align: center;
    line-height: 1.3;
  }
  .afa-doc-header-gov {
    font-size: 10px;
    font-weight: 700;
    color: #475569;
    text-transform: uppercase;
    letter-spacing: 0.4px;
  }
  .afa-doc-header-org {
    font-size: 17px;
    font-weight: 900;
    color: #1B4332;
    margin: 3px 0 1px;
    letter-spacing: 0.3px;
    text-transform: uppercase;
  }
  .afa-doc-header-reg {
    font-size: 10px;
    font-weight: 700;
    color: #2D6A4F;
  }
  .afa-doc-header-title {
    font-size: 13px;
    font-weight: 800;
    color: #1B4332;
    margin-top: 6px;
    text-transform: uppercase;
    letter-spacing: 0.4px;
  }
  .afa-doc-header-sub {
    font-size: 10px;
    color: #475569;
    margin-top: 2px;
  }
  .afa-doc-header-spacer {
    width: 64px;
    flex-shrink: 0;
  }
`;

export interface AfaLetterheadOptions {
  title: string;
  subtitle?: string;
  logoSrc?: string;
}

/**
 * Generates the official AFA HTML letterhead with the AFA logo for standalone
 * print and PDF documents. Always pair with `AFA_LETTERHEAD_CSS` and
 * `openPrintDocument(html, { waitForImages: true })`.
 */
export function buildAfaLetterheadHtml({
  title,
  subtitle,
  logoSrc = AFA_LOGO_SRC,
}: AfaLetterheadOptions): string {
  return `
    <header class="afa-doc-header">
      <img
        src="${escapeHtml(logoSrc)}"
        alt="Alegria Farmers Association logo"
        class="afa-doc-header-logo"
      />
      <div class="afa-doc-header-text">
        <div class="afa-doc-header-gov">
          ${AFA_OFFICIAL_ORG.republic} &bull; ${AFA_OFFICIAL_ORG.province} &bull; ${AFA_OFFICIAL_ORG.municipality} &bull; ${AFA_OFFICIAL_ORG.barangay}
        </div>
        <div class="afa-doc-header-org">${AFA_OFFICIAL_ORG.name}</div>
        <div class="afa-doc-header-reg">${AFA_OFFICIAL_ORG.doleReg}</div>
        <div class="afa-doc-header-title">${escapeHtml(title)}</div>
        ${subtitle ? `<div class="afa-doc-header-sub">${escapeHtml(subtitle)}</div>` : ''}
      </div>
      <div class="afa-doc-header-spacer" aria-hidden="true"></div>
    </header>
  `;
}
