/**
 * TREASURER'S OFFICIAL FINANCIAL STATEMENT (print / PDF).
 *
 * Uses the ASSOCIATION'S OFFICIAL FINANCIAL-STATEMENT FORMAT (traditional
 * ledger-style letter pages, as used by AFA for its financial exports):
 * letterhead header → "FINANCIAL STATEMENT (Year Ended Dec. 31, YYYY)" →
 * ledger line sections (Cash Balance, Income, Expenditures, Property &
 * Equipment inventory) → signature block.
 *
 * SEGREGATION OF DUTIES: ALL financial exports belong EXCLUSIVELY to the
 * Treasurer's dashboard. The President's letterhead report is an executive
 * summary only and carries no treasury figures; the Treasurer signs the
 * statement and the President attests.
 *
 * All officer names resolve LIVE from the accounts delegated in the system —
 * no hardcoded officer names. All figures come from the system ledger.
 */
import { useRef, useState } from 'react';
import { AssociationActivity, FinancialTransaction, LivestockIgpState, InventoryItem, OfficerRole, OrganizationFund, User } from '../types';
import { resolveOfficerName } from '../utils/officers';
import { getFundChannelBreakdown, getInitialFund, getTotalChannelBreakdown } from '../utils/fundBalance';
import { downloadElementAsPdf } from '../utils/pdfExport';
import { printElementAsDocument } from '../utils/htmlEscape';
import { AfaOfficialLetterhead, ExportSectionSelector } from './ExportSectionSelector';
import { FINANCIAL_STATEMENT_SECTIONS, type FinancialStatementSectionId } from './FinancialStatement';

const ALL_FINANCIAL_SECTIONS: readonly FinancialStatementSectionId[] =
  FINANCIAL_STATEMENT_SECTIONS.map((s) => s.id);

interface TreasurerFinancialReportProps {
  /** Fiscal year of the statement — defaults to the CURRENT year when omitted. */
  year?: number;
  transactions: FinancialTransaction[];
  activities?: AssociationActivity[];
  funds: OrganizationFund[];
  livestockIgp?: LivestockIgpState;
  inventory?: InventoryItem[];
  users?: User[];
  onClose?: () => void;
}

const peso = (n: number) =>
  n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/* ---------- Ledger primitives (association's official format) ---------- */
