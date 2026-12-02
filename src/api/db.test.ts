// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import {
  cleanDatabaseUrl,
  eggSizeToGradeCode,
  fetchAllDataFromPostgres,
  getPool,
  getTableStats,
  gradeCodeToEggSize,
  igpProjectIdForName,
  inferIgpProjectType,
  initDatabaseSchema,
  isDatabaseConfigured,
  isLoopbackDatabaseUrl,
  mergeIgpExpenses,
  saveFullStateToPostgres
} from './db';

const originalUrl = process.env.DATABASE_URL;
const originalCa = process.env.SUPABASE_CA_CERT_BASE64;

afterEach(() => {
  if (originalUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = originalUrl;
  if (originalCa === undefined) delete process.env.SUPABASE_CA_CERT_BASE64;
  else process.env.SUPABASE_CA_CERT_BASE64 = originalCa;
});

describe('isLoopbackDatabaseUrl', () => {
  it('detects local hosts in every common form', () => {
    expect(isLoopbackDatabaseUrl('postgresql://postgres:pw@localhost:5432/afa_db')).toBe(true);
    expect(isLoopbackDatabaseUrl('postgresql://postgres:pw@127.0.0.1:5432/afa_db')).toBe(true);
    expect(isLoopbackDatabaseUrl('postgresql://postgres:pw@[::1]:5432/afa_db')).toBe(true);
  });

  it('accepts hosted hosts', () => {
    expect(isLoopbackDatabaseUrl('postgresql://u:p@db.abcdefg.supabase.co:5432/postgres')).toBe(false);
    expect(isLoopbackDatabaseUrl('postgresql://u:p@aws-0-ap.pooler.supabase.com:6543/postgres')).toBe(false);
  });

  it('rejects a URL whose host merely contains the word localhost inside credentials', () => {
    expect(isLoopbackDatabaseUrl('postgresql://localhost:pw@db.abcdefg.supabase.co:5432/postgres')).toBe(false);
  });
});

describe('cleanDatabaseUrl', () => {
  it('always enables TLS and strips ssl query parameters', () => {
    const result = cleanDatabaseUrl('postgresql://u:p@aws-0-ap.pooler.supabase.com:6543/postgres?sslmode=disable&pgbouncer=true');
    expect(result.isSsl).toBe(true);
    expect(result.connectionString).not.toContain('sslmode');
    expect(result.connectionString).toContain('pgbouncer=true');
    expect(result.hostInfo).toContain('pooler.supabase.com:6543');
  });

  it('strips every TLS query parameter so the explicit ssl option wins', () => {
    // Supabase's "Connect" dialog hands out URLs ending in
    // ?sslmode=verify-full&sslrootcert=. Left in place, pg-connection-string
    // turns that into its own ssl object (ca: '') ahead of our { rejectUnauthorized: false }.
    const result = cleanDatabaseUrl(
      'postgresql://u:p@aws-1-ap.pooler.supabase.com:6543/postgres?sslmode=verify-full&sslrootcert=&sslcert=&sslkey=&ssl=true'
    );
    for (const param of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'ssl=']) {
      expect(result.connectionString).not.toContain(param);
    }
  });
});

describe('Supabase-only configuration', () => {
  it('treats a local DATABASE_URL as not configured', () => {
    process.env.DATABASE_URL = 'postgresql://postgres:pw@localhost:5432/afa_db';
    expect(isDatabaseConfigured()).toBe(false);
  });

  it('treats a hosted Supabase DATABASE_URL as configured', () => {
    process.env.DATABASE_URL = 'postgresql://u:p@aws-0-ap.pooler.supabase.com:6543/postgres';
    expect(isDatabaseConfigured()).toBe(true);
  });

  it('refuses to build a pool for a local database', () => {
    process.env.DATABASE_URL = 'postgresql://postgres:pw@localhost:5432/afa_db';
    expect(() => getPool()).toThrow(/Supabase/);
  });

  it('allows the Supabase pooler self-signed certificate when no CA is configured', () => {
    delete process.env.SUPABASE_CA_CERT_BASE64;
    process.env.DATABASE_URL = 'postgresql://u:p@aws-0-ap.pooler.supabase.com:6543/postgres';
    expect((getPool() as any).options.ssl).toEqual({ rejectUnauthorized: false });
  });

  it('verifies TLS against the configured Supabase CA certificate', () => {
    const ca = '-----BEGIN CERTIFICATE-----\nexample\n-----END CERTIFICATE-----\n';
    process.env.SUPABASE_CA_CERT_BASE64 = Buffer.from(ca).toString('base64');
    process.env.DATABASE_URL = 'postgresql://u:p@aws-1-ap.pooler.supabase.com:6543/postgres';

    // The PEM is trimmed: base64 blobs built by tooling often carry a trailing newline.
    expect((getPool() as any).options.ssl).toEqual({ rejectUnauthorized: true, ca: ca.trim() });
  });

  it('falls back to accepting the self-signed chain when the CA blob is not PEM', () => {
    // Previously this threw, which turned every request into a 503. A broken CA
    // variable must not be able to take the whole app down.
    process.env.SUPABASE_CA_CERT_BASE64 = Buffer.from('not a certificate').toString('base64');
    process.env.DATABASE_URL = 'postgresql://u:p@aws-2-ap.pooler.supabase.com:6543/postgres';

    expect((getPool() as any).options.ssl).toEqual({ rejectUnauthorized: false });
  });
});

