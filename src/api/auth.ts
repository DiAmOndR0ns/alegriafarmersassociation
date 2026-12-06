import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
// Same RFC 6238 helper the browser uses to verify its own codes, so the server
// and client can never disagree about which code is valid.
import { verifyTotpCode } from '../utils/totp';
import type { Pool } from 'pg';
import { getPool, ensureDatabaseSchema, isDatabaseConfigured } from './db';
import { sendResponse, parseRequestBody } from './helper';
import { cleanDateString, cleanText, cleanTextList } from './sanitize';
import { getActiveDelegationScopes } from '../utils/delegation';
import type { DelegationRequest, DelegationScope } from '../types';
import {
  BCRYPT_COST,
  PASSWORD_HISTORY_LIMIT,
  validatePasswordPolicy,
} from '../utils/passwordPolicy';

const SESSION_COOKIE = 'fams_session';
const SESSION_SECONDS = 8 * 60 * 60;
const MAX_SESSION_LIFETIME_SECONDS = 24 * 60 * 60;
const CHALLENGE_SECONDS = 15 * 60;
const TOTP_STEP_SECONDS = 30;

type SafeUser = {
  id: string;
  username: string;
  name: string;
  role: string;
  isApproved: boolean;
  joinedDate?: string;
  farmLocation?: string;
  primaryCrops: string[];
  contactNumber?: string;
  status?: string;
  avatarUrl?: string;
  memberIdNumber?: string;
  rsbsaNumber?: string;
  isRsbsaRegistered: boolean;
  mustChangePassword: boolean;
  mfaEnabled: boolean;
  isArchived?: boolean;
};

type TokenClaims = {
  kind: 'session' | 'mfa-login' | 'mfa-setup';
  sub: string;
  exp: number;
  iat?: number;
  /** Session version on `users.session_version`; bumped on logout, password change/reset, and MFA reset. */
  sv?: number;
  nonce?: string;
  /** True only when the token was issued by bootstrap (one-time enrolment). */
  bootstrap?: boolean;
  /** True only for an MFA challenge issued after the password was verified. */
  passwordVerified?: boolean;
};

let ephemeralFallbackSecret: Buffer | null = null;

/**
 * Audience separation for the signed tokens. A challenge token is accepted by
 * `mfaConfirmHandler`; a session token must never be usable as one, and vice
 * versa. Tokens minted before this claim existed are treated as invalid.
 */
const TOKEN_AUDIENCE = 'fams-auth-v2';

function signingSecret(): Buffer {
  const value = process.env.SESSION_SECRET || '';
  if (value.length < 32 || new Set(value).size < 16 || /^(change.?me|secret|password)/i.test(value)) {
    // Derive a stable fallback so sign-in still works when SESSION_SECRET is not set.
    // The seed is a random deployment secret kept with the database URL, NOT the URL
    // itself: the URL leaks through screenshots, logs and support tickets, and a
    // known seed lets anyone mint a valid session cookie. If neither value exists a
    // per-process random key is used, which invalidates sessions on restart but can
    // never be guessed.
    const deploymentSeed = process.env.FAMS_SESSION_SEED;
    if (deploymentSeed && deploymentSeed.length >= 32) {
      return createHash('sha256').update(deploymentSeed).digest();
    }
    if (!ephemeralFallbackSecret) {
      console.warn('[Auth] SESSION_SECRET is missing or weak; using a per-process key. Sessions end on redeploy.');
      ephemeralFallbackSecret = createHash('sha256').update(randomBytes(32)).digest();
    }
    return ephemeralFallbackSecret;
  }
  return Buffer.from(value, 'utf8');
}

function signToken(claims: TokenClaims): string {
  const payload = Buffer.from(JSON.stringify({ ...claims, aud: TOKEN_AUDIENCE })).toString('base64url');
  const signature = createHmac('sha256', signingSecret()).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function verifyToken(token: string): TokenClaims | null {
  try {
    const [payload, signature, extra] = token.split('.');
    if (!payload || !signature || extra) return null;
    const expected = createHmac('sha256', signingSecret()).update(payload).digest();
    const actual = Buffer.from(signature, 'base64url');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as TokenClaims;
    if (!claims.sub || !Number.isFinite(claims.exp) || claims.exp <= Math.floor(Date.now() / 1000)) return null;
    if ((claims as any).aud !== TOKEN_AUDIENCE) return null;
    return claims;
  } catch {
    return null;
  }
}

function getCookie(req: any, name: string): string | undefined {
  const header = String(req.headers?.cookie || '');
  for (const entry of header.split(';')) {
    const separator = entry.indexOf('=');
    if (separator < 0) continue;
    if (entry.slice(0, separator).trim() === name) {
      try { return decodeURIComponent(entry.slice(separator + 1).trim()); } catch { return undefined; }
    }
  }
  return undefined;
}

function setSessionCookie(req: any, res: any, token?: string) {
  const forwardedProto = String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim();
  const secure = process.env.NODE_ENV === 'production' || forwardedProto === 'https';
  const value = token ? `${SESSION_COOKIE}=${encodeURIComponent(token)}; Max-Age=${SESSION_SECONDS}; Path=/; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`
    : `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
  res.setHeader('Set-Cookie', value);
}

export function rejectCrossOriginMutation(req: any): boolean {
  const fetchSite = String(req.headers?.['sec-fetch-site'] || '').toLowerCase();
  if (fetchSite === 'cross-site') return true;
  const origin = req.headers?.origin;
  if (!origin) {
    // In production, fail closed if a mutation omits both Origin and Sec-Fetch-Site.
    if (process.env.NODE_ENV === 'production' && !process.env.VITEST && fetchSite !== 'same-origin') {
      return true;
    }
    return false;
  }
  try {
    const originUrl = new URL(String(origin));
    const configured = process.env.APP_ORIGIN;
    if (configured) return originUrl.origin !== new URL(configured).origin;
    const host = String(req.headers?.['x-forwarded-host'] || req.headers?.host || req.get?.('host') || '').split(',')[0].trim();
    const proto = String(req.headers?.['x-forwarded-proto'] || (req.secure ? 'https' : 'http')).split(',')[0].trim();
    return originUrl.origin !== `${proto}://${host}`;
  } catch {
    return true;
  }
}

export async function getAuthenticatedUser(req: any): Promise<SafeUser | null> {
  // Fail closed: an unapproved or archived account must not reach any data endpoint.
  const user = await readAuthenticatedUser(req);
  return user && user.isApproved && !user.isArchived ? user : null;
}

/**
 * Whether the database already holds a President account. Used to gate the
 * one-time "Create Admin / President" setup on the public login screen.
 * Returns null when it cannot be determined (no database / unreachable), so
 * callers never mistake "unknown" for "no President".
 */
async function hasPresidentAccount(): Promise<boolean | null> {
  if (!isDatabaseConfigured()) return null;
  try {
    const pool = getPool();
    await ensureDatabaseSchema(pool);
    const result = await pool.query(
      "SELECT 1 FROM users WHERE lower(replace(role, ' ', '_')) = 'president' LIMIT 1"
    );
    return result.rows.length > 0;
  } catch {
    return null;
  }
}

const USER_PROFILE_SELECT = `SELECT u.*,
  COALESCE(m.name, u.username) AS name,
  m.joined_date, m.farm_location, m.primary_crops, m.contact_number,
  m.status, m.avatar_url, m.member_id_number, m.rsbsa_number, m.is_rsbsa_registered
FROM users u
LEFT JOIN members m ON m.id = u.member_id`;

function issueSessionToken(user: { id: string; session_version?: unknown }, existingIat?: number): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const iat = typeof existingIat === 'number' && Number.isFinite(existingIat) ? existingIat : nowSec;
  const maxExp = iat + MAX_SESSION_LIFETIME_SECONDS;
  const exp = Math.min(nowSec + SESSION_SECONDS, maxExp);
  const sv = Number(user.session_version || 0);
  return signToken({ kind: 'session', sub: user.id, exp, iat, sv });
}

