import {
  ARCHIVABLE_TABLE_SET,
  deleteEntityFromPostgres,
  getPool,
  isDatabaseConfigured,
  lookupEntityTable,
} from './db';
import {
  isMemberRole,
  isPresidentRole,
  isSecretaryRole,
  isTreasurerRole,
  rejectCrossOriginMutation,
  requireAuthenticated,
} from './auth';
import { parseRequestBody, sendResponse } from './helper';

class DeleteGuardError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function isPendingMemberEntity(entity: string): boolean {
  const normalized = (entity || '').trim().toLowerCase().replace(/[-_]/g, '');
  return normalized === 'pendingmember' || normalized === 'pendingmembers';
}

function assertEntityDeletePermission(actorRole: string, entity: string, table: string | undefined) {
  if (!table) return;
  if (table === 'afa_igp_mortalities') {
    throw new DeleteGuardError(403, 'Recorded mortality entries are finalized and cannot be deleted.');
  }
  if (table === 'system_logs' || table === 'delegation_requests') {
    throw new DeleteGuardError(403, 'Audit logs and delegation records are immutable and cannot be deleted.');
  }
  if (table === 'membership_payments') {
    throw new DeleteGuardError(
      403,
      'Membership payment records are archive/void-only and cannot be permanently deleted.'
    );
  }
  if (table === 'announcements' || table === 'activities') {
    throw new DeleteGuardError(
      403,
      'Announcements and activities are retained permanently for audit history and cannot be deleted. Hide announcements or archive activities in the PIO dashboard instead.'
    );
  }

  // Unapproved pending registration applications may be rejected/removed directly
  // by the Secretary, Treasurer, or President (no roster or ledger history yet).
  if (isPendingMemberEntity(entity)) {
    if (isPresidentRole(actorRole) || isSecretaryRole(actorRole) || isTreasurerRole(actorRole)) {
      return;
    }
    throw new DeleteGuardError(403, 'Secretary, Treasurer, or President access is required to reject pending registrations.');
  }

  // Policy 1A: Only the President may permanently delete archived records.
  if (!isPresidentRole(actorRole)) {
    throw new DeleteGuardError(
      403,
      'Only the President may permanently delete archived records. Archive the record first instead.'
    );
  }
}

async function assertSafeUserDeletion(pool: any, actorId: string, actorRole: string, ids: string[]) {
  if (ids.includes(actorId)) throw new DeleteGuardError(403, 'The active account cannot be deleted.');
  const result = await pool.query('SELECT id, role FROM users WHERE id = ANY($1)', [ids]);
  if (result.rows.some((row: any) => isPresidentRole(row.role))) {
    throw new DeleteGuardError(403, 'President accounts cannot be deleted through this endpoint.');
  }
  if (!isPresidentRole(actorRole) && result.rows.some((row: any) => !isMemberRole(row.role))) {
    throw new DeleteGuardError(403, 'Only the President may delete officer accounts.');
  }
}

async function assertPendingMembersOnly(pool: any, ids: string[]) {
  const res = await pool.query(
    `SELECT id, COALESCE(registration_status, 'Confirmed') AS registration_status
     FROM members
     WHERE id = ANY($1)`,
    [ids]
  );
  if (res.rows.some((row: any) => String(row.registration_status) === 'Confirmed')) {
    throw new DeleteGuardError(
      409,
      'Confirmed members cannot be removed through pending registration rejection. Archive the member first.'
    );
  }
}

async function assertArchivedBeforePermanentDelete(
  pool: any,
  table: string,
  ids: string[],
  confirmPermanent: boolean
) {
  if (!ARCHIVABLE_TABLE_SET.has(table)) return;
  if (!confirmPermanent) {
    throw new DeleteGuardError(
      400,
      'Permanent deletion requires explicit confirmation (confirmPermanent: true) from the Archived view.'
    );
  }

  const archivedCheck = await pool.query(
    `SELECT id, COALESCE(is_archived, FALSE) AS is_archived FROM ${table} WHERE id = ANY($1)`,
    [ids]
  );
  if (archivedCheck.rows.some((row: any) => row.is_archived !== true)) {
    throw new DeleteGuardError(
      409,
      'Records must be archived before they can be permanently deleted.'
    );
  }

  // Policy 2A: Audited or President-approved financial transactions are archive/void-only.
  if (table === 'financial_transactions') {
    const txRes = await pool.query(
      `SELECT id, audited_status, president_approval_status
       FROM financial_transactions
       WHERE id = ANY($1)`,
      [ids]
    );
    const hasLockedTx = txRes.rows.some(
      (row: any) =>
        String(row.audited_status || '') === 'Audited' ||
        String(row.president_approval_status || '') === 'Approved'
    );
    if (hasLockedTx) {
      throw new DeleteGuardError(
        403,
        'Audited or President-approved financial transactions are archive-only and cannot be permanently deleted.'
      );
    }
  }

  // Funds with remaining balances or linked transactions cannot be hard-deleted.
  if (table === 'organization_funds') {
    const fundRes = await pool.query(
      `SELECT id, current_balance, name, code FROM organization_funds WHERE id = ANY($1)`,
      [ids]
    );
    const hasNonZeroBalance = fundRes.rows.some(
      (row: any) => Math.abs(Number(row.current_balance || 0)) > 0.005
    );
    if (hasNonZeroBalance) {
      throw new DeleteGuardError(
        409,
        'Organization funds with a non-zero balance cannot be permanently deleted.'
      );
    }
    const txLinkRes = await pool.query(
      `SELECT 1 FROM financial_transactions
       WHERE fund_id = ANY($1)
         AND COALESCE(is_archived, FALSE) = FALSE
       LIMIT 1`,
      [ids]
    );
    if (txLinkRes.rows.length > 0) {
      throw new DeleteGuardError(
        409,
        'Organization funds referenced by active transactions cannot be permanently deleted.'
      );
    }
  }

  // Policy 2A: Closed-year IGP expenses and sales are archive-only.
  if (table === 'afa_igp_expenses' || table === 'afa_igp_sales') {
    const [closedLegacyRes, closedNormRes, rowsRes] = await Promise.all([
      pool.query("SELECT closed_years FROM afa_igp WHERE id = 'main_state' LIMIT 1").catch(() => ({ rows: [] })),
      pool.query('SELECT year FROM igp_closed_years').catch(() => ({ rows: [] })),
      pool.query(`SELECT id, date FROM ${table} WHERE id = ANY($1)`, [ids]),
    ]);
    const closedYears = new Set<number>();
    const legacyYears = closedLegacyRes.rows[0]?.closed_years;
    if (Array.isArray(legacyYears)) {
      for (const y of legacyYears) {
        const parsed = Number(y);
        if (Number.isFinite(parsed)) closedYears.add(parsed);
      }
    }
    for (const row of closedNormRes.rows || []) {
      const parsed = Number(row.year);
      if (Number.isFinite(parsed)) closedYears.add(parsed);
    }
    if (closedYears.size > 0) {
      const touchesClosedYear = rowsRes.rows.some((row: any) => {
        const match = String(row.date || '').match(/^(\d{4})/);
        if (!match) return false;
        return closedYears.has(Number(match[1]));
      });
      if (touchesClosedYear) {
        throw new DeleteGuardError(
          403,
          'Closed-year IGP financial records are archive-only and cannot be permanently deleted.'
        );
      }
    }
  }
}