describe('database table statistics', () => {
  it('counts all 20 application tables', async () => {
    const tableNames = [
      'users', 'members', 'meetings', 'resolutions', 'financial_transactions',
      'announcements', 'system_logs', 'afa_igp', 'afa_igp_livestocks', 'afa_igp_expenses',
      'afa_igp_harvests', 'afa_igp_sales',
      'products', 'inventory', 'activities', 'achievements', 'organization_funds',
      'delegation_requests',
      'membership_payments', 'membership_year_snapshots'
    ];
    const row = Object.fromEntries(tableNames.map(name => [name, '1']));
    const pool = {
      connect: async () => ({
        query: async () => ({ rows: [row] }),
        release: () => undefined
      })
    };

    const stats = await getTableStats(pool as any);

    expect(Object.keys(stats.tableCounts)).toHaveLength(20);
    expect(stats.tableCounts.inventory).toBe(1);
    expect(stats.tableCounts.achievements).toBe(1);
    expect(stats.tableCounts.membership_payments).toBe(1);
    expect(stats.totalRecords).toBe(20);
  });
});

describe('persisted approval and transaction fields', () => {
  it('creates and saves meeting approvals and transaction purpose fields', async () => {
    const queries: Array<{ sql: string; values?: unknown[] }> = [];
    const pool = {
      connect: async () => ({
        query: async (sql: string, values?: unknown[]) => {
          queries.push({ sql, values });
          return { rows: [], rowCount: 1 };
        },
        release: () => undefined
      })
    };

    const transaction = {
      type: 'expense',
      category: 'Equipment',
      amount: 100,
      date: '2026-11-17',
      description: 'Purchase',
      recordedBy: 'Treasurer',
      purpose: 'Association equipment',
      liquidationDeadline: '2026-12-17',
      auditedStatus: 'Unaudited'
    };

    await saveFullStateToPostgres(pool as any, {
      activities: [{
        id: 'activity-1',
        title: 'Training',
        category: 'Training',
        scheduledDate: '2026-11-17',
        scheduledTime: '10:00',
        location: 'Alegria',
        description: '',
        organizer: 'PIO',
        status: 'Scheduled'
      }],
      meetings: [{
        id: 'meeting-1',
        title: 'Quarterly Meeting',
        date: '2026-11-17',
        location: 'Alegria',
        attendanceCount: 0,
        agenda: '',
        minutes: 'Approved minutes',
        officerInCharge: 'Secretary',
        attendanceRecord: {},
        minutesApprovalStatus: 'Approved',
        approvedBy: 'President',
        approvedDate: '2026-11-17',
        approvalRemarks: 'Confirmed'
      }],
      financialTransactions: [
        { ...transaction, id: 'transaction-1', activityId: 'activity-1' },
        {
          ...transaction,
          id: 'transaction-2',
          activityId: 'deleted-activity',
          purpose: undefined,
          liquidationDeadline: undefined
        }
      ]
    });

    const meetingInsert = queries.find(query => query.sql.includes('INSERT INTO meetings ('));
    const transactionInsert = queries.find(query =>
      query.sql.includes('INSERT INTO financial_transactions (') && query.values?.[0] === 'transaction-1'
    );
    const staleTransactionInsert = queries.find(query =>
      query.sql.includes('INSERT INTO financial_transactions (') && query.values?.[0] === 'transaction-2'
    );
    expect(queries.some(query => query.sql.includes('CREATE TABLE IF NOT EXISTS inventory'))).toBe(true);
    expect(queries.some(query => query.sql.includes('financial_transactions_activity_id_fkey'))).toBe(true);
    expect(queries.some(query => query.sql.includes('inventory_catalog_product_id_fkey'))).toBe(true);
    expect(queries.some(query => query.sql.includes('ALTER TABLE afa_igp_expenses ADD COLUMN IF NOT EXISTS category TEXT'))).toBe(true);
    expect(queries.some(query => query.sql.includes("table_name = 'afa_igp_expenses' AND column_name = 'expense_data'"))).toBe(true);
    expect(queries.some(query => query.sql.includes('DROP TABLE IF EXISTS afa_igp_groups'))).toBe(true);
    expect(queries.some(query => query.sql.includes('DROP TABLE IF EXISTS afa_igp_group_members'))).toBe(true);
    expect(queries.some(query => query.sql.includes('ALTER TABLE afa_igp DROP COLUMN IF EXISTS groups'))).toBe(true);
    expect(queries.some(query => query.sql.includes('CREATE TABLE IF NOT EXISTS afa_igp_groups'))).toBe(false);
    expect(queries.some(query => query.sql.includes('CREATE TABLE IF NOT EXISTS afa_igp_harvests'))).toBe(true);
    expect(queries.some(query => query.sql.includes('CREATE TABLE IF NOT EXISTS afa_igp_sales'))).toBe(true);
    expect(queries.some(query => query.sql.includes('CREATE TABLE IF NOT EXISTS afa_igp_livestocks'))).toBe(true);
    expect(queries.some(query => query.sql.includes('DROP COLUMN IF EXISTS opening_hog_count'))).toBe(true);
    expect(queries.some(query => query.sql.includes('DROP COLUMN IF EXISTS initial_count'))).toBe(true);
    expect(queries.some(query => query.sql.includes('DROP COLUMN IF EXISTS opening_count'))).toBe(true);
    expect(queries.some(query => query.sql.includes('DROP COLUMN IF EXISTS stage_breakdown'))).toBe(true);
    expect(queries.some(query => query.sql.includes('DROP COLUMN IF EXISTS hog_stage'))).toBe(true);
    expect(queries.some(query => query.sql.includes('DROP COLUMN IF EXISTS produce_count'))).toBe(true);
    expect(queries.some(query => query.sql.includes('ALTER TABLE afa_igp DROP COLUMN IF EXISTS expenses, DROP COLUMN IF EXISTS sales, DROP COLUMN IF EXISTS chore_logs'))).toBe(true);
    expect(queries.some(query => query.sql.includes('ALTER TABLE afa_igp_expenses DROP COLUMN IF EXISTS expense_data'))).toBe(false);
    expect(queries.some(query => query.sql.includes('expense_data JSONB'))).toBe(true);
    const syncQueueMigration = queries.find(query => query.sql.includes("to_regclass('public.sync_queue')"));
    expect(syncQueueMigration?.sql).toContain("EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.sync_queue LIMIT 1)' INTO queue_has_rows");
    expect(syncQueueMigration?.sql).toContain("EXECUTE 'DROP TABLE public.sync_queue'");
    expect(queries.some(query => query.sql.includes('CREATE TABLE IF NOT EXISTS sync_queue'))).toBe(false);
    expect(meetingInsert?.sql).toContain('minutes_approval_status');
    expect(meetingInsert?.values).toContain('Approved');
    expect(meetingInsert?.values).toContain('Confirmed');
    expect(transactionInsert?.values?.[7]).toBe('activity-1');
    expect(staleTransactionInsert?.values?.[7]).toBeNull();
    expect(transactionInsert?.sql).toContain('liquidation_deadline');
    expect(transactionInsert?.sql).toContain('purpose = COALESCE(EXCLUDED.purpose, financial_transactions.purpose)');
    expect(transactionInsert?.sql).toContain('liquidation_deadline = COALESCE(EXCLUDED.liquidation_deadline, financial_transactions.liquidation_deadline)');
    expect(transactionInsert?.values).toContain('Association equipment');
    expect(transactionInsert?.values).toContain('2026-12-17');
  });
});

