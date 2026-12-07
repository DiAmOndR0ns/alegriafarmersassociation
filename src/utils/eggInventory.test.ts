import { describe, expect, it } from 'vitest';
import { EggHarvestLog, IgpSale } from '../types';
import {
  computeEggCollectionAnalytics,
  extractEggSizeBreakdownFromRow,
  extractEggSizePricesFromRow,
  formatEggPriceDisplay,
  formatEggSizeBreakdown,
  getAvailableEggCount,
  getAvailableEggsBySize,
  getEggSizePrice,
  getTotalAvailableEggCount,
  hasConfiguredEggPrice,
  sanitizeEggSizePrices
} from './eggInventory';

const harvest = (id: string, eggCount: number, status: EggHarvestLog['status'] = 'Signed'): EggHarvestLog => ({
  id,
  produce: 'Poultry Raising (RTL)',
  date: '2026-11-03',
  time: '08:00',
  collectedBy: 'AFA Member',
  eggCount,
  status
});

const sale = (id: string, quantity: number, stage: IgpSale['stage'] = 'Eggs'): IgpSale => ({
  id,
  produce: 'Poultry Raising (RTL)',
  date: '2026-11-03',
  stage,
  quantity,
  revenue: quantity * 5,
  recordedBy: 'Treasurer'
});

