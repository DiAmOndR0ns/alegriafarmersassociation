import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockState = {
  user: { id: 'u-pres', username: 'pres', name: 'President', role: 'President', isApproved: true },
  dbConfigured: true,
  queryResponder: async (_sql: string, _params?: any[]): Promise<{ rows: any[]; rowCount?: number }> => ({
    rows: [],
    rowCount: 0,
  }),
  deleteCount: 1,
};

vi.mock('./auth', () => ({
  isPresidentRole: (r: string) => r.trim().toLowerCase().replace(/\s+/g, '_') === 'president',
  isSecretaryRole: (r: string) => ['secretary', 'assistant_secretary'].includes(r.trim().toLowerCase().replace(/\s+/g, '_')),
  isTreasurerRole: (r: string) => ['treasurer', 'assistant_treasurer'].includes(r.trim().toLowerCase().replace(/\s+/g, '_')),
  isMemberRole: (r: string) => r.trim().toLowerCase().replace(/\s+/g, '_') === 'member',
  rejectCrossOriginMutation: () => false,
  requireAuthenticated: async () => mockState.user,
}));

vi.mock('./db', async () => {
  const actual = await vi.importActual<typeof import('./db')>('./db');
  return {
    ...actual,
    isDatabaseConfigured: () => mockState.dbConfigured,
    getPool: () => ({
      query: (sql: string, params?: any[]) => mockState.queryResponder(sql, params),
    }),
    deleteEntityFromPostgres: async (_pool: any, entity: string, ids: string[]) => ({
      success: true,
      deletedCount: mockState.deleteCount,
      entity,
      table: actual.lookupEntityTable(entity) || entity,
      ids,
    }),
  };
});

import handler from './delete';

function createMockReqRes(body: Record<string, unknown>) {
  const req = {
    method: 'POST',
    url: '/api/db/delete',
    headers: {},
    body,
  };
  let statusCode = 0;
  let payload: any = null;
  const res = {
    setHeader: vi.fn(),
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(data: any) {
      payload = data;
      return this;
    },
    end(raw?: string) {
      if (raw && !payload) {
        try {
          payload = JSON.parse(raw);
        } catch {
          payload = raw;
        }
      }
      return this;
    },
  };
  return { req, res, getResult: () => ({ statusCode, payload }) };
}