async function readAuthenticatedSession(req: any): Promise<{ user: SafeUser; claims: TokenClaims; sessionVersion: number } | null> {
  const token = getCookie(req, SESSION_COOKIE);
  if (!token) return null;
  const claims = verifyToken(token);
  if (!claims || claims.kind !== 'session') return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof claims.iat === 'number' && nowSec - claims.iat > MAX_SESSION_LIFETIME_SECONDS) return null;
  if (!isDatabaseConfigured()) return null;
  const pool = getPool();
  await ensureDatabaseSchema(pool);
  const result = await pool.query(`${USER_PROFILE_SELECT} WHERE u.id = $1`, [claims.sub]);
  const row = result.rows[0];
  if (!row) return null;
  const dbVersion = Number(row.session_version || 0);
  if (typeof claims.sv === 'number' && claims.sv !== dbVersion) return null;
  return { user: safeUser(row), claims, sessionVersion: dbVersion };
}

async function readAuthenticatedUser(req: any): Promise<SafeUser | null> {
  const session = await readAuthenticatedSession(req);
  return session ? session.user : null;
}

function safeUser(row: any): SafeUser {
  return {
    id: row.id,
    username: row.username,
    name: row.name || row.username,
    role: row.role,
    isApproved: Boolean(row.is_approved),
    joinedDate: row.joined_date || undefined,
    farmLocation: row.farm_location || undefined,
    primaryCrops: Array.isArray(row.primary_crops) ? row.primary_crops : [],
    contactNumber: row.contact_number || undefined,
    status: row.status || undefined,
    avatarUrl: row.avatar_url || undefined,
    memberIdNumber: row.member_id_number || undefined,
    rsbsaNumber: row.rsbsa_number || undefined,
    isRsbsaRegistered: Boolean(row.is_rsbsa_registered),
    mustChangePassword: Boolean(row.must_change_password),
    mfaEnabled: Boolean(row.mfa_enabled),
    isArchived: Boolean(row.is_archived),
  };
}

/** Roles whose accounts must always complete TOTP before a session is issued. */
export const MFA_ENFORCED_ROLES: readonly string[] = [
  'president',
  'vice_president',
  'treasurer',
  'assistant_treasurer',
  'secretary',
  'auditor'
];

export function isPresidentRole(role: string): boolean {
  return role.trim().toLowerCase().replace(/\s+/g, '_') === 'president';
}

export function isVicePresidentRole(role: string): boolean {
  return role.trim().toLowerCase().replace(/\s+/g, '_') === 'vice_president';
}

async function getUserDelegationScopes(pool: Pool, userId: string): Promise<Set<DelegationScope>> {
  const today = new Date().toISOString().slice(0, 10);
  const result = await pool.query(
    `SELECT id, requested_by, reason, scopes, requested_date, effective_start, effective_end,
            status, reviewed_by, reviewed_date, remarks
     FROM delegation_requests
     WHERE requested_by = $1 AND status = 'Approved'
       AND effective_start <= $2 AND effective_end >= $2`,
    [userId, today]
  );
  const requests: DelegationRequest[] = result.rows.map((row: Record<string, any>) => ({
    id: String(row.id),
    requestedBy: String(row.requested_by),
    reason: String(row.reason || ''),
    scopes: Array.isArray(row.scopes) ? row.scopes : [],
    requestedDate: String(row.requested_date || ''),
    effectiveStart: String(row.effective_start || ''),
    effectiveEnd: String(row.effective_end || ''),
    status: row.status,
    reviewedBy: row.reviewed_by || undefined,
    reviewedDate: row.reviewed_date || undefined,
    remarks: row.remarks || undefined
  }));
  return getActiveDelegationScopes(requests, userId);
}

export function isSecretaryRole(role: string): boolean {
  const normalized = role.trim().toLowerCase().replace(/\s+/g, '_');
  return normalized === 'secretary' || normalized === 'assistant_secretary';
}

/** Only the Treasurer (or Assistant Treasurer) may record income or expenses. */
export function isTreasurerRole(role: string): boolean {
  const normalized = role.trim().toLowerCase().replace(/\s+/g, '_');
  return normalized === 'treasurer' || normalized === 'assistant_treasurer';
}

/**
 * The plain Member role, normalised like every other role check.
 *
 * Accounts are created with `role: 'Member'`, but the column is free text and
 * officer rows elsewhere are stored underscored (`Board_Member`). Comparing the
 * raw value against the lowercase literal rejected valid members - and with it
 * every Secretary-initiated password or MFA reset - so the guard normalises
 * whitespace and casing exactly as the other role helpers do.
 */
export function isMemberRole(role: unknown): boolean {
  return String(role ?? '').trim().toLowerCase().replace(/\s+/g, '_') === 'member';
}

const PROVISIONABLE_OFFICER_ROLES = [
  'Vice_President',
  'Secretary',
  'Assistant_Secretary',
  'Board_Member',
  'Treasurer',
  'Assistant_Treasurer',
  'Auditor',
  'PIO',
];

export function canProvisionAccountRole(actorRole: string, targetRole: string): boolean {
  if (isPresidentRole(actorRole)) {
    return isMemberRole(targetRole) || PROVISIONABLE_OFFICER_ROLES.some(
      role => role.toLowerCase() === targetRole.trim().toLowerCase().replace(/\s+/g, '_')
    );
  }
  return isSecretaryRole(actorRole) && isMemberRole(targetRole);
}

function newChallenge(
  kind: 'mfa-login' | 'mfa-setup',
  userId: string,
  options: { passwordVerified?: boolean; bootstrap?: boolean } = {}
) {
  return signToken({
    kind, sub: userId, exp: Math.floor(Date.now() / 1000) + CHALLENGE_SECONDS,
    nonce: randomBytes(12).toString('base64url'),
    ...(options.passwordVerified ? { passwordVerified: true } : {}),
    ...(options.bootstrap ? { bootstrap: true } : {}),
  });
}

function encodeBase32(bytes: Buffer): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += alphabet[(value << (5 - bits)) & 31];
  return output;
}

