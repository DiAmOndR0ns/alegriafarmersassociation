import { EGG_SIZES, EggHarvestLog, EggSize, EggSizeBreakdown, EggSizePrices, IgpSale } from '../types';

const LEGACY_POULTRY_PRODUCE = 'Poultry Raising (RTL)';

export { EGG_SIZES };

export const EGG_SIZE_SHORT_LABELS: Record<EggSize, string> = {
  'Small': 'S',
  'Medium': 'M',
  'Large': 'L',
  'Extra Large (XL)': 'XL',
  'Jumbo': 'Jumbo',
  'Cracked / Slightly Broken': 'Cracked',
};

export function normalizeEggSize(value: unknown): EggSize | undefined {
  if (typeof value !== 'string') return undefined;
  const clean = value.trim().toLowerCase();
  if (!clean) return undefined;
  if (clean === 'small' || clean === 's') return 'Small';
  if (clean === 'medium' || clean === 'm') return 'Medium';
  if (clean === 'large' || clean === 'l') return 'Large';
  if (clean === 'extra large (xl)' || clean === 'extra large' || clean === 'xl' || clean === 'x-large') return 'Extra Large (XL)';
  if (clean === 'jumbo') return 'Jumbo';
  if (
    clean === 'cracked / slightly broken' ||
    clean === 'cracked' ||
    clean === 'slightly broken' ||
    clean === 'broken' ||
    clean === 'cracked eggs'
  ) {
    return 'Cracked / Slightly Broken';
  }
  return EGG_SIZES.find((size) => size.toLowerCase() === clean);
}

export function sanitizeEggSizeBreakdown(raw: unknown): EggSizeBreakdown | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const result: EggSizeBreakdown = {};
  let hasPositive = false;
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    const size = normalizeEggSize(key);
    if (!size) continue;
    const count = Math.max(0, Math.floor(Number(val) || 0));
    if (count > 0) {
      result[size] = (result[size] || 0) + count;
      hasPositive = true;
    }
  }
  return hasPositive ? result : undefined;
}

export function sumEggSizeBreakdown(breakdown?: EggSizeBreakdown): number {
  if (!breakdown) return 0;
  return EGG_SIZES.reduce((sum, size) => sum + Math.max(0, Math.floor(Number(breakdown[size]) || 0)), 0);
}

export function extractEggSizeBreakdownFromRow(row: Record<string, unknown> | null | undefined): EggSizeBreakdown | undefined {
  if (!row || typeof row !== 'object') return undefined;
  const fromColumns: EggSizeBreakdown = {};
  let hasColumnValue = false;
  const columnMap: Array<[EggSize, string]> = [
    ['Small', 'small_count'],
    ['Medium', 'medium_count'],
    ['Large', 'large_count'],
    ['Extra Large (XL)', 'xl_count'],
    ['Jumbo', 'jumbo_count'],
    ['Cracked / Slightly Broken', 'cracked_count']
  ];
  for (const [size, col] of columnMap) {
    const val = Math.max(0, Math.floor(Number(row[col]) || 0));
    if (val > 0) {
      fromColumns[size] = val;
      hasColumnValue = true;
    }
  }
  if (hasColumnValue) return fromColumns;
  return sanitizeEggSizeBreakdown(row.size_breakdown ?? row.sizeBreakdown);
}

export function extractEggSizePricesFromRow(row: Record<string, unknown> | null | undefined): EggSizePrices | undefined {
  if (!row || typeof row !== 'object') return undefined;
  const fromColumns: EggSizePrices = {};
  let hasColumnValue = false;
  const columnMap: Array<[EggSize, string]> = [
    ['Small', 'small_price'],
    ['Medium', 'medium_price'],
    ['Large', 'large_price'],
    ['Extra Large (XL)', 'xl_price'],
    ['Jumbo', 'jumbo_price'],
    ['Cracked / Slightly Broken', 'cracked_price']
  ];
  for (const [size, col] of columnMap) {
    const val = Math.round((Number(row[col]) || 0) * 100) / 100;
    if (Number.isFinite(val) && val > 0) {
      fromColumns[size] = val;
      hasColumnValue = true;
    }
  }
  const fromJson = sanitizeEggSizePrices(row.egg_size_prices ?? row.eggSizePrices);
  if (hasColumnValue) {
    return { ...(fromJson || {}), ...fromColumns };
  }
  return fromJson;
}