describe('getAvailableEggCount', () => {
  it('deducts egg sales from verified harvest inventory', () => {
    expect(getAvailableEggCount([harvest('h1', 300)], [sale('s1', 100)], 'Poultry Raising (RTL)')).toBe(200);
  });

  it('counts Audited (and legacy Signed) harvests as available stock while excluding Pending Audit and Returned', () => {
    expect(getAvailableEggCount([
      harvest('h1', 100, 'Pending Audit'),
      harvest('h2', 75, 'Returned'),
      harvest('h3', 40, 'Audited'),
      harvest('h4', 60, 'Signed')
    ], [], 'Poultry Raising (RTL)')).toBe(100);
  });

  it('does not deduct poultry birds sold from egg inventory', () => {
    expect(getAvailableEggCount([harvest('h1', 300)], [sale('s1', 12, 'RTL')], 'Poultry Raising (RTL)')).toBe(300);
  });

  it('does not deduct other poultry income from egg inventory', () => {
    expect(getAvailableEggCount([harvest('h1', 300)], [sale('s1', 12, 'Other')], 'Poultry Raising (RTL)')).toBe(300);
  });

  it('treats legacy general poultry sales as egg sales', () => {
    expect(getAvailableEggCount([harvest('h1', 300)], [sale('s1', 100, 'General')], 'Poultry Raising (RTL)')).toBe(200);
  });

  it('excludes the edited sale when recalculating available eggs', () => {
    expect(getAvailableEggCount([harvest('h1', 300)], [sale('s1', 100)], 'Poultry Raising (RTL)', 's1')).toBe(300);
  });

  it('links harvests with blank or legacy produce names to custom RTL/poultry projects', () => {
    const blankProduceHarvest: EggHarvestLog = { ...harvest('h-blank', 120, 'Signed'), produce: undefined };
    const customProduceHarvest: EggHarvestLog = { ...harvest('h-custom', 80, 'Signed'), produce: 'RTL Chickens (Poultry / Eggs)' };
    expect(getAvailableEggCount([blankProduceHarvest, customProduceHarvest], [], 'RTL Chickens (Poultry / Eggs)')).toBe(200);
    expect(getTotalAvailableEggCount([blankProduceHarvest, customProduceHarvest], [])).toBe(200);
  });

  it('tracks and deducts segregated egg sizes (Small, Medium, Large, Extra Large (XL), Jumbo)', () => {
    const segregatedHarvest: EggHarvestLog = {
      ...harvest('h-seg', 95, 'Signed'),
      sizeBreakdown: {
        'Small': 15,
        'Medium': 30,
        'Large': 30,
        'Extra Large (XL)': 15,
        'Jumbo': 5,
      }
    };
    const largeSale: IgpSale = {
      ...sale('s-large', 12, 'Eggs'),
      eggSize: 'Large'
    };

    const stock = getAvailableEggsBySize([segregatedHarvest], [largeSale], 'Poultry Raising (RTL)');
    expect(stock.bySize['Large']).toBe(18);
    expect(stock.bySize['Medium']).toBe(30);
    expect(stock.total).toBe(83);
    expect(formatEggSizeBreakdown(segregatedHarvest.sizeBreakdown)).toBe(
      'S: 15 • M: 30 • L: 30 • XL: 15 • Jumbo: 5'
    );
  });

  it('sanitizes and formats per-size egg prices', () => {
    const prices = sanitizeEggSizePrices({
      Small: '170',
      Medium: 185,
      Large: 200,
      'Extra Large (XL)': 215,
      Jumbo: 230
    });
    expect(prices).toEqual({
      Small: 170,
      Medium: 185,
      Large: 200,
      'Extra Large (XL)': 215,
      Jumbo: 230
    });
    expect(hasConfiguredEggPrice({ price: 0, eggSizePrices: prices })).toBe(true);
    expect(getEggSizePrice({ price: 200, eggSizePrices: prices }, 'Small')).toBe(170);
    expect(formatEggPriceDisplay({ price: 200, eggSizePrices: prices })).toBe('₱170–₱230');
    expect(formatEggPriceDisplay({ price: 200 })).toBe('₱200');
  });

  it('extracts egg size breakdown and prices from segmented database columns', () => {
    expect(
      extractEggSizeBreakdownFromRow({
        small_count: 4,
        medium_count: 8,
        large_count: 0,
        xl_count: 10,
        jumbo_count: 10
      })
    ).toEqual({
      Small: 4,
      Medium: 8,
      'Extra Large (XL)': 10,
      Jumbo: 10
    });

    expect(
      extractEggSizePricesFromRow({
        small_price: 170,
        medium_price: 185,
        large_price: 200,
        xl_price: 215,
        jumbo_price: 230
      })
    ).toEqual({
      Small: 170,
      Medium: 185,
      Large: 200,
      'Extra Large (XL)': 215,
      Jumbo: 230
    });
  });

  it('does not let an older orphaned egg sale deduct from newer egg harvests recorded on later dates', () => {
    const oldOrphanedSale: IgpSale = {
      ...sale('s-old-nov26', 30, 'Eggs'),
      date: '2026-11-26'
    };
    const newSegregatedHarvest: EggHarvestLog = {
      ...harvest('h-new-nov28', 5, 'Signed'),
      date: '2026-11-28',
      sizeBreakdown: {
        'Small': 1,
        'Medium': 1,
        'Large': 1,
        'Extra Large (XL)': 1,
        'Jumbo': 1
      }
    };

    const stock = getAvailableEggsBySize([newSegregatedHarvest], [oldOrphanedSale], 'Poultry Raising (RTL)');
    expect(stock.total).toBe(5);
    expect(stock.bySize).toEqual({
      'Small': 1,
      'Medium': 1,
      'Large': 1,
      'Extra Large (XL)': 1,
      'Jumbo': 1,
      'Cracked / Slightly Broken': 0
    });
    expect(getAvailableEggCount([newSegregatedHarvest], [oldOrphanedSale], 'Poultry Raising (RTL)')).toBe(5);
    expect(getTotalAvailableEggCount([newSegregatedHarvest], [oldOrphanedSale])).toBe(5);
  });

  it('tracks Cracked / Slightly Broken eggs separately and supports discounted pricing', () => {
    const h: EggHarvestLog = {
      ...harvest('h-cracked', 56, 'Signed'),
      sizeBreakdown: {
        'Medium': 50,
        'Cracked / Slightly Broken': 6
      }
    };
    const crackedSale: IgpSale = {
      ...sale('s-cracked', 4, 'Eggs'),
      eggSize: 'Cracked / Slightly Broken',
      revenue: 16
    };

    const stock = getAvailableEggsBySize([h], [crackedSale], 'Poultry Raising (RTL)');
    expect(stock.bySize['Medium']).toBe(50);
    expect(stock.bySize['Cracked / Slightly Broken']).toBe(2);
    expect(stock.total).toBe(52);
    expect(formatEggSizeBreakdown(h.sizeBreakdown)).toBe('M: 50 • Cracked: 6');

    const prices = sanitizeEggSizePrices({ Medium: 185, 'Cracked / Slightly Broken': 90 });
    expect(prices).toEqual({ Medium: 185, 'Cracked / Slightly Broken': 90 });
    expect(getEggSizePrice({ price: 185, eggSizePrices: prices }, 'Cracked / Slightly Broken')).toBe(90);
    expect(extractEggSizePricesFromRow({ medium_price: 185, cracked_price: 90 })).toEqual({
      Medium: 185,
      'Cracked / Slightly Broken': 90
    });
    expect(extractEggSizeBreakdownFromRow({ medium_count: 50, cracked_count: 6 })).toEqual({
      Medium: 50,
      'Cracked / Slightly Broken': 6
    });
  });
});

