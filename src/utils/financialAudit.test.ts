import { describe, expect, it } from 'vitest';
import {
  LIQUIDATION_WINDOW_DAYS,
  buildFinancialAuditRecord,
  computeBudgetVariance,
  computeLiquidationDeadline,
  computeReceiptFingerprint,
  deriveAuditStage,
  getLiquidationCountdown,
  hasAttachedReceipts,
  isAuditChecklistComplete,
} from './financialAudit';
import type { FinancialTransaction } from '../types';

const makeTx = (overrides: Partial<FinancialTransaction> = {}): FinancialTransaction => ({
  id: 'tx-100',
  date: '2026-11-01',
  type: 'expense',
  category: 'Feeds',
  description: 'Layer feeds purchase',
  amount: 5000,
  fundSource: 'DOLE-IGP (DOLE Livelihood Grant)',
  recordedBy: 'Treasurer',
  auditedStatus: 'Unaudited',
  presidentApprovalStatus: 'Pending Approval',
  ...overrides,
});

describe('financialAudit utilities', () => {
  it('computes a 20-day liquidation deadline starting immediately upon Treasurer logging date', () => {
    expect(LIQUIDATION_WINDOW_DAYS).toBe(20);
    expect(computeLiquidationDeadline('2026-11-01')).toBe('2026-11-21');
  });

  it('tracks countdown days remaining and marks overdue after 20 days if unaudited', () => {
    const tx = makeTx({ date: '2026-11-01' });

    const onDay5 = getLiquidationCountdown(tx, '2026-11-06');
    expect(onDay5.openedDate).toBe('2026-11-01');
    expect(onDay5.deadline).toBe('2026-11-21');
    expect(onDay5.daysRemaining).toBe(15);
    expect(onDay5.isOverdue).toBe(false);

    const onDay18 = getLiquidationCountdown(tx, '2026-11-19');
    expect(onDay18.daysRemaining).toBe(2);
    expect(onDay18.isWarning).toBe(true);
    expect(onDay18.isOverdue).toBe(false);

    const onDay25 = getLiquidationCountdown(tx, '2026-11-26');
    expect(onDay25.daysRemaining).toBe(-5);
    expect(onDay25.isOverdue).toBe(true);
    expect(onDay25.label).toContain('OVERDUE by 5 days');
  });

  it('never requires receipt attachment or triggers 20-day overdue countdown for income transactions', () => {
    const incomeTx = makeTx({
      type: 'income',
      date: '2026-01-01',
      category: 'Membership Dues',
      description: 'Annual dues collection',
      amount: 145,
    });
    expect(deriveAuditStage(incomeTx)).toBe('Receipts Submitted');
    const countdown = getLiquidationCountdown(incomeTx, '2026-12-31');
    expect(countdown.isOverdue).toBe(false);
    expect(countdown.isDueSoon).toBe(false);
    expect(countdown.isWarning).toBe(false);
    expect(countdown.label).toContain('No Receipt Required');
  });

  it('stops overdue flag once the transaction is marked Audited', () => {
    const auditedTx = makeTx({
      date: '2026-11-01',
      auditedStatus: 'Audited',
      receiptImageUrl: 'data:image/jpeg;base64,abc123',
    });
    const countdown = getLiquidationCountdown(auditedTx, '2026-12-15');
    expect(countdown.isOverdue).toBe(false);
    expect(deriveAuditStage(auditedTx)).toBe('Audited');
  });

  it('derives Pending Receipts vs Receipts Submitted vs Flagged stages accurately', () => {
    const noReceipt = makeTx();
    expect(hasAttachedReceipts(noReceipt)).toBe(false);
    expect(deriveAuditStage(noReceipt)).toBe('Pending Receipts');

    const withReceipt = makeTx({ receiptImageUrl: 'data:image/jpeg;base64,receipt1' });
    expect(hasAttachedReceipts(withReceipt)).toBe(true);
    expect(deriveAuditStage(withReceipt)).toBe('Receipts Submitted');

    const flagged = makeTx({ auditedStatus: 'Flagged' });
    expect(deriveAuditStage(flagged)).toBe('Flagged');
  });

  it('computes budget variance and unspent change returned to the fund', () => {
    const variance = computeBudgetVariance(5000, 4650);
    expect(variance.approvedAmount).toBe(5000);
    expect(variance.liquidatedAmount).toBe(4650);
    expect(variance.varianceAmount).toBe(350);
    expect(variance.hasVariance).toBe(true);
  });

  it('computes deterministic 64-char tamper-evident receipt hash when a receipt is attached', () => {
    const hash1 = computeReceiptFingerprint({
      transactionId: 'tx-100',
      receiptNumber: 'OR-2026-001',
      liquidatedAmount: 4650,
      receiptUrls: ['data:image/jpeg;base64,receipt_photo_bytes'],
    });
    const hash2 = computeReceiptFingerprint({
      transactionId: 'tx-100',
      receiptNumber: 'OR-2026-001',
      liquidatedAmount: 4650,
      receiptUrls: ['data:image/jpeg;base64,receipt_photo_bytes'],
    });
    const tampered = computeReceiptFingerprint({
      transactionId: 'tx-100',
      receiptNumber: 'OR-2026-001',
      liquidatedAmount: 4950,
      receiptUrls: ['data:image/jpeg;base64,receipt_photo_bytes'],
    });

    expect(hash1).toHaveLength(64);
    expect(hash1).toBe(hash2);
    expect(hash1).not.toBe(tampered);
  });

  it('validates the 3-point auditor checklist and builds a financial_audits record with FKs', () => {
    expect(
      isAuditChecklistComplete({
        receiptLegible: true,
        vendorAndDateMatch: true,
        amountAndVarianceVerified: false,
      })
    ).toBe(false);

    const completeChecklist = {
      receiptLegible: true,
      vendorAndDateMatch: true,
      amountAndVarianceVerified: true,
    };
    expect(isAuditChecklistComplete(completeChecklist)).toBe(true);

    const tx = makeTx({
      id: 'tx-200',
      date: '2026-11-10',
      activityId: 'act-55',
      approvedAmount: 3000,
      liquidatedAmount: 2800,
      amount: 2800,
      receiptNumber: 'OR-8891',
      receiptImageUrl: 'data:image/jpeg;base64,or8891',
      auditedStatus: 'Audited',
      auditedBy: 'Auditor (Maria Auditor)',
      auditedDate: '2026-11-15',
      auditChecklist: completeChecklist,
    });

    const record = buildFinancialAuditRecord(tx, 'u-auditor-1');
    expect(record.transactionId).toBe('tx-200');
    expect(record.auditorId).toBe('u-auditor-1');
    expect(record.activityId).toBe('act-55');
    expect(record.liquidationOpenedDate).toBe('2026-11-10');
    expect(record.liquidationDeadline).toBe('2026-11-30');
    expect(record.approvedAmount).toBe(3000);
    expect(record.liquidatedAmount).toBe(2800);
    expect(record.varianceAmount).toBe(200);
    expect(record.auditStatus).toBe('Audited');
    expect(record.receiptHash).toHaveLength(64);
  });
});
