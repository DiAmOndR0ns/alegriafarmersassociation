import { getPool, isDatabaseConfigured, ensureDatabaseSchema, gradeCodeToEggSize } from './db';
import { sendResponse } from './helper';
import {
  extractEggSizeBreakdownFromRow,
  extractEggSizePricesFromRow,
  getAvailableEggsBySize,
  getTotalAvailableEggCount,
  hasConfiguredEggPrice,
  isEggCatalogProduct,
  normalizeEggSize,
  sanitizeEggSizeBreakdown,
  sanitizeEggSizePrices,
  sumEggSizeBreakdown
} from '../utils/eggInventory';
import type { EggHarvestLog, IgpSale, PublicProduct } from '../types';

const UPCOMING_HARVEST_TAG = 'Upcoming Harvest';

export default async function handler(req: any, res: any) {
  if (req.method && req.method !== 'GET') {
    return sendResponse(res, 405, { success: false, message: 'Method not allowed.' });
  }
  const resource = req.query?.resource || new URL(req.url || '/', 'http://localhost').searchParams.get('resource');
  if (!isDatabaseConfigured()) {
    return sendResponse(res, 200, {
      success: false,
      offlineMode: true,
      storageMode: 'local',
      provider: 'Local',
      message: 'Database is not configured. Using locally saved achievements.'
    });
  }

  try {
    const pool = getPool();
    await ensureDatabaseSchema(pool).catch((err: any) => {
      console.warn('[Public achievements] Non-fatal schema check warning:', err?.message || err);
    });
    if (resource === 'products') {
      const [result, harvestsRes, salesRes, productGradePricesRes, harvestGradesRes] = await Promise.all([
        pool.query(
          `SELECT id, name, ceb_name, category, description, unit, price,
                  small_price, medium_price, large_price, xl_price, jumbo_price, cracked_price,
                  quantity_available, stock_status, farmer_name, farmer_sitio, farmer_phone,
                  contact_person, image_url, is_published
           FROM products
           WHERE is_archived IS NOT TRUE
           ORDER BY name ASC`
        ),
        pool.query(
          `SELECT id, produce, date, time, collected_by, egg_count,
                  small_count, medium_count, large_count, xl_count, jumbo_count, cracked_count, status
           FROM afa_igp_harvests`
        ).catch(() => ({ rows: [] as any[] })),
        pool.query(
          `SELECT id, produce, date, stage, egg_size, egg_grade_code, quantity, revenue, recorded_by
           FROM afa_igp_sales
           WHERE is_archived IS NOT TRUE`
        ).catch(() => ({ rows: [] as any[] })),
        pool.query(
          `SELECT product_id, grade_code, price
           FROM product_grade_prices`
        ).catch(() => ({ rows: [] as any[] })),
        pool.query(
          `SELECT harvest_id, grade_code, quantity
           FROM afa_igp_harvest_grades`
        ).catch(() => ({ rows: [] as any[] }))
      ]);

      const productPricesById = new Map<string, Partial<Record<import('../types').EggSize, number>>>();
      for (const r of productGradePricesRes.rows || []) {
        const size = gradeCodeToEggSize(r.grade_code);
        const price = Number(r.price);
        if (!r.product_id || !size || !Number.isFinite(price) || price <= 0) continue;
        const map = productPricesById.get(r.product_id) || {};
        map[size] = price;
        productPricesById.set(r.product_id, map);
      }

      const harvestGradesById = new Map<string, Partial<Record<import('../types').EggSize, number>>>();
      for (const r of harvestGradesRes.rows || []) {
        const size = gradeCodeToEggSize(r.grade_code);
        const qty = Math.max(0, Math.floor(Number(r.quantity) || 0));
        if (!r.harvest_id || !size || qty <= 0) continue;
        const map = harvestGradesById.get(r.harvest_id) || {};
        map[size] = qty;
        harvestGradesById.set(r.harvest_id, map);
      }

      const allProducts: PublicProduct[] = result.rows.map(row => ({
        id: row.id,
        name: row.name,
        cebName: row.ceb_name,
        category: row.category,
        description: row.description,
        unit: row.unit,
        price: Number(row.price || 0),
        eggSizePrices: sanitizeEggSizePrices(productPricesById.get(row.id)) || extractEggSizePricesFromRow(row),
        quantityAvailable: row.quantity_available,
        stockStatus: row.stock_status,
        farmerName: row.farmer_name,
        farmerSitio: row.farmer_sitio,
        farmerPhone: row.farmer_phone,
        contactPerson: row.contact_person,
        imageUrl: row.image_url,
        isPublished: Boolean(row.is_published)
      }));

      const harvestMap = new Map<string, EggHarvestLog>();
      for (const row of harvestsRes.rows) {
        if (!row?.id) continue;
        const existing = harvestMap.get(row.id);
        const parsedBreakdown =
          sanitizeEggSizeBreakdown(harvestGradesById.get(row.id)) ||
          extractEggSizeBreakdownFromRow(row) ||
          existing?.sizeBreakdown;
        const breakdownTotal = sumEggSizeBreakdown(parsedBreakdown);
        const rawEggCount = Number(row.egg_count ?? existing?.eggCount ?? 0);
        harvestMap.set(row.id, {
          ...existing,
          id: row.id,
          produce: row.produce || existing?.produce || undefined,
          date: row.date || existing?.date || '',
          time: row.time || existing?.time || '',
          collectedBy: row.collected_by || existing?.collectedBy || '',
          eggCount: rawEggCount > 0 ? rawEggCount : breakdownTotal,
          sizeBreakdown: parsedBreakdown,
          status: row.status || existing?.status || 'Pending Audit'
        });
      }
      const harvests = Array.from(harvestMap.values());

      const salesMap = new Map<string, IgpSale>();
      for (const row of salesRes.rows) {
        if (!row?.id) continue;
        const existing = salesMap.get(row.id);
        salesMap.set(row.id, {
          ...existing,
          id: row.id,
          produce: row.produce || existing?.produce || undefined,
          date: row.date || existing?.date || '',
          stage: row.stage || existing?.stage || undefined,
          eggSize: gradeCodeToEggSize(row.egg_grade_code) || normalizeEggSize(row.egg_size) || existing?.eggSize,
          quantity: Number(row.quantity ?? existing?.quantity ?? 0),
          revenue: Number(row.revenue ?? existing?.revenue ?? 0),
          recordedBy: row.recorded_by || existing?.recordedBy || ''
        });
      }
      const sales = Array.from(salesMap.values());

      const eggProduct = allProducts.find(isEggCatalogProduct);
      const publishedProducts = allProducts.filter(
        product => product.isPublished && (!eggProduct || product.id !== eggProduct.id) && !isEggCatalogProduct(product)
      );

      let products: PublicProduct[] = publishedProducts;
      if (eggProduct) {
        const availableEggs = getTotalAvailableEggCount(harvests, sales);
        if (availableEggs > 0 && hasConfiguredEggPrice(eggProduct)) {
          const eggStockBySize = getAvailableEggsBySize(harvests, sales);
          products = [
            ...publishedProducts,
            {
              ...eggProduct,
              isPublished: true,
              stockStatus: 'In Stock',
              quantityAvailable: `${availableEggs.toLocaleString()} eggs available`,
              eggSizeBreakdown: eggStockBySize.bySize,
              eggSizePrices: sanitizeEggSizePrices(eggProduct.eggSizePrices),
              unsegregatedEggCount: eggStockBySize.unsegregated
            }
          ];
        } else if (eggProduct.isPublished) {
          products = [
            ...publishedProducts,
            {
              ...eggProduct,
              isPublished: true,
              stockStatus: 'Pre-Order',
              quantityAvailable: UPCOMING_HARVEST_TAG,
              eggSizeBreakdown: {
                'Small': 0,
                'Medium': 0,
                'Large': 0,
                'Extra Large (XL)': 0,
                'Jumbo': 0,
                'Cracked / Slightly Broken': 0
              },
              eggSizePrices: sanitizeEggSizePrices(eggProduct.eggSizePrices),
              unsegregatedEggCount: 0
            }
          ];
        }
      }

      return sendResponse(res, 200, { success: true, products });
    }

    const result = await pool.query(
      'SELECT id, year, title, ceb_title, description, icon FROM achievements WHERE is_archived IS NOT TRUE ORDER BY year DESC, title ASC'
    );
    const achievements = result.rows.map(row => ({
      id: row.id,
      year: row.year,
      title: row.title,
      cebTitle: row.ceb_title,
      description: row.description,
      icon: row.icon
    }));
    return sendResponse(res, 200, { success: true, achievements });
  } catch (error: any) {
    const resourceLabel = resource === 'products' ? 'products' : 'achievements';
    console.error(`[Public ${resourceLabel}] Unable to load public data:`, error?.message || error);
    return sendResponse(res, 503, {
      success: false,
      message: resource === 'products'
        ? 'The public product catalog is temporarily unavailable.'
        : 'Association achievements are temporarily unavailable.'
    });
  }
}