export function formatEggSizeBreakdown(breakdown?: EggSizeBreakdown): string {
  if (!breakdown) return '';
  const parts: string[] = [];
  for (const size of EGG_SIZES) {
    const count = Math.max(0, Math.floor(Number(breakdown[size]) || 0));
    if (count > 0) {
      parts.push(`${EGG_SIZE_SHORT_LABELS[size]}: ${count}`);
    }
  }
  return parts.join(' • ');
}

export function sanitizeEggSizePrices(raw: unknown): EggSizePrices | undefined {
  let obj: unknown = raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      obj = JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return undefined;
  const result: EggSizePrices = {};
  let hasPositive = false;
  for (const [key, val] of Object.entries(obj as Record<string, unknown>)) {
    const size = normalizeEggSize(key);
    if (!size) continue;
    const price = Math.round((Number(val) || 0) * 100) / 100;
    if (Number.isFinite(price) && price > 0) {
      result[size] = price;
      hasPositive = true;
    }
  }
  return hasPositive ? result : undefined;
}

export function hasConfiguredEggPrice(product: { price?: number; eggSizePrices?: EggSizePrices }): boolean {
  if (Number.isFinite(product.price) && Number(product.price) > 0) return true;
  const sizePrices = sanitizeEggSizePrices(product.eggSizePrices);
  return Boolean(sizePrices && EGG_SIZES.some((size) => (sizePrices[size] || 0) > 0));
}

export function getEggSizePrice(
  product: { price?: number; eggSizePrices?: EggSizePrices },
  size: EggSize
): number | undefined {
  const sizePrices = sanitizeEggSizePrices(product.eggSizePrices);
  const specific = sizePrices?.[size];
  if (typeof specific === 'number' && Number.isFinite(specific) && specific > 0) {
    return specific;
  }
  const base = Number(product.price || 0);
  return Number.isFinite(base) && base > 0 ? base : undefined;
}

export function formatEggPriceDisplay(
  product: { price?: number; eggSizePrices?: EggSizePrices },
  prefix = '₱'
): string {
  const sizePrices = sanitizeEggSizePrices(product.eggSizePrices);
  const configured = sizePrices
    ? EGG_SIZES.map((s) => sizePrices[s]).filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
    : [];
  if (configured.length > 0) {
    const min = Math.min(...configured);
    const max = Math.max(...configured);
    if (min !== max) {
      return `${prefix}${min.toLocaleString()}–${prefix}${max.toLocaleString()}`;
    }
    return `${prefix}${min.toLocaleString()}`;
  }
  return `${prefix}${Number(product.price || 0).toLocaleString()}`;
}

export function extractEggSizeFromStage(stage?: string): EggSize | undefined {
  if (!stage) return undefined;
  const match = stage.match(/^Eggs\s*\((.+)\)$/i);
  if (match) return normalizeEggSize(match[1]);
  return undefined;
}

export function resolveSaleEggSize(sale: IgpSale): EggSize | undefined {
  return normalizeEggSize(sale.eggSize) || extractEggSizeFromStage(sale.stage);
}

export const isEggCatalogProduct = (product: { name: string; cebName?: string }) =>
  /\beggs?\b|\bitlog\b/i.test(`${product.name} ${product.cebName || ''}`);

export const isPoultryProduceName = (produce?: string) =>
  Boolean(produce && /poultry|rtl|manok|chicken|egg|layer/i.test(produce));

