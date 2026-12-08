import React, { useEffect, useRef, useState } from 'react';
import { Member, Resolution, User, OfficerRole } from '../types';
import { resolveOfficerName } from '../utils/officers';
import { printElementAsDocument } from '../utils/htmlEscape';
import { downloadElementAsPdf } from '../utils/pdfExport';
import { AFA_ORG, AFA_PAPER, PaperKey } from './AFAMemberLists';
import {
  FileText, Printer, CheckCircle, Copy, Check, Eye, Edit3, X, ZoomIn, ZoomOut, RotateCcw
} from 'lucide-react';

interface SecretaryTemplatesModalProps {
  isOpen: boolean;
  onClose: () => void;
  members: Member[];
  resolutions: Resolution[];
  onAddResolution?: (resolution: Omit<Resolution, 'id' | 'status'>) => void;
  users?: User[];
  logoSrc?: string;
}

type TemplateType = 'loi' | 'resolution' | 'request';
type ViewMode = 'edit' | 'preview';

const PAPER_PX: Record<PaperKey, { wPx: number; hPx: number }> = {
  a4: { wPx: 794, hPx: 1123 },
  letter: { wPx: 816, hPx: 1056 },
  long: { wPx: 816, hPx: 1248 },
  legal: { wPx: 816, hPx: 1344 },
};

const MIN_PREVIEW_ZOOM = 0.35;
const MAX_PREVIEW_ZOOM = 1.5;
const DEFAULT_MAX_FIT_ZOOM = 0.72;

function clampZoom(value: number): number {
  return Math.max(MIN_PREVIEW_ZOOM, Math.min(MAX_PREVIEW_ZOOM, Math.round(value * 100) / 100));
}

const buildTemplateCss = ({ w, h }: { w: string; h: string }) => `
@page { size: ${w} ${h}; margin: 12mm 15mm 18mm; }

.afa-root {
  --pw: ${w};
  --ph: ${h};
  --row: 6.2mm;
  font-family: Calibri, Carlito, "Segoe UI", Arial, sans-serif;
  color: #000;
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
  margin: 8mm 0 2mm;
  text-align: center;
  font-size: 11pt;
  font-weight: 600;
}
.afa-subtitle {
  margin: 0 0 6mm;
  text-align: center;
  font-size: 10.5pt;
  font-weight: 600;
}
.afa-res-number {
  margin: 4mm 0 2mm;
  text-align: center;
  font-size: 11pt;
  font-weight: 700;
}
.afa-res-title {
  margin: 0 0 6mm;
  text-align: center;
  font-size: 11pt;
  font-weight: 700;
  text-transform: uppercase;
  line-height: 1.35;
}

.afa-date-line {
  margin: 7mm 0 5mm;
  text-align: right;
  font-size: 11pt;
}
.afa-recipient {
  margin: 0 0 5mm;
  line-height: 1.35;
}
.afa-recipient p { margin: 0; }
.afa-recipient-name { font-weight: 700; }

.afa-subject {
  margin: 0 0 5mm;
  font-size: 11pt;
  font-weight: 700;
  text-decoration: underline;
  text-underline-offset: 2px;
}

/* Tables (colon-aligned like OfficersTable in AFAMemberLists) */
.afa-table { width: 100%; flex: none; border-collapse: collapse; table-layout: fixed; margin: 4mm 0 5mm; }
.afa-table td { min-height: var(--row); padding: 1mm 0; vertical-align: top; line-height: 1.35; }
.afa-table td.afa-label { font-weight: 600; white-space: nowrap; }
.afa-colon { display: inline-block; width: 3.5mm; font-weight: 600; }

.afa-body p {
  margin: 0 0 3.5mm;
  text-align: justify;
  line-height: 1.45;
}
.afa-body p.afa-indent {
  text-indent: 10mm;
}
.afa-body p.afa-operative {
  font-weight: 600;
  text-indent: 10mm;
}
.afa-list {
  margin: 2mm 0 4.5mm;
  padding-left: 8mm;
  list-style-type: decimal;
}
.afa-list li {
  margin-bottom: 1.5mm;
  line-height: 1.4;
}
.afa-closing {
  margin: 5mm 0 0;
}

/* Signatures (aligned with AFAMemberLists) */
.afa-foot {
  display: flex;
  justify-content: space-between;
  gap: 8mm;
  margin-top: auto;
  padding: 14mm 4mm 6mm;
  break-inside: avoid;
  page-break-inside: avoid;
}
.afa-who {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  margin-top: 14mm;
  text-align: center;
}
.afa-who-name { font-weight: 600; }

.afa-zoom-frame {
  margin: 0 auto;
}
.afa-zoom-canvas {
  transform-origin: top left;
}

@media print {
  html, body { margin: 0; background: #fff !important; }
  .no-print { display: none !important; }
  .afa-root, .afa-root * { visibility: visible !important; }
  .afa-stage { padding: 0; background: none; overflow: visible; }
  .afa-zoom-frame {
    width: 100% !important;
    min-height: 0 !important;
    height: auto !important;
    margin: 0 !important;
  }
  .afa-zoom-canvas {
    width: 100% !important;
    transform: none !important;
  }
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
  .afa-foot { margin-top: 18mm; padding: 0 4mm 8mm; }
}
`;

