import React, { useEffect, useRef, useState } from 'react';
import { AFA_ORG, AFA_PAPER, PaperKey } from './AFAMemberLists';
import { AFA_LOGO_SRC } from '../utils/exportHeader';
import { printElementAsDocument } from '../utils/htmlEscape';
import { downloadElementAsPdf, downloadHtmlAsPdf } from '../utils/pdfExport';

export interface OfficialSignatory {
  label: string;
  name: string;
  role: string;
}

export interface OfficialMetaItem {
  label: string;
  value: string;
}

export interface OfficialPrintPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  metaItems?: OfficialMetaItem[];
  filename: string;
  defaultPaper?: PaperKey;
  defaultOrientation?: 'portrait' | 'landscape';
  allowOrientationToggle?: boolean;
  logoSrc?: string;
  signatories?: OfficialSignatory[];
  footerNote?: string;
  /** Optional interactive controls (e.g. ExportSectionSelector) shown in the preview bar */
  controls?: React.ReactNode;
  /** Optional custom multi-page sheet component (e.g. PresidentReport / AuditorReport) */
  customSheetContent?: React.ReactNode;
  /** Optional custom standalone HTML builder used for PDF export when customSheetContent is passed */
  customPrintHtml?: () => string;
  /** Body content rendered inside the official AFAMemberLists-style DOLE letterhead sheet */
  children?: React.ReactNode;
}

