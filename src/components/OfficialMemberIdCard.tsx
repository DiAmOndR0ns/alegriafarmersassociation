import React from 'react';
import { Member, User } from '../types';
import { escapeHtml, safePrintImageUrl } from '../utils/htmlEscape';
import {
  ANNUAL_MEMBERSHIP_FEE,
  ANNUAL_SINKING_FUND,
  DEFAULT_MEMBERSHIP_DUES,
  hasAssignedMemberId,
  PENDING_MEMBER_ID_LABEL,
} from '../utils/membership';
import { resolveOfficerName } from '../utils/officers';
import { MapPin, ShieldCheck, User as UserIcon } from 'lucide-react';

export interface OfficialIdMemberData {
  id: string;
  name: string;
  memberIdNumber?: string;
  roleLabel?: string;
  farmLocation?: string;
  contactNumber?: string;
  primaryCrops?: string[];
  isRsbsaRegistered?: boolean;
  rsbsaNumber?: string;
  affiliations?: Member['affiliations'];
  avatarUrl?: string;
  joinedDate?: string;
  status?: string;
}

export interface OfficialMemberIdCardPairProps {
  member: OfficialIdMemberData;
  users?: User[];
  membershipYear?: number;
  duesAmount?: number;
  /** Compact mode for narrower dashboard previews; print mode uses fixed mm height. */
  variant?: 'preview' | 'print';
}

export function resolveOfficialMemberCode(memberIdNumber?: string): string {
  return hasAssignedMemberId(memberIdNumber) ? memberIdNumber!.trim() : PENDING_MEMBER_ID_LABEL;
}

export function resolveMemberRoleBadge(member: OfficialIdMemberData, users: User[] = []): string {
  if (member.roleLabel) return member.roleLabel;
  const matchedUser = users.find(
    (u) =>
      u.id === member.id ||
      u.memberId === member.id ||
      (member.memberIdNumber && u.memberIdNumber === member.memberIdNumber) ||
      u.name.trim().toLowerCase() === member.name.trim().toLowerCase()
  );
  if (matchedUser && matchedUser.role && matchedUser.role !== 'Member') {
    return `MEMBER / ${matchedUser.role.replace(/_/g, ' ').toUpperCase()}`;
  }
  return 'REGULAR MEMBER';
}