export default function SecretaryTemplatesModal({
  isOpen,
  onClose,
  members,
  resolutions,
  onAddResolution,
  users = [],
  logoSrc = '/afa-logo.png',
}: SecretaryTemplatesModalProps) {
  const [selectedTemplate, setSelectedTemplate] = useState<TemplateType>('loi');
  const [viewMode, setViewMode] = useState<ViewMode>('edit');
  const [paper, setPaper] = useState<PaperKey>('letter');
  const [previewZoom, setPreviewZoom] = useState<number>(0.65);
  const [hasManualZoom, setHasManualZoom] = useState(false);
  const [copied, setCopied] = useState(false);
  const [logoOk, setLogoOk] = useState(true);
  const [savedNotice, setSavedNotice] = useState('');

  const activeMembersCount = members.filter(m => !m.isArchived).length;
  const secretaryName = resolveOfficerName(users, 'Secretary' as OfficerRole);
  const presidentName = resolveOfficerName(users, 'President' as OfficerRole);
  const auditorName = resolveOfficerName(users, 'Auditor' as OfficerRole);
  const vicePresidentName = resolveOfficerName(users, 'Vice_President' as OfficerRole);

  // Form states for Letter of Intent (LOI)
  const [loiTargetAgency, setLoiTargetAgency] = useState('Department of Agriculture - Region VII (DA-RFO 7)');
  const [loiOfficerName, setLoiOfficerName] = useState('Hon. Angel C. Enriquez, CESO III');
  const [loiOfficerPosition, setLoiOfficerPosition] = useState('Regional Executive Director');
  const [loiProjectTitle, setLoiProjectTitle] = useState('Establishment of Communal Corn Storage & Solar Dryer Facility');
  const [loiEstimatedCost, setLoiEstimatedCost] = useState('350,000');
  const [loiBeneficiariesCount, setLoiBeneficiariesCount] = useState(String(activeMembersCount || 42));

  // Form states for Board Resolution
  const [resNumber, setResNumber] = useState(`Res. No. ${new Date().getFullYear()}-${String(resolutions.length + 1).padStart(3, '0')}`);
  const [resTitle, setResTitle] = useState('A RESOLUTION REQUESTING FINANCIAL AND LIVELIHOOD ASSISTANCE UNDER THE SUSTAINABLE LIVELIHOOD PROGRAM (SLP)');
  const [resWhereas1, setResWhereas1] = useState('WHEREAS, the Alegria Farmers Association (AFA) is a duly registered rural workers organization composed of smallholder farmers residing in Barangay Alegria, Tuburan, Cebu;');
  const [resWhereas2, setResWhereas2] = useState('WHEREAS, the association actively engages in agriculture, livestock rearing, and communal livelihood projects to uplift the socio-economic condition of its members;');
  const [resWhereas3, setResWhereas3] = useState('WHEREAS, there is an urgent need to augment the revolving working capital for organic feeds, livestock dispersal, and post-harvest facilities;');
  const [resResolved, setResResolved] = useState(`NOW THEREFORE, on motion of ${vicePresidentName}, duly seconded by the assembly, BE IT RESOLVED, as it is hereby resolved, to formally submit this request and authorize the Association President to sign all necessary documents.`);
  const [resMovedBy, setResMovedBy] = useState(vicePresidentName);
  const [resSecondedBy, setResSecondedBy] = useState('Board Member');
  const [resVoteFavor, setResVoteFavor] = useState(String(activeMembersCount || 42));
  const [resVoteAgainst, setResVoteAgainst] = useState('0');
  const [resVoteAbstain, setResVoteAbstain] = useState('0');

  // Form states for Project / Letter Request
  const [reqRecipient, setReqRecipient] = useState('Hon. Aljun Diamante, Municipal Mayor');
  const [reqOffice, setReqOffice] = useState('Office of the Municipal Mayor & Municipal Agriculture Office (MAO)');
  const [reqAddress, setReqAddress] = useState('Municipality of Tuburan, Province of Cebu');
  const [reqSubject, setReqSubject] = useState('Request for Allocation of 100 Bags Organic Fertilizer & High-Yield Hybrid Corn Seeds');
  const [reqItems, setReqItems] = useState('1. 100 Bags of Certified Organic Fertilizer (50kg/bag)\n2. 50 Bags of Hybrid Yellow Corn Seedlings (Pioneer/Dekalb)\n3. 1 Unit Communal Knapsack Sprayer with Solar Charging Battery\n4. Veterinary Dewormer and Multi-Vitamins for Livestock IGP');
  const [reqJustification, setReqJustification] = useState(`Our ${activeMembersCount || 42} registered smallholder farmers across the 5 official sitios in Barangay Alegria (Sitio Tapon, Sitio Pundok 1, Sitio Pundok 2, Sitio Lamak, Sitio Patag 1) are preparing for the upcoming wet cropping season and need certified farm inputs to sustain food productivity.`);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const previewViewportRef = useRef<HTMLDivElement | null>(null);

  const computeFitZoom = () => {
    const viewportWidth = previewViewportRef.current?.clientWidth || 0;
    const sheetPx = PAPER_PX[paper].wPx;
    if (viewportWidth <= 0) return DEFAULT_MAX_FIT_ZOOM;
    const fit = (viewportWidth - 32) / sheetPx;
    return clampZoom(Math.min(DEFAULT_MAX_FIT_ZOOM, fit));
  };

  useEffect(() => {
    if (!isOpen) return;
    setLogoOk(true);
    setSavedNotice('');
    setHasManualZoom(false);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || viewMode !== 'preview' || hasManualZoom) return;
    const syncFit = () => setPreviewZoom(computeFitZoom());
    syncFit();
    const el = previewViewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(syncFit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isOpen, viewMode, paper, hasManualZoom]);

  if (!isOpen) return null;

  const formattedToday = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const todayIso = new Date().toISOString().split('T')[0];
  const parsedCost = Number(loiEstimatedCost.replace(/,/g, '') || 0);
  const formattedCost = Number.isFinite(parsedCost) ? parsedCost.toLocaleString('en-US') : loiEstimatedCost;

  const reqItemLines = reqItems
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);

  const templateFileSlug =
    selectedTemplate === 'loi'
      ? `AFA-Letter-of-Intent-${todayIso}`
      : selectedTemplate === 'resolution'
        ? `AFA-Board-Resolution-${resNumber.replace(/[^a-z0-9-]+/gi, '-')}`
        : `AFA-Project-Request-Letter-${todayIso}`;

  const templateDocTitle =
    selectedTemplate === 'loi'
      ? `AFA Letter of Intent (${todayIso})`
      : selectedTemplate === 'resolution'
        ? `AFA ${resNumber} (${todayIso})`
        : `AFA Project Request Letter (${todayIso})`;

  const buildPlainTextDocument = (): string => {
    const divider = '='.repeat(60);
    const letterhead = [
      ...AFA_ORG.address,
      '',
      AFA_ORG.name,
      AFA_ORG.registration,
      divider,
    ];

    if (selectedTemplate === 'loi') {
      return [
        ...letterhead,
        `Date: ${formattedToday}`,
        '',
        loiOfficerName,
        loiOfficerPosition,
        loiTargetAgency,
        '',
        `SUBJECT: LETTER OF INTENT FOR ${loiProjectTitle.toUpperCase()}`,
        '',
        `Dear ${loiOfficerName.split(' ')[0] || 'Sir/Madam'},`,
        '',
        'Greetings of Peace and Solidarity in Agricultural Development!',
        '',
        'The Alegria Farmers Association (AFA), a duly registered and active community-based rural farmers organization situated in Barangay Alegria, Tuburan, Cebu, respectfully submits this LETTER OF INTENT to formally apply for technical and livelihood program assistance under your esteemed agency for the implementation of:',
        '',
        `Project Title         : ${loiProjectTitle}`,
        `Target Beneficiaries  : ${loiBeneficiariesCount} Registered Smallholder Farmers (5 Official Sitios of Brgy. Alegria: Tapon, Pundok 1, Pundok 2, Lamak, Patag 1)`,
        `Estimated Project Cost: PHP ${formattedCost}.00`,
        '',
        'Our association has maintained an exemplary track record in communal agriculture, having established functional group rotation systems for livestock rearing (Livestock IGP), corn production, and high-value coffee propagation. This program will significantly elevate rural productivity, bolster food self-sufficiency, and provide resilient household incomes for our agrarian families.',
        '',
        'Attached herewith are our Board Resolution, Association Profile, Certificate of Registration, and Roster of Beneficiary Members for your appraisal. We express our earnest commitment to comply with all documentary, counter-parting, and monitoring guidelines.',
        '',
        'Thank you very much for your steadfast support to our local farmers.',
        '',
        'Respectfully submitted,',
        '',
        `Prepared by: ${secretaryName} (Secretary)`,
        `Attested by: ${presidentName} (President)`,
      ].join('\n');
    }

    if (selectedTemplate === 'resolution') {
      return [
        ...letterhead,
        'OFFICE OF THE BOARD OF DIRECTORS',
        `Excerpt from the Minutes of the General Assembly Meeting Held on ${formattedToday} at Barangay Alegria Multi-Purpose Center`,
        '',
        resNumber.toUpperCase(),
        resTitle.toUpperCase(),
        '',
        resWhereas1,
        '',
        resWhereas2,
        '',
        ...(resWhereas3.trim() ? [resWhereas3, ''] : []),
        resResolved,
        '',
        `Moved By   : ${resMovedBy}`,
        `Seconded By: ${resSecondedBy}`,
        `Votes Cast : In Favor: ${resVoteFavor} | Against: ${resVoteAgainst} | Abstain: ${resVoteAbstain}`,
        'Status     : Approved and Adopted',
        '',
        `Certified True and Correct: ${secretaryName} (Secretary)`,
        `Audited & Verified by     : ${auditorName} (Auditor)`,
        `Attested & Approved by    : ${presidentName} (President)`,
      ].join('\n');
    }

    return [
      ...letterhead,
      `Date: ${formattedToday}`,
      '',
      reqRecipient,
      reqOffice,
      reqAddress,
      '',
      `SUBJECT: ${reqSubject.toUpperCase()}`,
      '',
      `Dear ${reqRecipient.split(',')[0] || 'Honorable Mayor'},`,
      '',
      'Warm agricultural greetings from the Alegria Farmers Association (AFA)!',
      '',
      reqJustification,
      '',
      'In this regard, we most respectfully request your benevolent assistance for the provision of the following essential agricultural inputs and equipment:',
      '',
      ...reqItemLines.map((item, idx) => `${idx + 1}. ${item.replace(/^\d+[.\-\s]*/, '')}`),
      '',
      'These inputs will be placed under the stewardship of the AFA Executive Committee and distributed systematically according to the verified RSBSA farmer roster. We are deeply grateful for the unwavering support your administration extends to the farming sector of Tuburan.',
      '',
      'Thank you very much and more power to your leadership.',
      '',
      'Very truly yours,',
      '',
      `Prepared by: ${secretaryName} (Secretary)`,
      `Attested by: ${presidentName} (President)`,
    ].join('\n');
  };

  const handleCopyText = () => {
    navigator.clipboard.writeText(buildPlainTextDocument()).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    });
  };

  const handleSaveResolutionToSystem = () => {
    if (!onAddResolution) return;
    onAddResolution({
      resolutionNumber: resNumber,
      title: resTitle,
      description: [resWhereas1, resWhereas2, resWhereas3, resResolved].filter(Boolean).join('\n\n'),
      dateAgreed: todayIso,
      movedBy: resMovedBy,
      secondedBy: resSecondedBy,
      voteInFavor: parseInt(resVoteFavor, 10) || 0,
      voteAgainst: parseInt(resVoteAgainst, 10) || 0,
      voteAbstain: parseInt(resVoteAbstain, 10) || 0,
    });
    setSavedNotice(`Resolution ${resNumber} has been recorded into the official AFA Legislative Archive.`);
  };

  const handlePrint = () => {
    printElementAsDocument(rootRef.current, templateFileSlug);
  };

  const handleExportPdf = () => {
    downloadElementAsPdf(stageRef.current, templateFileSlug, {
      orientation: 'portrait',
      title: templateDocTitle,
    });
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-1.5 sm:p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
      <div className="bg-white rounded-2xl sm:rounded-3xl max-w-6xl w-full h-[96dvh] sm:h-[94dvh] flex flex-col shadow-2xl border-2 border-[#1B4332] overflow-hidden text-slate-800">

        {/* MODAL HEADER */}
        <div className="px-3.5 py-2.5 sm:px-6 sm:py-4 bg-[#1B4332] text-white flex justify-between items-center gap-3 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="p-1.5 sm:p-2 bg-white/10 rounded-xl sm:rounded-2xl shrink-0">
              <FileText className="w-4 h-4 sm:w-5 sm:h-5 text-[#95D5B2]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-lg font-black font-display tracking-wide truncate">
                Secretary Document &amp; Letter Templates
              </h3>
              <p className="hidden sm:block text-xs text-[#D8F3DC] truncate">
                Official Letter of Intent, Board Resolution &amp; Project Request — aligned with AFA DOLE Roster Letterhead
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close templates"
            className="p-1.5 sm:p-2 rounded-full transition-colors cursor-pointer text-[#D8F3DC] hover:text-white bg-white/5 border border-[#52B788]/60 hover:bg-white/15 shrink-0"
          >
            <X className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>

        {/* TEMPLATE NAVIGATION TABS + MODE & PAPER CONTROLS */}
        <div className="px-3 py-2 sm:px-4 sm:py-2.5 bg-[#F0EBE1] border-b border-[#D5CFC1] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 shrink-0">
          <div className="flex flex-nowrap overflow-x-auto gap-1.5 pb-0.5 lg:pb-0">
            {[
              { id: 'loi', label: 'Letter of Intent (LOI)', desc: 'For DA / DOLE Assistance' },
              { id: 'resolution', label: 'Board Resolution', desc: 'Res. No. Generator' },
              { id: 'request', label: 'Project / Letter Request', desc: 'Inputs & Seeds Request' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSelectedTemplate(t.id as TemplateType);
                  setSavedNotice('');
                }}
                className={`px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex flex-col items-start shrink-0 whitespace-nowrap ${
                  selectedTemplate === t.id
                    ? 'bg-[#1B4332] text-white shadow-sm'
                    : 'bg-white text-slate-700 hover:bg-white/80 border border-[#D5CFC1]'
                }`}
              >
                <span>{t.label}</span>
                <span className={`hidden sm:block text-[10px] font-semibold ${selectedTemplate === t.id ? 'text-[#D8F3DC]' : 'text-slate-600'}`}>
                  {t.desc}
                </span>
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
            {/* Edit vs Live Document Preview Switch */}
            <div className="inline-flex rounded-xl border border-[#D5CFC1] bg-white p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  viewMode === 'edit'
                    ? 'bg-[#1B4332] text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit Fields</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  viewMode === 'preview'
                    ? 'bg-[#1B4332] text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Preview Document</span>
              </button>
            </div>

            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 bg-white border border-[#D5CFC1] rounded-xl px-2 py-1 sm:px-2.5 sm:py-1.5 min-w-0">
              <span className="hidden sm:inline">Paper</span>
              <select
                aria-label="Paper size"
                value={paper}
                onChange={(e) => setPaper(e.target.value as PaperKey)}
                className="bg-transparent font-semibold text-slate-900 focus:outline-none cursor-pointer max-w-[130px] sm:max-w-none truncate"
              >
                {(Object.keys(AFA_PAPER) as PaperKey[]).map((k) => (
                  <option key={k} value={k}>
                    {AFA_PAPER[k].label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* EDIT FIELDS VIEW */}
        {viewMode === 'edit' && (
          <div className="p-3.5 sm:p-6 overflow-y-auto space-y-4 sm:space-y-5 flex-1 min-h-0 text-xs">
            {/* TAB 1: LETTER OF INTENT */}
            {selectedTemplate === 'loi' && (
              <div className="space-y-4">
                <div className="p-4 bg-emerald-50 rounded-2xl border border-emerald-200 text-emerald-900 leading-relaxed">
                  <span className="font-bold block text-sm mb-1">Letter of Intent (LOI) Generator</span>
                  Used by the Secretary to apply for assistance or livelihood programs from government agencies such as the <strong>Department of Agriculture (DA)</strong>, <strong>DOLE</strong>, or <strong>DSWD-SLP</strong>. Click <strong>Preview Document</strong> anytime to inspect the formatted official sheet.
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Target Agency / Department:</label>
                    <input
                      type="text"
                      value={loiTargetAgency}
                      onChange={(e) => setLoiTargetAgency(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Addressed Official:</label>
                    <input
                      type="text"
                      value={loiOfficerName}
                      onChange={(e) => setLoiOfficerName(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Official Designation / Position:</label>
                    <input
                      type="text"
                      value={loiOfficerPosition}
                      onChange={(e) => setLoiOfficerPosition(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Project Proposal Title:</label>
                    <input
                      type="text"
                      value={loiProjectTitle}
                      onChange={(e) => setLoiProjectTitle(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Estimated Cost (PHP):</label>
                    <input
                      type="text"
                      value={loiEstimatedCost}
                      onChange={(e) => setLoiEstimatedCost(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Beneficiaries (Farmers Count):</label>
                    <input
                      type="text"
                      value={loiBeneficiariesCount}
                      onChange={(e) => setLoiBeneficiariesCount(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: BOARD RESOLUTION */}
            {selectedTemplate === 'resolution' && (
              <div className="space-y-4">
                <div className="p-4 bg-amber-50 rounded-2xl border border-amber-200 text-amber-900 leading-relaxed">
                  <span className="font-bold block text-sm mb-1">Board Resolution Template &amp; Numbering</span>
                  Formats a formal <strong>Resolution</strong> with operative clauses (WHEREAS &amp; RESOLVED), sponsors, and voting record under the official AFA DOLE letterhead.
                </div>

                {savedNotice && (
                  <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-xl text-emerald-900 font-bold flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>{savedNotice}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Resolution Number:</label>
                    <input
                      type="text"
                      value={resNumber}
                      onChange={(e) => setResNumber(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold text-slate-800 bg-slate-50 focus:bg-white font-mono focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div className="space-y-1 md:col-span-2">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Title of Resolution:</label>
                    <input
                      type="text"
                      value={resTitle}
                      onChange={(e) => setResTitle(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Clause 1 (WHEREAS):</label>
                    <textarea
                      rows={2}
                      value={resWhereas1}
                      onChange={(e) => setResWhereas1(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Clause 2 (WHEREAS):</label>
                    <textarea
                      rows={2}
                      value={resWhereas2}
                      onChange={(e) => setResWhereas2(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Clause 3 (WHEREAS — optional):</label>
                    <textarea
                      rows={2}
                      value={resWhereas3}
                      onChange={(e) => setResWhereas3(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Operative Resolution (NOW THEREFORE, BE IT RESOLVED):</label>
                    <textarea
                      rows={3}
                      value={resResolved}
                      onChange={(e) => setResResolved(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
                  <div className="space-y-1 col-span-2 sm:col-span-1">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Moved By:</label>
                    <input
                      type="text"
                      value={resMovedBy}
                      onChange={(e) => setResMovedBy(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xl font-bold text-slate-800"
                    />
                  </div>
                  <div className="space-y-1 col-span-2 sm:col-span-1">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Seconded By:</label>
                    <input
                      type="text"
                      value={resSecondedBy}
                      onChange={(e) => setResSecondedBy(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xl font-bold text-slate-800"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">In Favor:</label>
                    <input
                      type="number"
                      value={resVoteFavor}
                      onChange={(e) => setResVoteFavor(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xl font-bold text-emerald-700"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Against:</label>
                    <input
                      type="number"
                      value={resVoteAgainst}
                      onChange={(e) => setResVoteAgainst(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xl font-bold text-rose-700"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Abstain:</label>
                    <input
                      type="number"
                      value={resVoteAbstain}
                      onChange={(e) => setResVoteAbstain(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-xl font-bold text-slate-600"
                    />
                  </div>
                </div>

                {onAddResolution && (
                  <button
                    type="button"
                    onClick={handleSaveResolutionToSystem}
                    className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-black text-xs cursor-pointer inline-flex items-center gap-1.5 shadow-sm"
                  >
                    <CheckCircle className="w-4 h-4" />
                    <span>Save to System Database (Legislative Archive)</span>
                  </button>
                )}
              </div>
            )}

            {/* TAB 3: PROJECT / LETTER REQUEST */}
            {selectedTemplate === 'request' && (
              <div className="space-y-4">
                <div className="p-4 bg-blue-50 rounded-2xl border border-blue-200 text-blue-900 leading-relaxed">
                  <span className="font-bold block text-sm mb-1">Project / Farm Inputs Letter Request Template</span>
                  Used to request fertilizer, corn seeds, swine vaccines, or farm tools from the <strong>Municipal Agriculture Office (MAO)</strong> or <strong>Mayor&apos;s Office</strong>.
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Addressed To (Municipal Mayor / Official):</label>
                    <input
                      type="text"
                      value={reqRecipient}
                      onChange={(e) => setReqRecipient(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Office / Department:</label>
                    <input
                      type="text"
                      value={reqOffice}
                      onChange={(e) => setReqOffice(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div className="space-y-1 md:col-span-2">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Office Address:</label>
                    <input
                      type="text"
                      value={reqAddress}
                      onChange={(e) => setReqAddress(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div className="space-y-1 md:col-span-2">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Subject / Request Purpose:</label>
                    <input
                      type="text"
                      value={reqSubject}
                      onChange={(e) => setReqSubject(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div className="space-y-1 md:col-span-2">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Items Requested (one item per line):</label>
                    <textarea
                      rows={4}
                      value={reqItems}
                      onChange={(e) => setReqItems(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div className="space-y-1 md:col-span-2">
                    <label className="font-bold text-slate-700 uppercase text-[10px]">Justification:</label>
                    <textarea
                      rows={3}
                      value={reqJustification}
                      onChange={(e) => setReqJustification(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl font-medium text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* LIVE OFFICIAL DOCUMENT PREVIEW (always mounted for immediate Print / Export PDF from either mode) */}
        <div
          ref={previewViewportRef}
          className={viewMode === 'preview' ? 'flex-1 min-h-0 flex flex-col bg-[#d4d4d8]' : 'hidden'}
        >
          {/* ZOOM CONTROL BAR */}
          <div className="no-print px-3 py-1.5 bg-[#E6E2DA] border-b border-[#C9C3B6] flex items-center justify-between gap-2 shrink-0 text-xs">
            <span className="text-[11px] font-bold text-slate-700 truncate">
              Document Preview ({AFA_PAPER[paper].label})
            </span>
            <div className="inline-flex items-center gap-1 shrink-0">
              <button
                type="button"
                aria-label="Zoom out preview"
                onClick={() => {
                  setHasManualZoom(true);
                  setPreviewZoom((z) => clampZoom(z - 0.1));
                }}
                disabled={previewZoom <= MIN_PREVIEW_ZOOM}
                className="p-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                title="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="min-w-[44px] text-center font-mono font-bold text-slate-800 text-[11px]">
                {Math.round(previewZoom * 100)}%
              </span>
              <button
                type="button"
                aria-label="Zoom in preview"
                onClick={() => {
                  setHasManualZoom(true);
                  setPreviewZoom((z) => clampZoom(z + 0.1));
                }}
                disabled={previewZoom >= MAX_PREVIEW_ZOOM}
                className="p-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                title="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setHasManualZoom(false);
                  setPreviewZoom(computeFitZoom());
                }}
                className="px-2 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                title="Fit preview to screen"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Fit</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setHasManualZoom(true);
                  setPreviewZoom(1);
                }}
                className="px-2 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                title="Actual size (100%)"
              >
                100%
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-auto">
            <div ref={rootRef} className="afa-root">
              <style>{buildTemplateCss(AFA_PAPER[paper])}</style>

              <div ref={stageRef} className="afa-stage">
                <div
                  className="afa-zoom-frame"
                  style={{
                    width: `${Math.round(PAPER_PX[paper].wPx * previewZoom)}px`,
                    minHeight: `${Math.round(PAPER_PX[paper].hPx * previewZoom)}px`,
                  }}
                >
                  <div
                    className="afa-zoom-canvas"
                    style={{
                      width: `${PAPER_PX[paper].wPx}px`,
                      transform: `scale(${previewZoom})`,
                    }}
                  >
                    <section className="afa-sheet print-area-root">
                {/* OFFICIAL AFA LETTERHEAD (identical to AFAMemberLists & PrintMinutesModal) */}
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

                {/* DOCUMENT 1: LETTER OF INTENT */}
                {selectedTemplate === 'loi' && (
                  <>
                    <div className="afa-date-line">{formattedToday}</div>

                    <div className="afa-recipient">
                      <p className="afa-recipient-name">{loiOfficerName}</p>
                      <p>{loiOfficerPosition}</p>
                      <p>{loiTargetAgency}</p>
                    </div>

                    <div className="afa-subject">
                      SUBJECT: LETTER OF INTENT FOR {loiProjectTitle.toUpperCase()}
                    </div>

                    <div className="afa-body">
                      <p>Dear {loiOfficerName.split(' ')[0] || 'Sir/Madam'},</p>
                      <p>Greetings of Peace and Solidarity in Agricultural Development!</p>
                      <p className="afa-indent">
                        The <strong>Alegria Farmers Association (AFA)</strong>, a duly registered and active community-based rural farmers organization situated in Barangay Alegria, Tuburan, Cebu, respectfully submits this <strong>LETTER OF INTENT</strong> to formally apply for technical and livelihood program assistance under your esteemed agency for the implementation of the following project:
                      </p>

                      <table className="afa-table">
                        <colgroup>
                          <col style={{ width: '30%' }} />
                          <col style={{ width: '70%' }} />
                        </colgroup>
                        <tbody>
                          <tr>
                            <td className="afa-label">Project Title</td>
                            <td>
                              <span className="afa-colon">:</span>
                              {loiProjectTitle}
                            </td>
                          </tr>
                          <tr>
                            <td className="afa-label">Target Beneficiaries</td>
                            <td>
                              <span className="afa-colon">:</span>
                              {loiBeneficiariesCount} Registered Smallholder Farmers (5 Official Sitios of Brgy. Alegria: Tapon, Pundok 1, Pundok 2, Lamak, Patag 1)
                            </td>
                          </tr>
                          <tr>
                            <td className="afa-label">Estimated Project Cost</td>
                            <td>
                              <span className="afa-colon">:</span>
                              PHP {formattedCost}.00
                            </td>
                          </tr>
                        </tbody>
                      </table>

                      <p className="afa-indent">
                        Our association has maintained an exemplary track record in communal agriculture, having established functional group rotation systems for livestock rearing (Livestock IGP), corn production, and high-value coffee propagation. This program will significantly elevate rural productivity, bolster food self-sufficiency, and provide resilient household incomes for our agrarian families.
                      </p>
                      <p className="afa-indent">
                        Attached herewith are our Board Resolution, Association Profile, Certificate of Registration, and Roster of Beneficiary Members for your appraisal. We express our earnest commitment to comply with all documentary, counter-parting, and monitoring guidelines.
                      </p>
                      <p className="afa-indent">
                        Thank you very much for your steadfast support to our local farmers.
                      </p>
                      <p className="afa-closing">Respectfully submitted,</p>
                    </div>

                    <footer className="afa-foot">
                      <div>
                        <div>Prepared by:</div>
                        <div className="afa-who">
                          <span className="afa-who-name">{secretaryName}</span>
                          <span>Secretary</span>
                        </div>
                      </div>
                      <div>
                        <div>Attested by:</div>
                        <div className="afa-who">
                          <span className="afa-who-name">{presidentName}</span>
                          <span>President</span>
                        </div>
                      </div>
                    </footer>
                  </>
                )}

                {/* DOCUMENT 2: BOARD RESOLUTION */}
                {selectedTemplate === 'resolution' && (
                  <>
                    <h2 className="afa-title">OFFICE OF THE BOARD OF DIRECTORS</h2>
                    <p className="afa-subtitle">
                      Excerpt from the Minutes of the General Assembly Meeting Held on {formattedToday} at Barangay Alegria Multi-Purpose Center
                    </p>

                    <h3 className="afa-res-number">{resNumber.toUpperCase()}</h3>
                    <h3 className="afa-res-title">{resTitle}</h3>

                    <div className="afa-body">
                      {resWhereas1.trim() && <p className="afa-indent">{resWhereas1}</p>}
                      {resWhereas2.trim() && <p className="afa-indent">{resWhereas2}</p>}
                      {resWhereas3.trim() && <p className="afa-indent">{resWhereas3}</p>}
                      <p className="afa-operative">{resResolved}</p>
                    </div>

                    <table className="afa-table">
                      <colgroup>
                        <col style={{ width: '24%' }} />
                        <col style={{ width: '76%' }} />
                      </colgroup>
                      <tbody>
                        <tr>
                          <td className="afa-label">Moved By</td>
                          <td>
                            <span className="afa-colon">:</span>
                            {resMovedBy}
                          </td>
                        </tr>
                        <tr>
                          <td className="afa-label">Seconded By</td>
                          <td>
                            <span className="afa-colon">:</span>
                            {resSecondedBy}
                          </td>
                        </tr>
                        <tr>
                          <td className="afa-label">Votes Cast</td>
                          <td>
                            <span className="afa-colon">:</span>
                            In Favor: {resVoteFavor} &nbsp;|&nbsp; Against: {resVoteAgainst} &nbsp;|&nbsp; Abstain: {resVoteAbstain}
                          </td>
                        </tr>
                        <tr>
                          <td className="afa-label">Status</td>
                          <td>
                            <span className="afa-colon">:</span>
                            Approved and Adopted
                          </td>
                        </tr>
                      </tbody>
                    </table>

                    <footer className="afa-foot">
                      <div>
                        <div>Certified True and Correct:</div>
                        <div className="afa-who">
                          <span className="afa-who-name">{secretaryName}</span>
                          <span>Secretary</span>
                        </div>
                      </div>
                      <div>
                        <div>Audited &amp; Verified by:</div>
                        <div className="afa-who">
                          <span className="afa-who-name">{auditorName}</span>
                          <span>Auditor</span>
                        </div>
                      </div>
                      <div>
                        <div>Attested &amp; Approved by:</div>
                        <div className="afa-who">
                          <span className="afa-who-name">{presidentName}</span>
                          <span>President</span>
                        </div>
                      </div>
                    </footer>
                  </>
                )}

                {/* DOCUMENT 3: PROJECT / LETTER REQUEST */}
                {selectedTemplate === 'request' && (
                  <>
                    <div className="afa-date-line">{formattedToday}</div>

                    <div className="afa-recipient">
                      <p className="afa-recipient-name">{reqRecipient}</p>
                      <p>{reqOffice}</p>
                      <p>{reqAddress}</p>
                    </div>

                    <div className="afa-subject">
                      SUBJECT: {reqSubject.toUpperCase()}
                    </div>

                    <div className="afa-body">
                      <p>Dear {reqRecipient.split(',')[0] || 'Honorable Mayor'},</p>
                      <p>Warm agricultural greetings from the Alegria Farmers Association (AFA)!</p>
                      <p className="afa-indent">{reqJustification}</p>
                      <p className="afa-indent">
                        In this regard, we most respectfully request your benevolent assistance for the provision of the following essential agricultural inputs and equipment:
                      </p>

                      {reqItemLines.length > 0 && (
                        <ol className="afa-list">
                          {reqItemLines.map((item, idx) => (
                            <li key={idx}>{item.replace(/^\d+[.\-\s]*/, '')}</li>
                          ))}
                        </ol>
                      )}

                      <p className="afa-indent">
                        These inputs will be placed under the stewardship of the AFA Executive Committee and distributed systematically according to the verified RSBSA farmer roster. We are deeply grateful for the unwavering support your administration extends to the farming sector of Tuburan.
                      </p>
                      <p className="afa-indent">
                        Thank you very much and more power to your leadership.
                      </p>
                      <p className="afa-closing">Very truly yours,</p>
                    </div>

                    <footer className="afa-foot">
                      <div>
                        <div>Prepared by:</div>
                        <div className="afa-who">
                          <span className="afa-who-name">{secretaryName}</span>
                          <span>Secretary</span>
                        </div>
                      </div>
                      <div>
                        <div>Attested by:</div>
                        <div className="afa-who">
                          <span className="afa-who-name">{presidentName}</span>
                          <span>President</span>
                        </div>
                      </div>
                    </footer>
                  </>
                )}
                    </section>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* MODAL FOOTER */}
        <div className="px-3 py-2.5 sm:px-5 sm:py-3 bg-[#FAF8F5] border-t border-[#D5CFC1] flex items-center justify-between gap-2 shrink-0">
          <span className="hidden md:inline text-xs text-slate-600 font-bold">
            Official Secretary Templates • {AFA_ORG.registration}
          </span>

          <div className="flex items-center justify-end gap-1.5 sm:gap-2 w-full md:w-auto overflow-x-auto">
            <button
              type="button"
              onClick={handleCopyText}
              className="px-2.5 py-1.5 sm:px-3.5 sm:py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-xl transition-colors cursor-pointer inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy Text'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportPdf}
              className="px-3 py-1.5 sm:px-4 sm:py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-black text-xs inline-flex items-center gap-1.5 shadow-sm cursor-pointer transition-all shrink-0 whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Export PDF</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="px-3 py-1.5 sm:px-4 sm:py-2 bg-[#1B4332] hover:bg-[#143326] text-white rounded-xl font-black text-xs inline-flex items-center gap-1.5 shadow-sm cursor-pointer transition-all shrink-0 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1.5 sm:px-3.5 sm:py-2 text-xs font-bold text-slate-700 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              Close
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