function buildOfficialPreviewCss(
  paper: { w: string; h: string },
  orientation: 'portrait' | 'landscape'
): string {
  const pw = orientation === 'landscape' ? paper.h : paper.w;
  const ph = orientation === 'landscape' ? paper.w : paper.h;
  return `
@page { size: ${pw} ${ph}; margin: 12mm 15mm 18mm; }

.afa-doc-root {
  --pw: ${pw};
  --ph: ${ph};
  font-family: Calibri, Carlito, "Segoe UI", Arial, sans-serif;
  color: #000;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

.afa-doc-toolbar {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  justify-content: center;
  padding: 10px 14px;
  background: #f4f4f5;
  border-bottom: 1px solid #d4d4d8;
  font: 14px/1 system-ui, sans-serif;
  color: #18181b;
}
.afa-doc-toolbar label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  font-size: 13px;
}
.afa-doc-toolbar select,
.afa-doc-toolbar button {
  font: inherit;
  font-size: 13px;
  padding: 6px 11px;
  border: 1px solid #a1a1aa;
  border-radius: 6px;
  background: #fff;
  color: #18181b;
  cursor: pointer;
}
.afa-doc-toolbar button.afa-btn-primary {
  background: #166534;
  border-color: #166534;
  color: #fff;
  font-weight: 700;
}
.afa-doc-toolbar button.afa-btn-primary:hover {
  background: #14532d;
  border-color: #14532d;
}
.afa-doc-toolbar button.afa-btn-close {
  background: #dc2626;
  border-color: #b91c1c;
  color: #fff;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.afa-doc-toolbar button.afa-btn-close:hover {
  background: #b91c1c;
  border-color: #991b1b;
}
.afa-doc-toolbar button:focus-visible,
.afa-doc-toolbar select:focus-visible {
  outline: 2px solid #166534;
  outline-offset: 2px;
}

.afa-doc-controls {
  background: #faf8f5;
  border-bottom: 1px solid #d4d4d8;
  padding: 8px 16px;
  display: flex;
  justify-content: center;
}
.afa-doc-controls-inner {
  width: 100%;
  max-width: 960px;
}

.afa-doc-stage {
  background: #d4d4d8;
  padding: 20px 14px 36px;
  flex: 1;
  overflow-x: auto;
}

.afa-doc-sheet {
  box-sizing: border-box;
  width: var(--pw);
  min-height: var(--ph);
  margin: 0 auto 24px;
  padding: 12mm 15mm 18mm;
  display: flex;
  flex-direction: column;
  background: #fff;
  box-shadow: 0 1px 6px rgba(0, 0, 0, 0.3);
  font-size: 10.5pt;
  line-height: 1.35;
  color: #111;
}

/* Official DOLE Letterhead — identical to AFAMemberLists */
.afa-doc-head {
  position: relative;
  min-height: 28mm;
  text-align: center;
  font-weight: 600;
  font-size: 11pt;
  line-height: 1.25;
}
.afa-doc-head p { margin: 0; }
.afa-doc-head .afa-doc-gap { margin-top: 6mm; font-weight: 700; }
.afa-doc-logo {
  position: absolute;
  left: 2mm;
  top: 0;
  width: 30mm;
  height: auto;
  object-fit: contain;
}

.afa-doc-title {
  margin: 7mm 0 2mm;
  text-align: center;
  font-size: 12pt;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.3px;
}
.afa-doc-subtitle {
  margin: 0 0 5mm;
  text-align: center;
  font-size: 9.5pt;
  color: #444;
}

.afa-doc-meta {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 6px 14px;
  padding: 6px 10px;
  margin-bottom: 5mm;
  background: #f8fafc;
  border: 1px solid #cbd5e1;
  font-size: 9.2pt;
}

.afa-doc-body {
  flex: 1 0 auto;
}
.afa-doc-section-title {
  margin: 5mm 0 2.5mm;
  padding-bottom: 1.5mm;
  font-size: 10pt;
  font-weight: 700;
  text-transform: uppercase;
  color: #1b4332;
  border-bottom: 1.5px solid #1b4332;
}
.afa-doc-table {
  width: 100%;
  border-collapse: collapse;
  margin-bottom: 4mm;
  font-size: 9.2pt;
}
.afa-doc-table th,
.afa-doc-table td {
  border: 1px solid #94a3b8;
  padding: 4.5px 7px;
  text-align: left;
  vertical-align: top;
}
.afa-doc-table th {
  background: #e6eee8;
  color: #1b4332;
  font-weight: 700;
  font-size: 8.8pt;
}
.afa-doc-table .num {
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.afa-doc-table .inc { color: #166534; font-weight: 700; }
.afa-doc-table .exp { color: #991b1b; font-weight: 700; }
.afa-doc-table tfoot td {
  font-weight: 700;
  background: #f1f5f9;
}

.afa-doc-kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 8px;
  margin-bottom: 4.5mm;
}
.afa-doc-kpi-card {
  border: 1px solid #cbd5e1;
  background: #f8fafc;
  padding: 7px 10px;
}
.afa-doc-kpi-label {
  font-size: 8pt;
  font-weight: 700;
  text-transform: uppercase;
  color: #475569;
}
.afa-doc-kpi-value {
  font-size: 11.5pt;
  font-weight: 800;
  color: #1b4332;
  margin-top: 2px;
}

.afa-doc-callout {
  border-left: 3px solid #1b4332;
  background: #f4f9f5;
  padding: 7px 10px;
  margin: 3mm 0 4mm;
  font-size: 9.2pt;
}
.afa-doc-note {
  margin-top: 4mm;
  font-size: 8.5pt;
  color: #475569;
  font-style: italic;
  text-align: center;
}

/* Signatories footer — matching AFAMemberLists */
.afa-doc-foot {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  margin-top: auto;
  padding: 12mm 4mm 4mm;
  break-inside: avoid;
  page-break-inside: avoid;
}
.afa-doc-sig {
  flex: 1;
  text-align: center;
  font-size: 9.5pt;
}
.afa-doc-sig-label {
  font-size: 8.8pt;
  color: #334155;
}
.afa-doc-sig-who {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  margin-top: 13mm;
  min-width: 44mm;
  border-top: 1px solid #111;
  padding-top: 2mm;
}
.afa-doc-sig-name {
  font-weight: 700;
  text-transform: uppercase;
}
.afa-doc-sig-role {
  font-size: 8.5pt;
  color: #475569;
}

@media print {
  html, body { margin: 0; background: #fff !important; }
  .no-print { display: none !important; }
  .afa-doc-root, .afa-doc-root * { visibility: visible !important; }
  .afa-doc-stage { padding: 0; background: none; overflow: visible; }
  .afa-doc-sheet {
    width: 100%;
    min-height: 0;
    height: auto;
    margin: 0;
    padding: 0;
    display: block;
    box-shadow: none;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .afa-doc-table tr { break-inside: avoid; page-break-inside: avoid; }
  .afa-doc-foot { margin-top: 14mm; padding: 0 4mm 6mm; }
}
`;
}

/**
 * Unified Official Document Print Preview Studio — mirrors AFAMemberLists.tsx
 * so every exportable across FAMS opens in a full-screen DOLE letterhead
 * preview with paper size, orientation, live section filtering, Export PDF,
 * and hidden-iframe Print (never dumping the user into a raw about:blank tab).
 */