export function OfficialMemberIdCardPair({
  member,
  users = [],
  membershipYear = new Date().getFullYear(),
  duesAmount = DEFAULT_MEMBERSHIP_DUES,
  variant = 'preview',
}: OfficialMemberIdCardPairProps) {
  const memberCode = resolveOfficialMemberCode(member.memberIdNumber);
  const roleBadge = resolveMemberRoleBadge(member, users);
  const presidentName = resolveOfficerName(users, 'President');
  const treasurerName = resolveOfficerName(users, 'Treasurer');
  const cropsText =
    Array.isArray(member.primaryCrops) && member.primaryCrops.length > 0
      ? member.primaryCrops.join(', ')
      : 'None specified';
  const isPrint = variant === 'print';

  return (
    <div
      className={
        isPrint
          ? 'grid grid-cols-2 gap-[8mm] max-w-[184mm] mx-auto'
          : 'grid grid-cols-[repeat(auto-fit,minmax(270px,1fr))] gap-4'
      }
      style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
    >
      {/* FRONT OF OFFICIAL ID CARD (Cream body + Dark-Green Header) */}
      <div
        className={`border-2 border-[#1B4332] bg-[#FAF8F5] rounded-xl overflow-hidden flex flex-col justify-between font-sans text-[#1B4332] ${
          isPrint ? 'min-h-[60mm] shadow-none' : 'shadow-md'
        }`}
        style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
      >
        {/* Header Bar */}
        <div className="bg-[#1B4332] text-white px-3 py-2 border-b-2 border-[#D8F3DC] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <img
              src="/afa-logo.png"
              alt="Alegria Farmers Association logo"
              className="w-7 h-7 object-cover rounded-md border border-white/30 bg-white shrink-0"
            />
            <div className="text-left min-w-0">
              <h4 className="text-[10px] font-black uppercase tracking-wide leading-tight truncate text-white">
                Alegria Farmers Association
              </h4>
              <p className="text-[7px] text-[#D8F3DC] leading-tight truncate">
                Tuburan, Cebu • DOLE Registered Rural Workers Association
              </p>
            </div>
          </div>
          <span className="text-[6.5px] font-black uppercase tracking-wider bg-white/15 border border-white/25 text-[#D8F3DC] px-1.5 py-0.5 rounded shrink-0">
            {roleBadge}
          </span>
        </div>

        {/* Body */}
        <div className="p-3 flex gap-3 items-start flex-1">
          {/* 2x2 Photo Box */}
          <div className="w-18 h-22 shrink-0 rounded-lg border-[1.5px] border-[#1B4332] bg-[#E8F5E9] overflow-hidden flex flex-col items-center justify-center text-center">
            {member.avatarUrl ? (
              <img
                src={member.avatarUrl}
                alt={member.name}
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="flex flex-col items-center justify-center text-[#1B4332] px-1">
                <UserIcon className="w-6 h-6 opacity-70" />
                <span className="text-[6.5px] font-black uppercase mt-0.5 leading-tight">2x2 Photo</span>
              </div>
            )}
          </div>

          {/* Info Column */}
          <div className="flex-1 min-w-0 text-left space-y-1">
            <div className="text-[11px] font-black uppercase text-[#1B4332] leading-tight truncate">
              {member.name}
            </div>

            <div className="text-[8.5px] leading-tight flex flex-wrap items-baseline gap-x-1">
              <span className="text-[7px] font-bold uppercase text-[#5A6B62] whitespace-nowrap">Member ID:</span>
              <span className="font-mono font-black text-[#1B4332] whitespace-nowrap">{memberCode}</span>
            </div>

            <div className="text-[8.5px] leading-tight flex items-center gap-1 text-[#222]">
              <MapPin className="w-2.5 h-2.5 text-[#2D6A4F] shrink-0" />
              <span className="font-bold truncate">{member.farmLocation?.trim() || 'Barangay Alegria'}</span>
            </div>

            <div className="text-[8px] leading-tight text-[#222]">
              <span className="text-[7px] font-bold uppercase text-[#5A6B62] mr-1">Contact:</span>
              <span className="font-mono font-bold">{member.contactNumber?.trim() || 'N/A'}</span>
            </div>

            <div className="text-[8px] leading-tight text-[#222] truncate">
              <span className="text-[7px] font-bold uppercase text-[#5A6B62] mr-1">Crops / IGP:</span>
              <span className="font-bold">{cropsText}</span>
            </div>

            <div className="pt-0.5 flex flex-wrap items-center gap-1">
              <span className="inline-flex items-center gap-1 bg-[#E8F5E9] border border-[#2D6A4F] text-[#1B4332] text-[7px] font-black px-1.5 py-0.5 rounded">
                <ShieldCheck className="w-2.5 h-2.5 shrink-0" />
                <span>
                  {member.isRsbsaRegistered
                    ? `RSBSA: ${member.rsbsaNumber || 'REGISTERED'}`
                    : 'RSBSA PENDING'}
                </span>
              </span>
              {Array.isArray(member.affiliations) &&
                member.affiliations.slice(0, 3).map((aff) => (
                  <span
                    key={aff.id || aff.name}
                    className="bg-[#EAF4EC] border border-[#B7E4C7] text-[#1B4332] text-[6.5px] font-bold px-1.5 py-0.5 rounded"
                  >
                    {aff.name}
                    {aff.idNumber ? ` (${aff.idNumber})` : ''}
                  </span>
                ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="bg-[#F0EBE1] px-3 py-1.5 border-t border-dashed border-[#C8C0B0] flex justify-between items-center text-[7.5px] text-[#4A5A52]">
          <span className="font-mono font-bold">Joined: {member.joinedDate || 'N/A'}</span>
          <span className="bg-[#1B4332] text-white font-black uppercase tracking-wider px-1.5 py-0.5 rounded text-[6.5px]">
            DOLE ROSTER: {membershipYear}
          </span>
        </div>
      </div>

      {/* BACK OF OFFICIAL ID CARD (Cream body + Dark-Green Header + Terms & Signatories) */}
      <div
        className={`border-2 border-[#1B4332] bg-[#FAF8F5] rounded-xl overflow-hidden flex flex-col justify-between font-sans text-[#1B4332] ${
          isPrint ? 'min-h-[60mm] shadow-none' : 'shadow-md'
        }`}
        style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
      >
        {/* Top Bar */}
        <div className="bg-[#1B4332] text-white px-3 py-1.5 border-b-2 border-[#D8F3DC] flex items-center justify-between gap-2">
          <span className="text-[8.5px] font-black uppercase tracking-wider text-white truncate">
            Terms of Membership
          </span>
          <span className="text-[7px] font-bold text-[#D8F3DC] uppercase shrink-0">
            AFA Official Credential
          </span>
        </div>

        {/* Terms Body */}
        <div className="p-3 text-left text-[7.5px] leading-relaxed text-[#2C3E35] space-y-1 flex-1">
          <p>
            <strong>1.</strong> This ID certifies that the bearer is a registered farmer member of the{' '}
            <strong>Alegria Farmers Association (AFA)</strong>, Barangay Alegria, Tuburan, Cebu.
          </p>
          <p>
            <strong>2.</strong> Annual dues of{' '}
            <strong>
              PHP {duesAmount.toLocaleString()}.00
            </strong>{' '}
            (PHP {ANNUAL_MEMBERSHIP_FEE} membership + PHP {ANNUAL_SINKING_FUND} sinking fund) must be paid
            before <strong>January 31</strong> to be included in the Official Roster submitted to DOLE.
          </p>
          <p>
            <strong>3.</strong> This card is non-transferable and serves as proof of registered status for
            official cooperative programs and local agricultural subsidies.
          </p>
        </div>

        {/* Signatories Footer */}
        <div className="bg-[#F0EBE1] px-3 py-2 border-t border-dashed border-[#C8C0B0] grid grid-cols-2 gap-3 text-center text-[7px]">
          <div className="space-y-0.5">
            <div className="border-b border-[#8A9991] mx-auto w-24 h-3" />
            <span className="font-black uppercase text-[#1B4332] block leading-tight truncate">
              {presidentName}
            </span>
            <span className="text-[6.5px] uppercase font-bold text-[#4A5A52] block">President, AFA</span>
          </div>
          <div className="space-y-0.5">
            <div className="border-b border-[#8A9991] mx-auto w-24 h-3" />
            <span className="font-black uppercase text-[#1B4332] block leading-tight truncate">
              {treasurerName}
            </span>
            <span className="text-[6.5px] uppercase font-bold text-[#4A5A52] block">Treasurer, AFA</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Generates the standalone print HTML for one or more members using the exact same
 * Front + Back Option 1 Cream/Dark-Green card design rendered in OfficialMemberIdCardPair.
 */
export function buildMemberIdPrintHtml(params: {
  members: OfficialIdMemberData[];
  users?: User[];
  membershipYear?: number;
  duesAmount?: number;
}): string {
  const {
    members,
    users = [],
    membershipYear = new Date().getFullYear(),
    duesAmount = DEFAULT_MEMBERSHIP_DUES,
  } = params;
  const presidentName = resolveOfficerName(users, 'President');
  const treasurerName = resolveOfficerName(users, 'Treasurer');

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <title>AFA Official Member Identification Cards</title>
        <style>
          @page { size: portrait; margin: 12mm; }
          * { box-sizing: border-box; }
          body {
            font-family: 'Inter', system-ui, -apple-system, sans-serif;
            background: #fff;
            color: #1B4332;
            margin: 0;
            padding: 6px;
          }
          .sheet-header {
            text-align: center;
            margin-bottom: 12px;
            padding-bottom: 8px;
            border-bottom: 1px dashed #cbd5e1;
          }
          .sheet-header h2 {
            margin: 0;
            font-size: 12px;
            text-transform: uppercase;
            letter-spacing: 1px;
            color: #1B4332;
          }
          .sheet-header p {
            margin: 3px 0 0;
            font-size: 9px;
            color: #64748b;
          }
          .card-pair {
            display: grid;
            grid-template-columns: repeat(2, 1fr);
            gap: 10mm;
            margin-bottom: 10mm;
            page-break-inside: avoid;
            break-inside: avoid;
          }
          .id-card {
            border: 2px solid #1B4332;
            border-radius: 10px;
            overflow: hidden;
            background: #FAF8F5;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            min-height: 60mm;
            page-break-inside: avoid;
            break-inside: avoid;
          }
          .id-header {
            background: #1B4332;
            color: #fff;
            padding: 7px 10px;
            border-bottom: 2px solid #D8F3DC;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 6px;
          }
          .id-header-left {
            display: flex;
            align-items: center;
            gap: 7px;
            min-width: 0;
          }
          .id-logo {
            width: 26px;
            height: 26px;
            object-fit: cover;
            border-radius: 5px;
            border: 1px solid rgba(255,255,255,0.35);
            background: #fff;
            flex-shrink: 0;
          }
          .id-header h3 {
            margin: 0;
            font-size: 10px;
            font-weight: 900;
            text-transform: uppercase;
            letter-spacing: 0.4px;
            line-height: 1.15;
          }
          .id-header p {
            margin: 1px 0 0;
            font-size: 7px;
            color: #D8F3DC;
            line-height: 1.15;
          }
          .role-pill {
            font-size: 6.5px;
            font-weight: 800;
            text-transform: uppercase;
            background: rgba(255,255,255,0.16);
            border: 1px solid rgba(255,255,255,0.3);
            color: #D8F3DC;
            padding: 2px 5px;
            border-radius: 4px;
            white-space: nowrap;
          }
          .id-body {
            padding: 10px;
            display: grid;
            grid-template-columns: 72px 1fr;
            gap: 10px;
            flex: 1;
          }
          .photo-box {
            width: 72px;
            height: 86px;
            border: 1.5px solid #1B4332;
            border-radius: 7px;
            background: #E8F5E9;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            text-align: center;
            font-size: 7px;
            font-weight: 800;
            color: #1B4332;
            overflow: hidden;
          }
          .photo-box img {
            width: 100%;
            height: 100%;
            object-fit: cover;
          }
          .info-fields {
            font-size: 8.5px;
            line-height: 1.35;
            min-width: 0;
          }
          .member-name {
            font-size: 11px;
            font-weight: 900;
            color: #1B4332;
            text-transform: uppercase;
            margin-bottom: 3px;
            line-height: 1.15;
          }
          .field-row { margin-bottom: 2px; }
          .field-label {
            font-size: 7px;
            text-transform: uppercase;
            color: #5A6B62;
            font-weight: 700;
          }
          .field-val { font-weight: 700; color: #222; }
          .badges-wrap {
            margin-top: 4px;
            display: flex;
            flex-wrap: wrap;
            gap: 3px;
          }
          .rsbsa-badge {
            background: #E8F5E9;
            border: 1px solid #2D6A4F;
            color: #1B4332;
            font-size: 7px;
            font-weight: 800;
            padding: 1.5px 5px;
            border-radius: 4px;
          }
          .aff-badge {
            background: #EAF4EC;
            border: 1px solid #B7E4C7;
            color: #1B4332;
            font-size: 6.5px;
            font-weight: 700;
            padding: 1.5px 4px;
            border-radius: 3px;
          }
          .id-footer {
            background: #F0EBE1;
            padding: 5px 10px;
            border-top: 1px dashed #C8C0B0;
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 7.5px;
            color: #4A5A52;
          }
          .roster-pill {
            background: #1B4332;
            color: #fff;
            font-weight: 800;
            font-size: 6.5px;
            padding: 2px 6px;
            border-radius: 4px;
            text-transform: uppercase;
            letter-spacing: 0.4px;
          }
          .back-terms {
            padding: 10px;
            font-size: 7.5px;
            line-height: 1.45;
            color: #2C3E35;
            flex: 1;
          }
          .back-terms p { margin: 0 0 5px; }
          .sig-footer {
            background: #F0EBE1;
            padding: 7px 10px;
            border-top: 1px dashed #C8C0B0;
            display: grid;
            grid-template-columns: repeat(2, 1fr);
            gap: 10px;
            text-align: center;
          }
          .sig-line {
            border-bottom: 1px solid #8A9991;
            width: 82%;
            margin: 10px auto 3px;
          }
          .sig-name {
            font-size: 7.5px;
            font-weight: 900;
            color: #1B4332;
            text-transform: uppercase;
            display: block;
          }
          .sig-role {
            font-size: 6.5px;
            font-weight: 700;
            color: #4A5A52;
            text-transform: uppercase;
            display: block;
          }
          @media print {
            body { padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          }
        </style>
      </head>
      <body>
        <div class="sheet-header">
          <h2>Official Member Identification Card (Front &amp; Back)</h2>
          <p>Alegria Farmers Association • Cut along the outer border and fold or laminate together.</p>
        </div>
        ${members
          .map((m) => {
            const safeAvatar = safePrintImageUrl(m.avatarUrl);
            const code = resolveOfficialMemberCode(m.memberIdNumber);
            const roleBadge = resolveMemberRoleBadge(m, users);
            const crops =
              (Array.isArray(m.primaryCrops) ? m.primaryCrops : []).join(', ') || 'None specified';
            return `
              <div class="card-pair">
                <!-- FRONT -->
                <div class="id-card">
                  <div class="id-header">
                    <div class="id-header-left">
                      <img src="/afa-logo.png" alt="AFA Logo" class="id-logo" />
                      <div>
                        <h3>Alegria Farmers Association</h3>
                        <p>Tuburan, Cebu • DOLE Registered Rural Workers Association</p>
                      </div>
                    </div>
                    <span class="role-pill">${escapeHtml(roleBadge)}</span>
                  </div>
                  <div class="id-body">
                    <div class="photo-box">
                      ${
                        safeAvatar
                          ? `<img src="${escapeHtml(safeAvatar)}" alt="Photo" />`
                          : `<span>2x2 PHOTO</span><span style="font-size:6px; color:#5A6B62; margin-top:2px;">AFA SEAL</span>`
                      }
                    </div>
                    <div class="info-fields">
                      <div class="member-name">${escapeHtml(m.name)}</div>
                      <div class="field-row">
                        <span class="field-label">Member ID:</span>
                        <span class="field-val" style="font-family:monospace; color:#1B4332;">${escapeHtml(code)}</span>
                      </div>
                      <div class="field-row">
                        <span class="field-label">Sitio Address:</span>
                        <span class="field-val">${escapeHtml(m.farmLocation?.trim() || 'Barangay Alegria')}</span>
                      </div>
                      <div class="field-row">
                        <span class="field-label">Contact No:</span>
                        <span class="field-val" style="font-family:monospace;">${escapeHtml(m.contactNumber?.trim() || 'N/A')}</span>
                      </div>
                      <div class="field-row">
                        <span class="field-label">Crops / IGP:</span>
                        <span class="field-val">${escapeHtml(crops)}</span>
                      </div>
                      <div class="badges-wrap">
                        <span class="rsbsa-badge">
                          ${
                            m.isRsbsaRegistered
                              ? `✓ RSBSA: ${escapeHtml(m.rsbsaNumber || 'REGISTERED')}`
                              : '⚠ RSBSA PENDING'
                          }
                        </span>
                        ${
                          Array.isArray(m.affiliations) && m.affiliations.length > 0
                            ? m.affiliations
                                .slice(0, 3)
                                .map(
                                  (a) =>
                                    `<span class="aff-badge">${escapeHtml(a.name)}${
                                      a.idNumber ? ` (${escapeHtml(a.idNumber)})` : ''
                                    }</span>`
                                )
                                .join('')
                            : ''
                        }
                      </div>
                    </div>
                  </div>
                  <div class="id-footer">
                    <span style="font-family:monospace; font-weight:700;">Joined: ${escapeHtml(m.joinedDate || 'N/A')}</span>
                    <span class="roster-pill">DOLE ROSTER: ${escapeHtml(String(membershipYear))}</span>
                  </div>
                </div>

                <!-- BACK -->
                <div class="id-card">
                  <div class="id-header" style="padding: 6px 10px;">
                    <h3 style="font-size: 9px;">Terms of Membership</h3>
                    <span class="role-pill">AFA Official Credential</span>
                  </div>
                  <div class="back-terms">
                    <p><strong>1.</strong> This ID certifies that the bearer is a registered farmer member of the <strong>Alegria Farmers Association (AFA)</strong>, Barangay Alegria, Tuburan, Cebu.</p>
                    <p><strong>2.</strong> Annual dues of <strong>PHP ${escapeHtml(duesAmount.toLocaleString())}.00</strong> (PHP ${ANNUAL_MEMBERSHIP_FEE} membership + PHP ${ANNUAL_SINKING_FUND} sinking fund) must be paid before <strong>January 31</strong> to be included in the Official Roster submitted to DOLE.</p>
                    <p><strong>3.</strong> This card is non-transferable and serves as proof of registered status for official cooperative programs and local agricultural subsidies.</p>
                  </div>
                  <div class="sig-footer">
                    <div>
                      <div class="sig-line"></div>
                      <span class="sig-name">${escapeHtml(presidentName)}</span>
                      <span class="sig-role">President, AFA</span>
                    </div>
                    <div>
                      <div class="sig-line"></div>
                      <span class="sig-name">${escapeHtml(treasurerName)}</span>
                      <span class="sig-role">Treasurer, AFA</span>
                    </div>
                  </div>
                </div>
              </div>
            `;
          })
          .join('')}
      </body>
    </html>
  `;
}