function decodeBase32(value: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let accumulator = 0;
  const output: number[] = [];
  for (const char of value.toUpperCase().replace(/=+$/g, '')) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error('Invalid TOTP secret.');
    accumulator = (accumulator << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((accumulator >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

function totpForStep(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', decodeBase32(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24)
    | ((digest[offset + 1] & 0xff) << 16)
    | ((digest[offset + 2] & 0xff) << 8)
    | (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function verifyTotp(secret: string, supplied: string, nowMs = Date.now(), lastStep?: number | string | null): number | null {
  if (!/^\d{6}$/.test(supplied)) return null;
  const currentStep = Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
  for (let step = currentStep - 2; step <= currentStep + 2; step++) {
    if (step < 0) continue;
    const expected = totpForStep(secret, step);
    const a = Buffer.from(expected);
    const b = Buffer.from(supplied);
    if (a.length === b.length && timingSafeEqual(a, b) && (lastStep === null || lastStep === undefined || step > Number(lastStep))) {
      return step;
    }
  }
  return null;
}

function enrollmentPayload(user: any, secret: string, challengeToken: string) {
  const issuer = 'FAMS';
  const label = encodeURIComponent(`${issuer}:${user.username}`);
  const otpauthUrl = `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
  return { success: true, mfaSetupRequired: true, challengeToken, secret, otpauthUrl };
}

/** Clears every TOTP field and revokes existing sessions so the account must (re-)enrol. */
async function clearEnrollment(pool: Pool, userId: string): Promise<string> {
  const secret = encodeBase32(randomBytes(20));
  await pool.query(
    `UPDATE users SET totp_secret = NULL, pending_totp_secret = $2, mfa_enabled = FALSE,
       totp_last_used_step = NULL, failed_login_attempts = 0, locked_until = NULL,
       session_version = COALESCE(session_version, 0) + 1
     WHERE id = $1`,
    [userId, secret]
  );
  return secret;
}

function passwordPolicyError(password: string, username: string, role: string, oldHash: string, history: any[]): string | null {
  const error = validatePasswordPolicy(password, username, role, Array.isArray(history) ? history : []);
  if (error) return error;
  if (oldHash && bcrypt.compareSync(password, oldHash)) return 'New password must differ from the current password.';
  return null;
}

async function recordMfaFailure(pool: Pool, userId: string) {
  await pool.query(`UPDATE users SET failed_login_attempts = COALESCE(failed_login_attempts, 0) + 1,
    total_failed_logins = COALESCE(total_failed_logins, 0) + 1,
    locked_until = CASE WHEN COALESCE(failed_login_attempts, 0) + 1 >= 5 THEN NOW() + INTERVAL '15 minutes' ELSE locked_until END
    WHERE id = $1`, [userId]);
}

async function initialize(pool: Pool) {
  await ensureDatabaseSchema(pool);
}

async function readBody(req: any) {
  try { return await parseRequestBody(req); } catch { return null; }
}

function errorResponse(res: any, status: number, message: string) {
  return sendResponse(res, status, { success: false, message });
}

const AUTH_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const AUTH_RATE_LIMIT_MAX = 25;
const authRateBuckets = new Map<string, number[]>();

function isAuthRateLimited(req: any, bucket: string): boolean {
  if (process.env.VITEST || process.env.NODE_ENV === 'test') return false;
  // Prefer Vercel's trusted edge header before falling back to x-forwarded-for.
  const vercelIp = String(req?.headers?.['x-vercel-forwarded-for'] || '').split(',')[0].trim();
  const realIp = String(req?.headers?.['x-real-ip'] || '').trim();
  const forwarded = String(req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = vercelIp || realIp || forwarded || String(req?.socket?.remoteAddress || req?.ip || 'unknown');
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const cutoff = now - AUTH_RATE_LIMIT_WINDOW_MS;
  const recent = (authRateBuckets.get(key) || []).filter((ts) => ts > cutoff);
  if (recent.length >= AUTH_RATE_LIMIT_MAX) {
    authRateBuckets.set(key, recent);
    return true;
  }
  recent.push(now);
  authRateBuckets.set(key, recent);
  if (authRateBuckets.size > 2000) {
    for (const [k, stamps] of authRateBuckets) {
      if (stamps.every((ts) => ts <= cutoff)) authRateBuckets.delete(k);
    }
  }
  return false;
}

export async function loginHandler(req: any, res: any) {
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, 'Cross-origin requests are not allowed.');
  if (isAuthRateLimited(req, 'login')) return errorResponse(res, 429, 'Too many authentication attempts. Please try again shortly.');
  let pool: Pool;
  try {
    signingSecret();
    pool = getPool();
    await initialize(pool);
  } catch (error: any) {
    console.error('[Auth login setup failure]', error?.message || error);
    return errorResponse(res, 503, 'Authentication service is unavailable.');
  }
  const body = await readBody(req);
  if (!body || typeof body.username !== 'string' || typeof body.password !== 'string') {
    return errorResponse(res, 400, 'Username and password are required.');
  }
  // Reject oversized credentials before the (deliberately slow) bcrypt/DB work.
  if (body.username.length > 100 || body.password.length > 200) {
    return errorResponse(res, 401, 'Invalid username or password.');
  }
  try {
    const result = await pool.query(`${USER_PROFILE_SELECT} WHERE lower(u.username) = lower($1) LIMIT 1`, [body.username.trim()]);
    const user = result.rows[0];
    if (!user) return errorResponse(res, 401, 'Invalid username or password.');
    if (user.is_archived) {
      return errorResponse(res, 403, 'This account has been archived. Contact an officer to restore access.');
    }
    if (!user.is_approved) return errorResponse(res, 401, 'Invalid username or password.');
    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      return errorResponse(res, 423, 'Account temporarily locked. Try again later.');
    }
    // Lockout expiry grace: the first attempt right after a lock expires starts a fresh window.
    // failed_login_attempts resets to 0 but total_failed_logins (audit counter) is never reset.
    const lockExpired = Boolean(user.locked_until);
    if (lockExpired) {
      await pool.query(`UPDATE users SET failed_login_attempts = 0 WHERE id = $1 AND locked_until IS NOT NULL`, [user.id]);
    }
    const valid = typeof user.password === 'string' && user.password.startsWith('$2')
      ? await bcrypt.compare(body.password, user.password).catch(() => false)
      : false;
    if (!valid) {
      await pool.query(`UPDATE users SET failed_login_attempts = COALESCE(failed_login_attempts, 0) + 1,
        total_failed_logins = COALESCE(total_failed_logins, 0) + 1,
        locked_until = CASE WHEN COALESCE(failed_login_attempts, 0) + 1 >= 5 THEN NOW() + INTERVAL '15 minutes' ELSE locked_until END
        WHERE id = $1`, [user.id]);
      return errorResponse(res, 401, 'Invalid username or password.');
    }
    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      return errorResponse(res, 423, 'Account temporarily locked. Try again later.');
    }
    await pool.query('UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = $1', [user.id]);
    // Note: total_failed_logins is intentionally NOT reset — it is the permanent audit counter.
    // The password check alone does not authenticate an MFA-protected account.
    // MFA is mandatory for every account that can touch association finances or
    // records, not only the President.
    const isMfaEnforced = MFA_ENFORCED_ROLES.includes(user.role.trim().toLowerCase().replace(/\s+/g, '_'))
      || Boolean(user.mfa_enabled);
    if (isMfaEnforced) {
      // `/api/auth/login` is public, so the TOTP secret is never returned here:
      // anyone holding just the password could otherwise enrol their own
      // authenticator and defeat the second factor. The challenge below records
      // that the password was verified; `/api/auth/mfa/enroll` then releases the
      // setup key once, to that same caller, before a session exists.
      const activeSecret = user.totp_secret || user.pending_totp_secret || encodeBase32(randomBytes(20));
      if (!user.totp_secret) {
        if (user.pending_totp_secret !== activeSecret) {
          await pool.query('UPDATE users SET pending_totp_secret = $1 WHERE id = $2', [activeSecret, user.id]);
          user.pending_totp_secret = activeSecret;
        }
        return sendResponse(res, 200, {
          success: true,
          mfaSetupRequired: true,
          challengeToken: newChallenge('mfa-setup', user.id, { passwordVerified: true })
        });
      }
      if (typeof body.totpCode !== 'string') {
        return sendResponse(res, 200, {
          success: true,
          mfaRequired: true,
          challengeToken: newChallenge('mfa-login', user.id, { passwordVerified: true })
        });
      }
      const step = verifyTotp(activeSecret, body.totpCode, Date.now(), user.totp_last_used_step);
      if (step === null) {
        await recordMfaFailure(pool, user.id);
        return errorResponse(res, 401, 'Invalid authentication code.');
      }
      const consumed = await pool.query(`UPDATE users SET totp_last_used_step = $1, mfa_enabled = TRUE
        WHERE id = $2 AND (totp_last_used_step IS NULL OR totp_last_used_step < $1) RETURNING id`, [step, user.id]);
      if (!consumed.rowCount) return errorResponse(res, 401, 'Authentication code already used.');
    }
    const token = issueSessionToken(user);
    setSessionCookie(req, res, token);
    return sendResponse(res, 200, { success: true, user: safeUser(user) });
  } catch (error) {
    console.error('[Auth login failure]', error);
    return errorResponse(res, 500, 'Unable to complete login.');
  }
}

/**
 * Issues the authenticator setup key for an `mfa-setup` challenge.
 *
 * This endpoint exists because `/api/auth/login` is public and must never hand
 * out a TOTP secret. The single exception is the first President created by
 * `/api/auth/bootstrap`: that caller proved possession of the out-of-band
 * bootstrap secret, so its setup key is released here like any other.
 *
 * Either way the envelope is single-use — the challenge token is signed with a
 * random nonce and is refused once `pending_totp_secret` has already been
 * delivered.
 */
export async function mfaEnrollHandler(req: any, res: any) {
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, 'Cross-origin requests are not allowed.');
  if (isAuthRateLimited(req, 'mfa-enroll')) return errorResponse(res, 429, 'Too many authentication attempts. Please try again shortly.');
  try {
    signingSecret();
    const body = await readBody(req);
    const claims = body?.challengeToken ? verifyToken(String(body.challengeToken)) : null;
    if (!claims || claims.kind !== 'mfa-setup') {
      return errorResponse(res, 401, 'Invalid or expired MFA challenge.');
    }
    if (!claims.bootstrap && !claims.passwordVerified) {
      return errorResponse(res, 401, 'Invalid or expired MFA challenge.');
    }
    const pool = getPool();
    await initialize(pool);
    const result = await pool.query(`${USER_PROFILE_SELECT} WHERE u.id = $1`, [claims.sub]);
    const user = result.rows[0];
    if (!user || !user.is_approved) {
      return errorResponse(res, 401, 'Invalid or expired MFA challenge.');
    }
    if (user.totp_secret) {
      // Already enrolled: a setup key must never be re-issued from here. A lost
      // device is handled by the officer console (President/Secretary reset).
      return errorResponse(res, 409, 'An authenticator is already enrolled for this account.');
    }
    const secret = user.pending_totp_secret || encodeBase32(randomBytes(20));
    if (!user.pending_totp_secret) {
      await pool.query('UPDATE users SET pending_totp_secret = $1 WHERE id = $2', [secret, user.id]);
    }
    return sendResponse(res, 200, {
      success: true,
      mfaSetupRequired: true,
      secret,
      otpauthUrl: `otpauth://totp/${encodeURIComponent(`FAMS:${user.username}`)}?secret=${secret}&issuer=FAMS&algorithm=SHA1&digits=6&period=30`,
    });
  } catch (error) {
    console.error('[Auth MFA enroll failure]', error);
    return errorResponse(res, 500, 'Unable to start authenticator setup.');
  }
}

/**
 * A lost or replaced phone must be re-enrolled, never recovered: the old secret
 * is destroyed and a fresh one generated. The President may reset any officer;
 * the Secretary may reset Member accounts only. The President's own account is
 * reset from their own desk (Executive panel), never by another officer.
 */
export async function mfaResetHandler(req: any, res: any) {
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, 'Cross-origin requests are not allowed.');
  if (isAuthRateLimited(req, 'mfa-reset')) return errorResponse(res, 429, 'Too many attempts. Please try again shortly.');
  let actor: SafeUser | null;
  let pool: Pool;
  try {
    actor = await getAuthenticatedUser(req);
    pool = getPool();
    await initialize(pool);
  } catch (error: any) {
    console.error('[Auth MFA reset setup failure]', error?.message || error);
    return errorResponse(res, 503, 'Authentication is not configured or unavailable.');
  }
  if (!actor) return errorResponse(res, 401, 'Authentication required.');

  const body = await readBody(req);
  if (!body || typeof body.targetUserId !== 'string' || typeof body.currentPassword !== 'string') {
    return errorResponse(res, 400, 'Target account and your current password are required.');
  }

  const delegationScopes = isVicePresidentRole(actor.role)
    ? await getUserDelegationScopes(pool, actor.id).catch(() => new Set<DelegationScope>())
    : new Set<DelegationScope>();
  const hasDelegatedPasswordChange = isVicePresidentRole(actor.role) && delegationScopes.has('password_change');
  const managesOfficers = isPresidentRole(actor.role) || hasDelegatedPasswordChange;
  const managesMembers = isSecretaryRole(actor.role) || hasDelegatedPasswordChange;
  // Self-service re-enrolment is limited to accounts whose role requires MFA.
  const canEnrolSelf = MFA_ENFORCED_ROLES.includes(
    actor.role.trim().toLowerCase().replace(/\s+/g, '_')
  );
  const isSelf = body.targetUserId === actor.id && canEnrolSelf;
  if (!managesOfficers && !managesMembers && !isSelf) {
    return errorResponse(
      res,
      403,
      isVicePresidentRole(actor.role)
        ? 'An active password-change delegation from the President is required.'
        : 'President or Secretary access is required.'
    );
  }

  try {
    // Step-up: a hijacked session alone must not be able to wipe an officer's MFA.
    const actorRow = (await pool.query('SELECT * FROM users WHERE id = $1', [actor.id])).rows[0];
    if (!actorRow || !await bcrypt.compare(body.currentPassword, actorRow.password)) {
      return errorResponse(res, 401, 'Current password is incorrect.');
    }
    const target = (await pool.query('SELECT * FROM users WHERE id = $1', [body.targetUserId])).rows[0];
    if (!target) return errorResponse(res, 404, 'Target account was not found.');
    if (isPresidentRole(target.role) && !isSelf) {
      return errorResponse(res, 403, 'The President resets their own two-factor authentication.');
    }
    if (!isSelf && managesMembers) {
      if (!managesOfficers && !isMemberRole(target.role)) {
        return errorResponse(res, 403, 'Secretary access can reset Member accounts only.');
      }
    }
    const secret = await clearEnrollment(pool, target.id);
    return sendResponse(res, 200, {
      success: true,
      message: 'Two-factor authentication was reset. The account must enrol an authenticator at its next sign-in.',
      // Only the account's own console sees the fresh key; an officer resetting a
      // colleague never learns their secret.
      ...(isSelf ? { secret } : {}),
    });
  } catch (error) {
    console.error('[Auth MFA reset failure]', error);
    return errorResponse(res, 500, 'Unable to reset two-factor authentication.');
  }
}

export async function mfaConfirmHandler(req: any, res: any) {
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, 'Cross-origin requests are not allowed.');
  if (isAuthRateLimited(req, 'mfa-confirm')) return errorResponse(res, 429, 'Too many verification attempts. Please try again shortly.');
  try {
    signingSecret();
    const body = await readBody(req);
    const claims = body?.challengeToken ? verifyToken(String(body.challengeToken)) : null;
    if (!claims || !['mfa-login', 'mfa-setup'].includes(claims.kind) || typeof body.totpCode !== 'string') {
      return errorResponse(res, 401, 'Invalid or expired MFA challenge.');
    }
    const pool = getPool();
    await initialize(pool);
    const client = await pool.connect();
    let user: any;
    try {
      await client.query('BEGIN');
      const result = await client.query(`${USER_PROFILE_SELECT} WHERE u.id = $1 FOR UPDATE OF u`, [claims.sub]);
      user = result.rows[0];
      if (!user) {
        await client.query('ROLLBACK');
        return errorResponse(res, 401, 'Invalid or expired MFA challenge.');
      }
      if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
        await client.query('ROLLBACK');
        return errorResponse(res, 423, 'Account temporarily locked. Try again later.');
      }
      if (claims.kind === 'mfa-setup') {
        if (!claims.bootstrap && !claims.passwordVerified) {
          await client.query('ROLLBACK');
          return errorResponse(res, 401, 'Invalid or expired MFA challenge.');
        }
        const secret = user.pending_totp_secret || user.totp_secret;
        const step = secret ? verifyTotp(secret, body.totpCode) : null;
        if (step === null) {
          await recordMfaFailure(client as any, user.id);
          await client.query('COMMIT');
          return errorResponse(res, 401, 'Invalid authentication code.');
        }
        // Second, independent check using the browser's own RFC 6238 helper, so
        // enrolment cannot succeed on a code the client would reject.
        if (secret && !(await verifyTotpCode(secret, body.totpCode))) {
          await recordMfaFailure(client as any, user.id);
          await client.query('COMMIT');
          return errorResponse(res, 401, 'Invalid authentication code.');
        }
        await client.query(`UPDATE users SET totp_secret = $1, pending_totp_secret = NULL,
          mfa_enabled = TRUE, totp_last_used_step = $2, failed_login_attempts = 0,
          locked_until = NULL WHERE id = $3`, [secret, step, user.id]);
        user.totp_secret = secret;
        user.pending_totp_secret = null;
        user.mfa_enabled = true;
      } else {
        const secret = user.totp_secret || user.pending_totp_secret;
        if (!secret) {
          await client.query('ROLLBACK');
          return errorResponse(res, 401, 'Invalid or expired MFA challenge.');
        }
        const step = verifyTotp(secret, body.totpCode, Date.now(), user.totp_last_used_step);
        if (step === null) {
          await recordMfaFailure(client as any, user.id);
          await client.query('COMMIT');
          return errorResponse(res, 401, 'Invalid authentication code.');
        }
        await client.query(`UPDATE users SET totp_last_used_step = $1, totp_secret = COALESCE(totp_secret, $2), mfa_enabled = TRUE
          WHERE id = $3 AND (totp_last_used_step IS NULL OR totp_last_used_step < $1)`, [step, secret, user.id]);
        user.mfa_enabled = true;
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => { });
      throw error;
    } finally {
      client.release();
    }
    const token = issueSessionToken(user);
    setSessionCookie(req, res, token);
    return sendResponse(res, 200, { success: true, user: safeUser(user) });
  } catch (error) {
    console.error('[Auth MFA confirm failure]', error);
    return errorResponse(res, 500, 'Unable to complete MFA verification.');
  }
}