const isVerifiedHarvest = (harvest: EggHarvestLog) =>
  harvest.status === 'Audited' || harvest.status === 'Signed';

export const isEggSaleStage = (stage?: string) =>
  stage === 'Eggs' || stage === 'General' || stage === undefined || Boolean(stage && /^Eggs\s*\(.+\)$/i.test(stage));

const isEggSale = (sale: IgpSale) =>
  isEggSaleStage(sale.stage);

function matchesEggProduce(recordProduce: string | undefined, targetProduce: string): boolean {
  const cleanRecord = (recordProduce || '').trim();
  const cleanTarget = (targetProduce || '').trim();
  if (!cleanTarget) return true;
  if (cleanRecord && cleanRecord.toLowerCase() === cleanTarget.toLowerCase()) return true;
  // Legacy harvests/sales saved with blank produce (or the old default 'Poultry Raising (RTL)')
  // belong to the active poultry/RTL project when the association uses a custom poultry name.
  if (isPoultryProduceName(cleanTarget) && (!cleanRecord || cleanRecord === LEGACY_POULTRY_PRODUCE)) {
    return true;
  }
  return false;
}

export function getAvailableEggCount(
  harvests: EggHarvestLog[],
  sales: IgpSale[],
  produce: string,
  excludeSaleId?: string
): number {
  return getAvailableEggsBySize(harvests, sales, produce, excludeSaleId).total;
}

export function getAvailableEggsBySize(
  harvests: EggHarvestLog[],
  sales: IgpSale[],
  produce: string = '',
  excludeSaleId?: string
): { bySize: Record<EggSize, number>; unsegregated: number; total: number } {
  const bySize: Record<EggSize, number> = {
    'Small': 0,
    'Medium': 0,
    'Large': 0,
    'Extra Large (XL)': 0,
    'Jumbo': 0,
    'Cracked / Slightly Broken': 0,
  };
  let unsegregated = 0;
  const hasTargetProduce = Boolean(produce && produce.trim());

  const matchingHarvests = harvests.filter((harvest) => {
    if (!isVerifiedHarvest(harvest)) return false;
    if (hasTargetProduce && !matchesEggProduce(harvest.produce, produce)) return false;
    return true;
  });

  const matchingSales = sales.filter((sale) => {
    if (sale.id === excludeSaleId || !isEggSale(sale)) return false;
    if (hasTargetProduce) {
      if (!matchesEggProduce(sale.produce, produce)) return false;
    } else if (sale.produce && !isPoultryProduceName(sale.produce)) {
      return false;
    }
    return true;
  });

  // Group harvests and sales chronologically by date (YYYY-MM-DD) so that an older sale
  // whose original harvest was deleted cannot carry a negative deficit forward and swallow
  // newly recorded harvests from later dates.
  const normalizeDateKey = (dateStr?: string) => {
    const clean = (dateStr || '').trim().slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(clean) ? clean : '0000-00-00';
  };

  const allDates = Array.from(
    new Set([
      ...matchingHarvests.map((h) => normalizeDateKey(h.date)),
      ...matchingSales.map((s) => normalizeDateKey(s.date))
    ])
  ).sort((a, b) => a.localeCompare(b));

  for (const dateKey of allDates) {
    // 1. Add all verified harvests recorded on this date
    for (const harvest of matchingHarvests) {
      if (normalizeDateKey(harvest.date) !== dateKey) continue;
      const totalHarvest = Math.max(0, Math.floor(Number(harvest.eggCount) || 0));
      const breakdown = sanitizeEggSizeBreakdown(harvest.sizeBreakdown);
      if (breakdown) {
        let categorized = 0;
        for (const size of EGG_SIZES) {
          const c = Math.max(0, Math.floor(Number(breakdown[size]) || 0));
          bySize[size] += c;
          categorized += c;
        }
        if (totalHarvest > categorized) {
          unsegregated += totalHarvest - categorized;
        }
      } else {
        unsegregated += totalHarvest;
      }
    }

    // 2. Deduct all egg sales recorded on this date, clamping at 0 for this date
    let unsegregatedSoldOnDate = 0;
    for (const sale of matchingSales) {
      if (normalizeDateKey(sale.date) !== dateKey) continue;
      const qty = Math.max(0, Math.floor(Number(sale.quantity) || 0));
      if (qty <= 0) continue;
      const saleSize = resolveSaleEggSize(sale);
      if (saleSize) {
        if (bySize[saleSize] >= qty) {
          bySize[saleSize] -= qty;
        } else {
          const deficit = qty - bySize[saleSize];
          bySize[saleSize] = 0;
          unsegregatedSoldOnDate += deficit;
        }
      } else {
        unsegregatedSoldOnDate += qty;
      }
    }

    if (unsegregatedSoldOnDate > 0) {
      if (unsegregated >= unsegregatedSoldOnDate) {
        unsegregated -= unsegregatedSoldOnDate;
      } else {
        let remainingToDeduct = unsegregatedSoldOnDate - unsegregated;
        unsegregated = 0;
        for (const size of EGG_SIZES) {
          if (remainingToDeduct <= 0) break;
          const deduct = Math.min(bySize[size], remainingToDeduct);
          bySize[size] -= deduct;
          remainingToDeduct -= deduct;
        }
        // Any remaining deficit on this date is clamped at 0 so it never subtracts from future harvests.
      }
    }
  }

  const total = EGG_SIZES.reduce((sum, size) => sum + bySize[size], 0) + unsegregated;
  return { bySize, unsegregated, total };
}

