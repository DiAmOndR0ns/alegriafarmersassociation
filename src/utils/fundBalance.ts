import type { FinancialTransaction, FundChannel, OrganizationFund } from '../types';

export interface FundChannelBreakdown {
  fcct: number;
  cash: number;
  collectibles: number;
  total: number;
}

export const FUND_CHANNEL_LABELS: Record<FundChannel, string> = {
  fcct: 'Savings Deposit (FCCT)',
  cash: 'Cash on Hand',
  collectibles: 'Collectibles',
};

export const FUND_CHANNEL_SHORT_LABELS: Record<FundChannel, string> = {
  fcct: 'FCCT Savings',
  cash: 'Cash on Hand',
  collectibles: 'Collectibles',
};

const round2 = (value: number): number => Math.round((Number(value) || 0) * 100) / 100;

export function normalizeFundChannel(channel?: unknown): FundChannel {
  const normalized = String(channel || '').trim().toLowerCase();
  if (normalized === 'fcct' || normalized === 'savings' || normalized === 'bank') return 'fcct';
  if (normalized === 'collectibles' || normalized === 'collectible' || normalized === 'receivable' || normalized === 'receivables') {
    return 'collectibles';
  }
  return 'cash';
}

/**
 * The initial fund is the single source of truth for a fund account.
 * The live balance is always derived from it plus the ledger, so it can never
 * drift out of sync with the transactions that produced it.
 */
export function getInitialFund(fund: Pick<OrganizationFund, 'initialFund'> & { allocatedAmount?: number }): number {
  const initial = Number(fund.initialFund);
  if (Number.isFinite(initial)) return initial;
  // Legacy records only carried `allocatedAmount`.
  const legacy = Number(fund.allocatedAmount);
  return Number.isFinite(legacy) ? legacy : 0;
}

export function hasExplicitInitialBreakdown(
  fund: Pick<OrganizationFund, 'initialFcct' | 'initialCash' | 'initialCollectibles'>
): boolean {
  return (
    Number.isFinite(Number(fund.initialFcct)) && fund.initialFcct !== undefined
  ) || (
    Number.isFinite(Number(fund.initialCash)) && fund.initialCash !== undefined
  ) || (
    Number.isFinite(Number(fund.initialCollectibles)) && fund.initialCollectibles !== undefined
  );
}

/**
 * Returns the opening channel breakdown for a fund.
 * Legacy funds without an opening split default to holding their entire initialFund in Cash on Hand.
 */
export function getInitialFundBreakdown(
  fund: Pick<OrganizationFund, 'initialFund' | 'initialFcct' | 'initialCash' | 'initialCollectibles'> & { allocatedAmount?: number }
): Omit<FundChannelBreakdown, 'total'> {
  if (hasExplicitInitialBreakdown(fund)) {
    return {
      fcct: round2(Number(fund.initialFcct) || 0),
      cash: round2(Number(fund.initialCash) || 0),
      collectibles: round2(Number(fund.initialCollectibles) || 0),
    };
  }
  return {
    fcct: 0,
    cash: round2(getInitialFund(fund)),
    collectibles: 0,
  };
}

/** Matches a transaction's `fundSource` label ("CODE (Name)") to a registered fund. */
export function findFundForSource(funds: OrganizationFund[], fundSource?: string): OrganizationFund | undefined {
  if (!fundSource?.trim()) return undefined;
  const normalized = fundSource.trim().toLowerCase();
  return funds.find(fund => {
    const code = fund.code.trim().toLowerCase();
    const name = fund.name.trim().toLowerCase();
    return normalized === code || normalized === name || normalized.startsWith(`${code} (`);
  });
}

function getFundLedgerChannelDeltas(
  fund: OrganizationFund,
  transactions: FinancialTransaction[]
): Omit<FundChannelBreakdown, 'total'> {
  const deltas = { fcct: 0, cash: 0, collectibles: 0 };
  const singleFundList = [fund];
  for (const tx of transactions) {
    if (!findFundForSource(singleFundList, tx.fundSource)) continue;
    const amount = Number(tx.amount) || 0;
    const signed = tx.type === 'income' ? amount : -amount;
    const channel = normalizeFundChannel(tx.fundChannel);
    deltas[channel] += signed;
  }
  return {
    fcct: round2(deltas.fcct),
    cash: round2(deltas.cash),
    collectibles: round2(deltas.collectibles),
  };
}

/**
 * Computes the live Savings Deposit (FCCT), Cash on Hand, and Collectibles breakdown for a single fund.
 */
export function getFundChannelBreakdown(
  fund: OrganizationFund,
  transactions: FinancialTransaction[]
): FundChannelBreakdown {
  const opening = getInitialFundBreakdown(fund);
  const deltas = getFundLedgerChannelDeltas(fund, transactions);
  const fcct = round2(opening.fcct + deltas.fcct);
  const cash = round2(opening.cash + deltas.cash);
  const collectibles = round2(opening.collectibles + deltas.collectibles);
  return {
    fcct,
    cash,
    collectibles,
    total: round2(fcct + cash + collectibles),
  };
}

/**
 * Sums Savings Deposit (FCCT), Cash on Hand, and Collectibles across all funds.
 */