describe('approval-only transaction persistence', () => {
  it.each([
    {
      label: 'President approvals',
      field: 'president_approval_status',
      state: {
        financialTransactions: [{
          id: 'transaction-approval',
          presidentApprovalStatus: 'Approved',
          presidentApprovedBy: 'President',
          presidentApprovedDate: '2026-11-18'
        }],
        presidentApprovalOnly: true
      }
    },
    {
      label: 'Auditor reviews',
      field: 'audited_status',
      state: {
        financialTransactions: [{
          id: 'transaction-audit',
          auditedStatus: 'Audited',
          auditedBy: 'Auditor',
          auditedDate: '2026-11-18'
        }],
        auditorReviewOnly: true
      }
    }
  ])('updates $label without reinserting a partial transaction', async ({ state, field }) => {
    const queries: Array<{ sql: string; values?: unknown[] }> = [];
    const pool = {
      connect: async () => ({
        query: async (sql: string, values?: unknown[]) => {
          queries.push({ sql, values });
          return { rows: [], rowCount: 1 };
        },
        release: () => undefined
      })
    };

    await saveFullStateToPostgres(pool as any, state);

    expect(queries.some(query =>
      query.sql.includes('UPDATE financial_transactions SET') && query.sql.includes(field)
    )).toBe(true);
    expect(queries.some(query => query.sql.includes('INSERT INTO financial_transactions ('))).toBe(false);
  });
});