export default async function handler(req: any, res: any) {
  if (req.method && !['POST', 'DELETE'].includes(req.method)) {
    return sendResponse(res, 405, { success: false, message: 'Method not allowed.' });
  }
  if (rejectCrossOriginMutation(req)) {
    return sendResponse(res, 403, { success: false, message: 'Cross-origin requests are not allowed.' });
  }
  const user = await requireAuthenticated(req, res);
  if (!user) return;

  const canReachDeleteEndpoint =
    isPresidentRole(user.role) || isSecretaryRole(user.role) || isTreasurerRole(user.role);
  if (!canReachDeleteEndpoint) {
    return sendResponse(res, 403, {
      success: false,
      message: 'Only the President may permanently delete archived records.',
    });
  }
  if (!isDatabaseConfigured()) {
    return sendResponse(res, 503, { success: false, message: 'Database is not configured.' });
  }

  const pool = getPool();
  try {
    const body = await parseRequestBody(req);
    const confirmPermanent = body?.confirmPermanent === true;

    if (body?.deletedIds && typeof body.deletedIds === 'object') {
      let totalDeleted = 0;
      for (const [entity, value] of Object.entries(body.deletedIds)) {
        const ids = Array.isArray(value)
          ? (value.filter((id) => typeof id === 'string' && id) as string[])
          : [];
        if (!ids.length) continue;
        const table = lookupEntityTable(entity);
        assertEntityDeletePermission(user.role, entity, table);
        if (isPendingMemberEntity(entity)) {
          await assertPendingMembersOnly(pool, ids);
        } else if (table) {
          await assertArchivedBeforePermanentDelete(pool, table, ids, confirmPermanent);
        }
        if (table === 'users') await assertSafeUserDeletion(pool, user.id, user.role, ids);
        totalDeleted += (await deleteEntityFromPostgres(pool, entity, ids)).deletedCount;
      }
      return sendResponse(res, 200, { success: true, deletedCount: totalDeleted });
    }

    const url = new URL(req.url || '', 'http://localhost');
    const entity = body?.entity || req.params?.entity || url.searchParams.get('entity');
    const rawIds =
      body?.ids ||
      (body?.id
        ? [body.id]
        : req.params?.id
          ? [req.params.id]
          : url.searchParams.get('id')
            ? [url.searchParams.get('id')]
            : []);
    const ids = (Array.isArray(rawIds) ? rawIds : [rawIds]).filter(
      (id) => typeof id === 'string' && id
    ) as string[];
    if (typeof entity !== 'string' || !ids.length) {
      return sendResponse(res, 400, {
        success: false,
        message: "Missing 'entity' or 'id'/'ids' parameter.",
      });
    }

    const table = lookupEntityTable(entity);
    assertEntityDeletePermission(user.role, entity, table);
    if (isPendingMemberEntity(entity)) {
      await assertPendingMembersOnly(pool, ids);
    } else if (table) {
      await assertArchivedBeforePermanentDelete(pool, table, ids, confirmPermanent);
    }
    if (table === 'users') await assertSafeUserDeletion(pool, user.id, user.role, ids);

    const result = await deleteEntityFromPostgres(pool, entity, ids);
    return sendResponse(res, 200, {
      success: true,
      deletedCount: result.deletedCount,
      table: result.table,
    });
  } catch (error: any) {
    if (error instanceof DeleteGuardError) {
      return sendResponse(res, error.status, { success: false, message: error.message });
    }
    console.error('[Cloud DB Delete Error]:', error?.message || error);
    return sendResponse(res, 500, { success: false, message: 'Unable to delete records.' });
  }
}