describe('computeEggCollectionAnalytics', () => {
  it('computes per-size stock, cracked rate, pending batch totals, and daily harvests', () => {
    const harvests: EggHarvestLog[] = [
      {
        ...harvest('h1', 100, 'Audited'),
        date: '2026-12-01',
        sizeBreakdown: { Small: 10, Medium: 40, Large: 30, 'Extra Large (XL)': 10, Jumbo: 5, 'Cracked / Slightly Broken': 5 }
      },
      {
        ...harvest('h2', 60, 'Audited'),
        date: '2026-12-06',
        sizeBreakdown: { Medium: 30, Large: 25, 'Cracked / Slightly Broken': 5 }
      },
      {
        ...harvest('h3', 45, 'Pending Audit'),
        date: '2026-12-06',
        sizeBreakdown: { Medium: 20, Large: 25 }
      },
      {
        ...harvest('h4', 30, 'Returned'),
        date: '2026-12-06',
        sizeBreakdown: { Small: 30 }
      }
    ];

    const sales: IgpSale[] = [
      { ...sale('s1', 20, 'Eggs'), date: '2026-12-02', eggSize: 'Medium' },
      { ...sale('s2', 5, 'Eggs'), date: '2026-12-06', eggSize: 'Cracked / Slightly Broken' },
      { ...sale('s3', 10, 'Eggs'), date: '2026-12-06', eggSize: 'Large', isArchived: true }
    ];

    const analytics = computeEggCollectionAnalytics(harvests, sales, { rangeDays: 14, includePendingInDaily: true });

    expect(analytics.totalVerifiedHarvested).toBe(160);
    expect(analytics.totalSold).toBe(25);
    expect(analytics.availableTotal).toBe(135);
    expect(analytics.availableTrays).toBe(4);
    expect(analytics.availableLoose).toBe(15);
    expect(analytics.pendingBatchCount).toBe(1);
    expect(analytics.pendingEggsTotal).toBe(45);
    expect(analytics.returnedBatchCount).toBe(1);
    expect(analytics.crackedCount).toBe(10);
    expect(analytics.crackedRatePct).toBeCloseTo(6.25, 2);

    const mediumRow = analytics.sizeRows.find((r) => r.size === 'Medium');
    expect(mediumRow).toMatchObject({ harvested: 70, sold: 20, available: 50, trays: 1, looseEggs: 20 });

    const crackedRow = analytics.sizeRows.find((r) => r.size === 'Cracked / Slightly Broken');
    expect(crackedRow).toMatchObject({ harvested: 10, sold: 5, available: 5 });

    // Daily breakdown excludes Returned eggs from daily totals, includes Pending when enabled
    expect(analytics.dailyHarvests).toHaveLength(2);
    const dec6 = analytics.dailyHarvests.find((d) => d.date === '2026-12-06');
    expect(dec6?.totalEggs).toBe(105);
    expect(dec6?.verifiedCount).toBe(1);
    expect(dec6?.pendingCount).toBe(1);
    expect(dec6?.returnedCount).toBe(1);
    expect(dec6?.bySize['Medium']).toBe(50);

    // Verified-only daily toggle excludes Pending Audit batches
    const verifiedOnly = computeEggCollectionAnalytics(harvests, sales, { rangeDays: 14, includePendingInDaily: false });
    const dec6Verified = verifiedOnly.dailyHarvests.find((d) => d.date === '2026-12-06');
    expect(dec6Verified?.totalEggs).toBe(60);
    expect(dec6Verified?.pendingCount).toBe(0);
  });

  it('filters daily harvest history by rangeDays relative to latest harvest date and builds continuous dailySeries', () => {
    const harvests: EggHarvestLog[] = [
      { ...harvest('h-old', 80, 'Audited'), date: '2026-11-01', sizeBreakdown: { Large: 80 } },
      { ...harvest('h-new', 90, 'Audited'), date: '2026-12-06', sizeBreakdown: { Large: 90 } },
      { ...harvest('h-pend', 30, 'Pending Audit'), date: '2026-12-06', sizeBreakdown: { Medium: 30 } }
    ];

    const last7 = computeEggCollectionAnalytics(harvests, [], { rangeDays: 7, statusFilter: 'verified' });
    expect(last7.dailyHarvests.map((d) => d.date)).toEqual(['2026-12-06']);
    expect(last7.dailySeries).toHaveLength(7);
    expect(last7.periodHarvestedTotal).toBe(90);

    const pendingOnly = computeEggCollectionAnalytics(harvests, [], { rangeDays: 14, statusFilter: 'pending' });
    expect(pendingOnly.dailySeries).toHaveLength(14);
    expect(pendingOnly.periodHarvestedTotal).toBe(30);
    expect(pendingOnly.sizeRows.find((r) => r.size === 'Medium')?.periodHarvested).toBe(30);

    const all = computeEggCollectionAnalytics(harvests, [], { rangeDays: 'all', statusFilter: 'all' });
    expect(all.dailyHarvests.map((d) => d.date)).toEqual(['2026-11-01', '2026-12-06']);
    expect(all.periodHarvestedTotal).toBe(200);
  });
});