export function getTotalAvailableEggCount(
  harvests: EggHarvestLog[],
  sales: IgpSale[],
  excludeSaleId?: string
): number {
  return getAvailableEggsBySize(harvests, sales, '', excludeSaleId).total;
}

export interface EggSizeAnalyticsRow {
  size: EggSize;
  shortLabel: string;
  harvested: number;
  periodHarvested: number;
  sold: number;
  periodSold: number;
  available: number;
  trays: number;
  looseEggs: number;
  sharePct: number;
  periodSharePct: number;
}

export interface DailyEggHarvestRow {
  date: string;
  label: string;
  batchCount: number;
  verifiedCount: number;
  pendingCount: number;
  returnedCount: number;
  totalEggs: number;
  verifiedEggs: number;
  pendingEggs: number;
  bySize: Record<EggSize, number>;
  unsegregated: number;
  collectors: string[];
}

export type EggHarvestStatusFilter = 'all' | 'verified' | 'pending';

export interface EggCollectionAnalytics {
  availableTotal: number;
  availableTrays: number;
  availableLoose: number;
  totalVerifiedHarvested: number;
  totalSold: number;
  periodHarvestedTotal: number;
  periodSoldTotal: number;
  periodBatchCount: number;
  verifiedBatchCount: number;
  pendingBatchCount: number;
  pendingEggsTotal: number;
  returnedBatchCount: number;
  latestHarvestDate: string | null;
  latestHarvestEggs: number;
  latestHarvestBatches: number;
  rangeStartDate: string | null;
  rangeEndDate: string | null;
  avgDailyHarvest: number;
  crackedCount: number;
  crackedRatePct: number;
  periodCrackedCount: number;
  periodCrackedRatePct: number;
  unsegregatedHarvested: number;
  periodUnsegregatedHarvested: number;
  unsegregatedAvailable: number;
  sizeRows: EggSizeAnalyticsRow[];
  dailyHarvests: DailyEggHarvestRow[];
  dailySeries: DailyEggHarvestRow[];
}

function normalizeEggDateKey(dateStr?: string): string {
  const clean = (dateStr || '').trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(clean) ? clean : 'Unknown';
}

function formatShortHarvestDate(dateKey: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey;
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  if (Number.isNaN(dt.getTime())) return dateKey;
  return dt.toLocaleDateString('en-US', { month: 'short', day: '2-digit' });
}

function addCalendarDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function subtractCalendarDays(dateKey: string, days: number): string {
  return addCalendarDays(dateKey, -Math.max(0, days));
}

function createEmptyDailyRow(dateKey: string): DailyEggHarvestRow {
  return {
    date: dateKey,
    label: formatShortHarvestDate(dateKey),
    batchCount: 0,
    verifiedCount: 0,
    pendingCount: 0,
    returnedCount: 0,
    totalEggs: 0,
    verifiedEggs: 0,
    pendingEggs: 0,
    bySize: {
      'Small': 0,
      'Medium': 0,
      'Large': 0,
      'Extra Large (XL)': 0,
      'Jumbo': 0,
      'Cracked / Slightly Broken': 0,
    },
    unsegregated: 0,
    collectors: [],
  };
}

export function computeEggCollectionAnalytics(
  harvests: EggHarvestLog[],
  sales: IgpSale[],
  options: {
    rangeDays?: 7 | 14 | 30 | 'all';
    includePendingInDaily?: boolean;
    statusFilter?: EggHarvestStatusFilter;
  } = {}
): EggCollectionAnalytics {
  const rangeDays = options.rangeDays ?? 14;
  const statusFilter: EggHarvestStatusFilter =
    options.statusFilter ?? (options.includePendingInDaily === false ? 'verified' : 'all');

  const activeSales = (sales || []).filter(
    (sale) =>
      !sale.isArchived &&
      isEggSale(sale) &&
      (!sale.produce || isPoultryProduceName(sale.produce))
  );

  const stock = getAvailableEggsBySize(harvests || [], activeSales, '');

  const harvestedBySize: Record<EggSize, number> = {
    'Small': 0,
    'Medium': 0,
    'Large': 0,
    'Extra Large (XL)': 0,
    'Jumbo': 0,
    'Cracked / Slightly Broken': 0,
  };
  const periodHarvestedBySize: Record<EggSize, number> = {
    'Small': 0,
    'Medium': 0,
    'Large': 0,
    'Extra Large (XL)': 0,
    'Jumbo': 0,
    'Cracked / Slightly Broken': 0,
  };
  const soldBySize: Record<EggSize, number> = {
    'Small': 0,
    'Medium': 0,
    'Large': 0,
    'Extra Large (XL)': 0,
    'Jumbo': 0,
    'Cracked / Slightly Broken': 0,
  };
  const periodSoldBySize: Record<EggSize, number> = {
    'Small': 0,
    'Medium': 0,
    'Large': 0,
    'Extra Large (XL)': 0,
    'Jumbo': 0,
    'Cracked / Slightly Broken': 0,
  };

  let totalVerifiedHarvested = 0;
  let unsegregatedHarvested = 0;
  let verifiedBatchCount = 0;
  let pendingBatchCount = 0;
  let pendingEggsTotal = 0;
  let returnedBatchCount = 0;

  const allValidHarvestDates: string[] = [];

  for (const h of harvests || []) {
    const qty = Math.max(0, Math.floor(Number(h.eggCount) || 0));
    const dk = normalizeEggDateKey(h.date);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dk)) {
      allValidHarvestDates.push(dk);
    }
    if (h.status === 'Pending Audit') {
      pendingBatchCount += 1;
      pendingEggsTotal += qty;
      continue;
    }
    if (h.status === 'Returned') {
      returnedBatchCount += 1;
      continue;
    }
    if (!isVerifiedHarvest(h)) continue;

    verifiedBatchCount += 1;
    totalVerifiedHarvested += qty;
    const breakdown = sanitizeEggSizeBreakdown(h.sizeBreakdown);
    if (breakdown) {
      let categorized = 0;
      for (const size of EGG_SIZES) {
        const c = Math.max(0, Math.floor(Number(breakdown[size]) || 0));
        harvestedBySize[size] += c;
        categorized += c;
      }
      if (qty > categorized) {
        unsegregatedHarvested += qty - categorized;
      }
    } else {
      unsegregatedHarvested += qty;
    }
  }

  allValidHarvestDates.sort((a, b) => a.localeCompare(b));
  const earliestValidDate = allValidHarvestDates.length > 0 ? allValidHarvestDates[0] : null;
  const latestValidDate = allValidHarvestDates.length > 0 ? allValidHarvestDates[allValidHarvestDates.length - 1] : null;
  const rangeEndDate = latestValidDate;
  const rangeStartDate =
    rangeEndDate && rangeDays !== 'all'
      ? subtractCalendarDays(rangeEndDate, rangeDays - 1)
      : earliestValidDate;

  const isDateInSelectedRange = (dateKey: string): boolean => {
    if (rangeDays === 'all' || !rangeStartDate) return true;
    if (dateKey === 'Unknown') return true;
    return dateKey >= rangeStartDate && (!rangeEndDate || dateKey <= rangeEndDate);
  };

  let totalSold = 0;
  let periodSoldTotal = 0;
  for (const s of activeSales) {
    const qty = Math.max(0, Math.floor(Number(s.quantity) || 0));
    if (qty <= 0) continue;
    totalSold += qty;
    const size = resolveSaleEggSize(s);
    if (size) {
      soldBySize[size] += qty;
    }
    const saleDateKey = normalizeEggDateKey(s.date);
    if (isDateInSelectedRange(saleDateKey)) {
      periodSoldTotal += qty;
      if (size) {
        periodSoldBySize[size] += qty;
      }
    }
  }

  const matchesStatusFilter = (h: EggHarvestLog): boolean => {
    if (statusFilter === 'verified') return isVerifiedHarvest(h);
    if (statusFilter === 'pending') return h.status === 'Pending Audit';
    // 'all': include verified, pending, and returned (returned excluded from egg totals)
    return true;
  };

  // Group daily harvests chronologically by date under the active status filter
  const dailyMap = new Map<string, DailyEggHarvestRow>();
  let periodHarvestedTotal = 0;
  let periodUnsegregatedHarvested = 0;
  let periodBatchCount = 0;

  for (const h of harvests || []) {
    if (!matchesStatusFilter(h)) continue;
    const isVerified = isVerifiedHarvest(h);
    const isPending = h.status === 'Pending Audit';
    const isReturned = h.status === 'Returned';

    const dateKey = normalizeEggDateKey(h.date);
    let row = dailyMap.get(dateKey);
    if (!row) {
      row = createEmptyDailyRow(dateKey);
      dailyMap.set(dateKey, row);
    }

    const qty = Math.max(0, Math.floor(Number(h.eggCount) || 0));
    row.batchCount += 1;
    if (isVerified) {
      row.verifiedCount += 1;
      row.verifiedEggs += qty;
    } else if (isPending) {
      row.pendingCount += 1;
      row.pendingEggs += qty;
    } else if (isReturned) {
      row.returnedCount += 1;
    }

    const inRange = isDateInSelectedRange(dateKey);
    if (inRange) {
      periodBatchCount += 1;
    }

    // Returned batches are tracked in counts/badges but excluded from harvest totals
    if (!isReturned) {
      row.totalEggs += qty;
      if (inRange) {
        periodHarvestedTotal += qty;
      }
      const breakdown = sanitizeEggSizeBreakdown(h.sizeBreakdown);
      if (breakdown) {
        let categorized = 0;
        for (const size of EGG_SIZES) {
          const c = Math.max(0, Math.floor(Number(breakdown[size]) || 0));
          row.bySize[size] += c;
          if (inRange) {
            periodHarvestedBySize[size] += c;
          }
          categorized += c;
        }
        if (qty > categorized) {
          row.unsegregated += qty - categorized;
          if (inRange) {
            periodUnsegregatedHarvested += qty - categorized;
          }
        }
      } else {
        row.unsegregated += qty;
        if (inRange) {
          periodUnsegregatedHarvested += qty;
        }
      }
    }

    const collector = String(h.collectedBy || '').trim();
    if (collector && !row.collectors.includes(collector)) {
      row.collectors.push(collector);
    }
  }

  const sizeRows: EggSizeAnalyticsRow[] = EGG_SIZES.map((size) => {
    const harvested = harvestedBySize[size];
    const periodHarvested = periodHarvestedBySize[size];
    const sold = soldBySize[size];
    const periodSold = periodSoldBySize[size];
    const available = stock.bySize[size] || 0;
    const trays = Math.floor(available / 30);
    const looseEggs = available % 30;
    const sharePct = totalVerifiedHarvested > 0 ? (harvested / totalVerifiedHarvested) * 100 : 0;
    const periodSharePct = periodHarvestedTotal > 0 ? (periodHarvested / periodHarvestedTotal) * 100 : 0;
    return {
      size,
      shortLabel: EGG_SIZE_SHORT_LABELS[size],
      harvested,
      periodHarvested,
      sold,
      periodSold,
      available,
      trays,
      looseEggs,
      sharePct,
      periodSharePct,
    };
  });

  const allDailySorted = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));
  const dailyHarvests = allDailySorted.filter((d) => isDateInSelectedRange(d.date));

  // Build continuous calendar-day series for 7D / 14D / 30D so switching windows always
  // visibly rescales the timeline (even when harvests occurred only on a few recent days).
  let dailySeries: DailyEggHarvestRow[] = dailyHarvests;
  if (rangeDays !== 'all' && rangeStartDate && rangeEndDate) {
    const filled: DailyEggHarvestRow[] = [];
    for (let offset = 0; offset < rangeDays; offset++) {
      const dateKey = addCalendarDays(rangeStartDate, offset);
      filled.push(dailyMap.get(dateKey) || createEmptyDailyRow(dateKey));
    }
    const unknownRow = dailyMap.get('Unknown');
    if (unknownRow) filled.push(unknownRow);
    dailySeries = filled;
  }

  const latestRow = allDailySorted.length > 0 ? allDailySorted[allDailySorted.length - 1] : null;
  const activeDailyTotals = dailyHarvests.filter((d) => d.totalEggs > 0);
  const avgDailyHarvest = activeDailyTotals.length > 0
    ? Math.round(activeDailyTotals.reduce((sum, d) => sum + d.totalEggs, 0) / activeDailyTotals.length)
    : 0;

  const crackedCount = harvestedBySize['Cracked / Slightly Broken'] || 0;
  const crackedRatePct = totalVerifiedHarvested > 0 ? (crackedCount / totalVerifiedHarvested) * 100 : 0;
  const periodCrackedCount = periodHarvestedBySize['Cracked / Slightly Broken'] || 0;
  const periodCrackedRatePct = periodHarvestedTotal > 0 ? (periodCrackedCount / periodHarvestedTotal) * 100 : 0;

  return {
    availableTotal: stock.total,
    availableTrays: Math.floor(stock.total / 30),
    availableLoose: stock.total % 30,
    totalVerifiedHarvested,
    totalSold,
    periodHarvestedTotal,
    periodSoldTotal,
    periodBatchCount,
    verifiedBatchCount,
    pendingBatchCount,
    pendingEggsTotal,
    returnedBatchCount,
    latestHarvestDate: latestRow ? latestRow.date : null,
    latestHarvestEggs: latestRow ? latestRow.totalEggs : 0,
    latestHarvestBatches: latestRow ? latestRow.batchCount : 0,
    rangeStartDate,
    rangeEndDate,
    avgDailyHarvest,
    crackedCount,
    crackedRatePct,
    periodCrackedCount,
    periodCrackedRatePct,
    unsegregatedHarvested,
    periodUnsegregatedHarvested,
    unsegregatedAvailable: stock.unsegregated,
    sizeRows,
    dailyHarvests,
    dailySeries,
  };
}
