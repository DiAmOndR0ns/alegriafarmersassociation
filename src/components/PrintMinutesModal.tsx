import React, { useEffect, useRef, useState } from 'react';
import { Meeting, User, OfficerRole } from '../types';
import { resolveOfficerName } from '../utils/officers';
import { downloadBlobFile, printElementAsDocument } from '../utils/htmlEscape';
import { downloadElementAsPdf } from '../utils/pdfExport';
import { AFA_ORG, AFA_PAPER, PaperKey } from './AFAMemberLists';
import { ExportSectionSelector, ExportSectionOption } from './ExportSectionSelector';
import { Check, Copy, Download, Settings } from 'lucide-react';

type MinutesSectionId = 'details' | 'agenda' | 'minutes' | 'adjournment' | 'signatories';
const MINUTES_SECTION_OPTIONS: readonly ExportSectionOption<MinutesSectionId>[] = [
  { id: 'details', label: 'Meeting Details' },
  { id: 'agenda', label: 'I. Agenda' },
  { id: 'minutes', label: 'II. Minutes of Discussion' },
  { id: 'adjournment', label: 'III. Adjournment' },
  { id: 'signatories', label: 'Signatories' },
];

interface PrintMinutesModalProps {
  meeting: Meeting | null;
  onClose: () => void;
  users?: User[];
  logoSrc?: string;
}

const buildMinutesCss = ({ w, h }: { w: string; h: string }) => `
@page { size: ${w} ${h}; margin: 12mm 15mm 18mm; }

.afa-root {
  --pw: ${w};
  --ph: ${h};
  --row: 6.2mm;
  font-family: Calibri, Carlito, "Segoe UI", Arial, sans-serif;
  color: #000;
}

.afa-toolbar {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  justify-content: center;
  padding: 10px 12px;
  background: #fff;
  border-bottom: 1px solid #d4d4d8;
  font: 14px system-ui, sans-serif;
  color: #18181b;
}
.afa-toolbar label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 500;
}
.afa-toolbar select,
.afa-toolbar button {
  font: inherit;
  padding: 6px 10px;
  border: 1px solid #a1a1aa;
  border-radius: 6px;
  background: #fff;
  color: #18181b;
  cursor: pointer;
}
.afa-toolbar button.afa-btn-primary {
  background: #166534;
  border-color: #166534;
  color: #fff;
}
.afa-toolbar button.afa-btn-primary:hover {
  background: #14532d;
  border-color: #14532d;
}
.afa-toolbar button.afa-btn-secondary {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: #fff;
  border-color: #a1a1aa;
  color: #18181b;
}
.afa-toolbar button.afa-btn-secondary:hover {
  background: #f4f4f5;
}
.afa-toolbar button.afa-btn-secondary[data-active="true"] {
  background: #1B4332;
  border-color: #1B4332;
  color: #fff;
}
.afa-toolbar button:focus-visible,
.afa-toolbar select:focus-visible { outline: 2px solid #166534; outline-offset: 2px; }
.afa-toolbar button.afa-btn-close {
  background: #dc2626;
  border-color: #b91c1c;
  color: #fff;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.afa-toolbar button.afa-btn-close:hover {
  background: #b91c1c;
  border-color: #991b1b;
}

.afa-stage {
  background: #d4d4d8;
  padding: 20px 12px 32px;
  overflow: visible;
}

.afa-sheet {
  box-sizing: border-box;
  width: var(--pw);
  min-height: var(--ph);
  margin: 0 auto 24px;
  padding: 12mm 16mm 18mm;
  display: flex;
  flex-direction: column;
  background: #fff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
  font-size: 11pt;
  line-height: 1.35;
  text-align: left;
  position: relative;
  break-after: page;
}

/* Official Letterhead (aligned with AFAMemberLists) */
.afa-head { position: relative; min-height: 28mm; text-align: center; font-weight: 600; line-height: 1.25; }
.afa-head p { margin: 0; }
.afa-head .afa-gap { margin-top: 7mm; }
.afa-logo { position: absolute; left: 2mm; top: 0; width: 34mm; height: auto; }

.afa-title {
  margin: 8mm 0 6mm;
  text-align: center;
  font-size: 11pt;
  font-weight: 600;
}

/* Metadata table (colon-aligned like OfficersTable in AFAMemberLists) */
.afa-table { width: 100%; flex: none; border-collapse: collapse; table-layout: fixed; margin-bottom: 6mm; }
.afa-table td { min-height: var(--row); padding: 1mm 0; vertical-align: top; line-height: 1.3; }
.afa-table td.afa-label { font-weight: 600; white-space: nowrap; }
.afa-colon { display: inline-block; width: 3.5mm; font-weight: 600; }

/* Minutes sections */
.afa-section { margin-top: 5mm; }
.afa-section-title {
  margin: 0 0 2.5mm;
  font-size: 11pt;
  font-weight: 600;
  color: #000;
}
.afa-list {
  margin: 0;
  padding-left: 7mm;
  list-style-type: decimal;
}
.afa-list li {
  margin-bottom: 1.5mm;
  line-height: 1.4;
}
.afa-paragraph {
  margin: 0 0 3mm;
  text-indent: 10mm;
  text-align: justify;
  line-height: 1.45;
  white-space: pre-line;
}
.afa-paragraph-plain {
  margin: 0 0 3mm;
  line-height: 1.45;
  white-space: pre-line;
}
.afa-muted {
  margin: 0;
  font-style: italic;
}

/* Signatures (aligned with AFAMemberLists) */
.afa-foot {
  display: flex;
  justify-content: space-between;
  margin-top: auto;
  padding: 14mm 6mm 6mm;
  break-inside: avoid;
  page-break-inside: avoid;
}
.afa-who {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  margin-top: 14mm;
}
.afa-who-name { font-weight: 600; }

@media print {
  html, body { margin: 0; background: #fff !important; }
  .no-print { display: none !important; }
  .afa-root, .afa-root * { visibility: visible !important; }
  .afa-stage { padding: 0; background: none; overflow: visible; }
  .afa-sheet {
    width: 100%;
    min-height: 0;
    height: auto;
    margin: 0;
    padding: 0;
    display: block;
    box-shadow: none;
    break-after: auto;
    page-break-after: auto;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .afa-foot { margin-top: 18mm; padding: 0 6mm 8mm; }
}
`;