export default function OfficialPrintPreviewModal({
  isOpen,
  onClose,
  title,
  subtitle,
  metaItems = [],
  filename,
  defaultPaper = 'letter',
  defaultOrientation = 'portrait',
  allowOrientationToggle = true,
  logoSrc = AFA_LOGO_SRC,
  signatories = [],
  footerNote,
  controls,
  customSheetContent,
  customPrintHtml,
  children,
}: OfficialPrintPreviewModalProps) {
  const [paper, setPaper] = useState<PaperKey>(defaultPaper);
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>(defaultOrientation);
  const [logoOk, setLogoOk] = useState(true);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setPaper(defaultPaper);
    setOrientation(defaultOrientation);
    setLogoOk(true);
  }, [isOpen, defaultPaper, defaultOrientation]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const spec = AFA_PAPER[paper];
  const pw = orientation === 'landscape' ? spec.h : spec.w;
  const ph = orientation === 'landscape' ? spec.w : spec.h;

  const handleExportPdf = () => {
    if (customPrintHtml) {
      downloadHtmlAsPdf(customPrintHtml(), filename, {
        orientation,
        title,
      });
      return;
    }
    downloadElementAsPdf(stageRef.current, filename, {
      orientation,
      title,
    });
  };

  const handlePrint = () => {
    printElementAsDocument(rootRef.current, filename, {
      orientation,
      pageSize: `${pw} ${ph}`,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Official Print Preview — ${title}`}
      className="fixed inset-0 z-[120] overflow-y-auto bg-slate-950/85 backdrop-blur-sm pt-[env(safe-area-inset-top)] print-modal-shell text-left"
    >
      <div ref={rootRef} className="afa-doc-root">
        <style>{buildOfficialPreviewCss(spec, orientation)}</style>

        {/* STICKY OFFICIAL PREVIEW TOOLBAR (matches AFAMemberLists) */}
        <div className="afa-doc-toolbar no-print">
          <label>
            Paper{' '}
            <select
              aria-label="Paper size"
              value={paper}
              onChange={(e) => setPaper(e.target.value as PaperKey)}
            >
              {(Object.keys(AFA_PAPER) as PaperKey[]).map((k) => (
                <option key={k} value={k}>
                  {AFA_PAPER[k].label}
                </option>
              ))}
            </select>
          </label>

          {allowOrientationToggle && (
            <label>
              Layout{' '}
              <select
                aria-label="Page orientation"
                value={orientation}
                onChange={(e) => setOrientation(e.target.value as 'portrait' | 'landscape')}
              >
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </label>
          )}

          <button
            type="button"
            className="afa-btn-primary"
            onClick={handleExportPdf}
          >
            Export PDF
          </button>

          <button
            type="button"
            className="afa-btn-primary"
            onClick={handlePrint}
          >
            Print
          </button>

          <button
            type="button"
            className="afa-btn-close"
            onClick={onClose}
            title="Exit print preview (Esc)"
          >
            ✕ Exit
          </button>
        </div>

        {/* OPTIONAL LIVE SECTION CHOOSER BAR */}
        {controls && (
          <div className="afa-doc-controls no-print">
            <div className="afa-doc-controls-inner">{controls}</div>
          </div>
        )}

        {/* PAPER STAGE (exact #d4d4d8 backdrop + real paper sheet) */}
        <div ref={stageRef} className="afa-doc-stage">
          {customSheetContent ? (
            customSheetContent
          ) : (
            <section className="afa-doc-sheet">
              <header className="afa-doc-head">
                {logoOk && (
                  <img
                    className="afa-doc-logo"
                    src={logoSrc}
                    alt="Alegria Farmers Association logo"
                    onError={() => setLogoOk(false)}
                  />
                )}
                {AFA_ORG.address.map((line) => (
                  <p key={line}>{line}</p>
                ))}
                <p className="afa-doc-gap">{AFA_ORG.name}</p>
                <p>{AFA_ORG.registration}</p>
              </header>

              <h2 className="afa-doc-title">{title}</h2>
              {subtitle && <p className="afa-doc-subtitle">{subtitle}</p>}

              {metaItems.length > 0 && (
                <div className="afa-doc-meta">
                  {metaItems.map((item) => (
                    <span key={item.label}>
                      <strong>{item.label}:</strong> {item.value}
                    </span>
                  ))}
                </div>
              )}

              <div className="afa-doc-body">{children}</div>

              {footerNote && <p className="afa-doc-note">{footerNote}</p>}

              {signatories.length > 0 && (
                <footer className="afa-doc-foot">
                  {signatories.map((sig, i) => (
                    <div key={`${sig.role}-${i}`} className="afa-doc-sig">
                      <div className="afa-doc-sig-label">{sig.label}</div>
                      <div className="afa-doc-sig-who">
                        <span className="afa-doc-sig-name">{sig.name}</span>
                        <span className="afa-doc-sig-role">{sig.role}</span>
                      </div>
                    </div>
                  ))}
                </footer>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