function Line({ label, value, bold = false, indent = false }: {
  label: string; value: string; bold?: boolean; indent?: boolean;
}) {
  return (
    <div className={`line ${bold ? 'bold' : ''} ${indent ? 'indent' : ''}`}>
      <span>{label}</span>
      <span className="amount">{value}</span>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export default function TreasurerFinancialReport({
  year: yearProp,
  transactions,
  activities = [],
  funds,
  livestockIgp,
  inventory = [],
  users = [],
  onClose
}: TreasurerFinancialReportProps) {
  const [selectedSections, setSelectedSections] = useState<FinancialStatementSectionId[]>(() => [
    ...ALL_FINANCIAL_SECTIONS,
  ]);
  const hasSection = (id: FinancialStatementSectionId) => selectedSections.includes(id);
  const hasFinancialPage =
    hasSection('cash') ||
    hasSection('income') ||
    hasSection('expenses') ||
    hasSection('activities') ||
    hasSection('net');
  const hasInventoryPage = hasSection('inventory');

  // Always reflect the CURRENT year unless an explicit fiscal year is passed.
  const year = yearProp ?? new Date().getFullYear();
  const treasurer = resolveOfficerName(users, 'Treasurer' as OfficerRole);
  const auditor = resolveOfficerName(users, 'Auditor' as OfficerRole);
  const president = resolveOfficerName(users, 'President' as OfficerRole);
  const reportDate = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

  /* ----- Figures from the system ledger (no hardcoded amounts) ----- */
  const yearTransactions = transactions.filter(t => t.date?.startsWith(String(year)));
  const totalIncome = yearTransactions.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const totalExpense = yearTransactions.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
  const netBalance = totalIncome - totalExpense;

  // Fund accounts: live balances + custody breakdown per treasury account
  const totalFundBalance = funds.reduce((s, f) => s + f.currentBalance, 0);
  const totalAllocated = funds.reduce((s, f) => s + getInitialFund(f), 0);
  const totalBreakdown = getTotalChannelBreakdown(funds, transactions);

  // Income & expenditure by category (per association ledger categories)
  const incomeCategoryTotals: Record<string, number> = {};
  const expenseCategoryTotals: Record<string, number> = {};
  yearTransactions.forEach(t => {
    if (t.type === 'income') {
      incomeCategoryTotals[t.category] = (incomeCategoryTotals[t.category] || 0) + t.amount;
    } else {
      expenseCategoryTotals[t.category] = (expenseCategoryTotals[t.category] || 0) + t.amount;
    }
  });
  const activityTotals = new Map<string, { title: string; income: number; expense: number }>();
  yearTransactions.forEach(transaction => {
    const activityId = transaction.activityId || 'unassigned';
    const activity = activities.find(item => item.id === transaction.activityId);
    const totals = activityTotals.get(activityId) || {
      title: activity?.title || (transaction.activityId ? 'Activity no longer listed' : 'Not linked to an activity'),
      income: 0,
      expense: 0
    };
    totals[transaction.type] += Number(transaction.amount || 0);
    activityTotals.set(activityId, totals);
  });

  // Livestock IGP (fiscal year)
  const livestockExpenses = (livestockIgp?.expenses || [])
    .filter(e => e.date?.startsWith(String(year)))
    .reduce((s, e) => s + e.amount, 0);
  const livestockSales = (livestockIgp?.sales || [])
    .filter(s => s.date?.startsWith(String(year)))
    .reduce((s, e) => s + e.revenue, 0);
  const livestockNet = livestockSales - livestockExpenses;

  // Property & Equipment inventory (Auditor custody, reported by Treasurer)
  const inventoryCount = inventory.reduce((s, i) => s + (i.quantity || 0), 0);

  const rootRef = useRef<HTMLElement | null>(null);

  const exportPdf = () => {
    downloadElementAsPdf(rootRef.current, `AFA-Financial-Statement-${year}`, {
      orientation: 'portrait',
      title: `AFA Financial Statement (${year})`,
    });
  };

  const printReport = () => {
    printElementAsDocument(rootRef.current, `AFA-Financial-Statement-${year}`);
  };

  return (
    <main ref={rootRef} className="document treasurer-report-root">
      <style>{`
        @page { size: letter portrait; margin: 0.6in 0.6in 0.75in; }
        .treasurer-report-root,
        .treasurer-report-root * { box-sizing: border-box; }
        .treasurer-report-root {
          width: 100%;
          max-width: 8.5in;
          margin: 0 auto;
          color: #171717;
          background: #ffffff;
          font-family: Arial, Helvetica, sans-serif;
          line-height: 1.45;
        }
        .treasurer-report-root .page {
          padding: 0.4in 0.45in 0.6in;
          background: #ffffff;
          margin-bottom: 20px;
          border: 1px solid #e5e7eb;
        }
        .treasurer-report-root .page:last-child { margin-bottom: 0; }
        .treasurer-report-root .org-header {
          text-align: center;
          line-height: 1.35;
          font-size: 12px;
          font-weight: 700;
          break-after: avoid;
          page-break-after: avoid;
        }
        .treasurer-report-root .org-name { margin-top: 14px; font-size: 13.5px; }
        .treasurer-report-root .registration { margin-top: 3px; font-size: 12px; font-weight: 600; }
        .treasurer-report-root .report-title {
          margin: 18px 0 16px;
          text-align: center;
          font-weight: 700;
          font-size: 14px;
          letter-spacing: 0.02em;
        }
        .treasurer-report-root .section { margin: 14px 0 18px; }
        .treasurer-report-root .section h2 {
          font-size: 12.5px;
          font-weight: 700;
          margin: 0 0 8px;
          padding-bottom: 3px;
          border-bottom: 1px solid #d4d4d4;
          break-after: avoid;
          page-break-after: avoid;
        }
        .treasurer-report-root .line {
          display: grid;
          grid-template-columns: 1fr auto;
          gap: 16px;
          align-items: baseline;
          font-size: 12px;
          line-height: 1.65;
          color: #171717;
          break-inside: avoid;
          page-break-inside: avoid;
        }
        .treasurer-report-root .line .amount {
          white-space: nowrap;
          text-align: right;
          font-variant-numeric: tabular-nums;
          min-width: 1.4in;
        }
        .treasurer-report-root .line.bold { font-weight: 700; }
        .treasurer-report-root .line.indent { padding-left: 18px; }
        .treasurer-report-root .subheading {
          margin: 11px 0 4px;
          font-size: 12px;
          font-weight: 700;
          break-after: avoid;
          page-break-after: avoid;
        }
        .treasurer-report-root .fund-block,
        .treasurer-report-root .activity-block {
          margin-top: 8px;
          break-inside: avoid;
          page-break-inside: avoid;
        }
        .treasurer-report-root .rule { border-top: 1px solid #444; margin: 6px 0; }
        .treasurer-report-root .inventory { margin-top: 10px; }
        .treasurer-report-root .inventory-row {
          display: grid;
          grid-template-columns: 1.6in 0.9in 1fr;
          gap: 10px;
          font-size: 12px;
          line-height: 1.75;
          break-inside: avoid;
          page-break-inside: avoid;
        }
        .treasurer-report-root .signatures {
          display: flex;
          justify-content: space-between;
          gap: 28px;
          margin-top: 48px;
          margin-bottom: 18px;
          padding-bottom: 10px;
          font-size: 11px;
          break-inside: avoid;
          page-break-inside: avoid;
        }
        .treasurer-report-root .signature {
          flex: 1;
          border-top: 1px solid #444;
          padding-top: 6px;
        }
        .treasurer-report-root .note { font-size: 10px; color: #555; margin: 4px 0 10px; }
        @media print {
          @page { size: letter portrait; margin: 0.6in; }
          .treasurer-report-root {
            position: static !important;
            width: 100% !important;
            max-width: none !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            color: #171717 !important;
          }
          .treasurer-report-root .no-print { display: none !important; }
          .treasurer-report-root .page {
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
            min-height: 0 !important;
            box-shadow: none !important;
          }
          .treasurer-report-root .page + .page {
            break-before: page;
            page-break-before: always;
          }
        }
      `}</style>

      <div className="no-print" style={{ padding: '10px 0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 10 }}>
          <span style={{ fontSize: 12, color: '#555' }}>
            Printable financial statement · Ctrl/Cmd + P to print, or Export PDF.
          </span>
          <span style={{ display: 'flex', gap: 8 }}>
            {onClose && (
              <button type="button" onClick={onClose} className="px-3 py-2 rounded-xl border border-slate-400 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer">
                <span aria-hidden="true">✕</span> Close
              </button>
            )}
            <button type="button" onClick={exportPdf} className="px-4 py-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-700 text-white text-sm font-black shadow-md cursor-pointer">
              Export PDF
            </button>
            <button type="button" onClick={printReport} className="px-4 py-2.5 rounded-xl border border-slate-400 bg-white hover:bg-slate-100 text-slate-800 text-sm font-bold cursor-pointer">
              Print
            </button>
          </span>
        </div>
        <ExportSectionSelector
          title="Choose Financial Statement Sections to Print / Export"
          options={FINANCIAL_STATEMENT_SECTIONS}
          selected={selectedSections}
          onChange={setSelectedSections}
          compact
        />
      </div>

      {/* ================= PAGE 1 — CASH & RECEIPTS ================= */}
      {hasFinancialPage && (
      <article className="page">
        <AfaOfficialLetterhead title={`FINANCIAL STATEMENT (Year Ended: Dec. 31, ${year})`} />

        {hasSection('cash') && (
        <Section title="I. CASH BALANCE & CUSTODY BREAKDOWN">
          <p className="note">
            Cash balances, FCCT savings deposits, and allocated capital are current account snapshots; historical year-end balances are not stored.
          </p>
          {funds.length === 0 ? (
            <Line label="No treasury accounts registered." value="—" indent />
          ) : (
            <>
              <div className="subheading">Summary by Fund Account</div>
              {funds.map(f => (
                <Line key={f.id} label={`${f.code} — ${f.name}`} value={peso(f.currentBalance)} indent />
              ))}
              <div className="rule" />
              <Line label="TOTAL CASH BALANCE, ALL ACCOUNTS" value={peso(totalFundBalance)} bold />

              <div className="subheading">Consolidated Custody Breakdown (All Funds)</div>
              <Line label="Savings Deposit (FCCT)" value={peso(totalBreakdown.fcct)} indent />
              <Line label="Cash on Hand" value={peso(totalBreakdown.cash)} indent />
              {Math.abs(totalBreakdown.collectibles) > 0.005 && (
                <Line label="Collectibles (Legacy)" value={peso(totalBreakdown.collectibles)} indent />
              )}
              <div className="rule" />
              <Line label="TOTAL CUSTODY BREAKDOWN" value={peso(totalBreakdown.total)} bold />

              <div className="subheading">Breakdown per Fund</div>
              {funds.map(f => {
                const b = getFundChannelBreakdown(f, transactions);
                return (
                  <div key={`${f.id}-breakdown`} className="fund-block">
                    <Line label={`${f.code} — ${f.name}`} value={peso(f.currentBalance)} bold />
                    <Line label="Savings Deposit (FCCT)" value={peso(b.fcct)} indent />
                    <Line label="Cash on Hand" value={peso(b.cash)} indent />
                    {Math.abs(b.collectibles) > 0.005 && (
                      <Line label="Collectibles (Legacy)" value={peso(b.collectibles)} indent />
                    )}
                  </div>
                );
              })}
            </>
          )}
        </Section>
        )}

        {hasSection('income') && (
        <Section title="II. INCOME / RECEIPTS">
          {Object.entries(incomeCategoryTotals).length === 0 ? (
            <Line label="No income recorded for the period." value="—" indent />
          ) : Object.entries(incomeCategoryTotals).map(([cat, amt]) => (
            <Line key={cat} label={cat} value={peso(amt)} indent />
          ))}
          <div className="subheading">Livestock IGP (Fiscal Year {year})</div>
          <Line label="IGP Sales" value={peso(livestockSales)} indent />
          <div className="rule" />
          <Line label="TOTAL INCOME / RECEIPTS" value={peso(totalIncome + livestockSales)} bold />
        </Section>
        )}

        {hasSection('expenses') && (
        <Section title="III. EXPENDITURES">
          {Object.entries(expenseCategoryTotals).length === 0 ? (
            <Line label="No expenditures recorded for the period." value="—" indent />
          ) : Object.entries(expenseCategoryTotals).map(([cat, amt]) => (
            <Line key={cat} label={cat} value={peso(amt)} indent />
          ))}
          <div className="subheading">Livestock IGP (Fiscal Year {year})</div>
          <Line label="IGP Expenses (feeds, stock, medication)" value={peso(livestockExpenses)} indent />
          <div className="rule" />
          <Line label="TOTAL EXPENDITURES" value={peso(totalExpense + livestockExpenses)} bold />
        </Section>
        )}

        {hasSection('activities') && (
        <Section title="IV. FINANCIAL SUMMARY BY ACTIVITY">
          {activityTotals.size === 0 ? (
            <Line label="No ledger transactions recorded for this year." value="—" indent />
          ) : Array.from(activityTotals.entries()).map(([activityId, item]) => (
            <div key={activityId} className="activity-block">
              <div className="subheading">{item.title}</div>
              <Line label="Income" value={peso(item.income)} indent />
              <Line label="Expenses" value={peso(item.expense)} indent />
              <Line label="Net" value={peso(item.income - item.expense)} bold indent />
            </div>
          ))}
        </Section>
        )}

        {hasSection('net') && (
        <Section title="V. NET FINANCIAL POSITION">
          <Line label="Total Income / Receipts" value={peso(totalIncome + livestockSales)} indent />
          <Line label="Less: Total Expenditures" value={`(${peso(totalExpense + livestockExpenses)})`} indent />
          <div className="rule" />
          <Line label="NET SURPLUS / (DEFICIT)" value={peso(netBalance + livestockNet)} bold />
          <Line label="Total Allocated Capital, All Funds" value={peso(totalAllocated)} indent />
        </Section>
        )}

        <p className="note">
          Prepared from the association's official ledger as recorded in the FAMS treasury module.
          Figures are subject to the Auditor's verification. Financial Statement generated {reportDate}.
        </p>

        {!hasInventoryPage && (
          <div className="signatures">
            <div className="signature">
              <strong>{treasurer.toUpperCase()}</strong><br />
              Treasurer, AFA — Prepared by
            </div>
            <div className="signature">
              <strong>{auditor.toUpperCase()}</strong><br />
              Auditor, AFA — Verified
            </div>
            <div className="signature">
              <strong>{president.toUpperCase()}</strong><br />
              President, AFA — Attested
            </div>
          </div>
        )}
      </article>
      )}

      {/* ================= PAGE 2 — PROPERTY, EQUIPMENT & SIGNATORIES ================= */}
      {hasInventoryPage && (
      <article className="page">
        <AfaOfficialLetterhead title={`FINANCIAL STATEMENT — PROPERTY & EQUIPMENT (Year Ended: Dec. 31, ${year})`} />

        <Section title="V. PROPERTY & EQUIPMENT INVENTORY">
          <div className="inventory">
            {inventory.length === 0 ? (
              <div className="inventory-row"><span>No items recorded.</span><span></span><span></span></div>
            ) : inventory.map(i => (
              <div className="inventory-row" key={i.id}>
                <span>{i.name}</span>
                <span>{i.quantity} {i.unit}</span>
                <span>{i.condition} — {i.location || 'AFA Center'}</span>
              </div>
            ))}
          </div>
          <div className="rule" />
          <Line label="TOTAL ITEMS ON REGISTRY" value={String(inventory.length)} bold />
          <Line label="TOTAL QUANTITY / UNITS" value={String(inventoryCount)} indent />
        </Section>

        <p className="note">
          Custodial notes are maintained by the Auditor; this registry is presented by the Treasurer
          for the completeness of the financial statement.
        </p>

        <div className="signatures">
          <div className="signature">
            <strong>{treasurer.toUpperCase()}</strong><br />
            Treasurer, AFA — Prepared by
          </div>
          <div className="signature">
            <strong>{auditor.toUpperCase()}</strong><br />
            Auditor, AFA — Verified
          </div>
          <div className="signature">
            <strong>{president.toUpperCase()}</strong><br />
            President, AFA — Attested
          </div>
        </div>

        <p className="note" style={{ textAlign: 'center', marginTop: 30 }}>
          *** Certified Official Financial Record of the Alegria Farmers Association (AFA) —
          Barangay Alegria, Tuburan, Cebu — segregated to the Treasurer's Dashboard ***
        </p>
      </article>
      )}
    </main>
  );
}
