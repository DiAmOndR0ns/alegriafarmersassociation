import { describe, expect, it } from 'vitest';
import { EggHarvestLog, IgpSale } from '../types';
import {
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
