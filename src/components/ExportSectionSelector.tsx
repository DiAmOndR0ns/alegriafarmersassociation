import React from 'react';
import { CheckSquare, Square, Layers } from 'lucide-react';
import { AFA_LOGO_SRC, AFA_OFFICIAL_ORG } from '../utils/exportHeader';

export interface ExportSectionOption<T extends string = string> {
  id: T;
  label: string;
  description?: string;
}

interface ExportSectionSelectorProps<T extends string> {
  title?: string;
  options: readonly ExportSectionOption<T>[];
  selected: readonly T[];
  onChange: (next: T[]) => void;
  compact?: boolean;
  className?: string;
}

/**
 * Reusable interactive picker allowing officers to choose exactly which
 * sections/parts of an exportable report or roster to include when printing
 * or exporting to PDF. Enforces at least one selected section.
 */
export function ExportSectionSelector<T extends string>({
  title = 'Choose sections to print / export',
  options,
  selected,
  onChange,
  compact = false,
  className = '',
}: ExportSectionSelectorProps<T>) {
  const allSelected = options.length > 0 && selected.length === options.length;

  const toggle = (id: T) => {
    if (selected.includes(id)) {
      if (selected.length <= 1) return; // Always keep at least one section selected
      onChange(selected.filter((item) => item !== id));
    } else {
      const nextSet = new Set([...selected, id]);
      onChange(options.map((o) => o.id).filter((optId) => nextSet.has(optId)));
    }
  };

  const selectAll = () => {
    onChange(options.map((o) => o.id));
  };

  return (
    <div
      className={`no-print rounded-2xl border border-[#D5CFC1] bg-[#F7F4EF] ${
        compact ? 'px-3 py-2' : 'p-3.5'
      } ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-[#1B4332]">
          <Layers className="w-3.5 h-3.5 text-[#2D6A4F]" />
          <span>{title}</span>
          <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-white border border-[#D5CFC1] text-[#1B4332]">
            {selected.length}/{options.length}
          </span>
        </span>
        {!allSelected && (
          <button
            type="button"
            onClick={selectAll}
            className="text-[11px] font-bold text-[#1B4332] hover:underline cursor-pointer"
          >
            Select All
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {options.map((opt) => {
          const isChecked = selected.includes(opt.id);
          const isOnlySelected = isChecked && selected.length === 1;
          return (
            <button
              key={opt.id}
              type="button"
              role="checkbox"
              aria-checked={isChecked}
              disabled={isOnlySelected}
              onClick={() => toggle(opt.id)}
              title={
                isOnlySelected
                  ? 'At least one section must be selected'
                  : opt.description || opt.label
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer disabled:cursor-not-allowed ${
                isChecked
                  ? 'bg-[#1B4332] text-white border-[#1B4332] shadow-xs'
                  : 'bg-white text-[#1B4332] border-[#D5CFC1] hover:bg-[#EAF4EC]'
              }`}
            >
              {isChecked ? (
                <CheckSquare className="w-3.5 h-3.5 shrink-0 text-[#95D5B2]" />
              ) : (
                <Square className="w-3.5 h-3.5 shrink-0 text-[#6A7F72]" />
              )}
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Reusable React letterhead displaying the official AFA logo and DOLE
 * registration header for React-rendered print documents.
 */
export function AfaOfficialLetterhead({
  title,
  subtitle,
  logoSrc = AFA_LOGO_SRC,
}: {
  title?: string;
  subtitle?: string;
  logoSrc?: string;
}) {
  return (
    <header
      className="org-header"
      style={{
        position: 'relative',
        minHeight: 74,
        textAlign: 'center',
        lineHeight: 1.35,
        borderBottom: '2px solid #1B4332',
        paddingBottom: 10,
        marginBottom: 14,
      }}
    >
      <img
        src={logoSrc}
        alt="Alegria Farmers Association logo"
        style={{
          position: 'absolute',
          left: 4,
          top: 0,
          width: 66,
          height: 66,
          objectFit: 'contain',
        }}
      />
      <div style={{ fontSize: 11, fontWeight: 700, color: '#374151' }}>
        {AFA_OFFICIAL_ORG.republic}
        <br />
        {AFA_OFFICIAL_ORG.province}
        <br />
        {AFA_OFFICIAL_ORG.municipality}
        <br />
        {AFA_OFFICIAL_ORG.barangay}
      </div>
      <div
        className="org-name"
        style={{
          marginTop: 8,
          fontSize: 14,
          fontWeight: 800,
          color: '#1B4332',
          textTransform: 'uppercase',
        }}
      >
        {AFA_OFFICIAL_ORG.name}
      </div>
      <div
        className="registration"
        style={{ marginTop: 2, fontSize: 11, fontWeight: 700, color: '#2D6A4F' }}
      >
        {AFA_OFFICIAL_ORG.doleReg}
      </div>
      {title && (
        <div
          className="report-title"
          style={{
            marginTop: 10,
            fontSize: 13.5,
            fontWeight: 800,
            color: '#171717',
            letterSpacing: '0.02em',
          }}
        >
          {title}
        </div>
      )}
      {subtitle && (
        <div style={{ marginTop: 2, fontSize: 11, color: '#4B5563', fontWeight: 500 }}>
          {subtitle}
        </div>
      )}
    </header>
  );
}