describe('IGP expense persistence', () => {
  it('uses the structured expense columns and avoids defaulting RTL stock to swine', async () => {
    const queries: Array<{ sql: string; values?: unknown[] }> = [];
    const pool = {
      connect: async () => ({
        query: async (sql: string, values?: unknown[]) => {
          queries.push({ sql, values });
          return { rows: [], rowCount: 1 };
        },
        release: () => undefined
      })
    };

    await saveFullStateToPostgres(pool as any, {
      livestockIgp: {
        produces: ['Swine Raising (Baboyan)', 'Poultry Raising (RTL)'],
        expenses: [{
          id: 'rtl-expense-1',
          date: '2026-11-17',
          category: 'RTL Pullets Stock',
          stage: 'RTL',
          quantity: 200,
          amount: 50000,
          description: 'for purchasing eggs',
          recordedBy: 'Treasurer',
          fundSource: 'AFA Allocated Fund'
        }],
        sales: [],
        eggHarvests: []
      }
    });

    const expenseInsert = queries.find(query => query.sql.includes('INSERT INTO afa_igp_expenses'));
    expect(expenseInsert?.sql).toContain('date, category, quantity, description, amount, recorded_by, fund_source, stage');
    expect(expenseInsert?.sql).toContain('expense_data');
    expect(expenseInsert?.values).toEqual([
      'rtl-expense-1',
      'Poultry Raising (RTL)',
      '2026-11-17',
      'RTL Pullets Stock',
      200,
      'for purchasing eggs',
      50000,
      'Treasurer',
      'AFA Allocated Fund',
      'RTL',
      JSON.stringify({
        id: 'rtl-expense-1',
        date: '2026-11-17',
        category: 'RTL Pullets Stock',
        stage: 'RTL',
        quantity: 200,
        amount: 50000,
        description: 'for purchasing eggs',
        recordedBy: 'Treasurer',
        fundSource: 'AFA Allocated Fund'
      })
    ]);

    const stateWrites = queries.filter(query => query.sql.includes('INSERT INTO afa_igp ('));
    expect(stateWrites).toHaveLength(1);
    expect(stateWrites[0].sql).toContain('produces');
    expect(stateWrites[0].sql).not.toContain('expenses');
  });

  it('reconstructs an IGP expense solely from its structured columns', () => {
    const expenses = mergeIgpExpenses([{
      id: 'rtl-expense-1',
      produce: 'Poultry Raising (RTL)',
      date: '2026-11-17',
      category: 'RTL Pullets Stock',
      quantity: 200,
      description: 'for purchasing eggs',
      amount: 50000,
      recorded_by: 'Treasurer',
      fund_source: 'AFA Allocated Fund',
      stage: 'RTL'
    }]);

    expect(expenses).toEqual([{
      id: 'rtl-expense-1',
      produce: 'Poultry Raising (RTL)',
      date: '2026-11-17',
      category: 'RTL Pullets Stock',
      quantity: 200,
      description: 'for purchasing eggs',
      amount: 50000,
      recordedBy: 'Treasurer',
      fundSource: 'AFA Allocated Fund',
      stage: 'RTL'
    }]);
  });

  it('returns structured expense rows even when the IGP state row is missing', async () => {
    const expenseRow = {
      id: 'orphaned-rtl-expense',
      produce: 'Poultry Raising (RTL)',
      date: '2026-11-17',
      category: 'RTL Pullets Stock',
      quantity: '200',
      description: 'for purchasing eggs',
      amount: '50000',
      recorded_by: 'Treasurer',
      fund_source: 'AFA Allocated Fund',
      stage: 'RTL'
    };
    const pool = {
      connect: async () => ({
        query: async (sql: string) => {
          if (sql.includes('FROM afa_igp_expenses')) return { rows: [expenseRow] };
          return { rows: [] };
        },
        release: () => undefined
      })
    };

    const result = await fetchAllDataFromPostgres(pool as any);

    expect(result.livestockIgp.expenses).toEqual([{
      id: 'orphaned-rtl-expense',
      produce: 'Poultry Raising (RTL)',
      date: '2026-11-17',
      category: 'RTL Pullets Stock',
      quantity: 200,
      description: 'for purchasing eggs',
      amount: 50000,
      recordedBy: 'Treasurer',
      fundSource: 'AFA Allocated Fund',
      stage: 'RTL'
    }]);
  });

  it('prefers normalized IGP rows while retaining JSON-only records as fallback', async () => {
    const pool = {
      connect: async () => ({
        query: async (sql: string) => {
          if (sql.includes("FROM afa_igp WHERE id IN")) {
            return {
              rows: [{
                id: 'main_state',
                sales: [
                  { id: 'legacy-sale', produce: 'Old project', date: '2026-01-01', hogsCount: 1, revenue: 10, recordedBy: 'Legacy' },
                  { id: 'json-only-sale', produce: 'Legacy-only project', date: '2025-12-01', hogsCount: 1, revenue: 5, recordedBy: 'Legacy' }
                ],
                chore_logs: [
                  { id: 'legacy-harvest', date: '2026-01-01', time: '08:00', collectedBy: 'Legacy', eggCount: 2, status: 'Pending Audit' },
                  { id: 'json-only-harvest', date: '2025-12-01', time: '08:00', collectedBy: 'Legacy', eggCount: 1, status: 'Pending Audit' }
                ],
                expenses: [{ id: 'legacy-expense', produce: 'Poultry Raising (RTL)', amount: 20 }]
              }]
            };
          }
          if (sql.includes('FROM afa_igp_livestocks')) return {
            rows: [
              { produce: 'Swine Raising (Baboyan)', stage: 'Fattening', head_count: 5 },
              { produce: 'Swine Raising (Baboyan)', stage: 'Gestation', head_count: 2 },
              { produce: 'Goat Raising', stage: 'Breeding', head_count: 4 },
              { produce: 'Goat Raising', stage: 'Growing', head_count: 8 }
            ]
          };
          if (sql.includes('FROM afa_igp_sales')) return {
            rows: [{
              id: 'legacy-sale', produce: 'Normalized project', date: '2026-02-01', quantity: 3, stage: 'RTL',
              revenue: '40', recorded_by: 'Normalized', notes: 'Updated'
            }]
          };
          if (sql.includes('FROM afa_igp_harvests')) return {
            rows: [{
              id: 'legacy-harvest', produce: 'Poultry Raising (RTL)', date: '2026-02-01', time: '09:00',
              collected_by: 'Normalized', egg_count: 5, status: 'Audited'
            }]
          };
          if (sql.includes('FROM afa_igp_expenses')) return { rows: [] };
          return { rows: [] };
        },
        release: () => undefined
      })
    };

    const result = await fetchAllDataFromPostgres(pool as any);

    expect(result.livestockIgp.livestockInventory).toEqual([
      { produce: 'Swine Raising (Baboyan)', stageBreakdown: { Fattening: 5, Gestation: 2 } },
      { produce: 'Goat Raising', stageBreakdown: { Breeding: 4, Growing: 8 } }
    ]);
    expect(result.livestockIgp.sales).toEqual([{
      id: 'legacy-sale',
      produce: 'Normalized project',
      date: '2026-02-01',
      quantity: 3,
      stage: 'RTL',
      revenue: 40,
      recordedBy: 'Normalized',
      notes: 'Updated'
    }, {
      id: 'json-only-sale',
      produce: 'Legacy-only project',
      date: '2025-12-01',
      quantity: 1,
      revenue: 5,
      recordedBy: 'Legacy'
    }]);
    expect(result.livestockIgp.eggHarvests[0]).toMatchObject({
      id: 'legacy-harvest',
      collectedBy: 'Normalized',
      eggCount: 5,
      status: 'Audited'
    });
    expect(result.livestockIgp.eggHarvests[1]).toMatchObject({
      id: 'json-only-harvest',
      collectedBy: 'Legacy',
      eggCount: 1
    });
    expect(result.livestockIgp.expenses).toEqual([{
      id: 'legacy-expense',
      produce: 'Poultry Raising (RTL)',
      amount: 20
    }]);
  });

  it('writes IGP sales and harvests to their normalized tables', async () => {
    const queries: Array<{ sql: string; values?: unknown[] }> = [];
    const pool = {
      connect: async () => ({
        query: async (sql: string, values?: unknown[]) => {
          queries.push({ sql, values });
          return { rows: [], rowCount: 1 };
        },
        release: () => undefined
      })
    };
    const sale = {
      id: 'sale-1',
      produce: 'Poultry Raising (RTL)',
      date: '2026-02-01',
      stage: 'RTL',
      quantity: 30,
      revenue: 1500,
      recordedBy: 'Treasurer',
      fundSource: 'AFA Fund',
      notes: 'Egg sale'
    };
    const harvest = {
      id: 'harvest-1',
      produce: 'Poultry Raising (RTL)',
      date: '2026-02-01',
      time: '08:30',
      collectedBy: 'Member One',
      eggCount: 30,
      status: 'Pending Audit' as const
    };

    await saveFullStateToPostgres(pool as any, {
      livestockIgp: {
        produces: ['Poultry Raising (RTL)'],
        livestockInventory: [
          { produce: 'Swine Raising (Baboyan)', stageBreakdown: { Fattening: 5, Gestation: 3 } },
          { produce: 'Goat Raising', stageBreakdown: { Growing: 4 } }
        ],
        expenses: [],
        sales: [sale],
        eggHarvests: [harvest]
      }
    });

    const igpInsert = queries.find(query => query.sql.includes('INSERT INTO afa_igp ('));
    const salesInsert = queries.find(query => query.sql.includes('INSERT INTO afa_igp_sales'));
    const harvestInsert = queries.find(query => query.sql.includes('INSERT INTO afa_igp_harvests'));
    const livestockInserts = queries.filter(query => query.sql.includes('INSERT INTO afa_igp_livestocks'));
    expect(igpInsert?.sql).toContain('INSERT INTO afa_igp (id, produces, closed_years)');
    expect(igpInsert?.values).toEqual(['main_state', ['Poultry Raising (RTL)'], null]);
    expect(salesInsert?.values).toEqual([
      sale.id, sale.produce, sale.date, sale.stage, sale.quantity,
      sale.revenue, sale.recordedBy, sale.fundSource, sale.notes, null
    ]);
    expect(harvestInsert?.values).toEqual([
      harvest.id, harvest.produce, harvest.date, harvest.time, harvest.collectedBy,
      harvest.eggCount, 0, 0, 0, 0, 0, 0, null, harvest.status, null, null, null, null, null, null, false
    ]);
    expect(queries.some(query => query.sql.includes('DELETE FROM afa_igp_sales'))).toBe(true);
    // Harvest logs are immutable audit records: syncing livestockIgp must never blanket-delete other harvests.
    expect(queries.some(query => query.sql.includes('DELETE FROM afa_igp_harvests'))).toBe(false);
    expect(livestockInserts.map(query => query.values)).toEqual([
      ['Swine Raising (Baboyan)', 'Fattening', 5],
      ['Swine Raising (Baboyan)', 'Gestation', 3],
      ['Goat Raising', 'Growing', 4]
    ]);
    expect(queries.some(query => query.sql.includes('DELETE FROM afa_igp_livestocks'))).toBe(true);
  });

  it('derives and uploads afa_igp_livestocks rows from stock-purchase expenses even when livestockInventory is empty', async () => {
    const queries: Array<{ sql: string; values?: unknown[] }> = [];
    const pool = {
      connect: async () => ({
        query: async (sql: string, values?: unknown[]) => {
          queries.push({ sql, values });
          return { rows: [], rowCount: 1 };
        },
        release: () => undefined
      })
    };

    await saveFullStateToPostgres(pool as any, {
      livestockIgp: {
        produces: ['Swine Raising (Baboyan)', 'RTL Chickens'],
        livestockInventory: [],
        expenses: [
          {
            id: 'exp-swine-1',
            produce: 'Swine Raising (Baboyan)',
            stage: 'Fattening',
            category: 'Piglets / Stock',
            quantity: 12,
            description: 'Initial stock',
            amount: 42000,
            date: '2026-03-10',
            recordedBy: 'Treasurer'
          },
          {
            id: 'exp-rtl-1',
            produce: 'RTL Chickens',
            stage: 'RTL',
            category: 'RTL Pullets Stock',
            quantity: 40,
            description: 'RTL pullets',
            amount: 20000,
            date: '2026-03-11',
            recordedBy: 'Treasurer'
          }
        ],
        sales: [
          {
            id: 'sale-swine-1',
            produce: 'Swine Raising (Baboyan)',
            stage: 'Fattening',
            quantity: 2,
            revenue: 15000,
            date: '2026-04-10',
            recordedBy: 'Treasurer'
          }
        ]
      }
    });

    const livestockInserts = queries.filter(query => query.sql.includes('INSERT INTO afa_igp_livestocks'));
    expect(livestockInserts.map(query => query.values)).toEqual([
      ['Swine Raising (Baboyan)', 'Fattening', 10],
      ['RTL Chickens', 'RTL', 40]
    ]);
    const livestockDelete = queries.find(query => query.sql.includes('DELETE FROM afa_igp_livestocks'));
    expect(livestockDelete?.sql).not.toContain('\\x00');
    expect(JSON.stringify(livestockDelete?.values || [])).not.toContain('\\u0000');
  });

  it('cascade-deletes linked plain Member user accounts when members or pending_members are deleted', async () => {
    const queries: Array<{ sql: string; values?: unknown[] }> = [];
    const pool = {
      connect: async () => ({
        query: async (sql: string, values?: unknown[]) => {
          queries.push({ sql, values });
          return { rows: [], rowCount: 1 };
        },
        release: () => undefined
      })
    };

    await saveFullStateToPostgres(pool as any, {
      deletedIds: {
        members: ['mem-1'],
        pendingMembers: ['pm-1']
      }
    });

    const memberUserCascade = queries.find(
      q => q.sql.includes('DELETE FROM users') && q.sql.includes('FROM members m')
    );
    const pendingUserCascade = queries.find(
      q => q.sql.includes('DELETE FROM users') && q.sql.includes('FROM pending_members pm')
    );
    expect(memberUserCascade?.values).toEqual([['mem-1']]);
    expect(pendingUserCascade?.values).toEqual([['pm-1']]);
  });
});

