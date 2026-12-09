import React, { useState } from 'react';
import { AssociationActivity, FinancialTransaction, LivestockIgpState, InventoryItem, OrganizationFund, User } from '../types';
import { resolveOfficerName } from '../utils/officers';
import { getFundChannelBreakdown, getInitialFund, getTotalChannelBreakdown } from '../utils/fundBalance';
import { AfaOfficialLetterhead, ExportSectionSelector, type ExportSectionOption } from './ExportSectionSelector';

export type FinancialStatementSectionId =
  | 'cash'
  | 'income'
  | 'expenses'
  | 'activities'
  | 'net'
  | 'inventory';

export const FINANCIAL_STATEMENT_SECTIONS: readonly ExportSectionOption<FinancialStatementSectionId>[] = [
  { id: 'cash', label: 'I. Cash & Custody' },
  { id: 'income', label: 'II. Income / Receipts' },
  { id: 'expenses', label: 'III. Expenditures' },
  { id: 'activities', label: 'IV. Activity Summary' },
  { id: 'net', label: 'V. Net Position' },
  { id: 'inventory', label: 'Appendix A: Property & Equipment' },
];

const ALL_FINANCIAL_SECTIONS: readonly FinancialStatementSectionId[] =
  FINANCIAL_STATEMENT_SECTIONS.map((s) => s.id);

interface FinancialStatementProps {
  transactions?: FinancialTransaction[];
  activities?: AssociationActivity[];
  funds?: OrganizationFund[];
  livestockIgp?: LivestockIgpState;
  inventory?: InventoryItem[];
  users?: User[];
  year?: number;
}

const money = (value: number) => value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const peso = (value: number) => `PHP ${money(value)}`;