export async function bootstrapHandler(req: any, res: any) {
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, 'Cross-origin requests are not allowed.');
  if (isAuthRateLimited(req, 'bootstrap')) return errorResponse(res, 429, 'Too many bootstrap attempts. Please try again shortly.');
  const bootstrapSecret = process.env.FAMS_BOOTSTRAP_SECRET || process.env.BOOTSTRAP_SECRET || '';
  if (!bootstrapSecret || bootstrapSecret.length < 32) return errorResponse(res, 503, 'Bootstrap is not configured.');
  let pool: Pool;
  try {
    signingSecret();
    pool = getPool();
    await initialize(pool);
  } catch (error: any) {
    console.error('[Auth bootstrap setup failure]', error?.message || error);
    return errorResponse(res, 503, 'Authentication service is unavailable.');
  }
  const body = await readBody(req);
  if (!body || typeof body.bootstrapSecret !== 'string' || typeof body.name !== 'string'
    || typeof body.username !== 'string' || typeof body.password !== 'string') {
    return errorResponse(res, 400, 'Bootstrap details are required.');
  }
  const supplied = Buffer.from(body.bootstrapSecret);
  const expected = Buffer.from(bootstrapSecret);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return errorResponse(res, 401, 'Invalid bootstrap credentials.');
  }
  const username = body.username.trim().toLowerCase();
  const policyError = validatePasswordPolicy(body.password, username, 'President', []);
  if (!body.name.trim() || !/^[a-z0-9._-]{3,100}$/.test(username) || policyError) {
    return errorResponse(res, 400, policyError || 'Name or username is invalid.');
  }
  const hash = await bcrypt.hash(body.password, BCRYPT_COST);
  const secret = encodeBase32(randomBytes(20));
  const client = await pool.connect();
  let row: any;
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('fams:first-president-bootstrap'))");
    const existing = await client.query(`SELECT id FROM users
      WHERE lower(replace(role, ' ', '_')) = 'president' OR lower(username) = lower($1) LIMIT 1 FOR UPDATE`, [username]);
    if (existing.rows.length) {
      await client.query('ROLLBACK');
      return errorResponse(res, 409, 'The first President account has already been initialized.');
    }
    const presidentId = randomBytes(16).toString('hex');
    const presidentName = cleanText(body.name.trim(), 200) || username;
    const joinedDate = new Date().toISOString().slice(0, 10);
    await client.query(
      `INSERT INTO members (id, name, joined_date, status, registration_status)
       VALUES ($1, $2, $3, 'Active', 'Confirmed')
       ON CONFLICT (id) DO NOTHING`,
      [presidentId, presidentName, joinedDate]
    );
    const inserted = await client.query(`INSERT INTO users
      (id, member_id, username, password, role, is_approved, password_history, password_changed_at, must_change_password,
       failed_login_attempts, locked_until, reset_requested, pending_totp_secret, mfa_enabled)
      VALUES ($1, $1, $2, $3, 'President', TRUE, '[]'::jsonb, NOW(), FALSE, 0, NULL, FALSE, $4, FALSE)
      RETURNING *`, [presidentId, username, hash, secret]);
    row = { ...inserted.rows[0], name: presidentName, joined_date: joinedDate, status: 'Active' };
    await client.query('COMMIT');
  } catch (error: any) {
    await client.query('ROLLBACK').catch(() => { });
    if (error?.code === '23505') return errorResponse(res, 409, 'A unique President seat or username is already present.');
    console.error('[Auth bootstrap failure]', error);
    return errorResponse(res, 500, 'Unable to initialize the first President account.');
  } finally {
    client.release();
  }
  const challengeToken = newChallenge('mfa-setup', row.id, { bootstrap: true });
  return sendResponse(res, 200, enrollmentPayload(row, secret, challengeToken));
}