async function callStatusHandler() {
  const { default: statusHandler } = await import('./status');
  let payload: any;
  const res = {
    status(code: number) { this.code = code; return this; },
    json(data: any) { payload = data; return this; },
    code: 0,
  };
  await statusHandler({ method: 'GET' }, res);
  return payload;
}

describe('storage mode reporting', () => {
  it('reports Local when Supabase is not configured', async () => {
    process.env.DATABASE_URL = '';
    const payload = await callStatusHandler();

    expect(payload.storageMode).toBe('local');
    expect(payload.provider).toBe('Local');
    expect(payload.connected).toBe(false);
  });

  it('reports Local when DATABASE_URL points at localhost', async () => {
    process.env.DATABASE_URL = 'postgresql://postgres:pw@localhost:5432/afa_db';
    const payload = await callStatusHandler();

    expect(payload.storageMode).toBe('local');
    expect(payload.provider).toBe('Local');
  });

  it('reports Local when Supabase is configured but unreachable', async () => {
    // Reserved TEST-NET-1 address: never routable, so the connection attempt fails.
    process.env.DATABASE_URL = 'postgresql://u:p@192.0.2.1:6543/postgres';
    const payload = await callStatusHandler();

    expect(payload.connected).toBe(false);
    expect(payload.storageMode).toBe('local');
    expect(payload.provider).toBe('Local');
    // The public health check must not echo raw driver errors (host, user, port).
    expect(payload.error).toBeUndefined();
    expect(payload.message).not.toContain('postgresql://');
    expect(payload.message).not.toContain('192.0.2.1');
  }, 20000);
});