function Line({
  label,
  value,
  bold = false,
  indent = false,
}: {
  label: string;
  value: string;
  bold?: boolean;
  indent?: boolean;
}) {
  return (
    <div className={`line ${bold ? 'bold' : ''} ${indent ? 'indent' : ''}`}>
      <span>{label}</span>
      <span className="amount">{value}</span>
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export default function FinancialStatement({
  transactions = [],
  activities = [],
  funds = [],
  livestockIgp,
  inventory = [],
  users = [],
  year: yearProp,
}: FinancialStatementProps) {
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
  const year = yearProp ?? new Date().getFullYear();
  const treasurer = resolveOfficerName(users, 'Treasurer');
  const auditor = resolveOfficerName(users, 'Auditor');
  const president = resolveOfficerName(users, 'President');

  const yearTransactions = transactions.filter(transaction => transaction.date?.startsWith(String(year)));
  const totalIncome = yearTransactions.filter(t => t.type === 'income').reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const totalExpense = yearTransactions.filter(t => t.type === 'expense').reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const netSurplus = totalIncome - totalExpense;

  const totalFundBalance = funds.reduce((sum, fund) => sum + Number(fund.currentBalance || 0), 0);
  const totalAllocated = funds.reduce((sum, fund) => sum + getInitialFund(fund), 0);
  const totalBreakdown = getTotalChannelBreakdown(funds, transactions);

  const incomeCategoryTotals: Record<string, number> = {};
  const expenseCategoryTotals: Record<string, number> = {};

  yearTransactions.forEach((transaction) => {
    if (transaction.type === 'income') {
      incomeCategoryTotals[transaction.category] = (incomeCategoryTotals[transaction.category] || 0) + Number(transaction.amount || 0);
    } else {
      expenseCategoryTotals[transaction.category] = (expenseCategoryTotals[transaction.category] || 0) + Number(transaction.amount || 0);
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

  const livestockExpenses = (livestockIgp?.expenses || []).filter((expense) => expense.date?.startsWith(String(year))).reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
  const livestockSales = (livestockIgp?.sales || []).filter((sale) => sale.date?.startsWith(String(year))).reduce((sum, sale) => sum + Number(sale.revenue || 0), 0);
  const livestockNet = livestockSales - livestockExpenses;

  const inventoryCount = inventory.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const totalIncomeWithLivestock = totalIncome + livestockSales;
  const totalExpenseWithLivestock = totalExpense + livestockExpenses;
  const netPosition = netSurplus + livestockNet;

  return (
    <main className="document financial-statement-root">
      <style>{`
        @page { size: letter portrait; margin: 0.6in 0.6in 0.75in; }
        .financial-statement-root,
        .financial-statement-root * { box-sizing: border-box; }
        .financial-statement-root {
          width: 100%;
          max-width: 8.5in;
          margin: 0 auto;
          color: #171717;
          background: #ffffff;
          font-family: Arial, Helvetica, sans-serif;
          line-height: 1.45;
        }
        .financial-statement-root .page {
          padding: 0.4in 0.45in 0.6in;
          background: #ffffff;
          margin-bottom: 20px;
          border: 1px solid #e5e7eb;
        }
        .financial-statement-root .page:last-child {
          margin-bottom: 0;
        }
        .financial-statement-root .org-header {
          text-align: center;
          line-height: 1.35;
          font-size: 12px;
          font-weight: 700;
          break-after: avoid;
          page-break-after: avoid;
        }
        .financial-statement-root .org-name { margin-top: 14px; font-size: 13.5px; }
        .financial-statement-root .registration { margin-top: 3px; font-size: 12px; font-weight: 600; }
        .financial-statement-root .report-title {
          margin: 18px 0 16px;
          text-align: center;
          font-weight: 700;
          font-size: 14px;
          letter-spacing: 0.02em;
        }
        .financial-statement-root .section { margin: 14px 0 18px; }
        .financial-statement-root .section h2 {
          font-size: 12.5px;
          font-weight: 700;
          margin: 0 0 8px;
          padding-bottom: 3px;
          border-bottom: 1px solid #d4d4d4;
          break-after: avoid;
          page-break-after: avoid;
        }
        .financial-statement-root .line {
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
        .financial-statement-root .line .amount {
          white-space: nowrap;
          text-align: right;
          font-variant-numeric: tabular-nums;
          min-width: 1.4in;
        }
        .financial-statement-root .line.bold { font-weight: 700; }
        .financial-statement-root .line.indent { padding-left: 18px; }
        .financial-statement-root .subheading {
          margin: 11px 0 4px;
          font-size: 12px;
          font-weight: 700;
          break-after: avoid;
          page-break-after: avoid;
        }
        .financial-statement-root .fund-block,
        .financial-statement-root .activity-block {
          margin-top: 8px;
          break-inside: avoid;
          page-break-inside: avoid;
        }
        .financial-statement-root .rule { border-top: 1px solid #444; margin: 6px 0; }
        .financial-statement-root .inventory { margin-top: 10px; }
        .financial-statement-root .inventory-row {
          display: grid;
          grid-template-columns: 1.6in 0.9in 1fr;
          gap: 10px;
          font-size: 12px;
          line-height: 1.75;
          break-inside: avoid;
          page-break-inside: avoid;
        }
        .financial-statement-root .signatures {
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
        .financial-statement-root .signature {
          flex: 1;
          border-top: 1px solid #444;
          padding-top: 6px;
        }
        .financial-statement-root .note { font-size: 10px; color: #555; margin: 4px 0 10px; }
        @media print {
          @page { size: letter portrait; margin: 0.6in; }
          .financial-statement-root {
            position: static !important;
            width: 100% !important;
            max-width: none !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            color: #171717 !important;
          }
          .financial-statement-root .no-print { display: none !important; }
          .financial-statement-root .page {
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
            min-height: 0 !important;
            box-shadow: none !important;
          }
          .financial-statement-root .page + .page {
            break-before: page;
            page-break-before: always;
          }
        }
      `}</style>

      <div className="no-print" style={{ padding: '10px 0', fontSize: 12, color: '#555' }}>
        <div style={{ marginBottom: 8 }}>
          Printable financial statement · Use Ctrl/Cmd + P to print
        </div>
        <ExportSectionSelector
          title="Choose Financial Statement Sections to Print"
          options={FINANCIAL_STATEMENT_SECTIONS}
          selected={selectedSections}
          onChange={setSelectedSections}
          compact
        />
      </div>

      {hasFinancialPage && (
      <article className="page">
        <AfaOfficialLetterhead title={`FINANCIAL STATEMENT (Year Ended: Dec. 31, ${year})`} />

        {hasSection('cash') && (
        <Section title="I. CASH POSITION & CUSTODY BREAKDOWN">
          <p className="note">
            Cash balances, FCCT savings deposits, and allocated capital are current account snapshots; historical year-end balances are not stored.
          </p>
          {funds.length === 0 ? (
            <Line label="No treasury accounts registered." value="—" indent />
          ) : (
            <>
              <div className="subheading">Summary by Fund Account</div>
              {funds.map((fund) => (
                <Line key={fund.id} label={`${fund.code} — ${fund.name}`} value={peso(fund.currentBalance)} indent />
              ))}
              <div className="rule" />
              <Line label="TOTAL CASH BALANCE, ALL ACCOUNTS" value={peso(totalFundBalance)} bold />
              <Line label="TOTAL ALLOCATED CAPITAL, ALL FUNDS" value={peso(totalAllocated)} indent />

              <div className="subheading">Consolidated Custody Breakdown (All Funds)</div>
              <Line label="Savings Deposit (FCCT)" value={peso(totalBreakdown.fcct)} indent />
              <Line label="Cash on Hand" value={peso(totalBreakdown.cash)} indent />
              {Math.abs(totalBreakdown.collectibles) > 0.005 && (
                <Line label="Collectibles (Legacy)" value={peso(totalBreakdown.collectibles)} indent />
              )}
              <div className="rule" />
              <Line label="TOTAL CUSTODY BREAKDOWN" value={peso(totalBreakdown.total)} bold />

              <div className="subheading">Breakdown per Fund</div>
              {funds.map((fund) => {
                const b = getFundChannelBreakdown(fund, transactions);
                return (
                  <div key={`${fund.id}-breakdown`} className="fund-block">
                    <Line label={`${fund.code} — ${fund.name}`} value={peso(fund.currentBalance)} bold />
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
          {Object.keys(incomeCategoryTotals).length === 0 ? (
            <Line label="No income recorded for the period." value="—" indent />
          ) : Object.entries(incomeCategoryTotals).map(([category, amount]) => (
            <Line key={category} label={category} value={peso(amount)} indent />
          ))}
          {livestockSales > 0 && (
            <>
              <div className="subheading">Livestock IGP (Fiscal Year {year})</div>
              <Line label="IGP Sales" value={peso(livestockSales)} indent />
            </>
          )}
          <div className="rule" />
          <Line label="TOTAL INCOME / RECEIPTS" value={peso(totalIncomeWithLivestock)} bold />
        </Section>
        )}

        {hasSection('expenses') && (
        <Section title="III. EXPENDITURES">
          {Object.keys(expenseCategoryTotals).length === 0 ? (
            <Line label="No expenditures recorded for the period." value="—" indent />
          ) : Object.entries(expenseCategoryTotals).map(([category, amount]) => (
            <Line key={category} label={category} value={peso(amount)} indent />
          ))}
          {livestockExpenses > 0 && (
            <>
              <div className="subheading">Livestock IGP (Fiscal Year {year})</div>
              <Line label="IGP Expenses (feeds, stock, medication)" value={peso(livestockExpenses)} indent />
            </>
          )}
          <div className="rule" />
          <Line label="TOTAL EXPENDITURES" value={peso(totalExpenseWithLivestock)} bold />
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
          <Line label="Total Income / Receipts" value={peso(totalIncomeWithLivestock)} indent />
          <Line label="Less: Total Expenditures" value={`(${peso(totalExpenseWithLivestock)})`} indent />
          <div className="rule" />
          <Line label="NET SURPLUS / (DEFICIT)" value={peso(netPosition)} bold />
        </Section>
        )}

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

      {hasInventoryPage && (
      <article className="page">
        <AfaOfficialLetterhead title="APPENDIX A — PROPERTY & EQUIPMENT INVENTORY" />

        <Section title="V. PROPERTY & EQUIPMENT INVENTORY">
          <div className="inventory">
            {inventory.length === 0 ? (
              <div className="inventory-row"><span>No items recorded.</span><span></span><span></span></div>
            ) : inventory.map((item) => (
              <div className="inventory-row" key={item.id}>
                <span>{item.name}</span>
                <span>{item.quantity} {item.unit}</span>
                <span>{item.condition} — {item.location || 'AFA Center'}</span>
              </div>
            ))}
          </div>
          <div className="rule" />
          <Line label="TOTAL ITEMS ON REGISTRY" value={String(inventory.length)} bold />
          <Line label="TOTAL QUANTITY / UNITS" value={String(inventoryCount)} indent />
        </Section>

        <p className="note">
          Prepared from the live association ledger, treasury accounts, and inventory registry. This statement is generated from the current system records and is subject to auditor verification.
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
      </article>
      )}
    </main>
  );
}