export async function sessionHandler(req: any, res: any) {
  try {
    const session = await readAuthenticatedSession(req);
    const user = session && session.user.isApproved ? session.user : null;
    if (user && session) {
      const token = issueSessionToken(
        { id: user.id, session_version: session.sessionVersion },
        session.claims.iat
      );
      setSessionCookie(req, res, token);
    }
    return sendResponse(res, 200, {
      authenticated: Boolean(user),
      user: user || null,
      configured: isDatabaseConfigured(),
      // Paired with `configured` so the login screen only offers the one-time
      // President/Admin setup when the database really has no President yet.
      // Null (not false) when it cannot be determined.
      hasPresident: await hasPresidentAccount()
    });
  } catch (error: any) {
    console.error('[Auth session check failure]', error?.message || error);
    return errorResponse(res, 503, 'Authentication is not configured or unavailable.');
  }
}

export async function logoutHandler(req: any, res: any) {
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, 'Cross-origin requests are not allowed.');
  try { signingSecret(); } catch (error: any) {
    console.error('[Auth logout config failure]', error?.message || error);
    return errorResponse(res, 503, 'Authentication is not configured.');
  }
  // Revoke the current session server-side by bumping session_version so a
  // previously copied cookie cannot be replayed after logout.
  try {
    const token = getCookie(req, SESSION_COOKIE);
    const claims = token ? verifyToken(token) : null;
    if (claims && claims.kind === 'session' && isDatabaseConfigured()) {
      const pool = getPool();
      await pool.query(
        'UPDATE users SET session_version = COALESCE(session_version, 0) + 1 WHERE id = $1',
        [claims.sub]
      ).catch(() => undefined);
    }
  } catch {
    // Always clear the browser cookie even if the DB is unreachable.
  }
  setSessionCookie(req, res);
  return sendResponse(res, 200, { success: true });
}

export async function passwordChangeHandler(req: any, res: any) {
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, 'Cross-origin requests are not allowed.');
  if (isAuthRateLimited(req, 'password-change')) return errorResponse(res, 429, 'Too many attempts. Please try again shortly.');
  let user: SafeUser | null;
  let pool: Pool;
  try {
    user = await getAuthenticatedUser(req);
    pool = getPool();
    await initialize(pool);
  } catch (error: any) {
    console.error('[Auth password change setup failure]', error?.message || error);
    return errorResponse(res, 503, 'Authentication is not configured or unavailable.');
  }
  if (!user) return errorResponse(res, 401, 'Authentication required.');
  const body = await readBody(req);
  if (!body || typeof body.newPassword !== 'string') return errorResponse(res, 400, 'New password is required.');
  try {
    const result = await pool.query(`${USER_PROFILE_SELECT} WHERE u.id = $1`, [user.id]);
    const row = result.rows[0];
    if (!row) return errorResponse(res, 401, 'Authentication required.');
    if (!(row.must_change_password && body.currentPassword === undefined)) {
      if (typeof body.currentPassword !== 'string' || !await bcrypt.compare(body.currentPassword, row.password)) {
        return errorResponse(res, 401, 'Current password is incorrect.');
      }
    }
    const history = Array.isArray(row.password_history) ? row.password_history : [];
    const policyError = passwordPolicyError(body.newPassword, row.username, row.role, row.password, history);
    if (policyError) return errorResponse(res, 400, policyError);
    const newHash = await bcrypt.hash(body.newPassword, BCRYPT_COST);
    const nextHistory = [...history, { hash: row.password, changedAt: new Date().toISOString() }].slice(-PASSWORD_HISTORY_LIMIT);
    const updated = await pool.query(`UPDATE users SET password = $1, password_history = $2::jsonb,
      password_changed_at = NOW(), must_change_password = FALSE, failed_login_attempts = 0, locked_until = NULL,
      session_version = COALESCE(session_version, 0) + 1
      WHERE id = $3 RETURNING *`, [newHash, JSON.stringify(nextHistory), row.id]);
    if (typeof row.password === 'string' && row.password) {
      await pool.query(
        'INSERT INTO user_password_history(id, user_id, password_hash, changed_at) VALUES ($1, $2, $3, NOW()) ON CONFLICT DO NOTHING',
        [randomBytes(12).toString('hex'), row.id, row.password]
      ).catch(() => undefined);
    }
    const mergedRow = { ...row, ...updated.rows[0] };
    // Re-issue a fresh session cookie for this caller while invalidating all other sessions.
    setSessionCookie(req, res, issueSessionToken(mergedRow));
    return sendResponse(res, 200, { success: true, user: safeUser(mergedRow) });
  } catch (error) {
    console.error('[Auth password change failure]', error);
    return errorResponse(res, 500, 'Unable to change password.');
  }
}