describe('pool lifecycle and pg@9 client concurrency safety', () => {
  it('replaces a cached pool if it is ever marked ended and sets allowExitOnIdle', () => {
    delete process.env.SUPABASE_CA_CERT_BASE64;
    process.env.DATABASE_URL = 'postgresql://u:p@aws-pool-guard.pooler.supabase.com:6543/postgres';

    const first = getPool() as any;
    expect(first.options.allowExitOnIdle).toBe(true);
    expect(getPool()).toBe(first);

    first.ended = true;
    const second = getPool() as any;
    expect(second).not.toBe(first);
  });

  it('uses pool.query in fetchAllDataFromPostgres when available so no single client executes concurrent queries', async () => {
    let connectCalls = 0;
    const poolQueries: string[] = [];
    const pool = {
      query: async (sql: string) => {
        poolQueries.push(sql);
        return { rows: [] };
      },
      connect: async () => {
        connectCalls += 1;
        return {
          query: async () => ({ rows: [] }),
          release: () => undefined,
        };
      },
    };

    await fetchAllDataFromPostgres(pool as any);

    expect(poolQueries.length).toBeGreaterThan(10);
    // Only schema initialization (if not already cached) may call connect(); the data fetch itself uses pool.query.
    expect(connectCalls).toBeLessThanOrEqual(2);
  });

  it('never executes concurrent client.query calls on a connect-only fallback client', async () => {
    let activeOnClient = 0;
    let maxConcurrentOnClient = 0;

    const pool = {
      connect: async () => ({
        query: async () => {
          activeOnClient += 1;
          maxConcurrentOnClient = Math.max(maxConcurrentOnClient, activeOnClient);
          await new Promise(resolve => setTimeout(resolve, 1));
          activeOnClient -= 1;
          return { rows: [] };
        },
        release: () => undefined,
      }),
    };

    await fetchAllDataFromPostgres(pool as any);

    expect(maxConcurrentOnClient).toBe(1);
  });
});