function formatOfficialDate(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

function stripRoleParen(value: string): string {
  return value.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
}

export default function PrintMinutesModal({
  meeting,
  onClose,
  users = [],
  logoSrc = '/afa-logo.png',
}: PrintMinutesModalProps) {
  const [paper, setPaper] = useState<PaperKey>('letter');
  const [showSettings, setShowSettings] = useState(false);
  const [copied, setCopied] = useState(false);
  const [logoOk, setLogoOk] = useState(true);

  const defaultPresident = resolveOfficerName(users, 'President' as OfficerRole);
  const defaultSecretary = resolveOfficerName(users, 'Secretary' as OfficerRole);

  // Customization options
  const [documentType, setDocumentType] = useState('Minutes of the General Assembly');
  const [presidingOfficer, setPresidingOfficer] = useState(defaultPresident);
  const [secretaryName, setSecretaryName] = useState(defaultSecretary);
  const [timeCommenced, setTimeCommenced] = useState('09:00 AM');
  const [timeAdjourned, setTimeAdjourned] = useState('11:45 AM');
  const [showLetterhead, setShowLetterhead] = useState(true);
  const [customNotes, setCustomNotes] = useState('');
  const [selectedSections, setSelectedSections] = useState<MinutesSectionId[]>([
    'details',
    'agenda',
    'minutes',
    'adjournment',
    'signatories',
  ]);
  const hasSection = (id: MinutesSectionId) => selectedSections.includes(id);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  // Refresh live signatories whenever a meeting is opened or officers load.
  useEffect(() => {
    if (!meeting) return;
    setPresidingOfficer(defaultPresident);
    setSecretaryName(defaultSecretary);
    setLogoOk(true);
  }, [meeting?.id, defaultPresident, defaultSecretary]);

  // Allow Esc key to close print preview (consistent with AFAMemberLists).
  useEffect(() => {
    if (!meeting) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [meeting, onClose]);

  if (!meeting) return null;

  const cleanPresidingName = stripRoleParen(presidingOfficer) || defaultPresident;
  const cleanSecretaryName = stripRoleParen(secretaryName) || defaultSecretary;
  const formattedDate = formatOfficialDate(meeting.date);

  const agendaList = meeting.agenda
    ? meeting.agenda.split('\n').map(line => line.trim()).filter(Boolean)
    : [];

  const minutesParagraphs = meeting.minutes
    ? meeting.minutes.split(/\n{2,}/).map(p => p.trim()).filter(Boolean)
    : [];

  const buildPlainTextDocument = () => {
    const divider = '='.repeat(60);
    return [
      ...AFA_ORG.address,
      '',
      AFA_ORG.name,
      AFA_ORG.registration,
      divider,
      documentType,
      divider,
      '',
      `Meeting Title       : ${meeting.title}`,
      `Date                : ${formattedDate}`,
      `Venue               : ${meeting.location}`,
      `Time                : ${timeCommenced} - ${timeAdjourned}`,
      `Attendance          : ${meeting.attendanceCount} member(s) present`,
      `Presiding Officer   : ${cleanPresidingName}`,
      `Recording Secretary : ${cleanSecretaryName}`,
      '',
      'I. Meeting Agenda',
      ...(agendaList.length > 0
        ? agendaList.map((item, idx) => `   ${idx + 1}. ${item.replace(/^\d+[.\-\s]*/, '')}`)
        : ['   No structured agenda recorded.']),
      '',
      'II. Minutes of Discussion & Agreements',
      ...(minutesParagraphs.length > 0
        ? minutesParagraphs.map(p => `   ${p}`)
        : ['   No discussion summary recorded.']),
      ...(customNotes.trim()
        ? ['', 'Additional Notes & Remarks', `   ${customNotes.trim()}`]
        : []),
      '',
      'III. Adjournment',
      `   There being no other business to transact, the meeting was formally adjourned at ${timeAdjourned}.`,
      '',
      divider,
      'Certified True and Correct:',
      `   ${cleanSecretaryName}`,
      '   Secretary',
      '',
      'Attested by:',
      `   ${cleanPresidingName}`,
      '   President',
    ].join('\n');
  };

  const handleCopyToClipboard = () => {
    navigator.clipboard.writeText(buildPlainTextDocument()).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const handleDownloadTxt = () => {
    downloadBlobFile(buildPlainTextDocument(), `AFA-Meeting-Minutes-${meeting.date}.txt`, 'text/plain;charset=utf-8');
  };

  const handlePrint = () => {
    printElementAsDocument(rootRef.current, `AFA-Meeting-Minutes-${meeting.date}`);
  };

  const handleExportPdf = () => {
    downloadElementAsPdf(stageRef.current, `AFA-Meeting-Minutes-${meeting.date}`, {
      orientation: 'portrait',
      title: `${documentType} (${meeting.date})`,
    });
  };

  return (
    <div className="fixed inset-0 z-[90] overflow-y-auto bg-slate-950/80 backdrop-blur-sm pt-[env(safe-area-inset-top)] print-modal-shell">
      <div ref={rootRef} className="afa-root min-h-full flex flex-col">
        <style>{buildMinutesCss(AFA_PAPER[paper])}</style>

        {/* OFFICIAL DOCUMENT TOOLBAR (aligned with AFAMemberLists) */}
        <div className="afa-toolbar no-print">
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

          <button
            id="toggle-settings-btn"
            type="button"
            className="afa-btn-secondary"
            data-active={showSettings ? 'true' : 'false'}
            onClick={() => setShowSettings((prev) => !prev)}
          >
            <Settings className="w-3.5 h-3.5" />
            <span>{showSettings ? 'Hide Options' : 'Configure Document'}</span>
          </button>

          <button
            id="copy-text-btn"
            type="button"
            className="afa-btn-secondary"
            onClick={handleCopyToClipboard}
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy Text'}</span>
          </button>

          <button
            id="download-text-btn"
            type="button"
            className="afa-btn-secondary"
            onClick={handleDownloadTxt}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download .txt</span>
          </button>

          <button
            id="export-minutes-pdf-btn"
            type="button"
            className="afa-btn-primary"
            onClick={handleExportPdf}
          >
            Export PDF
          </button>

          <button
            id="trigger-print-btn"
            type="button"
            className="afa-btn-primary"
            onClick={handlePrint}
          >
            Print
          </button>

          <button
            id="close-print-modal"
            type="button"
            className="afa-btn-close"
            onClick={onClose}
            title="Exit print preview (Esc)"
          >
            ✕ Exit
          </button>
        </div>

        {/* OPTIONAL CONFIGURATION PANEL */}
        {showSettings && (
          <div className="no-print bg-white border-b border-slate-300 px-4 py-4 text-left text-slate-900">
            <div className="max-w-4xl mx-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  Document Title
                </label>
                <select
                  value={documentType}
                  onChange={(e) => setDocumentType(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-slate-900 font-semibold focus:outline-none focus:border-[#1B4332]"
                >
                  <option value="Minutes of the General Assembly">Minutes of the General Assembly</option>
                  <option value="Minutes of the Board of Officers Meeting">Minutes of the Board of Officers Meeting</option>
                  <option value="Minutes of the Special Assembly">Minutes of the Special Assembly</option>
                  <option value="Official Association Resolutions & Minutes">Official Association Resolutions &amp; Minutes</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  Presiding Officer (President)
                </label>
                <input
                  type="text"
                  value={presidingOfficer}
                  onChange={(e) => setPresidingOfficer(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-slate-900 font-semibold focus:outline-none focus:border-[#1B4332]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  Recording Secretary
                </label>
                <input
                  type="text"
                  value={secretaryName}
                  onChange={(e) => setSecretaryName(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-slate-900 font-semibold focus:outline-none focus:border-[#1B4332]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  Time Commenced
                </label>
                <input
                  type="text"
                  value={timeCommenced}
                  onChange={(e) => setTimeCommenced(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-slate-900 font-mono focus:outline-none focus:border-[#1B4332]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  Time Adjourned
                </label>
                <input
                  type="text"
                  value={timeAdjourned}
                  onChange={(e) => setTimeAdjourned(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-slate-900 font-mono focus:outline-none focus:border-[#1B4332]"
                />
              </div>

              <div className="flex items-end pb-1">
                <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={showLetterhead}
                    onChange={(e) => setShowLetterhead(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-400 accent-[#1B4332] cursor-pointer"
                  />
                  <span>Include Official AFA Letterhead</span>
                </label>
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  Additional Notes / Secretariat Remarks (optional)
                </label>
                <textarea
                  rows={2}
                  value={customNotes}
                  onChange={(e) => setCustomNotes(e.target.value)}
                  placeholder="Optional remarks, attachments, or follow-up notes to include on the printed sheet..."
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-[#1B4332]"
                />
              </div>
            </div>
          </div>
        )}

        <div className="no-print bg-[#FAF8F5] border-b border-slate-200 px-4 py-2 flex justify-center">
          <div className="w-full max-w-4xl">
            <ExportSectionSelector
              compact
              title="Choose minutes sections to print"
              options={MINUTES_SECTION_OPTIONS}
              selected={selectedSections}
              onChange={setSelectedSections}
            />
          </div>
        </div>

        {/* OFFICIAL SHEET STAGE (exact geometry & letterhead of AFAMemberLists) */}
        <div ref={stageRef} className="afa-stage flex-1">
          <section id="print-area" className="afa-sheet print-area-root">
            {showLetterhead && (
              <header className="afa-head">
                {logoOk && (
                  <img
                    className="afa-logo"
                    src={logoSrc}
                    alt="Alegria Farmers Association logo"
                    onError={() => setLogoOk(false)}
                  />
                )}
                {AFA_ORG.address.map((line) => (
                  <p key={line}>{line}</p>
                ))}
                <p className="afa-gap">{AFA_ORG.name}</p>
                <p>{AFA_ORG.registration}</p>
              </header>
            )}

            <h2 className="afa-title">{documentType}</h2>

            {/* MEETING DETAILS TABLE */}
            {hasSection('details') && (
            <table className="afa-table">
              <colgroup>
                <col style={{ width: '28%' }} />
                <col style={{ width: '72%' }} />
              </colgroup>
              <tbody>
                <tr>
                  <td className="afa-label">Meeting Title</td>
                  <td>
                    <span className="afa-colon">:</span>
                    {meeting.title}
                  </td>
                </tr>
                <tr>
                  <td className="afa-label">Date</td>
                  <td>
                    <span className="afa-colon">:</span>
                    {formattedDate}
                  </td>
                </tr>
                <tr>
                  <td className="afa-label">Venue</td>
                  <td>
                    <span className="afa-colon">:</span>
                    {meeting.location}
                  </td>
                </tr>
                <tr>
                  <td className="afa-label">Time</td>
                  <td>
                    <span className="afa-colon">:</span>
                    {timeCommenced} – {timeAdjourned}
                  </td>
                </tr>
                <tr>
                  <td className="afa-label">Attendance</td>
                  <td>
                    <span className="afa-colon">:</span>
                    {meeting.attendanceCount} member(s) present
                  </td>
                </tr>
                <tr>
                  <td className="afa-label">Presiding Officer</td>
                  <td>
                    <span className="afa-colon">:</span>
                    {cleanPresidingName}
                  </td>
                </tr>
                <tr>
                  <td className="afa-label">Recording Secretary</td>
                  <td>
                    <span className="afa-colon">:</span>
                    {cleanSecretaryName}
                  </td>
                </tr>
              </tbody>
            </table>
            )}

            {/* I. MEETING AGENDA */}
            {hasSection('agenda') && (
            <div className="afa-section">
              <h3 className="afa-section-title">I. Meeting Agenda</h3>
              {agendaList.length > 0 ? (
                <ol className="afa-list">
                  {agendaList.map((item, idx) => (
                    <li key={idx}>{item.replace(/^\d+[.\-\s]*/, '')}</li>
                  ))}
                </ol>
              ) : (
                <p className="afa-muted">No structured agenda recorded.</p>
              )}
            </div>
            )}

            {/* II. MINUTES OF DISCUSSION & AGREEMENTS */}
            {hasSection('minutes') && (
            <div className="afa-section">
              <h3 className="afa-section-title">II. Minutes of Discussion &amp; Agreements</h3>
              {minutesParagraphs.length > 0 ? (
                minutesParagraphs.map((paragraph, idx) => (
                  <p key={idx} className="afa-paragraph">
                    {paragraph}
                  </p>
                ))
              ) : (
                <p className="afa-muted">No discussion summary recorded.</p>
              )}
            </div>
            )}

            {/* OPTIONAL ADDITIONAL NOTES */}
            {customNotes.trim() && (
              <div className="afa-section">
                <h3 className="afa-section-title">Additional Notes &amp; Remarks</h3>
                <p className="afa-paragraph-plain">{customNotes.trim()}</p>
              </div>
            )}

            {/* III. ADJOURNMENT */}
            {hasSection('adjournment') && (
            <div className="afa-section">
              <h3 className="afa-section-title">III. Adjournment</h3>
              <p className="afa-paragraph">
                There being no other business to transact, the meeting was formally adjourned at{' '}
                {timeAdjourned}.
              </p>
            </div>
            )}

            {/* OFFICIAL SIGNATORY FOOTER (aligned with AFAMemberLists) */}
            {hasSection('signatories') && (
            <footer className="afa-foot">
              <div>
                <div>Certified True and Correct:</div>
                <div className="afa-who">
                  <span className="afa-who-name">{cleanSecretaryName}</span>
                  <span>Secretary</span>
                </div>
              </div>
              <div>
                <div>Attested by:</div>
                <div className="afa-who">
                  <span className="afa-who-name">{cleanPresidingName}</span>
                  <span>President</span>
                </div>
              </div>
            </footer>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