export function getTotalChannelBreakdown(
  funds: OrganizationFund[],
  transactions: FinancialTransaction[]
): FundChannelBreakdown {
  let fcct = 0;
  let cash = 0;
  let collectibles = 0;
  for (const fund of funds) {
    const b = getFundChannelBreakdown(fund, transactions);
    fcct += b.fcct;
    cash += b.cash;
    collectibles += b.collectibles;
  }
  const roundedFcct = round2(fcct);
  const roundedCash = round2(cash);
  const roundedCollectibles = round2(collectibles);
  return {
    fcct: roundedFcct,
    cash: roundedCash,
    collectibles: roundedCollectibles,
    total: round2(roundedFcct + roundedCash + roundedCollectibles),
  };
}

/**
 * Moves an amount between two channels inside the same fund (e.g., Cash on Hand -> Savings Deposit FCCT,
 * or Collectibles -> Cash on Hand) without altering the fund's total initialFund or live balance.
 */
export function applyFundChannelTransfer(
  fund: OrganizationFund,
  fromChannel: FundChannel,
  toChannel: FundChannel,
  amount: number
): OrganizationFund {
  const cleanAmount = round2(Math.max(0, Number(amount) || 0));
  if (cleanAmount <= 0 || fromChannel === toChannel) return fund;

  const opening = getInitialFundBreakdown(fund);
  const nextOpening = { ...opening };
  nextOpening[fromChannel] = round2(nextOpening[fromChannel] - cleanAmount);
  nextOpening[toChannel] = round2(nextOpening[toChannel] + cleanAmount);

  return {
    ...fund,
    initialFcct: nextOpening.fcct,
    initialCash: nextOpening.cash,
    initialCollectibles: nextOpening.collectibles,
    lastUpdated: new Date().toISOString().split('T')[0],
  };
}

/**
 * Reconciles a fund's live Savings Deposit (FCCT), Cash on Hand, and Collectibles amounts to exact target values
 * by computing the matching opening channel offsets relative to the fund's ledger transactions.
 */
export function reconcileFundBreakdown(
  fund: OrganizationFund,
  transactions: FinancialTransaction[],
  target: { fcct: number; cash: number; collectibles: number }
): OrganizationFund {
  const deltas = getFundLedgerChannelDeltas(fund, transactions);
  const targetFcct = round2(Number(target.fcct) || 0);
  const targetCash = round2(Number(target.cash) || 0);
  const targetCollectibles = round2(Number(target.collectibles) || 0);

  return {
    ...fund,
    initialFcct: round2(targetFcct - deltas.fcct),
    initialCash: round2(targetCash - deltas.cash),
    initialCollectibles: round2(targetCollectibles - deltas.collectibles),
    savingsDepositFcct: targetFcct,
    cashOnHand: targetCash,
    collectibles: targetCollectibles,
    lastUpdated: new Date().toISOString().split('T')[0],
  };
}

/**
 * Recomputes every fund's live balance from its initial fund and the ledger.
 * Income adds, expenses subtract. Overspending is shown as a negative balance
 * rather than being silently clamped to zero.
 */
export function computeFundBalances(
  funds: OrganizationFund[],
  transactions: FinancialTransaction[]
): OrganizationFund[] {
  const deltas = new Map<string, { total: number; fcct: number; cash: number; collectibles: number; hasChannelTx: boolean }>();
  for (const tx of transactions) {
    const fund = findFundForSource(funds, tx.fundSource);
    if (!fund) continue;
    const amount = Number(tx.amount) || 0;
    const signed = tx.type === 'income' ? amount : -amount;
    const channel = normalizeFundChannel(tx.fundChannel);
    const entry = deltas.get(fund.id) || { total: 0, fcct: 0, cash: 0, collectibles: 0, hasChannelTx: false };
    entry.total += signed;
    entry[channel] += signed;
    if (tx.fundChannel) entry.hasChannelTx = true;
    deltas.set(fund.id, entry);
  }

  return funds.map(fund => {
    const initial = getInitialFund(fund);
    const entry = deltas.get(fund.id);
    const balance = round2(initial + (entry?.total || 0));

    const tracksChannels =
      hasExplicitInitialBreakdown(fund) ||
      fund.savingsDepositFcct !== undefined ||
      fund.cashOnHand !== undefined ||
      fund.collectibles !== undefined ||
      Boolean(entry?.hasChannelTx);

    if (!tracksChannels) {
      return fund.currentBalance === balance ? fund : { ...fund, currentBalance: balance };
    }

    const opening = getInitialFundBreakdown(fund);
    const nextFcct = round2(opening.fcct + (entry?.fcct || 0));
    const nextCash = round2(opening.cash + (entry?.cash || 0));
    const nextCollectibles = round2(opening.collectibles + (entry?.collectibles || 0));

    if (
      fund.currentBalance === balance &&
      fund.savingsDepositFcct === nextFcct &&
      fund.cashOnHand === nextCash &&
      fund.collectibles === nextCollectibles
    ) {
      return fund;
    }

    return {
      ...fund,
      currentBalance: balance,
      savingsDepositFcct: nextFcct,
      cashOnHand: nextCash,
      collectibles: nextCollectibles,
    };
  });
}

/** Total of all initial funds — the association's starting capital. */
export function getTotalInitialFund(funds: OrganizationFund[]): number {
  return funds.reduce((total, fund) => total + getInitialFund(fund), 0);
}

/** Total of all live balances. */
export function getTotalCurrentBalance(funds: OrganizationFund[]): number {
  return funds.reduce((total, fund) => total + (Number(fund.currentBalance) || 0), 0);
}