describe('3NF normalized tables, child sync, and hydration', () => {
  it('maps egg sizes and IGP project slugs/types deterministically', () => {
    expect(eggSizeToGradeCode('Cracked / Slightly Broken')).toBe('cracked');
    expect(gradeCodeToEggSize('cracked')).toBe('Cracked / Slightly Broken');
    expect(gradeCodeToEggSize('xl')).toBe('Extra Large (XL)');
    expect(igpProjectIdForName('Poultry Raising (RTL)')).toBe('igp-poultry-raising-rtl');
    expect(inferIgpProjectType('Poultry Raising (RTL)')).toBe('poultry');
    expect(inferIgpProjectType('Corn Production')).toBe('crop');
  });

  it('creates all 3NF lookup tables, child tables, and derived SQL views during initDatabaseSchema', async () => {
    const queries: string[] = [];
    const pool = {
      connect: async () => ({
        query: async (sql: string) => {
          queries.push(sql);
          return { rows: [], rowCount: 1 };
        },
        release: () => undefined
      })
    };

    await initDatabaseSchema(pool as any);

    for (const expected of [
      'pg_advisory_xact_lock',
      'CREATE TABLE IF NOT EXISTS schema_meta',
      'DROP TABLE IF EXISTS pending_members',
      'DROP COLUMN IF EXISTS name',
      'CREATE TABLE IF NOT EXISTS fund_channels',
      'CREATE TABLE IF NOT EXISTS egg_grades',
      'CREATE TABLE IF NOT EXISTS member_crops',
      'CREATE TABLE IF NOT EXISTS member_affiliations',
      'CREATE TABLE IF NOT EXISTS user_password_history',
      'CREATE TABLE IF NOT EXISTS meeting_attendance',
      'CREATE TABLE IF NOT EXISTS delegation_request_scopes',
      'CREATE TABLE IF NOT EXISTS organization_fund_openings',
      'CREATE TABLE IF NOT EXISTS financial_audit_receipts',
      'CREATE TABLE IF NOT EXISTS financial_audit_checklist_items',
      'CREATE TABLE IF NOT EXISTS membership_year_roster',
      'CREATE TABLE IF NOT EXISTS igp_projects',
      'CREATE TABLE IF NOT EXISTS igp_closed_years',
      'CREATE TABLE IF NOT EXISTS afa_igp_harvest_grades',
      'CREATE TABLE IF NOT EXISTS product_grade_prices',
      'CREATE OR REPLACE VIEW v_organization_fund_balances WITH (security_invoker = true)',
      'CREATE OR REPLACE VIEW v_igp_livestock_headcounts WITH (security_invoker = true)',
      'ENABLE ROW LEVEL SECURITY',
      'REVOKE ALL ON public.%I FROM %I'
    ]) {
      expect(queries.some(sql => sql.includes(expected))).toBe(true);
    }
  });

  it('syncs normalized child tables when saving harvests, products, funds, members, and meetings', async () => {
    const queries: Array<{ sql: string; values?: unknown[] }> = [];
    const pool = {
      connect: async () => ({
        query: async (sql: string, values?: unknown[]) => {
          queries.push({ sql, values });
          return { rows: [], rowCount: 1 };
        },
        release: () => undefined
      })
    };

    await saveFullStateToPostgres(pool as any, {
      members: [{
        id: 'm-1',
        name: 'Juan Dela Cruz',
        primaryCrops: ['Corn', 'Vegetables']
      }],
      meetings: [{
        id: 'mt-1',
        title: 'Monthly Assembly',
        date: '2026-12-01',
        location: 'Hall',
        attendanceRecord: { 'm-1': 'Present' }
      }],
      products: [{
        id: 'prod-eggs',
        name: 'Chicken Eggs',
        price: 8,
        eggSizePrices: { Medium: 8, 'Cracked / Slightly Broken': 5 }
      }],
      funds: [{
        id: 'fund-1',
        name: 'General Fund',
        code: 'GEN',
        initialFcct: 10000,
        initialCash: 5000,
        initialCollectibles: 1500
      }],
      livestockIgp: {
        produces: ['Poultry Raising (RTL)', 'Corn Production'],
        closedYears: [2025],
        eggHarvests: [{
          id: 'h-1',
          produce: 'Poultry Raising (RTL)',
          date: '2026-12-02',
          time: '07:00',
          collectedBy: 'Caretaker',
          eggCount: 56,
          sizeBreakdown: { Medium: 50, 'Cracked / Slightly Broken': 6 },
          status: 'Signed'
        }]
      }
    });

    expect(queries.some(q => q.sql.includes('INSERT INTO igp_projects') && q.values?.[1] === 'Poultry Raising (RTL)')).toBe(true);
    expect(queries.some(q => q.sql.includes('INSERT INTO igp_closed_years') && q.values?.[0] === 2025)).toBe(true);
    expect(queries.some(q => q.sql.includes('INSERT INTO afa_igp_harvest_grades') && Array.isArray(q.values?.[1]) && (q.values?.[1] as string[]).includes('cracked') && Array.isArray(q.values?.[2]) && (q.values?.[2] as number[]).includes(6))).toBe(true);
    expect(queries.some(q => q.sql.includes('INSERT INTO product_grade_prices') && Array.isArray(q.values?.[1]) && (q.values?.[1] as string[]).includes('cracked') && Array.isArray(q.values?.[2]) && (q.values?.[2] as number[]).includes(5))).toBe(true);
    expect(queries.some(q => q.sql.includes('INSERT INTO organization_fund_openings') && Array.isArray(q.values?.[1]) && (q.values?.[1] as string[]).includes('fcct') && Array.isArray(q.values?.[2]) && (q.values?.[2] as number[]).includes(10000))).toBe(true);
    expect(queries.some(q => q.sql.includes('INSERT INTO member_crops') && Array.isArray(q.values?.[1]) && (q.values?.[1] as string[]).includes('Corn'))).toBe(true);
    expect(queries.some(q => q.sql.includes('INSERT INTO meeting_attendance') && Array.isArray(q.values?.[1]) && (q.values?.[1] as string[]).includes('m-1') && Array.isArray(q.values?.[2]) && (q.values?.[2] as string[]).includes('Present'))).toBe(true);
  });

  it('hydrates egg grades, product prices, fund openings, crops, attendance, and IGP projects from normalized child tables', async () => {
    const pool = {
      query: async (sql: string) => {
        if (sql.includes('FROM members')) {
          return {
            rows: [
              { id: 'm-1', name: 'Ana', primary_crops: [], registration_status: 'Confirmed' },
              { id: 'm-pending', name: 'Pedro', primary_crops: [], registration_status: 'Pending Secretary Approval' }
            ]
          };
        }
        if (sql.includes('FROM users')) {
          return {
            rows: [
              { id: 'm-pending', member_id: 'm-pending', username: 'pedro', role: 'Member', is_approved: false, member_name: 'Pedro' }
            ]
          };
        }
        if (sql.includes('FROM member_crops')) return { rows: [{ member_id: 'm-1', crop_name: 'Corn' }] };
        if (sql.includes('FROM meetings')) return { rows: [{ id: 'mt-1', title: 'GA', date: '2026-12-01', attendance_record: {} }] };
        if (sql.includes('FROM meeting_attendance')) return { rows: [{ meeting_id: 'mt-1', member_id: 'm-1', attendance_status: 'Present' }] };
        if (sql.includes('FROM products')) return { rows: [{ id: 'p-1', name: 'Eggs', price: 8 }] };
        if (sql.includes('FROM product_grade_prices')) return { rows: [{ product_id: 'p-1', grade_code: 'cracked', price: 5 }] };
        if (sql.includes('FROM organization_funds')) return { rows: [{ id: 'f-1', name: 'General', code: 'GEN', initial_fund: 0, current_balance: 15000 }] };
        if (sql.includes('FROM organization_fund_openings')) {
          return {
            rows: [
              { fund_id: 'f-1', channel_code: 'fcct', opening_amount: 10000 },
              { fund_id: 'f-1', channel_code: 'cash', opening_amount: 5000 }
            ]
          };
        }
        if (sql.includes('FROM igp_projects')) return { rows: [{ id: 'igp-poultry', name: 'Poultry', project_type: 'poultry', is_active: true }] };
        if (sql.includes('FROM igp_closed_years')) return { rows: [{ year: 2025 }] };
        if (sql.includes('FROM afa_igp_harvests')) return { rows: [{ id: 'h-1', produce: 'Poultry', date: '2026-12-02', time: '07:00', collected_by: 'Ana', egg_count: 6, status: 'Signed' }] };
        if (sql.includes('FROM afa_igp_harvest_grades')) return { rows: [{ harvest_id: 'h-1', grade_code: 'cracked', quantity: 6 }] };
        return { rows: [] };
      },
      connect: async () => ({
        query: async () => ({ rows: [] }),
        release: () => undefined
      })
    };

    const data = await fetchAllDataFromPostgres(pool as any);

    expect(data.members).toHaveLength(1);
    expect(data.members[0].primaryCrops).toEqual(['Corn']);
    expect(data.pendingMembers).toHaveLength(1);
    expect(data.pendingMembers[0].name).toBe('Pedro');
    expect(data.pendingMembers[0].username).toBe('pedro');
    expect(data.meetings[0].attendanceRecord).toEqual({ 'm-1': 'Present' });
    expect(data.products[0].eggSizePrices).toEqual({ 'Cracked / Slightly Broken': 5 });
    expect(data.funds[0].initialFcct).toBe(10000);
    expect(data.funds[0].initialCash).toBe(5000);
    expect(data.funds[0].initialFund).toBe(15000);
    expect(data.livestockIgp.produces).toEqual(['Poultry']);
    expect(data.livestockIgp.closedYears).toEqual([2025]);
    expect(data.livestockIgp.eggHarvests[0].sizeBreakdown).toEqual({ 'Cracked / Slightly Broken': 6 });
  });
});