export async function passwordResetHandler(req: any, res: any) {
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, 'Cross-origin requests are not allowed.');
  if (isAuthRateLimited(req, 'password-reset')) return errorResponse(res, 429, 'Too many attempts. Please try again shortly.');
  let actor: SafeUser | null;
  let pool: Pool;
  try {
    actor = await getAuthenticatedUser(req);
    pool = getPool();
    await initialize(pool);
  } catch (error: any) {
    console.error('[Auth password reset setup failure]', error?.message || error);
    return errorResponse(res, 503, 'Authentication is not configured or unavailable.');
  }
  if (!actor) return errorResponse(res, 401, 'Authentication required.');
  const delegationScopes = isVicePresidentRole(actor.role)
    ? await getUserDelegationScopes(pool, actor.id).catch(() => new Set<DelegationScope>())
    : new Set<DelegationScope>();
  const hasDelegatedPasswordChange = isVicePresidentRole(actor.role) && delegationScopes.has('password_change');
  if (!isPresidentRole(actor.role) && !isSecretaryRole(actor.role) && !hasDelegatedPasswordChange) {
    return errorResponse(
      res,
      403,
      isVicePresidentRole(actor.role)
        ? 'An active password-change delegation from the President is required to reset passwords.'
        : 'President or Secretary access is required.'
    );
  }
  const body = await readBody(req);
  if (!body || typeof body.targetUserId !== 'string' || typeof body.currentPassword !== 'string'
    || typeof body.newPassword !== 'string') {
    return errorResponse(res, 400, 'Current password, target user, and new password are required.');
  }
  try {
    const client = await pool.connect();
    let target: any;
    try {
      await client.query('BEGIN');
      const actorResult = await client.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [actor.id]);
      const actorRow = actorResult.rows[0];
      if (!actorRow || !await bcrypt.compare(body.currentPassword, actorRow.password)) {
        await client.query('ROLLBACK');
        return errorResponse(res, 401, 'Current password is incorrect.');
      }
      const targetResult = await client.query(`${USER_PROFILE_SELECT} WHERE u.id = $1 FOR UPDATE OF u`, [body.targetUserId]);
      target = targetResult.rows[0];
      if (!target) {
        await client.query('ROLLBACK');
        return errorResponse(res, 404, 'Target account was not found.');
      }
      if (isPresidentRole(target.role)) {
        await client.query('ROLLBACK');
        return errorResponse(res, 403, 'President accounts cannot be reset through this endpoint.');
      }
      if (isSecretaryRole(actorRow.role) && !isMemberRole(target.role)) {
        await client.query('ROLLBACK');
        return errorResponse(res, 403, 'Secretary access can reset Member accounts only.');
      }
      const history = Array.isArray(target.password_history) ? target.password_history : [];
      const policyError = passwordPolicyError(body.newPassword, target.username, target.role, target.password, history);
      if (policyError) {
        await client.query('ROLLBACK');
        return errorResponse(res, 400, policyError);
      }
      const newHash = await bcrypt.hash(body.newPassword, BCRYPT_COST);
      const nextHistory = typeof target.password === 'string' && target.password.startsWith('$2')
        ? [...history, { hash: target.password, changedAt: new Date().toISOString() }].slice(-PASSWORD_HISTORY_LIMIT)
        : history.slice(-PASSWORD_HISTORY_LIMIT);
      const updated = await client.query(`UPDATE users SET password = $1, password_history = $2::jsonb,
        password_changed_at = NOW(), must_change_password = TRUE, failed_login_attempts = 0,
        locked_until = NULL, reset_requested = FALSE,
        session_version = COALESCE(session_version, 0) + 1,
        is_approved = CASE WHEN password IS NULL OR password = '' OR password NOT LIKE '$2%' THEN TRUE ELSE is_approved END
        WHERE id = $3 RETURNING *`,
        [newHash, JSON.stringify(nextHistory), target.id]);
      if (typeof target.password === 'string' && target.password.startsWith('$2')) {
        await client.query(
          'INSERT INTO user_password_history(id, user_id, password_hash, changed_at) VALUES ($1, $2, $3, NOW()) ON CONFLICT DO NOTHING',
          [randomBytes(12).toString('hex'), target.id, target.password]
        ).catch(() => undefined);
      }
      target = { ...target, ...updated.rows[0] };
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => { });
      throw error;
    } finally {
      client.release();
    }
    return sendResponse(res, 200, { success: true, user: safeUser(target) });
  } catch (error) {
    console.error('[Auth password reset failure]', error);
    return errorResponse(res, 500, 'Unable to reset password.');
  }
}

export async function accountProvisionHandler(req: any, res: any) {
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, 'Cross-origin requests are not allowed.');
  let actor: SafeUser | null;
  let pool: Pool;
  try {
    actor = await getAuthenticatedUser(req);
    pool = getPool();
    await initialize(pool);
  } catch (error: any) {
    console.error('[Auth account provision setup failure]', error?.message || error);
    return errorResponse(res, 503, 'Authentication is not configured or unavailable.');
  }
  if (!actor) return errorResponse(res, 401, 'Authentication required.');
  if (!isPresidentRole(actor.role) && !isSecretaryRole(actor.role)) {
    return errorResponse(res, 403, 'President or Secretary access is required.');
  }

  const body = await readBody(req);
  if (!body || typeof body.id !== 'string' || typeof body.username !== 'string'
    || typeof body.password !== 'string' || typeof body.name !== 'string'
    || typeof body.role !== 'string') {
    return errorResponse(res, 400, 'Account ID, name, username, role, and password are required.');
  }

  const id = body.id.trim();
  const username = body.username.trim().toLowerCase();
  const name = (cleanText(body.name.trim(), 200) || '').trim();
  const requestedRole = body.role.trim();
  const normalizedRole = requestedRole.toLowerCase().replace(/\s+/g, '_');
  const role = isMemberRole(requestedRole)
    ? 'Member'
    : PROVISIONABLE_OFFICER_ROLES.find(candidate => candidate.toLowerCase() === normalizedRole);
  if (!/^[a-zA-Z0-9._:-]{1,100}$/.test(id)
    || !/^[a-z0-9._-]{3,100}$/.test(username)
    || !name
    || name.length > 200
    || body.password.length > 200) {
    return errorResponse(res, 400, 'Account details are invalid.');
  }
  if (!role) return errorResponse(res, 403, 'You are not allowed to create this account role.');
  if (!canProvisionAccountRole(actor.role, role)) {
    return errorResponse(res, 403, 'You are not allowed to create this account role.');
  }

  const client = await pool.connect();
  let row: any;
  try {
    await client.query('BEGIN');
    const targetResult = await client.query(`${USER_PROFILE_SELECT} WHERE u.id = $1 FOR UPDATE OF u`, [id]);
    const target = targetResult.rows[0];
    if (target) {
      if (isPresidentRole(target.role) || !canProvisionAccountRole(actor.role, target.role)) {
        await client.query('ROLLBACK');
        return errorResponse(res, 403, 'You are not allowed to manage this account.');
      }
      if (target.role.trim().toLowerCase().replace(/\s+/g, '_') !== role.toLowerCase().replace(/\s+/g, '_')) {
        await client.query('ROLLBACK');
        return errorResponse(res, 403, 'Account roles cannot be changed through credential setup.');
      }
      const usernameInUse = await client.query(
        'SELECT id FROM users WHERE lower(username) = lower($1) AND id <> $2 LIMIT 1',
        [username, id]
      );
      if (usernameInUse.rows.length) {
        await client.query('ROLLBACK');
        return errorResponse(res, 409, 'That username is already in use.');
      }
      const history = Array.isArray(target.password_history) ? target.password_history : [];
      const policyError = passwordPolicyError(body.password, username, target.role, target.password, history);
      if (policyError) {
        await client.query('ROLLBACK');
        return errorResponse(res, 400, policyError);
      }
      const passwordHash = await bcrypt.hash(body.password, BCRYPT_COST);
      const nextHistory = typeof target.password === 'string' && target.password.startsWith('$2')
        ? [...history, { hash: target.password, changedAt: new Date().toISOString() }].slice(-PASSWORD_HISTORY_LIMIT)
        : history.slice(-PASSWORD_HISTORY_LIMIT);
      const linkedMemberId = target.member_id || id;
      const isTargetMemberRole = isMemberRole(target.role);
      await client.query(
        `INSERT INTO members (id, name, joined_date, status, registration_status)
         VALUES ($1, $2, NOW()::text, $3, $4)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name`,
        [
          linkedMemberId,
          name,
          isTargetMemberRole ? 'Inactive' : 'Active',
          isTargetMemberRole ? 'Awaiting Treasurer Fee' : 'Confirmed'
        ]
      );
      const updated = await client.query(`UPDATE users SET username = $1, password = $2, member_id = COALESCE(member_id, $3),
        password_history = $4::jsonb, password_changed_at = NOW(), must_change_password = FALSE,
        failed_login_attempts = 0, locked_until = NULL, reset_requested = FALSE,
        is_approved = CASE WHEN password IS NULL OR password = '' OR password NOT LIKE '$2%' THEN TRUE ELSE is_approved END
        WHERE id = $5 RETURNING *`,
        [username, passwordHash, linkedMemberId, JSON.stringify(nextHistory), id]);
      row = { ...target, ...updated.rows[0], name };
    } else {
      const usernameInUse = await client.query(
        'SELECT id FROM users WHERE lower(username) = lower($1) LIMIT 1',
        [username]
      );
      if (usernameInUse.rows.length) {
        await client.query('ROLLBACK');
        return errorResponse(res, 409, 'That username is already in use.');
      }
      const policyError = validatePasswordPolicy(body.password, username, role, []);
      if (policyError) {
        await client.query('ROLLBACK');
        return errorResponse(res, 400, policyError);
      }
      const passwordHash = await bcrypt.hash(body.password, BCRYPT_COST);
      const joinedDate = new Date().toISOString().slice(0, 10);
      const isNewMemberRole = isMemberRole(role);
      await client.query(
        `INSERT INTO members (id, name, joined_date, status, registration_status)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name`,
        [
          id,
          name,
          joinedDate,
          isNewMemberRole ? 'Inactive' : 'Active',
          isNewMemberRole ? 'Awaiting Treasurer Fee' : 'Confirmed'
        ]
      );
      const inserted = await client.query(`INSERT INTO users
        (id, member_id, username, password, role, is_approved, password_history,
         password_changed_at, must_change_password, failed_login_attempts, locked_until, reset_requested)
        VALUES ($1, $1, $2, $3, $4, TRUE, '[]'::jsonb, NOW(), FALSE, 0, NULL, FALSE)
        RETURNING *`,
        [id, username, passwordHash, role]);
      row = { ...inserted.rows[0], name, joined_date: joinedDate, status: isNewMemberRole ? 'Inactive' : 'Active' };
    }
    await client.query('COMMIT');
  } catch (error: any) {
    await client.query('ROLLBACK').catch(() => { });
    if (error?.code === '23505') return errorResponse(res, 409, 'That account ID, username, or role is already in use.');
    console.error('[Auth account provisioning failure]', error);
    return errorResponse(res, 500, 'Unable to create or update the account.');
  } finally {
    client.release();
  }
  return sendResponse(res, 200, { success: true, user: safeUser(row) });
}