describe('/api/db/delete archive-first & governance guardrails', () => {
  beforeEach(() => {
    mockState.user = { id: 'u-pres', username: 'pres', name: 'President', role: 'President', isApproved: true };
    mockState.dbConfigured = true;
    mockState.deleteCount = 1;
    mockState.queryResponder = async () => ({ rows: [], rowCount: 0 });
  });

  it('rejects non-President permanent deletion of archived records with 403 (Policy 1A)', async () => {
    mockState.user = { id: 'u-sec', username: 'sec', name: 'Secretary', role: 'Secretary', isApproved: true };
    const { req, res, getResult } = createMockReqRes({
      entity: 'meeting',
      id: 'meet-1',
      confirmPermanent: true,
    });
    await handler(req, res);
    expect(getResult().statusCode).toBe(403);
    expect(getResult().payload.message).toContain('Only the President');
  });

  it('allows Secretary to directly reject an unapproved pending_member, but blocks Confirmed members', async () => {
    mockState.user = { id: 'u-sec', username: 'sec', name: 'Secretary', role: 'Secretary', isApproved: true };
    mockState.queryResponder = async () => ({
      rows: [{ id: 'pm-1', registration_status: 'Pending Secretary Approval' }],
    });
    const okCall = createMockReqRes({ entity: 'pending_member', id: 'pm-1' });
    await handler(okCall.req, okCall.res);
    expect(okCall.getResult().statusCode).toBe(200);

    mockState.queryResponder = async () => ({
      rows: [{ id: 'm-1', registration_status: 'Confirmed' }],
    });
    const blockedCall = createMockReqRes({ entity: 'pending_member', id: 'm-1' });
    await handler(blockedCall.req, blockedCall.res);
    expect(blockedCall.getResult().statusCode).toBe(409);
  });

  it('returns 400 if confirmPermanent is missing for archivable tables', async () => {
    const { req, res, getResult } = createMockReqRes({ entity: 'meeting', id: 'meet-1' });
    await handler(req, res);
    expect(getResult().statusCode).toBe(400);
    expect(getResult().payload.message).toContain('confirmPermanent');
  });

  it('returns 409 Conflict if President attempts to permanently delete an active (non-archived) record', async () => {
    mockState.queryResponder = async () => ({
      rows: [{ id: 'meet-1', is_archived: false }],
    });
    const { req, res, getResult } = createMockReqRes({
      entity: 'meeting',
      id: 'meet-1',
      confirmPermanent: true,
    });
    await handler(req, res);
    expect(getResult().statusCode).toBe(409);
    expect(getResult().payload.message).toContain('must be archived');
  });

  it('allows President to permanently delete an archived record with confirmPermanent: true', async () => {
    mockState.queryResponder = async () => ({
      rows: [{ id: 'meet-1', is_archived: true }],
    });
    const { req, res, getResult } = createMockReqRes({
      entity: 'meeting',
      id: 'meet-1',
      confirmPermanent: true,
      reason: 'Duplicate test meeting',
    });
    await handler(req, res);
    expect(getResult().statusCode).toBe(200);
    expect(getResult().payload.success).toBe(true);
  });

  it('blocks permanent deletion of Audited or President-approved financial transactions (Policy 2A)', async () => {
    mockState.queryResponder = async (sql) => {
      if (sql.includes('is_archived')) {
        return { rows: [{ id: 'tx-1', is_archived: true }] };
      }
      return {
        rows: [{ id: 'tx-1', audited_status: 'Audited', president_approval_status: 'Approved' }],
      };
    };
    const { req, res, getResult } = createMockReqRes({
      entity: 'transaction',
      id: 'tx-1',
      confirmPermanent: true,
    });
    await handler(req, res);
    expect(getResult().statusCode).toBe(403);
    expect(getResult().payload.message).toContain('archive-only');
  });

  it('blocks permanent deletion of archived funds with a non-zero balance', async () => {
    mockState.queryResponder = async (sql) => {
      if (sql.includes('is_archived')) return { rows: [{ id: 'f-1', is_archived: true }] };
      return { rows: [{ id: 'f-1', current_balance: 5000, name: 'General Fund', code: 'GF' }] };
    };
    const { req, res, getResult } = createMockReqRes({
      entity: 'fund',
      id: 'f-1',
      confirmPermanent: true,
    });
    await handler(req, res);
    expect(getResult().statusCode).toBe(409);
    expect(getResult().payload.message).toContain('non-zero balance');
  });

  it('blocks permanent deletion of closed-year IGP expenses (Policy 2A)', async () => {
    mockState.queryResponder = async (sql) => {
      if (sql.includes('is_archived')) return { rows: [{ id: 'exp-1', is_archived: true }] };
      if (sql.includes('closed_years')) return { rows: [{ closed_years: [2025] }] };
      if (sql.includes('igp_closed_years')) return { rows: [{ year: 2025 }] };
      return { rows: [{ id: 'exp-1', date: '2025-11-12' }] };
    };
    const { req, res, getResult } = createMockReqRes({
      entity: 'igp_expense',
      id: 'exp-1',
      confirmPermanent: true,
    });
    await handler(req, res);
    expect(getResult().statusCode).toBe(403);
    expect(getResult().payload.message).toContain('Closed-year');
  });

  it('blocks permanent deletion of membership_payments, system_logs, and mortalities', async () => {
    for (const entity of ['membership_payment', 'system_log', 'mortality']) {
      const { req, res, getResult } = createMockReqRes({
        entity,
        id: 'rec-1',
        confirmPermanent: true,
      });
      await handler(req, res);
      expect(getResult().statusCode).toBe(403);
    }
  });

  it('blocks permanent deletion of announcements and activities even for President (PIO audit-retained)', async () => {
    for (const entity of ['announcement', 'activity']) {
      const { req, res, getResult } = createMockReqRes({
        entity,
        id: 'pio-rec-1',
        confirmPermanent: true,
      });
      await handler(req, res);
      expect(getResult().statusCode).toBe(403);
      expect(getResult().payload.message).toContain('retained permanently for audit history');
    }
  });
});