export async function passwordResetRequestHandler(req: any, res: any) {
  if (req.method && req.method !== 'POST') return errorResponse(res, 405, 'Method not allowed.');
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, 'Cross-origin requests are not allowed.');
  if (isAuthRateLimited(req, 'password-request')) return errorResponse(res, 429, 'Too many reset requests. Please try again shortly.');
  const body: any = await parseRequestBody(req).catch(() => null);
  const username = typeof body?.username === 'string' ? body.username.trim() : '';
  const sitio = typeof body?.sitio === 'string' ? body.sitio.trim() : '';
  const validSitios = new Set(['Sitio Tapon', 'Sitio Pundok 1', 'Sitio Pundok 2', 'Sitio Lamak', 'Sitio Patag 1']);
  if (!username || username.length > 120 || !validSitios.has(sitio)) {
    return errorResponse(res, 400, 'Please enter your username and select your assigned Sitio.');
  }

  // Always return a uniform non-enumerating success response so unauthenticated callers
  // cannot probe which usernames exist.
  const uniformMessage = 'If an account matches those details, a password reset request has been sent to the AFA officers.';

  if (!isDatabaseConfigured()) {
    return sendResponse(res, 200, { success: true, offlineMode: true, message: uniformMessage });
  }

  try {
    await ensureDatabaseSchema(getPool());
    await getPool().query(
      `UPDATE users u
       SET reset_requested = TRUE
       FROM members m
       WHERE m.id = u.member_id
         AND lower(u.username) = lower($1)
         AND u.is_approved IS NOT FALSE
         AND lower(coalesce(m.farm_location, '')) = lower($2)`,
      [username, sitio]
    );
  } catch (error) {
    console.error('[Auth password reset request failure]', error);
    return errorResponse(res, 503, 'Unable to record your password reset request right now.');
  }

  return sendResponse(res, 200, { success: true, message: uniformMessage });
}

export async function selfRegisterHandler(req: any, res: any) {
  if (req.method && req.method !== 'POST') return errorResponse(res, 405, 'Method not allowed.');
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, 'Cross-origin requests are not allowed.');
  if (isAuthRateLimited(req, 'self-register')) return errorResponse(res, 429, 'Too many registration requests. Please try again shortly.');

  const body: any = await readBody(req);
  if (!body || typeof body.username !== 'string' || typeof body.password !== 'string' || typeof body.name !== 'string') {
    return errorResponse(res, 400, 'Full name, username, and password are required.');
  }
  const username = body.username.trim().toLowerCase();
  const name = (cleanText(body.name.trim(), 200) || '').trim();
  const validSitios = new Set(['Sitio Tapon', 'Sitio Pundok 1', 'Sitio Pundok 2', 'Sitio Lamak', 'Sitio Patag 1']);
  const rawLocation = typeof body.farmLocation === 'string' ? (cleanText(body.farmLocation, 120) || '').trim() : '';
  const farmLocation = rawLocation && validSitios.has(rawLocation) ? rawLocation : (rawLocation || 'Sitio Tapon');
  const contactNumber = typeof body.contactNumber === 'string' ? (cleanText(body.contactNumber, 50) || '').trim() : '';
  const rsbsaNumber = typeof body.rsbsaNumber === 'string' && body.rsbsaNumber.trim()
    ? (cleanText(body.rsbsaNumber, 100) || '').trim() || null
    : null;
  const isRsbsaRegistered = Boolean(body.isRsbsaRegistered);
  const validGenders = new Set(['Male', 'Female', 'Prefer not to say']);
  const rawGender = typeof body.gender === 'string' ? body.gender.trim() : '';
  const gender = validGenders.has(rawGender) ? rawGender : 'Male';
  const birthDate = cleanDateString(body.birthDate, 50);
  const cleanedCrops = cleanTextList(body.primaryCrops, 80, 15);
  const primaryCrops = cleanedCrops.length > 0 ? cleanedCrops : ['Vegetables'];

  if (!/^[a-z0-9._-]{3,100}$/.test(username) || !name || name.length > 200) {
    return errorResponse(res, 400, 'Enter a valid full name and username (3+ letters/numbers).');
  }
  const policyError = validatePasswordPolicy(body.password, username, 'Member', []);
  if (policyError) return errorResponse(res, 400, policyError);

  if (!isDatabaseConfigured()) {
    return sendResponse(res, 200, {
      success: true,
      offlineMode: true,
      message: 'Registration submitted. Awaiting Secretary approval and Treasurer membership fee verification.'
    });
  }

  let pool: Pool;
  try {
    pool = getPool();
    await initialize(pool);
  } catch (error: any) {
    console.error('[Auth self-register setup failure]', error?.message || error);
    return errorResponse(res, 503, 'Registration service is temporarily unavailable.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query('SELECT id FROM users WHERE lower(username) = lower($1) LIMIT 1', [username]);
    if (existing.rows.length > 0) {
      await client.query('ROLLBACK');
      return errorResponse(res, 409, 'That username is already in use.');
    }
    const id = `member-${Date.now()}-${randomBytes(3).toString('hex')}`;
    const memberIdNumber: string | null = null;
    const todayStr = new Date().toISOString().slice(0, 10);
    const hash = await bcrypt.hash(body.password, BCRYPT_COST);

    await client.query(
      `INSERT INTO members
        (id, name, farm_location, primary_crops, contact_number, status, joined_date,
         rsbsa_number, is_rsbsa_registered, gender, birth_date, registration_status)
       VALUES ($1, $2, $3, $4, $5, 'Inactive', $6, $7, $8, $9, $10, 'Pending Secretary Approval')`,
      [id, name, farmLocation, primaryCrops, contactNumber || 'None', todayStr, rsbsaNumber, isRsbsaRegistered, gender, birthDate]
    );

    if (primaryCrops.length > 0) {
      await client.query(
        `INSERT INTO member_crops(member_id, crop_name)
         SELECT $1, c FROM unnest($2::text[]) AS t(c)
         ON CONFLICT DO NOTHING`,
        [id, primaryCrops]
      ).catch(() => undefined);
    }

    await client.query(
      `INSERT INTO users
        (id, member_id, username, password, role, is_approved, password_history,
         password_changed_at, must_change_password, failed_login_attempts, locked_until, reset_requested, mfa_enabled)
       VALUES ($1, $1, $2, $3, 'Member', FALSE, '[]'::jsonb, NOW(), FALSE, 0, NULL, FALSE, FALSE)`,
      [id, username, hash]
    );

    await client.query('COMMIT');
    return sendResponse(res, 200, {
      success: true,
      id,
      memberIdNumber,
      message: 'Registration submitted! The Secretary will review and approve your registration, and the Treasurer will verify your membership fee.'
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => { });
    console.error('[Auth self-register failure]', error);
    return errorResponse(res, 500, 'Unable to submit registration right now.');
  } finally {
    client.release();
  }
}

export async function memberApproveHandler(req: any, res: any) {
  if (req.method && req.method !== 'POST') return errorResponse(res, 405, 'Method not allowed.');
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, 'Cross-origin requests are not allowed.');
  let actor: SafeUser | null;
  let pool: Pool;
  try {
    actor = await getAuthenticatedUser(req);
    pool = getPool();
    await initialize(pool);
  } catch (error: any) {
    console.error('[Auth member approve setup failure]', error?.message || error);
    return errorResponse(res, 503, 'Authentication is not configured or unavailable.');
  }
  if (!actor) return errorResponse(res, 401, 'Authentication required.');
  if (!isPresidentRole(actor.role) && !isSecretaryRole(actor.role)) {
    return errorResponse(res, 403, 'Secretary or President access is required to approve member registrations.');
  }
  const body: any = await readBody(req);
  const targetId = typeof body?.memberId === 'string' ? body.memberId.trim() : '';
  if (!targetId) return errorResponse(res, 400, 'A valid member ID is required.');

  try {
    await pool.query(
      `UPDATE users SET is_approved = TRUE WHERE (id = $1 OR member_id = $1) AND lower(replace(role, ' ', '_')) = 'member'`,
      [targetId]
    );
    await pool.query(
      `UPDATE members
       SET registration_status = 'Awaiting Treasurer Fee',
           approved_by_secretary = $2,
           approved_by_secretary_date = $3
       WHERE id = $1 AND COALESCE(registration_status, 'Confirmed') <> 'Confirmed'`,
      [targetId, actor.name, new Date().toISOString().slice(0, 10)]
    );
    return sendResponse(res, 200, {
      success: true,
      message: 'Member registration approved by Secretary. Awaiting Treasurer membership fee payment to activate.'
    });
  } catch (error) {
    console.error('[Auth member approve failure]', error);
    return errorResponse(res, 500, 'Unable to approve member registration.');
  }
}

export async function requireAuthenticated(req: any, res: any): Promise<SafeUser | null> {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) errorResponse(res, 401, 'Authentication required.');
    return user;
  } catch (error: any) {
    console.error('[Auth requireAuthenticated failure]', error?.message || error);
    errorResponse(res, 503, 'Authentication service is temporarily unavailable.');
    return null;
  }
}

/**
 * Path → handler table for the single `api/auth` function.
 *
 * Vercel bills one Serverless Function per file under `api/`, and the auth tree
 * alone used to be nine one-line shim files. They are collapsed here instead so
 * the deployment ships one auth function; `vercel.json` rewrites every
 * `/api/auth/*` URL onto it and the table below restores the original routing.
 *
 * Every handler still receives the untouched `req`/`res`, so each keeps its own
 * method check, cross-origin guard, body parsing and response writing.
 */
const AUTH_ROUTES: ReadonlyArray<readonly [method: string, path: string, handler: (req: any, res: any) => unknown]> = [
  ['POST', '/api/auth/login', loginHandler],
  ['POST', '/api/auth/logout', logoutHandler],
  ['GET', '/api/auth/session', sessionHandler],
  ['POST', '/api/auth/bootstrap', bootstrapHandler],
  ['POST', '/api/auth/mfa/enroll', mfaEnrollHandler],
  ['POST', '/api/auth/mfa/confirm', mfaConfirmHandler],
  ['POST', '/api/auth/mfa/reset', mfaResetHandler],
  ['POST', '/api/auth/password/change', passwordChangeHandler],
  ['POST', '/api/auth/password/reset', passwordResetHandler],
  ['POST', '/api/auth/password/request', passwordResetRequestHandler],
  ['POST', '/api/auth/accounts/provision', accountProvisionHandler],
  ['POST', '/api/auth/register', selfRegisterHandler],
  ['POST', '/api/auth/accounts/approve', memberApproveHandler],
];

/**
 * Resolves the endpoint path for a request that may have been rewritten.
 *
 * On Vercel a rewritten request keeps its original URL, and a route that was
 * forwarded from another function can still carry a stale `req.url`, so the
 * routing headers are consulted first. Only pathnames under `/api/auth` are
 * honoured there to stop a caller spoofing them to reach an endpoint.
 *
 * Accepts both the deployed shape (`/api/auth/login`) and the local Express
 * shape (`/api/auth/login`, mounted directly).
 */
export function resolveAuthPath(req: any): string | null {
  const candidates = [req?.headers?.['x-vercel-rewrite'], req?.headers?.['x-original-url'], req?.url];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' || !candidate) continue;
    let parsed: URL;
    try {
      parsed = new URL(candidate, 'http://localhost');
    } catch {
      continue;
    }
    const pathname = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : parsed.pathname;
    if (!pathname.startsWith('/api/auth')) continue;
    // Vercel's `:path*` rewrite can move the captured segments into the query
    // string instead of leaving them on the path (its docs rewrite
    // `/resize/100/50` to `/api/sharp?width=100&height=50`). When the request
    // lands on the bare `/api/auth` endpoint, rebuild the original path from
    // those segments so the table lookup still finds the endpoint.
    if (pathname === '/api/auth' || pathname === '/api/auth/') {
      const params = parsed.searchParams;
      // Some rewrites surface each unnamed segment positionally (?0=password&1=reset),
      // so collect those FIRST: reading only `?0` would lose the rest of the path.
      const positional = [...params.entries()]
        .filter(([key]) => /^\d+$/.test(key))
        .sort((a, b) => Number(a[0]) - Number(b[0]))
        .map(([, value]) => value);
      if (positional.length > 0) {
        return `/api/auth/${positional.join('/')}`.replace(/\/+$/, '');
      }
      // A named capture (`/:path*`) arrives as a single `?path=a/b` parameter.
      const segments = params.get('path') ?? params.get('path*');
      if (segments) {
        const rebuilt = `/api/auth/${String(segments).split('/').filter(Boolean).join('/')}`;
        return rebuilt.replace(/\/+$/, '');
      }
    }
    // An original path carried through untouched is already the answer.
    return pathname;
  }
  return null;
}

/** Entry point for every `/api/auth/*` request; one Serverless Function serves them all. */
export default async function authHandler(req: any, res: any) {
  const pathname = resolveAuthPath(req);
  const route = AUTH_ROUTES.find(([, routePath]) => routePath === pathname);
  if (!route) {
    // Never disclose which auth endpoints exist to an unauthenticated caller.
    return errorResponse(res, 404, 'Not found.');
  }
  // Only reject a method the request actually stated. Before this tree was
  // collapsed into one function each handler was its own endpoint and every
  // handler re-checks the body it needs anyway; this gate must never be the
  // thing that blocks a valid sign-in. A missing/blank `method` is a runtime
  // shape problem, not a client error, so it is passed through instead of being
  // coerced to 'GET' (which answered every POST with a 405 that the UI then
  // reported as "401 Invalid credentials").
  const method = typeof req?.method === 'string' ? req.method.trim().toUpperCase() : '';
  if (method && method !== route[0]) {
    if (typeof res?.setHeader === 'function') res.setHeader('Allow', route[0]);
    return errorResponse(res, 405, 'Method not allowed.');
  }
  try {
    return await route[2](req, res);
  } catch (error) {
    console.error('[Auth route failure]', error);
    return errorResponse(res, 500, 'The request could not be completed.');
  }
}
