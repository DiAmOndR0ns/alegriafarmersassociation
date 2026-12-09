// src/api/auth.ts
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import bcrypt2 from "bcryptjs";

// src/utils/totp.ts
var BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
var STEP_SECONDS = 30;
function decodeBase32(str) {
  if (typeof str !== "string") return new Uint8Array(0);
  const clean = str.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = value << 5 | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push(value >>> bits - 8 & 255);
      bits -= 8;
      value &= (1 << bits) - 1;
    }
  }
  return new Uint8Array(bytes);
}
function sha1Fallback(bytes) {
  let h0 = 1732584193, h1 = 4023233417, h2 = 2562383102, h3 = 271733878, h4 = 3285377520;
  const bitLen = bytes.length * 8;
  const newLen = (bytes.length + 8 >> 6 << 6) + 64;
  const buf = new Uint8Array(newLen);
  buf.set(bytes);
  buf[bytes.length] = 128;
  const view = new DataView(buf.buffer);
  view.setBigUint64(newLen - 8, BigInt(bitLen), false);
  const w = new Uint32Array(80);
  for (let i = 0; i < newLen; i += 64) {
    for (let j = 0; j < 16; j++) {
      w[j] = view.getUint32(i + j * 4, false);
    }
    for (let j = 16; j < 80; j++) {
      const v = w[j - 3] ^ w[j - 8] ^ w[j - 14] ^ w[j - 16];
      w[j] = v << 1 | v >>> 31;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let j = 0; j < 80; j++) {
      let f, k;
      if (j < 20) {
        f = b & c | ~b & d;
        k = 1518500249;
      } else if (j < 40) {
        f = b ^ c ^ d;
        k = 1859775393;
      } else if (j < 60) {
        f = b & c | b & d | c & d;
        k = 2400959708;
      } else {
        f = b ^ c ^ d;
        k = 3395469782;
      }
      const temp = (a << 5 | a >>> 27) + f + e + k + w[j] >>> 0;
      e = d;
      d = c;
      c = (b << 30 | b >>> 2) >>> 0;
      b = a;
      a = temp;
    }
    h0 = h0 + a >>> 0;
    h1 = h1 + b >>> 0;
    h2 = h2 + c >>> 0;
    h3 = h3 + d >>> 0;
    h4 = h4 + e >>> 0;
  }
  const out = new Uint8Array(20);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  return out;
}
function hmacSha1Fallback(key, message) {
  let k = key;
  if (k.length > 64) k = sha1Fallback(k);
  const kPad = new Uint8Array(64);
  kPad.set(k);
  const ipad = new Uint8Array(64);
  const opad = new Uint8Array(64);
  for (let i = 0; i < 64; i++) {
    ipad[i] = kPad[i] ^ 54;
    opad[i] = kPad[i] ^ 92;
  }
  const innerMsg = new Uint8Array(64 + message.length);
  innerMsg.set(ipad);
  innerMsg.set(message, 64);
  const innerHash = sha1Fallback(innerMsg);
  const outerMsg = new Uint8Array(64 + 20);
  outerMsg.set(opad);
  outerMsg.set(innerHash, 64);
  return sha1Fallback(outerMsg);
}
async function hmacSha1(keyBytes, message) {
  const cryptoObj = typeof globalThis !== "undefined" ? globalThis.crypto : void 0;
  if (cryptoObj?.subtle) {
    try {
      const key = await cryptoObj.subtle.importKey(
        "raw",
        keyBytes,
        { name: "HMAC", hash: "SHA-1" },
        false,
        ["sign"]
      );
      const signature = await cryptoObj.subtle.sign("HMAC", key, message);
      return new Uint8Array(signature);
    } catch {
      return hmacSha1Fallback(keyBytes, message);
    }
  }
  return hmacSha1Fallback(keyBytes, message);
}
async function generateTotpCode(secret, timestampMs = Date.now()) {
  if (typeof secret !== "string" || !secret.trim()) {
    throw new Error("Secret must be a non-empty string.");
  }
  const step = Math.floor(timestampMs / 1e3 / STEP_SECONDS);
  if (step < 0) {
    throw new Error("Timestamp must be non-negative.");
  }
  const counterBuffer = new Uint8Array(8);
  let tempStep = BigInt(step);
  for (let i = 7; i >= 0; i--) {
    counterBuffer[i] = Number(tempStep & 0xffn);
    tempStep >>= 8n;
  }
  const keyBytes = decodeBase32(secret);
  if (keyBytes.length === 0) {
    throw new Error("Invalid Base32 secret.");
  }
  const digest = await hmacSha1(keyBytes, counterBuffer);
  const offset = digest[digest.length - 1] & 15;
  const binary = (digest[offset] & 127) << 24 | (digest[offset + 1] & 255) << 16 | (digest[offset + 2] & 255) << 8 | digest[offset + 3] & 255;
  const code = (binary % 1e6).toString().padStart(6, "0");
  return code;
}
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function verifyTotpCode(secret, code, timestampMs = Date.now()) {
  if (typeof secret !== "string" || !secret.trim() || typeof code !== "string") return false;
  const cleanCode = code.trim();
  if (!/^\d{6}$/.test(cleanCode)) return false;
  for (const delta of [0, -STEP_SECONDS * 1e3, STEP_SECONDS * 1e3]) {
    try {
      const expected = await generateTotpCode(secret, timestampMs + delta);
      if (safeEqual(expected, cleanCode)) return true;
    } catch {
      return false;
    }
  }
  return false;
}

// src/api/db.ts
import pg from "pg";

// src/api/sanitize.ts
var MAX_TEXT_LENGTH = 2e4;
var MARKUP_CHARS = /[<>]/g;
var HANDLER_NAME = /(?:onerror|onload|onclick|onmouseover|onfocus|onstart|onbegin|javascript|vbscript)/gi;
function cleanText(value, maxLength = MAX_TEXT_LENGTH) {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value !== "string") return null;
  const limit = Math.min(Math.max(1, maxLength), MAX_TEXT_LENGTH);
  return value.slice(0, MAX_TEXT_LENGTH).replace(MARKUP_CHARS, "").replace(/(?:java|vb)script\s*:/gi, "").replace(HANDLER_NAME, "").slice(0, limit);
}
function cleanTextList(value, maxItemLength = 80, maxItems = 30) {
  if (!Array.isArray(value)) return [];
  const cleaned = [];
  for (const entry of value) {
    const text = cleanText(entry, maxItemLength)?.trim();
    if (text && !cleaned.includes(text)) cleaned.push(text);
  }
  return cleaned.slice(0, maxItems);
}
function cleanDateString(value, maxLength = 50) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim().slice(0, maxLength);
  if (!text) return null;
  if (/^\d{4}$/.test(text)) return text;
  if (/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(text)) return text;
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(text)) return text;
  return null;
}

// src/api/db.ts
var PgPool = pg?.Pool || pg?.default?.Pool || pg?.default || pg;
var poolInstance = null;
var lastUsedConnectionString = null;
var poolCache = /* @__PURE__ */ new Map();
var DATABASE_URL_ERROR = "DATABASE_URL must point at the hosted Supabase PostgreSQL project.";
function isLoopbackDatabaseUrl(rawUrl) {
  const urlStr = rawUrl.trim().replace(/^["']|["']$/g, "");
  try {
    const hostname = new URL(urlStr).hostname.toLowerCase();
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "[::1]";
  } catch {
    return /^[a-z]+:\/\/.*@(localhost|127\.0\.0\.1|\[::1\])([:/?]|$)/i.test(urlStr);
  }
}
function isDatabaseConfigured() {
  const dbUrl = process.env.DATABASE_URL?.trim().replace(/^["']|["']$/g, "");
  return Boolean(
    dbUrl && dbUrl !== "" && !dbUrl.includes("[YOUR-PASSWORD]") && !dbUrl.includes("<password>") && !dbUrl.includes("YOUR_PASSWORD") && !dbUrl.includes("your_supabase_connection_string") && (dbUrl.startsWith("postgres://") || dbUrl.startsWith("postgresql://")) && !isLoopbackDatabaseUrl(dbUrl)
  );
}
function cleanDatabaseUrl(rawUrl) {
  const urlStr = rawUrl.trim().replace(/^["']|["']$/g, "");
  let hostInfo = "Supabase";
  const dropTlsParams = (url) => {
    for (const key of ["sslmode", "ssl", "sslrootcert", "sslcert", "sslkey"]) {
      url.searchParams.delete(key);
    }
  };
  try {
    const parsed = new URL(urlStr);
    hostInfo = `${parsed.hostname}${parsed.port ? ":" + parsed.port : ""}${parsed.pathname}`;
    dropTlsParams(parsed);
    return {
      connectionString: parsed.toString(),
      isSsl: true,
      hostInfo
    };
  } catch {
    const cleaned = urlStr.replace(/[?&](?:sslmode|ssl|sslrootcert|sslcert|sslkey)=[^&]*/g, "").replace(/\?$/, "");
    return { connectionString: cleaned, isSsl: true, hostInfo };
  }
}
function getDatabaseSslOptions() {
  const encodedCa = process.env.SUPABASE_CA_CERT_BASE64?.trim();
  if (!encodedCa) return { rejectUnauthorized: false };
  const ca = Buffer.from(encodedCa, "base64").toString("utf8").trim();
  if (!ca.includes("-----BEGIN CERTIFICATE-----")) {
    console.warn("[DB TLS] SUPABASE_CA_CERT_BASE64 is not a PEM certificate; ignoring it.");
    return { rejectUnauthorized: false };
  }
  return { rejectUnauthorized: true, ca };
}
function getPool() {
  const rawDbUrl = process.env.DATABASE_URL;
  if (rawDbUrl && isLoopbackDatabaseUrl(rawDbUrl)) {
    throw new Error(DATABASE_URL_ERROR);
  }
  if (!rawDbUrl || !isDatabaseConfigured()) {
    throw new Error(DATABASE_URL_ERROR);
  }
  const { connectionString, isSsl } = cleanDatabaseUrl(rawDbUrl);
  const cached = poolCache.get(connectionString);
  if (cached && !cached.ending && !cached.ended) {
    poolInstance = cached;
    lastUsedConnectionString = connectionString;
    return cached;
  }
  if (cached) {
    poolCache.delete(connectionString);
  }
  const pool = new PgPool({
    connectionString,
    ssl: getDatabaseSslOptions(),
    connectionTimeoutMillis: 7e3,
    idleTimeoutMillis: 1e4,
    allowExitOnIdle: true,
    max: 6
  });
  pool.on("error", (err) => {
    console.warn("[PostgreSQL Pool Client Error]:", err?.message || err);
  });
  poolCache.set(connectionString, pool);
  poolInstance = pool;
  lastUsedConnectionString = connectionString;
  return pool;
}
var NORMALIZED_SCHEMA_STATEMENTS = [
  // Flush any deferred FK trigger events immediately so subsequent ALTER TABLE
  // statements in the same migration transaction never fail with SQLSTATE 55006.
  `SET CONSTRAINTS ALL IMMEDIATE;`,
  // 1. Lookup tables: fund custody channels & egg grades
  `CREATE TABLE IF NOT EXISTS fund_channels(
    code VARCHAR(30) PRIMARY KEY,
    label VARCHAR(60) NOT NULL
  );`,
  `INSERT INTO fund_channels(code, label) VALUES
    ('fcct', 'Savings Deposit (FCCT)'),
    ('cash', 'Cash on Hand'),
    ('collectibles', 'Collectibles')
  ON CONFLICT (code) DO UPDATE SET label = EXCLUDED.label;`,
  `CREATE TABLE IF NOT EXISTS egg_grades(
    code VARCHAR(30) PRIMARY KEY,
    label VARCHAR(60) UNIQUE NOT NULL,
    short_label VARCHAR(20) NOT NULL,
    is_discounted BOOLEAN NOT NULL DEFAULT FALSE,
    sort_order INTEGER NOT NULL DEFAULT 0
  );`,
  `INSERT INTO egg_grades(code, label, short_label, is_discounted, sort_order) VALUES
    ('small', 'Small', 'S', FALSE, 1),
    ('medium', 'Medium', 'M', FALSE, 2),
    ('large', 'Large', 'L', FALSE, 3),
    ('xl', 'Extra Large (XL)', 'XL', FALSE, 4),
    ('jumbo', 'Jumbo', 'Jumbo', FALSE, 5),
    ('cracked', 'Cracked / Slightly Broken', 'Cracked', TRUE, 6)
  ON CONFLICT (code) DO UPDATE SET
    label = EXCLUDED.label,
    short_label = EXCLUDED.short_label,
    is_discounted = EXCLUDED.is_discounted,
    sort_order = EXCLUDED.sort_order;`,
  // 2. Unified Members (merging pending_members) + Slim Users (auth/role/MFA only) + 1NF child tables
  `ALTER TABLE members ADD COLUMN IF NOT EXISTS registration_status VARCHAR(80) NOT NULL DEFAULT 'Confirmed';`,
  `ALTER TABLE members ADD COLUMN IF NOT EXISTS approved_by_secretary TEXT;`,
  `ALTER TABLE members ADD COLUMN IF NOT EXISTS approved_by_secretary_date VARCHAR(50);`,
  `ALTER TABLE members ADD COLUMN IF NOT EXISTS affiliations JSONB DEFAULT '[]'::jsonb;`,
  `CREATE TABLE IF NOT EXISTS member_crops(
    member_id VARCHAR(100) NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    crop_name TEXT NOT NULL,
    PRIMARY KEY (member_id, crop_name)
  );`,
  `CREATE TABLE IF NOT EXISTS member_affiliations(
    id VARCHAR(100) PRIMARY KEY,
    member_id VARCHAR(100) NOT NULL,
    name TEXT NOT NULL,
    id_number VARCHAR(100),
    affiliation_type VARCHAR(80)
  );`,
  `CREATE INDEX IF NOT EXISTS member_affiliations_member_id_idx ON member_affiliations(member_id);`,
  // Migrate any legacy pending_members rows into unified members table, then drop pending_members.
  `DO $$
   BEGIN
     IF to_regclass('public.pending_members') IS NOT NULL THEN
       EXECUTE $mig$
         INSERT INTO members(
           id, name, farm_location, primary_crops, contact_number, status, joined_date,
           rsbsa_number, is_rsbsa_registered, avatar_url, gender, birth_date, affiliations,
           registration_status, approved_by_secretary, approved_by_secretary_date
         )
         SELECT
           pm.id, pm.name, pm.farm_location, pm.primary_crops, pm.contact_number, 'Inactive', pm.joined_date,
           pm.rsbsa_number, COALESCE(pm.is_rsbsa_registered, FALSE), pm.avatar_url, pm.gender, pm.birth_date,
           COALESCE(pm.affiliations, '[]'::jsonb),
           COALESCE(NULLIF(pm.registration_status, ''), 'Pending Secretary Approval'),
           pm.approved_by_secretary, pm.approved_by_secretary_date
         FROM pending_members pm
         WHERE NOT EXISTS (
           SELECT 1 FROM members m
           WHERE m.id = pm.id OR lower(trim(m.name)) = lower(trim(pm.name))
         )
         ON CONFLICT (id) DO NOTHING;

         DROP TABLE IF EXISTS pending_members;
       $mig$;
     END IF;
   END $$;`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS member_id VARCHAR(100);`,
  // Migrate every user's profile (including officers!) into members, link users.member_id,
  // and drop the 10 duplicated farmer profile columns from users so users holds auth/security only.
  `DO $$
   BEGIN
     IF EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'name'
     ) THEN
       EXECUTE $mig$
         UPDATE users u
         SET member_id = m.id
         FROM members m
         WHERE u.member_id IS NULL
           AND (
             m.id = u.id
             OR (u.member_id_number IS NOT NULL AND u.member_id_number <> '' AND m.member_id_number = u.member_id_number)
             OR (u.name IS NOT NULL AND trim(u.name) <> '' AND lower(trim(m.name)) = lower(trim(u.name)))
           );

         INSERT INTO members(
           id, name, farm_location, primary_crops, contact_number, status, joined_date,
           member_id_number, rsbsa_number, is_rsbsa_registered, avatar_url, registration_status
         )
         SELECT
           u.id,
           COALESCE(NULLIF(trim(u.name), ''), u.username),
           u.farm_location,
           COALESCE(u.primary_crops, ARRAY[]::TEXT[]),
           u.contact_number,
           COALESCE(NULLIF(u.status, ''), 'Active'),
           u.joined_date,
           u.member_id_number,
           u.rsbsa_number,
           COALESCE(u.is_rsbsa_registered, FALSE),
           u.avatar_url,
           CASE WHEN u.is_approved IS FALSE AND lower(replace(u.role, ' ', '_')) = 'member'
             THEN 'Pending Secretary Approval'
             ELSE 'Confirmed'
           END
         FROM users u
         WHERE u.member_id IS NULL
           AND NOT EXISTS (SELECT 1 FROM members m WHERE m.id = u.id)
         ON CONFLICT (id) DO NOTHING;

         UPDATE users u
         SET member_id = u.id
         WHERE u.member_id IS NULL
           AND EXISTS (SELECT 1 FROM members m WHERE m.id = u.id);

         SET CONSTRAINTS ALL IMMEDIATE;

         ALTER TABLE users
           DROP COLUMN IF EXISTS name,
           DROP COLUMN IF EXISTS joined_date,
           DROP COLUMN IF EXISTS farm_location,
           DROP COLUMN IF EXISTS primary_crops,
           DROP COLUMN IF EXISTS contact_number,
           DROP COLUMN IF EXISTS status,
           DROP COLUMN IF EXISTS avatar_url,
           DROP COLUMN IF EXISTS member_id_number,
           DROP COLUMN IF EXISTS rsbsa_number,
           DROP COLUMN IF EXISTS is_rsbsa_registered;
       $mig$;
     END IF;
   END $$;`,
  // Reclassify unconfirmed non-officer members who were defaulted to 'Confirmed' without a Member ID or paid dues.
  `UPDATE members m
   SET
     registration_status = CASE
       WHEN EXISTS (
         SELECT 1 FROM users u
         WHERE (u.member_id = m.id OR u.id = m.id)
           AND lower(replace(COALESCE(u.role, ''), ' ', '_')) = 'member'
           AND u.is_approved IS FALSE
       ) THEN 'Pending Secretary Approval'
       ELSE 'Awaiting Treasurer Fee'
     END,
     status = 'Inactive'
   WHERE COALESCE(m.registration_status, 'Confirmed') = 'Confirmed'
     AND m.membership_paid_through IS NULL
     AND (
       m.member_id_number IS NULL
       OR trim(m.member_id_number) = ''
       OR lower(trim(m.member_id_number)) LIKE 'pending%'
     )
     AND NOT EXISTS (
       SELECT 1 FROM users u
       WHERE (u.member_id = m.id OR u.id = m.id)
         AND lower(replace(COALESCE(u.role, ''), ' ', '_')) <> 'member'
     )
     AND NOT EXISTS (
       SELECT 1 FROM membership_payments mp
       WHERE mp.member_id = m.id
         AND COALESCE(mp.status, 'Pending') <> 'Voided'
     );`,
  // Mark all existing non-voided 'Pending' membership dues receipts as 'Verified'
  // (Treasurer confirms received dues directly; the linked income transaction goes to the Auditor).
  `UPDATE membership_payments
   SET
     status = 'Verified',
     verified_by = COALESCE(NULLIF(trim(verified_by), ''), NULLIF(trim(recorded_by), ''), 'Treasurer'),
     verified_date = COALESCE(NULLIF(trim(verified_date), ''), NULLIF(trim(date_paid), ''), to_char(NOW(), 'YYYY-MM-DD'))
   WHERE COALESCE(status, 'Pending') = 'Pending';`,
  // Backfill any paid member missing an official AFA-YYYY-NNN member_id_number from membership_payments.
  `UPDATE members m
   SET member_id_number = mp.member_id_number,
       registration_status = 'Confirmed',
       status = CASE
         WHEN m.status = 'Inactive' AND (m.inactive_reason IS NULL OR m.inactive_reason IN ('Unpaid dues', 'Pending Secretary Approval', 'Awaiting Treasurer Fee'))
           THEN 'Active'
         ELSE COALESCE(m.status, 'Active')
       END
   FROM (
     SELECT DISTINCT ON (member_id) member_id, member_id_number
     FROM membership_payments
     WHERE COALESCE(status, 'Verified') <> 'Voided'
       AND member_id_number IS NOT NULL
       AND trim(member_id_number) <> ''
       AND lower(trim(member_id_number)) NOT LIKE 'pending%'
     ORDER BY member_id, year DESC, date_paid DESC
   ) mp
   WHERE m.id = mp.member_id
     AND (
       m.member_id_number IS NULL
       OR trim(m.member_id_number) = ''
       OR lower(trim(m.member_id_number)) LIKE 'pending%'
     );`,
  // Assign the next sequential AFA-<year>-NNN code to any paid member whose ID is still blank/pending in both tables.
  `DO $$
   DECLARE
     rec RECORD;
     next_seq INTEGER;
     prefix TEXT;
     new_code TEXT;
   BEGIN
     FOR rec IN
       SELECT DISTINCT ON (m.id) m.id AS member_id, mp.year AS pay_year
       FROM members m
       JOIN membership_payments mp
         ON mp.member_id = m.id AND COALESCE(mp.status, 'Verified') <> 'Voided'
       WHERE m.member_id_number IS NULL
          OR trim(m.member_id_number) = ''
          OR lower(trim(m.member_id_number)) LIKE 'pending%'
       ORDER BY m.id, mp.year DESC
     LOOP
       prefix := 'AFA-' || rec.pay_year::text || '-';
       SELECT COALESCE(MAX(
         CASE
           WHEN upper(member_id_number) LIKE upper(prefix) || '%'
            AND regexp_replace(substring(member_id_number FROM length(prefix) + 1), '[^0-9]', '', 'g') <> ''
           THEN regexp_replace(substring(member_id_number FROM length(prefix) + 1), '[^0-9]', '', 'g')::integer
           ELSE 0
         END
       ), 0) + 1
       INTO next_seq
       FROM members;

       new_code := prefix || lpad(next_seq::text, 3, '0');
       UPDATE members
       SET member_id_number = new_code,
           registration_status = 'Confirmed'
       WHERE id = rec.member_id;

       UPDATE membership_payments
       SET member_id_number = new_code
       WHERE member_id = rec.member_id
         AND (member_id_number IS NULL OR trim(member_id_number) = '' OR lower(trim(member_id_number)) LIKE 'pending%');
     END LOOP;
   END $$;`,
  `INSERT INTO member_crops(member_id, crop_name)
   SELECT m.id, trim(c)
   FROM members m, unnest(COALESCE(m.primary_crops, ARRAY[]::TEXT[])) AS c
   WHERE trim(c) <> ''
   ON CONFLICT DO NOTHING;`,
  `INSERT INTO member_affiliations(id, member_id, name, id_number, affiliation_type)
   SELECT
     COALESCE(NULLIF(trim(elem->>'id'), ''), m.id || '-aff-' || ord::text),
     m.id,
     COALESCE(NULLIF(trim(elem->>'name'), ''), trim(both '"' FROM elem::text)),
     NULLIF(trim(elem->>'idNumber'), ''),
     NULLIF(trim(elem->>'type'), '')
   FROM members m
   CROSS JOIN LATERAL jsonb_array_elements(
     CASE WHEN jsonb_typeof(m.affiliations) = 'array' THEN m.affiliations ELSE '[]'::jsonb END
   ) WITH ORDINALITY AS arr(elem, ord)
   WHERE COALESCE(NULLIF(trim(elem->>'name'), ''), trim(both '"' FROM elem::text)) <> ''
   ON CONFLICT (id) DO NOTHING;`,
  `DELETE FROM member_affiliations ma
   WHERE NOT EXISTS (SELECT 1 FROM members m WHERE m.id = ma.member_id);`,
  `DO $$
   BEGIN
     IF NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conname = 'member_affiliations_member_id_fkey' AND conrelid = 'member_affiliations'::regclass
     ) THEN
       ALTER TABLE member_affiliations
         ADD CONSTRAINT member_affiliations_member_id_fkey
         FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
         DEFERRABLE INITIALLY DEFERRED NOT VALID;
     END IF;
   END $$;`,
  `UPDATE users u
   SET member_id = NULL
   WHERE u.member_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM members m WHERE m.id = u.member_id);`,
  `DO $$
   BEGIN
     IF NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conname = 'users_member_id_fkey' AND conrelid = 'users'::regclass
     ) THEN
       ALTER TABLE users
         ADD CONSTRAINT users_member_id_fkey
         FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE SET NULL
         DEFERRABLE INITIALLY DEFERRED NOT VALID;
     END IF;
   END $$;`,
  `CREATE INDEX IF NOT EXISTS users_member_id_idx ON users(member_id);`,
  // Auto-approve plain member accounts whose linked member profile is Active & Confirmed,
  // and clean up orphaned plain member accounts whose linked member record was deleted.
  `UPDATE users u
   SET is_approved = TRUE
   FROM members m
   WHERE lower(replace(u.role, ' ', '_')) = 'member'
     AND (u.member_id = m.id OR u.id = m.id)
     AND COALESCE(m.registration_status, 'Confirmed') = 'Confirmed'
     AND m.status = 'Active'
     AND m.member_id_number IS NOT NULL
     AND trim(m.member_id_number) <> '';`,
  `DELETE FROM users u
   WHERE lower(replace(u.role, ' ', '_')) = 'member'
     AND (u.member_id IS NULL OR NOT EXISTS (SELECT 1 FROM members m WHERE m.id = u.member_id));`,
  `CREATE TABLE IF NOT EXISTS user_password_history(
    id VARCHAR(100) PRIMARY KEY,
    user_id VARCHAR(100) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    password_hash VARCHAR(255) NOT NULL,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `CREATE INDEX IF NOT EXISTS user_password_history_user_id_idx ON user_password_history(user_id);`,
  `INSERT INTO user_password_history(id, user_id, password_hash, changed_at)
   SELECT
     u.id || '-pwd-' || ord::text,
     u.id,
     elem->>'hash',
     CASE
       WHEN COALESCE(elem->>'changedAt', '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'
         THEN (elem->>'changedAt')::timestamptz
       ELSE NOW()
     END
   FROM users u
   CROSS JOIN LATERAL jsonb_array_elements(
     CASE WHEN jsonb_typeof(u.password_history) = 'array' THEN u.password_history ELSE '[]'::jsonb END
   ) WITH ORDINALITY AS arr(elem, ord)
   WHERE jsonb_typeof(elem) = 'object' AND COALESCE(elem->>'hash', '') <> ''
   ON CONFLICT (id) DO NOTHING;`,
  `CREATE TABLE IF NOT EXISTS meeting_attendance(
    meeting_id VARCHAR(100) NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
    member_id VARCHAR(100) NOT NULL,
    attendance_status VARCHAR(30) NOT NULL DEFAULT 'Present',
    PRIMARY KEY (meeting_id, member_id)
  );`,
  `CREATE INDEX IF NOT EXISTS meeting_attendance_member_id_idx ON meeting_attendance(member_id);`,
  `INSERT INTO meeting_attendance(meeting_id, member_id, attendance_status)
   SELECT
     mt.id,
     kv.key,
     CASE WHEN kv.value IN ('Present', 'Absent', 'Excused') THEN kv.value ELSE 'Present' END
   FROM meetings mt
   CROSS JOIN LATERAL jsonb_each_text(
     CASE WHEN jsonb_typeof(mt.attendance_record) = 'object' THEN mt.attendance_record ELSE '{}'::jsonb END
   ) AS kv(key, value)
   WHERE trim(kv.key) <> ''
   ON CONFLICT (meeting_id, member_id) DO NOTHING;`,
  `CREATE TABLE IF NOT EXISTS delegation_request_scopes(
    request_id VARCHAR(100) NOT NULL REFERENCES delegation_requests(id) ON DELETE CASCADE,
    scope VARCHAR(60) NOT NULL,
    PRIMARY KEY (request_id, scope)
  );`,
  `INSERT INTO delegation_request_scopes(request_id, scope)
   SELECT
     dr.id,
     trim(both '"' FROM elem::text)
   FROM delegation_requests dr
   CROSS JOIN LATERAL jsonb_array_elements(
     CASE WHEN jsonb_typeof(dr.scopes) = 'array' THEN dr.scopes ELSE '[]'::jsonb END
   ) AS arr(elem)
   WHERE trim(both '"' FROM elem::text) <> ''
   ON CONFLICT DO NOTHING;`,
  // 3. Finance, Funds, Audits & Membership Dues 3NF child tables + FKs
  `CREATE TABLE IF NOT EXISTS organization_fund_openings(
    fund_id VARCHAR(100) NOT NULL REFERENCES organization_funds(id) ON DELETE CASCADE,
    channel_code VARCHAR(30) NOT NULL REFERENCES fund_channels(code),
    opening_amount NUMERIC NOT NULL DEFAULT 0,
    PRIMARY KEY (fund_id, channel_code)
  );`,
  `INSERT INTO organization_fund_openings(fund_id, channel_code, opening_amount)
   SELECT f.id, 'fcct', COALESCE(f.initial_fcct, 0)
   FROM organization_funds f
   WHERE f.initial_fcct IS NOT NULL OR f.initial_cash IS NOT NULL OR f.initial_collectibles IS NOT NULL
   ON CONFLICT (fund_id, channel_code) DO NOTHING;`,
  `INSERT INTO organization_fund_openings(fund_id, channel_code, opening_amount)
   SELECT f.id, 'cash',
     CASE
       WHEN f.initial_fcct IS NOT NULL OR f.initial_cash IS NOT NULL OR f.initial_collectibles IS NOT NULL
         THEN COALESCE(f.initial_cash, 0)
       ELSE COALESCE(f.initial_fund, 0)
     END
   FROM organization_funds f
   ON CONFLICT (fund_id, channel_code) DO NOTHING;`,
  `INSERT INTO organization_fund_openings(fund_id, channel_code, opening_amount)
   SELECT f.id, 'collectibles', COALESCE(f.initial_collectibles, 0)
   FROM organization_funds f
   WHERE f.initial_fcct IS NOT NULL OR f.initial_cash IS NOT NULL OR f.initial_collectibles IS NOT NULL
   ON CONFLICT (fund_id, channel_code) DO NOTHING;`,
  `ALTER TABLE financial_transactions ADD COLUMN IF NOT EXISTS fund_id VARCHAR(100);`,
  `UPDATE financial_transactions ft
   SET fund_id = f.id
   FROM organization_funds f
   WHERE ft.fund_id IS NULL
     AND ft.fund_source IS NOT NULL
     AND trim(ft.fund_source) <> ''
     AND (
       lower(trim(ft.fund_source)) = lower(trim(f.id))
       OR lower(trim(ft.fund_source)) = lower(trim(f.code))
       OR lower(trim(ft.fund_source)) = lower(trim(f.name))
       OR lower(trim(ft.fund_source)) LIKE lower(trim(f.code)) || ' (%'
     );`,
  `UPDATE financial_transactions ft
   SET fund_id = NULL
   WHERE ft.fund_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM organization_funds f WHERE f.id = ft.fund_id);`,
  `DO $$
   BEGIN
     IF NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conname = 'financial_transactions_fund_id_fkey' AND conrelid = 'financial_transactions'::regclass
     ) THEN
       ALTER TABLE financial_transactions
         ADD CONSTRAINT financial_transactions_fund_id_fkey
         FOREIGN KEY (fund_id) REFERENCES organization_funds(id) ON DELETE SET NULL
         DEFERRABLE INITIALLY DEFERRED NOT VALID;
     END IF;
   END $$;`,
  `CREATE INDEX IF NOT EXISTS financial_transactions_fund_id_idx ON financial_transactions(fund_id);`,
  `CREATE TABLE IF NOT EXISTS financial_audit_receipts(
    id VARCHAR(100) PRIMARY KEY,
    audit_id VARCHAR(100) NOT NULL REFERENCES financial_audits(id) ON DELETE CASCADE,
    receipt_number VARCHAR(100),
    image_url TEXT NOT NULL,
    receipt_hash VARCHAR(128),
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    submitted_by TEXT,
    submitted_date VARCHAR(50)
  );`,
  `CREATE INDEX IF NOT EXISTS financial_audit_receipts_audit_id_idx ON financial_audit_receipts(audit_id);`,
  `INSERT INTO financial_audit_receipts(id, audit_id, receipt_number, image_url, receipt_hash, is_primary, submitted_by, submitted_date)
   SELECT
     fa.id || '-primary',
     fa.id,
     fa.receipt_number,
     fa.receipt_image_url,
     fa.receipt_hash,
     TRUE,
     fa.receipt_submitted_by,
     fa.receipt_submitted_date
   FROM financial_audits fa
   WHERE fa.receipt_image_url IS NOT NULL AND trim(fa.receipt_image_url) <> ''
   ON CONFLICT (id) DO NOTHING;`,
  `INSERT INTO financial_audit_receipts(id, audit_id, receipt_number, image_url, receipt_hash, is_primary, submitted_by, submitted_date)
   SELECT
     fa.id || '-extra-' || ord::text,
     fa.id,
     fa.receipt_number,
     trim(both '"' FROM elem::text),
     NULL,
     FALSE,
     fa.receipt_submitted_by,
     fa.receipt_submitted_date
   FROM financial_audits fa
   CROSS JOIN LATERAL jsonb_array_elements(
     CASE WHEN jsonb_typeof(fa.additional_receipt_urls) = 'array' THEN fa.additional_receipt_urls ELSE '[]'::jsonb END
   ) WITH ORDINALITY AS arr(elem, ord)
   WHERE trim(both '"' FROM elem::text) <> ''
   ON CONFLICT (id) DO NOTHING;`,
  `CREATE TABLE IF NOT EXISTS financial_audit_checklist_items(
    audit_id VARCHAR(100) NOT NULL REFERENCES financial_audits(id) ON DELETE CASCADE,
    item_key VARCHAR(100) NOT NULL,
    is_checked BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (audit_id, item_key)
  );`,
  `INSERT INTO financial_audit_checklist_items(audit_id, item_key, is_checked)
   SELECT
     fa.id,
     kv.key,
     lower(kv.value) = 'true'
   FROM financial_audits fa
   CROSS JOIN LATERAL jsonb_each_text(
     CASE WHEN jsonb_typeof(fa.checklist) = 'object' THEN fa.checklist ELSE '{}'::jsonb END
   ) AS kv(key, value)
   WHERE trim(kv.key) <> ''
   ON CONFLICT (audit_id, item_key) DO NOTHING;`,
  `UPDATE membership_payments mp
   SET transaction_id = NULL
   WHERE mp.transaction_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM financial_transactions ft WHERE ft.id = mp.transaction_id);`,
  `DO $$
   BEGIN
     IF NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conname = 'membership_payments_member_id_fkey' AND conrelid = 'membership_payments'::regclass
     ) THEN
       ALTER TABLE membership_payments
         ADD CONSTRAINT membership_payments_member_id_fkey
         FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
         DEFERRABLE INITIALLY DEFERRED NOT VALID;
     END IF;
     IF NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conname = 'membership_payments_transaction_id_fkey' AND conrelid = 'membership_payments'::regclass
     ) THEN
       ALTER TABLE membership_payments
         ADD CONSTRAINT membership_payments_transaction_id_fkey
         FOREIGN KEY (transaction_id) REFERENCES financial_transactions(id) ON DELETE SET NULL
         DEFERRABLE INITIALLY DEFERRED NOT VALID;
     END IF;
   END $$;`,
  `CREATE INDEX IF NOT EXISTS membership_payments_transaction_id_idx ON membership_payments(transaction_id);`,
  `CREATE TABLE IF NOT EXISTS membership_year_roster(
    year INTEGER NOT NULL REFERENCES membership_year_snapshots(year) ON DELETE CASCADE,
    member_id VARCHAR(100) NOT NULL,
    member_name_snapshot TEXT,
    member_id_number_snapshot VARCHAR(100),
    farm_location_snapshot TEXT,
    amount_paid NUMERIC DEFAULT 0,
    date_paid VARCHAR(50),
    is_paid BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (year, member_id)
  );`,
  `INSERT INTO membership_year_roster(
     year, member_id, member_name_snapshot, member_id_number_snapshot, farm_location_snapshot, amount_paid, date_paid, is_paid
   )
   SELECT
     s.year,
     elem->>'memberId',
     elem->>'name',
     NULLIF(elem->>'memberIdNumber', ''),
     elem->>'farmLocation',
     CASE WHEN COALESCE(elem->>'amountPaid', '') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (elem->>'amountPaid')::numeric ELSE 0 END,
     NULLIF(elem->>'datePaid', ''),
     TRUE
   FROM membership_year_snapshots s
   CROSS JOIN LATERAL jsonb_array_elements(
     CASE WHEN jsonb_typeof(s.listed_members) = 'array' THEN s.listed_members ELSE '[]'::jsonb END
   ) AS arr(elem)
   WHERE jsonb_typeof(elem) = 'object' AND COALESCE(elem->>'memberId', '') <> ''
   ON CONFLICT (year, member_id) DO NOTHING;`,
  `INSERT INTO membership_year_roster(year, member_id, is_paid)
   SELECT
     s.year,
     trim(both '"' FROM elem::text),
     FALSE
   FROM membership_year_snapshots s
   CROSS JOIN LATERAL jsonb_array_elements(
     CASE WHEN jsonb_typeof(s.unpaid_member_ids) = 'array' THEN s.unpaid_member_ids ELSE '[]'::jsonb END
   ) AS arr(elem)
   WHERE trim(both '"' FROM elem::text) <> ''
   ON CONFLICT (year, member_id) DO NOTHING;`,
  // 4. IGP Projects, Closed Years, Egg Harvest Grades & Product Grade Prices (3NF)
  `CREATE TABLE IF NOT EXISTS igp_projects(
    id VARCHAR(100) PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    project_type VARCHAR(50) NOT NULL DEFAULT 'other',
    is_active BOOLEAN NOT NULL DEFAULT TRUE
  );`,
  `CREATE TABLE IF NOT EXISTS igp_closed_years(
    year INTEGER PRIMARY KEY
  );`,
  `INSERT INTO igp_projects(id, name, project_type, is_active)
   SELECT DISTINCT
     'igp-' || left(COALESCE(NULLIF(trim(both '-' FROM regexp_replace(lower(trim(p_name)), '[^a-z0-9]+', '-', 'g')), ''), 'project'), 88),
     trim(p_name),
     CASE
       WHEN lower(p_name) ~ '(poultry|rtl|manok|chicken|egg|layer)' THEN 'poultry'
       WHEN lower(p_name) ~ '(swine|hog|baboy)' THEN 'swine'
       WHEN lower(p_name) ~ '(cattle|baka)' THEN 'cattle'
       WHEN lower(p_name) ~ '(goat|kanding|sheep|duck|itik|pato|carabao|kalabaw|rabbit|livestock|animal|broiler|quail|turkey|tilapia|fish)' THEN 'livestock'
       WHEN lower(p_name) ~ '(rental|lingkoranan|sako)' THEN 'rental'
       WHEN lower(p_name) ~ '(corn|rice|palay|vegetable|crop|coconut|banana|coffee|cacao|cassava|ginger|farm)' THEN 'crop'
       ELSE 'other'
     END,
     TRUE
   FROM (
     SELECT unnest(COALESCE(produces, ARRAY[]::TEXT[])) AS p_name FROM afa_igp
     UNION SELECT produce FROM afa_igp_livestocks
     UNION SELECT produce FROM afa_igp_expenses
     UNION SELECT produce FROM afa_igp_sales
     UNION SELECT produce FROM afa_igp_harvests
     UNION SELECT produce FROM afa_igp_mortalities
   ) AS all_projects
   WHERE p_name IS NOT NULL AND trim(p_name) <> ''
   ON CONFLICT DO NOTHING;`,
  `INSERT INTO igp_closed_years(year)
   SELECT DISTINCT y
   FROM afa_igp, unnest(COALESCE(closed_years, ARRAY[]::INT[])) AS y
   WHERE y IS NOT NULL
   ON CONFLICT (year) DO NOTHING;`,
  `ALTER TABLE afa_igp_livestocks ADD COLUMN IF NOT EXISTS project_id VARCHAR(100);`,
  `ALTER TABLE afa_igp_expenses ADD COLUMN IF NOT EXISTS project_id VARCHAR(100);`,
  `ALTER TABLE afa_igp_expenses ADD COLUMN IF NOT EXISTS fund_id VARCHAR(100);`,
  `ALTER TABLE afa_igp_sales ADD COLUMN IF NOT EXISTS project_id VARCHAR(100);`,
  `ALTER TABLE afa_igp_sales ADD COLUMN IF NOT EXISTS fund_id VARCHAR(100);`,
  `ALTER TABLE afa_igp_sales ADD COLUMN IF NOT EXISTS egg_grade_code VARCHAR(30);`,
  `ALTER TABLE afa_igp_harvests ADD COLUMN IF NOT EXISTS project_id VARCHAR(100);`,
  `ALTER TABLE afa_igp_mortalities ADD COLUMN IF NOT EXISTS project_id VARCHAR(100);`,
  `UPDATE afa_igp_livestocks t SET project_id = p.id FROM igp_projects p WHERE t.project_id IS NULL AND lower(trim(t.produce)) = lower(trim(p.name));`,
  `UPDATE afa_igp_expenses t SET project_id = p.id FROM igp_projects p WHERE t.project_id IS NULL AND lower(trim(t.produce)) = lower(trim(p.name));`,
  `UPDATE afa_igp_sales t SET project_id = p.id FROM igp_projects p WHERE t.project_id IS NULL AND lower(trim(t.produce)) = lower(trim(p.name));`,
  `UPDATE afa_igp_harvests t SET project_id = p.id FROM igp_projects p WHERE t.project_id IS NULL AND lower(trim(t.produce)) = lower(trim(p.name));`,
  `UPDATE afa_igp_mortalities t SET project_id = p.id FROM igp_projects p WHERE t.project_id IS NULL AND lower(trim(t.produce)) = lower(trim(p.name));`,
  `UPDATE afa_igp_expenses t
   SET fund_id = f.id
   FROM organization_funds f
   WHERE t.fund_id IS NULL AND t.fund_source IS NOT NULL AND trim(t.fund_source) <> ''
     AND (lower(trim(t.fund_source)) = lower(trim(f.id)) OR lower(trim(t.fund_source)) = lower(trim(f.code)) OR lower(trim(t.fund_source)) = lower(trim(f.name)));`,
  `UPDATE afa_igp_sales t
   SET fund_id = f.id
   FROM organization_funds f
   WHERE t.fund_id IS NULL AND t.fund_source IS NOT NULL AND trim(t.fund_source) <> ''
     AND (lower(trim(t.fund_source)) = lower(trim(f.id)) OR lower(trim(t.fund_source)) = lower(trim(f.code)) OR lower(trim(t.fund_source)) = lower(trim(f.name)));`,
  `UPDATE afa_igp_sales t
   SET egg_grade_code = g.code
   FROM egg_grades g
   WHERE t.egg_grade_code IS NULL AND t.egg_size IS NOT NULL
     AND (lower(trim(t.egg_size)) = lower(g.label) OR lower(trim(t.egg_size)) = lower(g.short_label) OR lower(trim(t.egg_size)) = g.code);`,
  `DO $$
   BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'afa_igp_livestocks_project_id_fkey' AND conrelid = 'afa_igp_livestocks'::regclass) THEN
       ALTER TABLE afa_igp_livestocks ADD CONSTRAINT afa_igp_livestocks_project_id_fkey FOREIGN KEY (project_id) REFERENCES igp_projects(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED NOT VALID;
     END IF;
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'afa_igp_expenses_project_id_fkey' AND conrelid = 'afa_igp_expenses'::regclass) THEN
       ALTER TABLE afa_igp_expenses ADD CONSTRAINT afa_igp_expenses_project_id_fkey FOREIGN KEY (project_id) REFERENCES igp_projects(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED NOT VALID;
     END IF;
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'afa_igp_expenses_fund_id_fkey' AND conrelid = 'afa_igp_expenses'::regclass) THEN
       ALTER TABLE afa_igp_expenses ADD CONSTRAINT afa_igp_expenses_fund_id_fkey FOREIGN KEY (fund_id) REFERENCES organization_funds(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED NOT VALID;
     END IF;
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'afa_igp_sales_project_id_fkey' AND conrelid = 'afa_igp_sales'::regclass) THEN
       ALTER TABLE afa_igp_sales ADD CONSTRAINT afa_igp_sales_project_id_fkey FOREIGN KEY (project_id) REFERENCES igp_projects(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED NOT VALID;
     END IF;
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'afa_igp_sales_fund_id_fkey' AND conrelid = 'afa_igp_sales'::regclass) THEN
       ALTER TABLE afa_igp_sales ADD CONSTRAINT afa_igp_sales_fund_id_fkey FOREIGN KEY (fund_id) REFERENCES organization_funds(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED NOT VALID;
     END IF;
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'afa_igp_sales_egg_grade_code_fkey' AND conrelid = 'afa_igp_sales'::regclass) THEN
       ALTER TABLE afa_igp_sales ADD CONSTRAINT afa_igp_sales_egg_grade_code_fkey FOREIGN KEY (egg_grade_code) REFERENCES egg_grades(code) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED NOT VALID;
     END IF;
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'afa_igp_harvests_project_id_fkey' AND conrelid = 'afa_igp_harvests'::regclass) THEN
       ALTER TABLE afa_igp_harvests ADD CONSTRAINT afa_igp_harvests_project_id_fkey FOREIGN KEY (project_id) REFERENCES igp_projects(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED NOT VALID;
     END IF;
     IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'afa_igp_mortalities_project_id_fkey' AND conrelid = 'afa_igp_mortalities'::regclass) THEN
       ALTER TABLE afa_igp_mortalities ADD CONSTRAINT afa_igp_mortalities_project_id_fkey FOREIGN KEY (project_id) REFERENCES igp_projects(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED NOT VALID;
     END IF;
   END $$;`,
  `CREATE TABLE IF NOT EXISTS igp_project_handlers(
    id VARCHAR(100) PRIMARY KEY,
    project_id VARCHAR(100) REFERENCES igp_projects(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
    produce TEXT NOT NULL,
    member_id VARCHAR(100) NOT NULL REFERENCES members(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
    member_name TEXT NOT NULL,
    role_label VARCHAR(80),
    assigned_date VARCHAR(50),
    status VARCHAR(30) NOT NULL DEFAULT 'Active',
    assigned_by TEXT,
    notes TEXT
  );`,
  `CREATE INDEX IF NOT EXISTS igp_project_handlers_project_id_idx ON igp_project_handlers(project_id);`,
  `CREATE INDEX IF NOT EXISTS igp_project_handlers_member_id_idx ON igp_project_handlers(member_id);`,
  `UPDATE igp_project_handlers t SET project_id = p.id FROM igp_projects p WHERE t.project_id IS NULL AND lower(trim(t.produce)) = lower(trim(p.name));`,
  `CREATE TABLE IF NOT EXISTS afa_igp_harvest_grades(
    harvest_id VARCHAR(100) NOT NULL REFERENCES afa_igp_harvests(id) ON DELETE CASCADE,
    grade_code VARCHAR(30) NOT NULL REFERENCES egg_grades(code),
    quantity INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (harvest_id, grade_code)
  );`,
  `INSERT INTO afa_igp_harvest_grades(harvest_id, grade_code, quantity)
   SELECT h.id, v.grade_code, v.qty
   FROM afa_igp_harvests h
   CROSS JOIN LATERAL (
     VALUES
       ('small', COALESCE(h.small_count, 0)),
       ('medium', COALESCE(h.medium_count, 0)),
       ('large', COALESCE(h.large_count, 0)),
       ('xl', COALESCE(h.xl_count, 0)),
       ('jumbo', COALESCE(h.jumbo_count, 0)),
       ('cracked', COALESCE(h.cracked_count, 0))
   ) AS v(grade_code, qty)
   WHERE v.qty > 0
   ON CONFLICT (harvest_id, grade_code) DO NOTHING;`,
  `CREATE TABLE IF NOT EXISTS product_grade_prices(
    product_id VARCHAR(100) NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    grade_code VARCHAR(30) NOT NULL REFERENCES egg_grades(code),
    price NUMERIC NOT NULL,
    PRIMARY KEY (product_id, grade_code)
  );`,
  `INSERT INTO product_grade_prices(product_id, grade_code, price)
   SELECT p.id, v.grade_code, v.grade_price
   FROM products p
   CROSS JOIN LATERAL (
     VALUES
       ('small', p.small_price),
       ('medium', p.medium_price),
       ('large', p.large_price),
       ('xl', p.xl_price),
       ('jumbo', p.jumbo_price),
       ('cracked', p.cracked_price)
   ) AS v(grade_code, grade_price)
   WHERE v.grade_price IS NOT NULL AND v.grade_price > 0
   ON CONFLICT (product_id, grade_code) DO NOTHING;`,
  `ALTER TABLE products ADD COLUMN IF NOT EXISTS seller_member_id VARCHAR(100);`,
  `UPDATE products p
   SET seller_member_id = m.id
   FROM members m
   WHERE p.seller_member_id IS NULL
     AND p.farmer_name IS NOT NULL AND trim(p.farmer_name) <> ''
     AND lower(trim(p.farmer_name)) = lower(trim(m.name));`,
  `UPDATE products p
   SET seller_member_id = NULL
   WHERE p.seller_member_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM members m WHERE m.id = p.seller_member_id);`,
  `DO $$
   BEGIN
     IF NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conname = 'products_seller_member_id_fkey' AND conrelid = 'products'::regclass
     ) THEN
       ALTER TABLE products
         ADD CONSTRAINT products_seller_member_id_fkey
         FOREIGN KEY (seller_member_id) REFERENCES members(id) ON DELETE SET NULL
         DEFERRABLE INITIALLY DEFERRED NOT VALID;
     END IF;
   END $$;`,
  `CREATE INDEX IF NOT EXISTS products_seller_member_id_idx ON products(seller_member_id);`,
  // 5. Derived SQL Views (live fund custody balances & livestock headcounts; security_invoker = true for RLS compliance)
  `CREATE OR REPLACE VIEW v_organization_fund_balances WITH (security_invoker = true) AS
   WITH openings AS (
     SELECT
       fund_id,
       COALESCE(SUM(CASE WHEN channel_code = 'fcct' THEN opening_amount ELSE 0 END), 0) AS initial_fcct,
       COALESCE(SUM(CASE WHEN channel_code = 'cash' THEN opening_amount ELSE 0 END), 0) AS initial_cash,
       COALESCE(SUM(CASE WHEN channel_code = 'collectibles' THEN opening_amount ELSE 0 END), 0) AS initial_collectibles
     FROM organization_fund_openings
     GROUP BY fund_id
   ),
   tx_deltas AS (
     SELECT
       fund_id,
       COALESCE(SUM(CASE WHEN COALESCE(NULLIF(lower(trim(fund_channel)), ''), 'cash') = 'fcct' THEN CASE WHEN lower(trim(type)) = 'income' THEN amount ELSE -amount END ELSE 0 END), 0) AS delta_fcct,
       COALESCE(SUM(CASE WHEN COALESCE(NULLIF(lower(trim(fund_channel)), ''), 'cash') = 'cash' THEN CASE WHEN lower(trim(type)) = 'income' THEN amount ELSE -amount END ELSE 0 END), 0) AS delta_cash,
       COALESCE(SUM(CASE WHEN COALESCE(NULLIF(lower(trim(fund_channel)), ''), 'cash') = 'collectibles' THEN CASE WHEN lower(trim(type)) = 'income' THEN amount ELSE -amount END ELSE 0 END), 0) AS delta_collectibles
     FROM financial_transactions
     WHERE fund_id IS NOT NULL
     GROUP BY fund_id
   )
   SELECT
     f.id AS fund_id,
     f.name,
     f.code,
     COALESCE(o.initial_fcct, 0) AS initial_fcct,
     COALESCE(o.initial_cash, 0) AS initial_cash,
     COALESCE(o.initial_collectibles, 0) AS initial_collectibles,
     (COALESCE(o.initial_fcct, 0) + COALESCE(o.initial_cash, 0) + COALESCE(o.initial_collectibles, 0)) AS initial_fund,
     (COALESCE(o.initial_fcct, 0) + COALESCE(t.delta_fcct, 0)) AS savings_deposit_fcct,
     (COALESCE(o.initial_cash, 0) + COALESCE(t.delta_cash, 0)) AS cash_on_hand,
     (COALESCE(o.initial_collectibles, 0) + COALESCE(t.delta_collectibles, 0)) AS collectibles,
     (
       COALESCE(o.initial_fcct, 0) + COALESCE(o.initial_cash, 0) + COALESCE(o.initial_collectibles, 0) +
       COALESCE(t.delta_fcct, 0) + COALESCE(t.delta_cash, 0) + COALESCE(t.delta_collectibles, 0)
     ) AS current_balance
   FROM organization_funds f
   LEFT JOIN openings o ON o.fund_id = f.id
   LEFT JOIN tx_deltas t ON t.fund_id = f.id;`,
  `CREATE OR REPLACE VIEW v_igp_livestock_headcounts WITH (security_invoker = true) AS
   WITH purchases AS (
     SELECT
       project_id,
       produce,
       COALESCE(NULLIF(trim(stage), ''), 'General') AS stage,
       COALESCE(SUM(GREATEST(0, FLOOR(COALESCE(quantity, 0)))), 0)::integer AS purchased
     FROM afa_igp_expenses
     WHERE lower(COALESCE(category, '')) ~ '(piglet|stock|calve|cattle|pullet|rtl|bird|chick|livestock|goat|duck)'
     GROUP BY project_id, produce, COALESCE(NULLIF(trim(stage), ''), 'General')
   ),
   sold AS (
     SELECT
       project_id,
       produce,
       COALESCE(NULLIF(trim(stage), ''), 'General') AS stage,
       COALESCE(SUM(GREATEST(0, FLOOR(COALESCE(quantity, 0)))), 0)::integer AS sold_qty
     FROM afa_igp_sales
     WHERE lower(COALESCE(stage, '')) NOT LIKE 'egg%'
     GROUP BY project_id, produce, COALESCE(NULLIF(trim(stage), ''), 'General')
   ),
   deaths AS (
     SELECT
       project_id,
       produce,
       COALESCE(NULLIF(trim(stage), ''), 'General') AS stage,
       COALESCE(SUM(GREATEST(0, COALESCE(quantity, 0))), 0)::integer AS died_qty
     FROM afa_igp_mortalities
     GROUP BY project_id, produce, COALESCE(NULLIF(trim(stage), ''), 'General')
   )
   SELECT
     COALESCE(p.project_id, s.project_id, d.project_id) AS project_id,
     COALESCE(p.produce, s.produce, d.produce) AS produce,
     COALESCE(p.stage, s.stage, d.stage) AS stage,
     COALESCE(p.purchased, 0) AS purchased,
     COALESCE(s.sold_qty, 0) AS sold,
     COALESCE(d.died_qty, 0) AS died,
     GREATEST(0, COALESCE(p.purchased, 0) - COALESCE(s.sold_qty, 0) - COALESCE(d.died_qty, 0)) AS head_count
   FROM purchases p
   FULL OUTER JOIN sold s
     ON COALESCE(p.project_id, p.produce) = COALESCE(s.project_id, s.produce) AND p.stage = s.stage
   FULL OUTER JOIN deaths d
     ON COALESCE(p.project_id, s.project_id, p.produce, s.produce) = COALESCE(d.project_id, d.produce)
    AND COALESCE(p.stage, s.stage) = d.stage;`,
  // 6. Supabase PostgREST security hardening: enable RLS on normalized tables and
  // revoke Data API access from `anon` / `authenticated` (all app access goes through Vercel backend)
  `DO $$
   DECLARE
     r TEXT;
     t TEXT;
   BEGIN
     FOREACH t IN ARRAY ARRAY[
       'schema_meta', 'fund_channels', 'egg_grades', 'member_crops', 'member_affiliations',
       'user_password_history', 'meeting_attendance', 'delegation_request_scopes',
       'organization_fund_openings', 'financial_audit_receipts',
       'financial_audit_checklist_items', 'membership_year_roster',
       'igp_projects', 'igp_closed_years', 'igp_project_handlers', 'afa_igp_harvest_grades',
       'product_grade_prices', 'afa_igp_mortalities'
     ] LOOP
       IF to_regclass('public.' || t) IS NOT NULL THEN
         EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
       END IF;
     END LOOP;

     FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
       IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
         FOREACH t IN ARRAY ARRAY[
           'schema_meta', 'fund_channels', 'egg_grades', 'member_crops', 'member_affiliations',
           'user_password_history', 'meeting_attendance', 'delegation_request_scopes',
           'organization_fund_openings', 'financial_audit_receipts',
           'financial_audit_checklist_items', 'membership_year_roster',
           'igp_projects', 'igp_closed_years', 'igp_project_handlers', 'afa_igp_harvest_grades',
           'product_grade_prices', 'afa_igp_mortalities',
           'v_organization_fund_balances', 'v_igp_livestock_headcounts'
         ] LOOP
           IF to_regclass('public.' || t) IS NOT NULL THEN
             EXECUTE format('REVOKE ALL ON public.%I FROM %I', t, r);
           END IF;
         END LOOP;
       END IF;
     END LOOP;
   END $$;`
];
var CURRENT_SCHEMA_VERSION = "2026-12-06-archive-columns-v9";
var SCHEMA_INIT_LOCK_KEY = "afa_fams_schema_init_v1";
function joinSqlBatch(statements) {
  return statements.map((s) => s.trim()).filter(Boolean).map((s) => s.endsWith(";") ? s : `${s};`).join("\n");
}
async function readCurrentSchemaVersion(queryFn, options = {}) {
  try {
    if (options.insideTransaction) {
      const existsRes = await queryFn("SELECT to_regclass('public.schema_meta') AS tbl");
      if (!existsRes?.rows?.[0]?.tbl) return null;
    }
    const versionRes = await queryFn(
      "SELECT value FROM schema_meta WHERE key = 'schema_version' LIMIT 1"
    );
    const val = versionRes?.rows?.[0]?.value;
    return typeof val === "string" ? val : null;
  } catch {
    return null;
  }
}
async function runSchemaMigrations(client, options = {}) {
  const legacyStatements = [
    `ALTER TABLE members ADD COLUMN IF NOT EXISTS member_id_number VARCHAR(100);`,
    `ALTER TABLE members ADD COLUMN IF NOT EXISTS membership_paid_through INTEGER;`,
    `ALTER TABLE members ADD COLUMN IF NOT EXISTS inactive_reason TEXT;`,
    `ALTER TABLE members ADD COLUMN IF NOT EXISTS rsbsa_number VARCHAR(100);`,
    `ALTER TABLE members ADD COLUMN IF NOT EXISTS is_rsbsa_registered BOOLEAN DEFAULT FALSE;`,
    `ALTER TABLE members ADD COLUMN IF NOT EXISTS avatar_url TEXT;`,
    `ALTER TABLE members ADD COLUMN IF NOT EXISTS gender VARCHAR(20);`,
    `ALTER TABLE members ADD COLUMN IF NOT EXISTS birth_date VARCHAR(50);`,
    `UPDATE members
       SET status = 'Active',
           inactive_reason = NULL
     WHERE status = 'Inactive'
       AND member_id_number IS NOT NULL
       AND trim(member_id_number) <> ''
       AND member_id_number NOT ILIKE 'Pending%'
       AND (
         inactive_reason IS NULL
         OR trim(inactive_reason) = ''
         OR inactive_reason IN ('Unpaid dues', 'Pending Secretary Approval', 'Awaiting Treasurer Fee')
       );`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS password_history JSONB DEFAULT '[]'::jsonb;`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN DEFAULT FALSE;`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER DEFAULT 0;`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS total_failed_logins INTEGER DEFAULT 0;`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_requested BOOLEAN DEFAULT FALSE;`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret TEXT;`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS pending_totp_secret TEXT;`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE;`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_last_used_step BIGINT;`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;`,
    `UPDATE users SET mfa_enabled = TRUE WHERE lower(replace(role, ' ', '_')) = 'president' AND mfa_enabled = FALSE;`,
    `CREATE UNIQUE INDEX IF NOT EXISTS users_unique_named_role_idx
      ON users (lower(replace(role, ' ', '_')))
      WHERE lower(replace(role, ' ', '_')) NOT IN ('member', 'board_member');`,
    `ALTER TABLE financial_transactions ADD COLUMN IF NOT EXISTS fund_source TEXT;`,
    `ALTER TABLE financial_transactions ADD COLUMN IF NOT EXISTS fund_channel VARCHAR(30) DEFAULT 'cash';`,
    `ALTER TABLE financial_transactions ADD COLUMN IF NOT EXISTS activity_id VARCHAR(100);`,
    `ALTER TABLE financial_transactions ADD COLUMN IF NOT EXISTS meeting_id VARCHAR(100);`,
    `ALTER TABLE financial_transactions ADD COLUMN IF NOT EXISTS audited_status VARCHAR(50) DEFAULT 'Unaudited';`,
    `ALTER TABLE financial_transactions ADD COLUMN IF NOT EXISTS audited_by TEXT;`,
    `ALTER TABLE financial_transactions ADD COLUMN IF NOT EXISTS audited_date VARCHAR(50);`,
    `ALTER TABLE financial_transactions ADD COLUMN IF NOT EXISTS audit_notes TEXT;`,
    `ALTER TABLE financial_transactions ADD COLUMN IF NOT EXISTS president_approval_status VARCHAR(50);`,
    `ALTER TABLE financial_transactions ADD COLUMN IF NOT EXISTS president_approved_by TEXT;`,
    `ALTER TABLE financial_transactions ADD COLUMN IF NOT EXISTS president_approved_date VARCHAR(50);`,
    `ALTER TABLE financial_transactions ADD COLUMN IF NOT EXISTS president_approval_remarks TEXT;`,
    `ALTER TABLE financial_transactions ADD COLUMN IF NOT EXISTS purpose TEXT;`,
    `ALTER TABLE financial_transactions ADD COLUMN IF NOT EXISTS liquidation_deadline VARCHAR(50);`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS attendance_record JSONB;`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS minutes_approval_status VARCHAR(50);`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS approved_by TEXT;`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS approved_date VARCHAR(50);`,
    `ALTER TABLE meetings ADD COLUMN IF NOT EXISTS approval_remarks TEXT;`,
    `ALTER TABLE announcements ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;`,
    `ALTER TABLE announcements ADD COLUMN IF NOT EXISTS archived_date VARCHAR(50);`,
    `ALTER TABLE announcements ADD COLUMN IF NOT EXISTS archived_by TEXT;`,
    `CREATE TABLE IF NOT EXISTS afa_igp (id VARCHAR(100) PRIMARY KEY, produces TEXT[], closed_years INT[]);`,
    `CREATE TABLE IF NOT EXISTS afa_igp_livestocks (
      produce TEXT NOT NULL,
      stage TEXT NOT NULL,
      head_count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (produce, stage)
    );`,
    `DO $$
      DECLARE
        has_stage BOOLEAN;
        has_head_count BOOLEAN;
        has_stage_breakdown BOOLEAN;
        has_opening_count BOOLEAN;
        has_initial_count BOOLEAN;
      BEGIN
        SELECT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'afa_igp_livestocks' AND column_name = 'stage'
        ) INTO has_stage;
        SELECT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'afa_igp_livestocks' AND column_name = 'head_count'
        ) INTO has_head_count;

        IF NOT has_stage OR NOT has_head_count THEN
          SELECT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'afa_igp_livestocks' AND column_name = 'stage_breakdown'
          ) INTO has_stage_breakdown;
          SELECT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'afa_igp_livestocks' AND column_name = 'opening_count'
          ) INTO has_opening_count;
          SELECT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'afa_igp_livestocks' AND column_name = 'initial_count'
          ) INTO has_initial_count;

          CREATE TABLE IF NOT EXISTS afa_igp_livestocks_migrated (
            produce TEXT NOT NULL,
            stage TEXT NOT NULL,
            head_count INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (produce, stage)
          );

          IF has_stage_breakdown THEN
            EXECUTE $m$
              INSERT INTO afa_igp_livestocks_migrated (produce, stage, head_count)
              SELECT l.produce, kv.key,
                CASE WHEN COALESCE(kv.value, '') ~ '^[0-9]+$' THEN kv.value::integer ELSE 0 END
              FROM afa_igp_livestocks AS l
              CROSS JOIN LATERAL jsonb_each_text(
                CASE WHEN jsonb_typeof(l.stage_breakdown) = 'object' THEN l.stage_breakdown ELSE '{}'::jsonb END
              ) AS kv(key, value)
              WHERE NULLIF(trim(l.produce), '') IS NOT NULL AND NULLIF(trim(kv.key), '') IS NOT NULL
              ON CONFLICT (produce, stage) DO NOTHING;
            $m$;
          END IF;

          IF has_opening_count THEN
            EXECUTE $m$
              INSERT INTO afa_igp_livestocks_migrated (produce, stage, head_count)
              SELECT l.produce, 'General',
                CASE WHEN COALESCE(l.opening_count::text, '') ~ '^[0-9]+$' THEN l.opening_count ELSE 0 END
              FROM afa_igp_livestocks AS l
              WHERE NULLIF(trim(l.produce), '') IS NOT NULL
                AND COALESCE(l.opening_count, 0) > 0
                AND NOT EXISTS (SELECT 1 FROM afa_igp_livestocks_migrated m WHERE m.produce = l.produce)
              ON CONFLICT (produce, stage) DO NOTHING;
            $m$;
          ELSIF has_initial_count THEN
            EXECUTE $m$
              INSERT INTO afa_igp_livestocks_migrated (produce, stage, head_count)
              SELECT l.produce, 'General',
                CASE WHEN COALESCE(l.initial_count::text, '') ~ '^[0-9]+$' THEN l.initial_count ELSE 0 END
              FROM afa_igp_livestocks AS l
              WHERE NULLIF(trim(l.produce), '') IS NOT NULL
                AND COALESCE(l.initial_count, 0) > 0
                AND NOT EXISTS (SELECT 1 FROM afa_igp_livestocks_migrated m WHERE m.produce = l.produce)
              ON CONFLICT (produce, stage) DO NOTHING;
            $m$;
          END IF;

          DROP TABLE afa_igp_livestocks;
          ALTER TABLE afa_igp_livestocks_migrated RENAME TO afa_igp_livestocks;
        END IF;
      END $$;`,
    `DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'afa_igp' AND column_name = 'herd_breakdown'
        ) THEN
          EXECUTE $migration$
            INSERT INTO afa_igp_livestocks (produce, stage, head_count)
            SELECT 'Swine Raising (Baboyan)', stage_name, stage_qty
            FROM afa_igp,
            LATERAL (VALUES
              ('Fattening', CASE WHEN COALESCE(herd_breakdown->>'fattening', '') ~ '^[0-9]+$' THEN (herd_breakdown->>'fattening')::integer ELSE 0 END),
              ('Gestation', CASE WHEN COALESCE(herd_breakdown->>'gestation', '') ~ '^[0-9]+$' THEN (herd_breakdown->>'gestation')::integer ELSE 0 END),
              ('Lactating', CASE WHEN COALESCE(herd_breakdown->>'lactating', '') ~ '^[0-9]+$' THEN (herd_breakdown->>'lactating')::integer ELSE 0 END),
              ('Dispersal', CASE WHEN COALESCE(herd_breakdown->>'dispersal', '') ~ '^[0-9]+$' THEN (herd_breakdown->>'dispersal')::integer ELSE 0 END)
            ) AS s(stage_name, stage_qty)
            WHERE stage_qty > 0
            ON CONFLICT (produce, stage) DO NOTHING;

            INSERT INTO afa_igp_livestocks (produce, stage, head_count)
            SELECT 'Cattle Raising (Bakahan)', stage_name, stage_qty
            FROM afa_igp,
            LATERAL (VALUES
              ('Fattening', CASE WHEN COALESCE(herd_breakdown->>'cattleFattening', '') ~ '^[0-9]+$' THEN (herd_breakdown->>'cattleFattening')::integer ELSE 0 END),
              ('Dispersal', CASE WHEN COALESCE(herd_breakdown->>'cattleDispersal', '') ~ '^[0-9]+$' THEN (herd_breakdown->>'cattleDispersal')::integer ELSE 0 END)
            ) AS s(stage_name, stage_qty)
            WHERE stage_qty > 0
            ON CONFLICT (produce, stage) DO NOTHING;

            INSERT INTO afa_igp_livestocks (produce, stage, head_count)
            SELECT 'Poultry Raising (RTL)', 'RTL',
              CASE WHEN COALESCE(herd_breakdown->>'rtlCount', '') ~ '^[0-9]+$' THEN (herd_breakdown->>'rtlCount')::integer ELSE 0 END
            FROM afa_igp
            WHERE COALESCE(herd_breakdown->>'rtlCount', '0') <> '0'
            ON CONFLICT (produce, stage) DO NOTHING;
          $migration$;
        END IF;

        IF EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'afa_igp_livestock'
        ) THEN
          EXECUTE $migration$
            INSERT INTO afa_igp_livestocks (produce, stage, head_count)
            SELECT l.produce, kv.key,
              CASE WHEN COALESCE(kv.value, '') ~ '^[0-9]+$' THEN kv.value::integer ELSE 0 END
            FROM afa_igp_livestock AS l
            CROSS JOIN LATERAL jsonb_each_text(
              CASE WHEN jsonb_typeof(l.stage_breakdown) = 'object' THEN l.stage_breakdown ELSE '{}'::jsonb END
            ) AS kv(key, value)
            WHERE NULLIF(trim(kv.key), '') IS NOT NULL
            ON CONFLICT (produce, stage) DO NOTHING;

            INSERT INTO afa_igp_livestocks (produce, stage, head_count)
            SELECT l.produce, 'General',
              CASE WHEN COALESCE(l.opening_count::text, '') ~ '^[0-9]+$' THEN l.opening_count ELSE 0 END
            FROM afa_igp_livestock AS l
            WHERE COALESCE(l.stage_breakdown, '{}'::jsonb) = '{}'::jsonb
              AND COALESCE(l.opening_count, 0) > 0
            ON CONFLICT (produce, stage) DO NOTHING;
          $migration$;
          DROP TABLE IF EXISTS afa_igp_livestock;
        END IF;
      END $$;`,
    `ALTER TABLE afa_igp_livestocks DROP COLUMN IF EXISTS initial_count;`,
    `ALTER TABLE afa_igp_livestocks DROP COLUMN IF EXISTS opening_count;`,
    `ALTER TABLE afa_igp_livestocks DROP COLUMN IF EXISTS stage_breakdown;`,
    `ALTER TABLE afa_igp DROP COLUMN IF EXISTS opening_hog_count;`,
    `ALTER TABLE afa_igp DROP COLUMN IF EXISTS herd_breakdown;`,
    `ALTER TABLE afa_igp DROP COLUMN IF EXISTS initial_count;`,
    `CREATE TABLE IF NOT EXISTS afa_igp_expenses(
    id VARCHAR(100) PRIMARY KEY,
    produce TEXT NOT NULL,
    date VARCHAR(50),
    expense_data JSONB,
    category TEXT,
    quantity NUMERIC,
    description TEXT,
    amount NUMERIC,
    recorded_by TEXT,
    fund_source TEXT,
    stage TEXT
  ); `,
    `ALTER TABLE afa_igp_expenses ADD COLUMN IF NOT EXISTS expense_data JSONB; `,
    `ALTER TABLE afa_igp_expenses ADD COLUMN IF NOT EXISTS category TEXT; `,
    `ALTER TABLE afa_igp_expenses ADD COLUMN IF NOT EXISTS quantity NUMERIC; `,
    `ALTER TABLE afa_igp_expenses ADD COLUMN IF NOT EXISTS description TEXT; `,
    `ALTER TABLE afa_igp_expenses ADD COLUMN IF NOT EXISTS amount NUMERIC; `,
    `ALTER TABLE afa_igp_expenses ADD COLUMN IF NOT EXISTS recorded_by TEXT; `,
    `ALTER TABLE afa_igp_expenses ADD COLUMN IF NOT EXISTS fund_source TEXT; `,
    `ALTER TABLE afa_igp_expenses ADD COLUMN IF NOT EXISTS fund_channel VARCHAR(30); `,
    `ALTER TABLE afa_igp_expenses ADD COLUMN IF NOT EXISTS stage TEXT; `,
    `DO $$
  BEGIN
        IF EXISTS(
    SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'afa_igp_expenses' AND column_name = 'hog_stage'
  ) THEN
          EXECUTE 'UPDATE afa_igp_expenses SET stage = COALESCE(NULLIF(stage, ''''), hog_stage)';
        END IF;
      END $$; `,
    `CREATE TABLE IF NOT EXISTS afa_igp_harvests(
    id VARCHAR(100) PRIMARY KEY,
    produce TEXT,
    date VARCHAR(50),
    time VARCHAR(50),
    collected_by TEXT NOT NULL,
    egg_count INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    status VARCHAR(50) NOT NULL DEFAULT 'Pending Audit',
    audited_by TEXT,
    audited_date VARCHAR(50),
    audit_remarks TEXT,
    signed_by TEXT,
    signed_date VARCHAR(50),
    signature_remarks TEXT
  ); `,
    `CREATE TABLE IF NOT EXISTS afa_igp_sales(
    id VARCHAR(100) PRIMARY KEY,
    produce TEXT NOT NULL,
    date VARCHAR(50),
    stage TEXT,
    quantity NUMERIC NOT NULL DEFAULT 0,
    revenue NUMERIC NOT NULL DEFAULT 0,
    recorded_by TEXT,
    fund_source TEXT,
    notes TEXT
  ); `,
    `ALTER TABLE afa_igp_sales ADD COLUMN IF NOT EXISTS stage TEXT; `,
    `ALTER TABLE afa_igp_sales ADD COLUMN IF NOT EXISTS quantity NUMERIC NOT NULL DEFAULT 0; `,
    `ALTER TABLE afa_igp_sales ADD COLUMN IF NOT EXISTS fund_channel VARCHAR(30); `,
    `DO $$
  BEGIN
        IF EXISTS(
    SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'afa_igp_sales' AND column_name = 'hog_stage'
  ) THEN
          EXECUTE 'UPDATE afa_igp_sales SET stage = COALESCE(NULLIF(stage, ''''), hog_stage)';
        END IF;
        IF EXISTS(
    SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'afa_igp_sales' AND column_name = 'produce_count'
  ) AND EXISTS(
    SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'afa_igp_sales' AND column_name = 'hogs_count'
  ) THEN
          EXECUTE 'UPDATE afa_igp_sales
            SET quantity = CASE WHEN quantity = 0 THEN COALESCE(NULLIF(produce_count, 0), hogs_count, 0) ELSE quantity END';
        ELSIF EXISTS(
    SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'afa_igp_sales' AND column_name = 'produce_count'
  ) THEN
          EXECUTE 'UPDATE afa_igp_sales SET quantity = CASE WHEN quantity = 0 THEN produce_count ELSE quantity END';
        ELSIF EXISTS(
    SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'afa_igp_sales' AND column_name = 'hogs_count'
  ) THEN
          EXECUTE 'UPDATE afa_igp_sales SET quantity = CASE WHEN quantity = 0 THEN hogs_count ELSE quantity END';
        END IF;
      END $$; `,
    `DO $$
  BEGIN
        IF EXISTS(
    SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'afa_igp_expenses' AND column_name = 'expense_data'
  ) THEN
          EXECUTE $migration$
            UPDATE afa_igp_expenses SET
  category = COALESCE(NULLIF(category, ''), expense_data ->> 'category'),
    quantity = CASE
                WHEN quantity IS NULL OR quantity = 0 THEN
                  CASE WHEN COALESCE(expense_data ->> 'quantity', '') ~ '^[0-9]+(\\.[0-9]+)?$'
  THEN(expense_data ->> 'quantity')::numeric ELSE quantity END
                ELSE quantity END,
    description = COALESCE(NULLIF(description, ''), expense_data ->> 'description'),
    amount = CASE
                WHEN amount IS NULL OR amount = 0 THEN
                  CASE WHEN COALESCE(expense_data ->> 'amount', '') ~ '^[0-9]+(\\.[0-9]+)?$'
  THEN(expense_data ->> 'amount')::numeric ELSE amount END
                ELSE amount END,
    recorded_by = COALESCE(NULLIF(recorded_by, ''), expense_data ->> 'recordedBy'),
    fund_source = COALESCE(NULLIF(fund_source, ''), expense_data ->> 'fundSource'),
    stage = COALESCE(NULLIF(stage, ''), expense_data ->> 'stage', expense_data ->> 'hogStage'),
    produce = CASE
  WHEN(COALESCE(stage, expense_data ->> 'stage', expense_data ->> 'hogStage') = 'RTL'
                  OR COALESCE(category, expense_data ->> 'category') ~* '(rtl|poultry|chicken|egg)')
                  AND COALESCE(produce, expense_data ->> 'produce', '') ~* '(swine|hog|baboy|^$)'
                  THEN 'Poultry Raising (RTL)'
                ELSE COALESCE(NULLIF(produce, ''), NULLIF(expense_data ->> 'produce', ''), 'Swine Raising (Baboyan)')
  END
            WHERE expense_data IS NOT NULL
  $migration$;
        END IF;
      END $$; `,
    `CREATE INDEX IF NOT EXISTS afa_igp_expenses_produce_idx ON afa_igp_expenses(produce); `,
    `DO $$
  BEGIN
        IF EXISTS(
    SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'afa_igp' AND column_name = 'expenses'
  ) THEN
          EXECUTE $migration$
            INSERT INTO afa_igp_expenses(
    id, produce, date, expense_data, category, quantity, description, amount, recorded_by, fund_source, stage
  )
            SELECT expense ->> 'id',
    CASE
                WHEN COALESCE(expense ->> 'stage', expense ->> 'hogStage') = 'RTL'
                  OR expense ->> 'category' ~* '(rtl|poultry|chicken|egg)'
                  THEN 'Poultry Raising (RTL)'
                ELSE COALESCE(
      NULLIF(expense ->> 'produce', ''),
      CASE WHEN expense ->> 'category' ~* '(calf|cattle|baka)'
                    THEN 'Cattle Raising (Bakahan)' END,
      'Swine Raising (Baboyan)'
    )
  END,
    expense ->> 'date',
    expense,
    expense ->> 'category',
    CASE WHEN COALESCE(expense ->> 'quantity', '') ~ '^[0-9]+(\\.[0-9]+)?$'
  THEN(expense ->> 'quantity')::numeric END,
    expense ->> 'description',
    CASE WHEN COALESCE(expense ->> 'amount', '') ~ '^[0-9]+(\\.[0-9]+)?$'
  THEN(expense ->> 'amount')::numeric END,
    expense ->> 'recordedBy',
    expense ->> 'fundSource',
    COALESCE(expense ->> 'stage', expense ->> 'hogStage')
            FROM afa_igp AS igp
            CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(igp.expenses) = 'array' THEN igp.expenses ELSE '[]':: jsonb END
    ) AS item(expense)
            WHERE NULLIF(expense ->> 'id', '') IS NOT NULL
            ON CONFLICT (id) DO UPDATE SET
  produce = CASE
                WHEN afa_igp_expenses.produce ~* '(swine|hog|baboy)'
                  AND EXCLUDED.produce ~* '(poultry|rtl|chicken|egg)'
                  THEN EXCLUDED.produce
                ELSE COALESCE(NULLIF(afa_igp_expenses.produce, ''), EXCLUDED.produce)
  END,
    date = COALESCE(NULLIF(afa_igp_expenses.date, ''), EXCLUDED.date),
    expense_data = COALESCE(afa_igp_expenses.expense_data, EXCLUDED.expense_data),
    category = COALESCE(NULLIF(afa_igp_expenses.category, ''), EXCLUDED.category),
    quantity = CASE
                WHEN afa_igp_expenses.quantity IS NULL OR afa_igp_expenses.quantity = 0
                  THEN EXCLUDED.quantity
                ELSE afa_igp_expenses.quantity
  END,
    description = COALESCE(NULLIF(afa_igp_expenses.description, ''), EXCLUDED.description),
    amount = CASE
                WHEN afa_igp_expenses.amount IS NULL OR afa_igp_expenses.amount = 0
                  THEN EXCLUDED.amount
                ELSE afa_igp_expenses.amount
  END,
    recorded_by = COALESCE(NULLIF(afa_igp_expenses.recorded_by, ''), EXCLUDED.recorded_by),
    fund_source = COALESCE(NULLIF(afa_igp_expenses.fund_source, ''), EXCLUDED.fund_source),
    stage = COALESCE(NULLIF(afa_igp_expenses.stage, ''), EXCLUDED.stage)
  $migration$;
        END IF;
      END $$; `,
    `DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'afa_igp' AND column_name = 'sales'
        ) THEN
          EXECUTE $migration$
            INSERT INTO afa_igp_sales (
              id, produce, date, stage, quantity, revenue, recorded_by, fund_source, notes
            )
            SELECT sale->>'id',
              COALESCE(NULLIF(sale->>'produce', ''), 'Unspecified'),
              sale->>'date',
              COALESCE(sale->>'stage', sale->>'hogStage'),
              CASE WHEN COALESCE(sale->>'quantity', sale->>'produceCount', sale->>'hogsCount', '') ~ '^[0-9]+(\\.[0-9]+)?$'
                THEN COALESCE(sale->>'quantity', sale->>'produceCount', sale->>'hogsCount')::numeric ELSE 0 END,
              CASE WHEN COALESCE(sale->>'revenue', '') ~ '^[0-9]+(\\.[0-9]+)?$'
                THEN (sale->>'revenue')::numeric ELSE 0 END,
              sale->>'recordedBy',
              sale->>'fundSource',
              sale->>'notes'
            FROM afa_igp AS igp
            CROSS JOIN LATERAL jsonb_array_elements(
              CASE WHEN jsonb_typeof(igp.sales) = 'array' THEN igp.sales ELSE '[]'::jsonb END
            ) AS item(sale)
            WHERE NULLIF(sale->>'id', '') IS NOT NULL
            ON CONFLICT (id) DO NOTHING;
          $migration$;
        END IF;

        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'afa_igp' AND column_name = 'chore_logs'
        ) THEN
          EXECUTE $migration$
            INSERT INTO afa_igp_harvests (
              id, produce, date, time, collected_by, egg_count, notes, status,
              audited_by, audited_date, audit_remarks, signed_by, signed_date, signature_remarks
            )
            SELECT harvest->>'id',
              harvest->>'produce',
              harvest->>'date',
              harvest->>'time',
              COALESCE(NULLIF(harvest->>'collectedBy', ''), 'Unknown'),
              CASE WHEN COALESCE(harvest->>'eggCount', '') ~ '^[0-9]+$'
                THEN (harvest->>'eggCount')::integer ELSE 0 END,
              harvest->>'notes',
              COALESCE(NULLIF(harvest->>'status', ''), 'Pending Audit'),
              harvest->>'auditedBy',
              harvest->>'auditedDate',
              harvest->>'auditRemarks',
              harvest->>'signedBy',
              harvest->>'signedDate',
              harvest->>'signatureRemarks'
            FROM afa_igp AS igp
            CROSS JOIN LATERAL jsonb_array_elements(
              CASE WHEN jsonb_typeof(igp.chore_logs) = 'array' THEN igp.chore_logs ELSE '[]'::jsonb END
            ) AS item(harvest)
            WHERE NULLIF(harvest->>'id', '') IS NOT NULL
            ON CONFLICT (id) DO NOTHING;
          $migration$;
        END IF;
      END $$;`,
    `ALTER TABLE afa_igp DROP COLUMN IF EXISTS expenses, DROP COLUMN IF EXISTS sales, DROP COLUMN IF EXISTS chore_logs;`,
    `DROP TABLE IF EXISTS afa_igp_group_members; `,
    `DROP TABLE IF EXISTS afa_igp_groups; `,
    `ALTER TABLE afa_igp DROP COLUMN IF EXISTS groups; `,
    `ALTER TABLE afa_igp_expenses DROP COLUMN IF EXISTS hog_stage; `,
    `ALTER TABLE afa_igp_sales DROP COLUMN IF EXISTS hog_stage, DROP COLUMN IF EXISTS hogs_count, DROP COLUMN IF EXISTS produce_count; `,
    `ALTER TABLE afa_igp_harvests ADD COLUMN IF NOT EXISTS small_count INTEGER NOT NULL DEFAULT 0; `,
    `ALTER TABLE afa_igp_harvests ADD COLUMN IF NOT EXISTS medium_count INTEGER NOT NULL DEFAULT 0; `,
    `ALTER TABLE afa_igp_harvests ADD COLUMN IF NOT EXISTS large_count INTEGER NOT NULL DEFAULT 0; `,
    `ALTER TABLE afa_igp_harvests ADD COLUMN IF NOT EXISTS xl_count INTEGER NOT NULL DEFAULT 0; `,
    `ALTER TABLE afa_igp_harvests ADD COLUMN IF NOT EXISTS jumbo_count INTEGER NOT NULL DEFAULT 0; `,
    `ALTER TABLE afa_igp_harvests ADD COLUMN IF NOT EXISTS cracked_count INTEGER NOT NULL DEFAULT 0; `,
    `CREATE TABLE IF NOT EXISTS afa_igp_mortalities(
    id VARCHAR(100) PRIMARY KEY,
    produce TEXT NOT NULL,
    stage TEXT,
    date VARCHAR(50),
    quantity INTEGER NOT NULL DEFAULT 0,
    cause TEXT,
    notes TEXT,
    recorded_by TEXT
  ); `,
    `DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'afa_igp_harvests' AND column_name = 'size_breakdown'
        ) THEN
          EXECUTE $migration$
            UPDATE afa_igp_harvests
            SET
              small_count = CASE WHEN small_count = 0 AND COALESCE(size_breakdown->>'Small', '') ~ '^[0-9]+$' THEN (size_breakdown->>'Small')::integer ELSE small_count END,
              medium_count = CASE WHEN medium_count = 0 AND COALESCE(size_breakdown->>'Medium', '') ~ '^[0-9]+$' THEN (size_breakdown->>'Medium')::integer ELSE medium_count END,
              large_count = CASE WHEN large_count = 0 AND COALESCE(size_breakdown->>'Large', '') ~ '^[0-9]+$' THEN (size_breakdown->>'Large')::integer ELSE large_count END,
              xl_count = CASE WHEN xl_count = 0 AND COALESCE(size_breakdown->>'Extra Large (XL)', '') ~ '^[0-9]+$' THEN (size_breakdown->>'Extra Large (XL)')::integer ELSE xl_count END,
              jumbo_count = CASE WHEN jumbo_count = 0 AND COALESCE(size_breakdown->>'Jumbo', '') ~ '^[0-9]+$' THEN (size_breakdown->>'Jumbo')::integer ELSE jumbo_count END
            WHERE size_breakdown IS NOT NULL;
            ALTER TABLE afa_igp_harvests DROP COLUMN IF EXISTS size_breakdown;
          $migration$;
        END IF;
      END $$; `,
    `ALTER TABLE afa_igp_sales ADD COLUMN IF NOT EXISTS egg_size VARCHAR(50); `,
    `DROP TABLE IF EXISTS hog_raising; `,
    `ALTER TABLE products ADD COLUMN IF NOT EXISTS image_url TEXT; `,
    `ALTER TABLE products ADD COLUMN IF NOT EXISTS ceb_name TEXT; `,
    `ALTER TABLE products ADD COLUMN IF NOT EXISTS quantity_available VARCHAR(100); `,
    `ALTER TABLE products ADD COLUMN IF NOT EXISTS farmer_name TEXT; `,
    `ALTER TABLE products ADD COLUMN IF NOT EXISTS farmer_sitio TEXT; `,
    `ALTER TABLE products ADD COLUMN IF NOT EXISTS farmer_phone VARCHAR(50); `,
    `ALTER TABLE products ADD COLUMN IF NOT EXISTS contact_person TEXT; `,
    `ALTER TABLE products ADD COLUMN IF NOT EXISTS is_published BOOLEAN DEFAULT TRUE; `,
    `ALTER TABLE activities ADD COLUMN IF NOT EXISTS ceb_title TEXT; `,
    `ALTER TABLE activities ADD COLUMN IF NOT EXISTS date_scheduled VARCHAR(50); `,
    `ALTER TABLE activities ADD COLUMN IF NOT EXISTS scheduled_time VARCHAR(100); `,
    `ALTER TABLE activities ADD COLUMN IF NOT EXISTS time_scheduled VARCHAR(100); `,
    `ALTER TABLE activities ADD COLUMN IF NOT EXISTS target_audience TEXT; `,
    `ALTER TABLE activities ADD COLUMN IF NOT EXISTS image_url TEXT; `,
    `ALTER TABLE activities ADD COLUMN IF NOT EXISTS attendees_count INTEGER DEFAULT 0; `,
    `ALTER TABLE activities ADD COLUMN IF NOT EXISTS documented_notes TEXT; `,
    `ALTER TABLE activities ADD COLUMN IF NOT EXISTS status_reason TEXT; `,
    `UPDATE financial_transactions AS tx
      SET activity_id = NULL
      WHERE tx.activity_id IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM activities AS activity WHERE activity.id = tx.activity_id); `,
    `ALTER TABLE inventory ADD COLUMN IF NOT EXISTS asset_type VARCHAR(50) NOT NULL DEFAULT 'usable';`,
    `ALTER TABLE inventory ADD COLUMN IF NOT EXISTS lost_quantity INTEGER DEFAULT 0;`,
    `ALTER TABLE inventory ADD COLUMN IF NOT EXISTS used_quantity INTEGER DEFAULT 0;`,
    `ALTER TABLE inventory ADD COLUMN IF NOT EXISTS purchase_transaction_id VARCHAR(100);`,
    `ALTER TABLE inventory ADD COLUMN IF NOT EXISTS activity_id VARCHAR(100);`,
    `ALTER TABLE inventory ADD COLUMN IF NOT EXISTS meeting_id VARCHAR(100);`,
    `UPDATE financial_transactions AS tx
      SET meeting_id = NULL
      WHERE tx.meeting_id IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM meetings AS m WHERE m.id = tx.meeting_id);`,
    `UPDATE inventory AS item
      SET activity_id = NULL
      WHERE item.activity_id IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM activities AS a WHERE a.id = item.activity_id);`,
    `UPDATE inventory AS item
      SET meeting_id = NULL
      WHERE item.meeting_id IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM meetings AS m WHERE m.id = item.meeting_id);`,
    `UPDATE inventory
      SET asset_type = 'rental'
      WHERE (asset_type IS NULL OR asset_type = 'usable')
        AND (category = 'Rental Assets' OR catalog_product_id IS NOT NULL);`,
    `UPDATE inventory AS item
      SET purchase_transaction_id = NULL
      WHERE item.purchase_transaction_id IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM financial_transactions AS tx WHERE tx.id = item.purchase_transaction_id);`,
    `UPDATE inventory AS item
      SET catalog_product_id = NULL
      WHERE item.catalog_product_id IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM products AS product WHERE product.id = item.catalog_product_id); `,
    `DO $$
  BEGIN
        IF NOT EXISTS(
    SELECT 1 FROM pg_constraint
          WHERE conname = 'financial_transactions_activity_id_fkey'
            AND conrelid = 'financial_transactions':: regclass
  ) THEN
          ALTER TABLE financial_transactions
            ADD CONSTRAINT financial_transactions_activity_id_fkey
            FOREIGN KEY(activity_id) REFERENCES activities(id) ON DELETE SET NULL
            DEFERRABLE INITIALLY DEFERRED NOT VALID;
        END IF;
        IF NOT EXISTS(
    SELECT 1 FROM pg_constraint
          WHERE conname = 'inventory_catalog_product_id_fkey'
            AND conrelid = 'inventory':: regclass
  ) THEN
          ALTER TABLE inventory
            ADD CONSTRAINT inventory_catalog_product_id_fkey
            FOREIGN KEY(catalog_product_id) REFERENCES products(id) ON DELETE SET NULL
            DEFERRABLE INITIALLY DEFERRED NOT VALID;
        END IF;
        IF NOT EXISTS(
    SELECT 1 FROM pg_constraint
          WHERE conname = 'inventory_purchase_transaction_id_fkey'
            AND conrelid = 'inventory':: regclass
  ) THEN
          ALTER TABLE inventory
            ADD CONSTRAINT inventory_purchase_transaction_id_fkey
            FOREIGN KEY(purchase_transaction_id) REFERENCES financial_transactions(id) ON DELETE SET NULL
            DEFERRABLE INITIALLY DEFERRED NOT VALID;
        END IF;
        IF NOT EXISTS(
    SELECT 1 FROM pg_constraint
          WHERE conname = 'financial_transactions_meeting_id_fkey'
            AND conrelid = 'financial_transactions':: regclass
  ) THEN
          ALTER TABLE financial_transactions
            ADD CONSTRAINT financial_transactions_meeting_id_fkey
            FOREIGN KEY(meeting_id) REFERENCES meetings(id) ON DELETE SET NULL
            DEFERRABLE INITIALLY DEFERRED NOT VALID;
        END IF;
        IF NOT EXISTS(
    SELECT 1 FROM pg_constraint
          WHERE conname = 'inventory_activity_id_fkey'
            AND conrelid = 'inventory':: regclass
  ) THEN
          ALTER TABLE inventory
            ADD CONSTRAINT inventory_activity_id_fkey
            FOREIGN KEY(activity_id) REFERENCES activities(id) ON DELETE SET NULL
            DEFERRABLE INITIALLY DEFERRED NOT VALID;
        END IF;
        IF NOT EXISTS(
    SELECT 1 FROM pg_constraint
          WHERE conname = 'inventory_meeting_id_fkey'
            AND conrelid = 'inventory':: regclass
  ) THEN
          ALTER TABLE inventory
            ADD CONSTRAINT inventory_meeting_id_fkey
            FOREIGN KEY(meeting_id) REFERENCES meetings(id) ON DELETE SET NULL
            DEFERRABLE INITIALLY DEFERRED NOT VALID;
        END IF;
      END $$; `,
    `ALTER TABLE financial_transactions VALIDATE CONSTRAINT financial_transactions_activity_id_fkey; `,
    `ALTER TABLE financial_transactions VALIDATE CONSTRAINT financial_transactions_meeting_id_fkey; `,
    `ALTER TABLE inventory VALIDATE CONSTRAINT inventory_catalog_product_id_fkey; `,
    `ALTER TABLE inventory VALIDATE CONSTRAINT inventory_purchase_transaction_id_fkey; `,
    `ALTER TABLE inventory VALIDATE CONSTRAINT inventory_activity_id_fkey; `,
    `ALTER TABLE inventory VALIDATE CONSTRAINT inventory_meeting_id_fkey; `,
    `CREATE INDEX IF NOT EXISTS financial_transactions_activity_id_idx ON financial_transactions(activity_id); `,
    `CREATE INDEX IF NOT EXISTS financial_transactions_meeting_id_idx ON financial_transactions(meeting_id); `,
    `CREATE TABLE IF NOT EXISTS financial_audits(
    id VARCHAR(100) PRIMARY KEY,
    transaction_id VARCHAR(100) NOT NULL UNIQUE REFERENCES financial_transactions(id) ON DELETE CASCADE,
    auditor_id VARCHAR(100) REFERENCES users(id) ON DELETE SET NULL,
    activity_id VARCHAR(100) REFERENCES activities(id) ON DELETE SET NULL,
    approved_amount NUMERIC NOT NULL DEFAULT 0,
    liquidated_amount NUMERIC,
    variance_amount NUMERIC,
    receipt_number VARCHAR(100),
    receipt_image_url TEXT,
    additional_receipt_urls JSONB DEFAULT '[]'::jsonb,
    receipt_hash VARCHAR(128),
    liquidation_opened_date VARCHAR(50),
    liquidation_deadline VARCHAR(50),
    receipt_submitted_by TEXT,
    receipt_submitted_date VARCHAR(50),
    audit_status VARCHAR(50) NOT NULL DEFAULT 'Pending Receipts',
    auditor_name TEXT,
    audited_date VARCHAR(50),
    audit_notes TEXT,
    checklist JSONB
  ); `,
    `CREATE INDEX IF NOT EXISTS financial_audits_transaction_id_idx ON financial_audits(transaction_id); `,
    `CREATE INDEX IF NOT EXISTS financial_audits_auditor_id_idx ON financial_audits(auditor_id); `,
    `CREATE INDEX IF NOT EXISTS financial_audits_activity_id_idx ON financial_audits(activity_id); `,
    `INSERT INTO financial_audits(
      id, transaction_id, activity_id, approved_amount, liquidation_opened_date, liquidation_deadline,
      audit_status, auditor_name, audited_date, audit_notes
    )
    SELECT
      'audit-' || ft.id,
      ft.id,
      CASE WHEN ft.activity_id IS NOT NULL AND EXISTS (SELECT 1 FROM activities a WHERE a.id = ft.activity_id) THEN ft.activity_id ELSE NULL END,
      COALESCE(ft.amount, 0),
      ft.date,
      COALESCE(NULLIF(ft.liquidation_deadline, ''), ft.date),
      CASE
        WHEN ft.audited_status = 'Audited' THEN 'Audited'
        WHEN ft.audited_status = 'Flagged' THEN 'Flagged'
        ELSE 'Pending Receipts'
      END,
      ft.audited_by,
      ft.audited_date,
      ft.audit_notes
    FROM financial_transactions ft
    WHERE lower(coalesce(ft.type, '')) = 'expense'
      AND NOT EXISTS (
        SELECT 1 FROM financial_audits fa WHERE fa.transaction_id = ft.id
      )
    ON CONFLICT DO NOTHING; `,
    `DELETE FROM financial_audits fa
      USING financial_transactions ft
      WHERE fa.transaction_id = ft.id
        AND lower(coalesce(ft.type, '')) = 'income'; `,
    `CREATE INDEX IF NOT EXISTS inventory_catalog_product_id_idx ON inventory(catalog_product_id); `,
    `CREATE INDEX IF NOT EXISTS inventory_purchase_transaction_id_idx ON inventory(purchase_transaction_id); `,
    `CREATE INDEX IF NOT EXISTS inventory_activity_id_idx ON inventory(activity_id); `,
    `CREATE INDEX IF NOT EXISTS inventory_meeting_id_idx ON inventory(meeting_id); `,
    `ALTER TABLE products ADD COLUMN IF NOT EXISTS small_price NUMERIC; `,
    `ALTER TABLE products ADD COLUMN IF NOT EXISTS medium_price NUMERIC; `,
    `ALTER TABLE products ADD COLUMN IF NOT EXISTS large_price NUMERIC; `,
    `ALTER TABLE products ADD COLUMN IF NOT EXISTS xl_price NUMERIC; `,
    `ALTER TABLE products ADD COLUMN IF NOT EXISTS jumbo_price NUMERIC; `,
    `ALTER TABLE products ADD COLUMN IF NOT EXISTS cracked_price NUMERIC; `,
    `DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'egg_size_prices'
        ) THEN
          EXECUTE $migration$
            UPDATE products
            SET
              small_price = COALESCE(small_price, CASE WHEN COALESCE(egg_size_prices->>'Small', '') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (egg_size_prices->>'Small')::numeric END),
              medium_price = COALESCE(medium_price, CASE WHEN COALESCE(egg_size_prices->>'Medium', '') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (egg_size_prices->>'Medium')::numeric END),
              large_price = COALESCE(large_price, CASE WHEN COALESCE(egg_size_prices->>'Large', '') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (egg_size_prices->>'Large')::numeric END),
              xl_price = COALESCE(xl_price, CASE WHEN COALESCE(egg_size_prices->>'Extra Large (XL)', '') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (egg_size_prices->>'Extra Large (XL)')::numeric END),
              jumbo_price = COALESCE(jumbo_price, CASE WHEN COALESCE(egg_size_prices->>'Jumbo', '') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (egg_size_prices->>'Jumbo')::numeric END)
            WHERE egg_size_prices IS NOT NULL;
            ALTER TABLE products DROP COLUMN IF EXISTS egg_size_prices;
          $migration$;
        END IF;
      END $$; `,
    `CREATE TABLE IF NOT EXISTS achievements(
    id VARCHAR(100) PRIMARY KEY,
    year VARCHAR(20) NOT NULL,
    title TEXT NOT NULL,
    ceb_title TEXT,
    description TEXT NOT NULL,
    icon VARCHAR(50) NOT NULL DEFAULT 'Trophy'
  ); `,
    `CREATE TABLE IF NOT EXISTS organization_funds(
    id VARCHAR(100) PRIMARY KEY,
    name TEXT NOT NULL,
    code VARCHAR(50) NOT NULL,
    current_balance NUMERIC DEFAULT 0,
    description TEXT,
    custodian TEXT,
    last_updated VARCHAR(50)
  ); `,
    `ALTER TABLE organization_funds ADD COLUMN IF NOT EXISTS category TEXT; `,
    `ALTER TABLE organization_funds ADD COLUMN IF NOT EXISTS source_origin TEXT; `,
    `ALTER TABLE organization_funds ADD COLUMN IF NOT EXISTS initial_fund NUMERIC DEFAULT 0; `,
    `ALTER TABLE organization_funds ADD COLUMN IF NOT EXISTS initial_fcct NUMERIC; `,
    `ALTER TABLE organization_funds ADD COLUMN IF NOT EXISTS initial_cash NUMERIC; `,
    `ALTER TABLE organization_funds ADD COLUMN IF NOT EXISTS initial_collectibles NUMERIC; `,
    `ALTER TABLE organization_funds ADD COLUMN IF NOT EXISTS savings_deposit_fcct NUMERIC; `,
    `ALTER TABLE organization_funds ADD COLUMN IF NOT EXISTS cash_on_hand NUMERIC; `,
    `ALTER TABLE organization_funds ADD COLUMN IF NOT EXISTS collectibles NUMERIC; `,
    // Legacy databases still carry allocated_amount; newer ones only have initial_fund.
    // Guard the backfill so a missing legacy column cannot fail the whole migration.
    `DO $$
  BEGIN
       IF EXISTS(SELECT 1 FROM information_schema.columns
                   WHERE table_schema = 'public' AND table_name = 'organization_funds' AND column_name = 'allocated_amount') THEN
         UPDATE organization_funds SET initial_fund = allocated_amount
  WHERE(initial_fund IS NULL OR initial_fund = 0) AND allocated_amount IS NOT NULL AND allocated_amount <> 0;
       END IF;
     END $$; `,
    `ALTER TABLE organization_funds DROP CONSTRAINT IF EXISTS organization_funds_code_key; `,
    // Drop legacy unused auditor_reports table (superseded by live AuditorReport + per-transaction auditing)
    `DROP TABLE IF EXISTS auditor_reports;`,
    // Executive Delegation Requests (Proposal Requirement: President to VP delegation)
    `CREATE TABLE IF NOT EXISTS delegation_requests(
    id VARCHAR(100) PRIMARY KEY,
    requested_by TEXT NOT NULL,
    reason TEXT NOT NULL,
    scopes JSONB NOT NULL DEFAULT '[]':: jsonb,
    requested_date VARCHAR(50) NOT NULL,
    effective_start VARCHAR(50),
    effective_end VARCHAR(50),
    status VARCHAR(50) DEFAULT 'Pending',
    reviewed_by TEXT,
    reviewed_date VARCHAR(50),
    remarks TEXT
  ); `,
    `ALTER TABLE delegation_requests ADD COLUMN IF NOT EXISTS scopes JSONB NOT NULL DEFAULT '[]':: jsonb; `,
    // Annual membership dues. One row per member per membership year; the roster
    // and the printed year-end list are derived from these receipts, not from a
    // hand-toggled Active/Inactive flag.
    `CREATE TABLE IF NOT EXISTS membership_payments(
    id VARCHAR(100) PRIMARY KEY,
    member_id VARCHAR(100) NOT NULL,
    member_name TEXT NOT NULL,
    member_id_number VARCHAR(100),
    year INTEGER NOT NULL,
    amount NUMERIC DEFAULT 0,
    date_paid VARCHAR(50),
    method VARCHAR(50) DEFAULT 'Cash',
    reference_no VARCHAR(100),
    status VARCHAR(50) DEFAULT 'Pending',
    recorded_by TEXT,
    recorded_at VARCHAR(50),
    verified_by TEXT,
    verified_date VARCHAR(50),
    voided_by TEXT,
    voided_date VARCHAR(50),
    void_reason TEXT,
    notes TEXT,
    transaction_id VARCHAR(100)
  ); `,
    `CREATE INDEX IF NOT EXISTS membership_payments_year_idx ON membership_payments(year); `,
    `CREATE INDEX IF NOT EXISTS membership_payments_member_idx ON membership_payments(member_id); `,
    // One live receipt per member per year; voided rows are kept for the audit trail.
    `CREATE UNIQUE INDEX IF NOT EXISTS membership_payments_one_live_per_year_idx
       ON membership_payments(member_id, year) WHERE status <> 'Voided'; `,
    // Immutable roster snapshot written when an officer closes a membership year.
    `CREATE TABLE IF NOT EXISTS membership_year_snapshots(
    year INTEGER PRIMARY KEY,
    closed_by TEXT,
    closed_at VARCHAR(50),
    dues_amount NUMERIC DEFAULT 0,
    total_members INTEGER DEFAULT 0,
    paid_members INTEGER DEFAULT 0,
    unpaid_members INTEGER DEFAULT 0,
    total_collected NUMERIC DEFAULT 0,
    listed_members JSONB DEFAULT '[]':: jsonb,
    unpaid_member_ids JSONB DEFAULT '[]':: jsonb,
    remarks TEXT
  ); `,
    `DO $$
      DECLARE queue_has_rows BOOLEAN;
  BEGIN
        IF to_regclass('public.sync_queue') IS NOT NULL THEN
          EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.sync_queue LIMIT 1)' INTO queue_has_rows;
          IF NOT queue_has_rows THEN
            EXECUTE 'DROP TABLE public.sync_queue';
  ELSE
            RAISE NOTICE 'Preserving non-empty legacy sync_queue table';
          END IF;
        END IF;
      END $$; `
  ];
  const batches = [
    { label: "legacy migrations", list: legacyStatements },
    { label: "3NF normalized schema migrations", list: NORMALIZED_SCHEMA_STATEMENTS },
    { label: "archive metadata migrations", list: ARCHIVE_COLUMN_MIGRATIONS }
  ];
  const failures = [];
  for (const batch of batches) {
    try {
      await client.query(joinSqlBatch(batch.list));
    } catch (batchErr) {
      if (options.failFast) {
        console.error(`[Schema Migration Failure] (${batch.label}):`, batchErr?.message || batchErr);
        throw batchErr;
      }
      for (const stmt of batch.list) {
        try {
          await client.query(stmt);
        } catch (error) {
          const message = error?.message || String(error);
          failures.push({ statement: stmt, error: message });
          console.error("[Schema Migration Failure]:", message, "\nStatement:", stmt);
        }
      }
    }
  }
  if (failures.length > 0) {
    const details = failures.map(({ statement, error }) => `- ${error}: ${statement} `).join("\n");
    throw new Error(`Schema migration failed for ${failures.length} statement(s): 
${details} `);
  }
}
async function initDatabaseSchemaOnClient(realClient, options = { includeNormalized: true }) {
  const ddlBatch = [];
  const client = {
    query: async (sql) => {
      ddlBatch.push(sql);
      return { rows: [], rowCount: 0 };
    }
  };
  await client.query(`
      CREATE TABLE IF NOT EXISTS schema_meta(
    key VARCHAR(100) PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  `);
  await client.query(`
      CREATE TABLE IF NOT EXISTS members(
    id VARCHAR(100) PRIMARY KEY,
    name TEXT NOT NULL,
    farm_location TEXT,
    primary_crops TEXT[],
    contact_number VARCHAR(50),
    status VARCHAR(50) DEFAULT 'Active',
    joined_date VARCHAR(50),
    member_id_number VARCHAR(100),
    membership_paid_through INTEGER,
    inactive_reason TEXT,
    rsbsa_number VARCHAR(100),
    is_rsbsa_registered BOOLEAN DEFAULT FALSE,
    avatar_url TEXT,
    gender VARCHAR(20),
    birth_date VARCHAR(50),
    affiliations JSONB DEFAULT '[]'::jsonb,
    registration_status VARCHAR(80) NOT NULL DEFAULT 'Confirmed',
    approved_by_secretary TEXT,
    approved_by_secretary_date VARCHAR(50)
  );
  `);
  await client.query(`
      CREATE TABLE IF NOT EXISTS users(
    id VARCHAR(100) PRIMARY KEY,
    member_id VARCHAR(100) REFERENCES members(id) ON DELETE SET NULL,
    username VARCHAR(100) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL,
    role VARCHAR(50) NOT NULL,
    is_approved BOOLEAN DEFAULT TRUE,
    password_history JSONB DEFAULT '[]':: jsonb,
    password_changed_at TIMESTAMPTZ,
    must_change_password BOOLEAN DEFAULT FALSE,
    failed_login_attempts INTEGER DEFAULT 0,
    locked_until TIMESTAMPTZ,
    total_failed_logins INTEGER DEFAULT 0,
    reset_requested BOOLEAN DEFAULT FALSE,
    totp_secret TEXT,
    pending_totp_secret TEXT,
    mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    totp_last_used_step BIGINT,
    session_version INTEGER NOT NULL DEFAULT 0
  );
  `);
  await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS users_unique_named_role_idx
      ON users(lower(replace(role, ' ', '_')))
      WHERE lower(replace(role, ' ', '_')) NOT IN('member', 'board_member'); `);
  await client.query(`
      CREATE TABLE IF NOT EXISTS meetings(
    id VARCHAR(100) PRIMARY KEY,
    title TEXT NOT NULL,
    date VARCHAR(50),
    location TEXT,
    attendance_count INTEGER DEFAULT 0,
    agenda TEXT,
    minutes TEXT,
    officer_in_charge TEXT,
    attendance_record JSONB,
    minutes_approval_status VARCHAR(50),
    approved_by TEXT,
    approved_date VARCHAR(50),
    approval_remarks TEXT
  );
  `);
  await client.query(`
      CREATE TABLE IF NOT EXISTS resolutions(
    id VARCHAR(100) PRIMARY KEY,
    resolution_number VARCHAR(100) NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    date_agreed VARCHAR(50),
    moved_by TEXT,
    seconded_by TEXT,
    vote_in_favor INTEGER DEFAULT 0,
    vote_against INTEGER DEFAULT 0,
    vote_abstain INTEGER DEFAULT 0,
    status VARCHAR(50)
  );
  `);
  await client.query(`
      CREATE TABLE IF NOT EXISTS financial_transactions(
    id VARCHAR(100) PRIMARY KEY,
    type VARCHAR(50) NOT NULL,
    category VARCHAR(100) NOT NULL,
    amount NUMERIC NOT NULL,
    date VARCHAR(50),
    description TEXT,
    recorded_by TEXT,
    activity_id VARCHAR(100),
    fund_source TEXT,
    purpose TEXT,
    liquidation_deadline VARCHAR(50),
    audited_status VARCHAR(50) DEFAULT 'Unaudited',
    audited_by TEXT,
    audited_date VARCHAR(50),
    audit_notes TEXT
  );
  `);
  await client.query(`
      ALTER TABLE financial_transactions
        ADD COLUMN IF NOT EXISTS fund_channel VARCHAR(30) DEFAULT 'cash',
        ADD COLUMN IF NOT EXISTS president_approval_status VARCHAR(50),
    ADD COLUMN IF NOT EXISTS president_approved_by TEXT,
      ADD COLUMN IF NOT EXISTS president_approved_date VARCHAR(50),
        ADD COLUMN IF NOT EXISTS president_approval_remarks TEXT;
  `);
  await client.query(`
      CREATE TABLE IF NOT EXISTS announcements(
    id VARCHAR(100) PRIMARY KEY,
    title TEXT NOT NULL,
    category VARCHAR(100),
    content TEXT,
    date_posted VARCHAR(50),
    priority VARCHAR(50),
    posted_by TEXT,
    is_archived BOOLEAN NOT NULL DEFAULT FALSE,
    archived_date VARCHAR(50),
    archived_by TEXT
  );
  `);
  await client.query(`
      ALTER TABLE announcements
        ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS archived_date VARCHAR(50),
        ADD COLUMN IF NOT EXISTS archived_by TEXT;
    `);
  await client.query(`
      CREATE TABLE IF NOT EXISTS system_logs(
    id VARCHAR(100) PRIMARY KEY,
    timestamp VARCHAR(100),
    user_name TEXT,
    role VARCHAR(50),
    action TEXT,
    details TEXT,
    sync_status VARCHAR(50),
    hash TEXT,
    previous_hash TEXT
  );
  `);
  await client.query(`
      CREATE TABLE IF NOT EXISTS afa_igp (
        id VARCHAR(100) PRIMARY KEY,
        produces TEXT[],
        closed_years INT[]
      );
    `);
  await client.query(`
      CREATE TABLE IF NOT EXISTS afa_igp_livestocks (
        produce TEXT NOT NULL,
        stage TEXT NOT NULL,
        head_count INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (produce, stage)
      );
    `);
  await client.query(`
      CREATE TABLE IF NOT EXISTS afa_igp_expenses(
    id VARCHAR(100) PRIMARY KEY,
    produce TEXT NOT NULL,
    date VARCHAR(50),
    expense_data JSONB,
    category TEXT,
    quantity NUMERIC,
    description TEXT,
    amount NUMERIC,
    recorded_by TEXT,
    fund_source TEXT,
    stage TEXT
  );
  `);
  await client.query("CREATE INDEX IF NOT EXISTS afa_igp_expenses_produce_idx ON afa_igp_expenses (produce);");
  await client.query(`
      CREATE TABLE IF NOT EXISTS afa_igp_harvests(
    id VARCHAR(100) PRIMARY KEY,
    produce TEXT,
    date VARCHAR(50),
    time VARCHAR(50),
    collected_by TEXT NOT NULL,
    egg_count INTEGER NOT NULL DEFAULT 0,
    small_count INTEGER NOT NULL DEFAULT 0,
    medium_count INTEGER NOT NULL DEFAULT 0,
    large_count INTEGER NOT NULL DEFAULT 0,
    xl_count INTEGER NOT NULL DEFAULT 0,
    jumbo_count INTEGER NOT NULL DEFAULT 0,
    cracked_count INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    status VARCHAR(50) NOT NULL DEFAULT 'Pending Audit',
    audited_by TEXT,
    audited_date VARCHAR(50),
    audit_remarks TEXT,
    signed_by TEXT,
    signed_date VARCHAR(50),
    signature_remarks TEXT
  );
  `);
  await client.query(`
      CREATE TABLE IF NOT EXISTS afa_igp_mortalities(
    id VARCHAR(100) PRIMARY KEY,
    produce TEXT NOT NULL,
    stage TEXT,
    date VARCHAR(50),
    quantity INTEGER NOT NULL DEFAULT 0,
    cause TEXT,
    notes TEXT,
    recorded_by TEXT
  );
  `);
  await client.query(`
      CREATE TABLE IF NOT EXISTS afa_igp_sales(
    id VARCHAR(100) PRIMARY KEY,
    produce TEXT NOT NULL,
    date VARCHAR(50),
    stage TEXT,
    egg_size VARCHAR(50),
    quantity NUMERIC NOT NULL DEFAULT 0,
    revenue NUMERIC NOT NULL DEFAULT 0,
    recorded_by TEXT,
    fund_source TEXT,
    notes TEXT
  );
  `);
  await client.query(`
      CREATE TABLE IF NOT EXISTS products(
    id VARCHAR(100) PRIMARY KEY,
    name TEXT NOT NULL,
    ceb_name TEXT,
    category VARCHAR(100),
    description TEXT,
    unit VARCHAR(50),
    price NUMERIC,
    small_price NUMERIC,
    medium_price NUMERIC,
    large_price NUMERIC,
    xl_price NUMERIC,
    jumbo_price NUMERIC,
    cracked_price NUMERIC,
    quantity_available VARCHAR(100),
    stock_status VARCHAR(50),
    farmer_name TEXT,
    farmer_sitio TEXT,
    farmer_phone VARCHAR(50),
    contact_person TEXT,
    image_url TEXT,
    is_published BOOLEAN DEFAULT TRUE,
    updated_by TEXT,
    managed_by TEXT,
    date_updated VARCHAR(50)
  );
  `);
  await client.query(`
      CREATE TABLE IF NOT EXISTS inventory(
    id VARCHAR(100) PRIMARY KEY,
    name TEXT NOT NULL,
    category VARCHAR(100),
    quantity INTEGER DEFAULT 0,
    damaged_quantity INTEGER DEFAULT 0,
    unit VARCHAR(50),
    item_condition VARCHAR(50),
    location TEXT,
    notes TEXT,
    catalog_product_id VARCHAR(100),
    recorded_by TEXT,
    date_recorded VARCHAR(50),
    last_updated VARCHAR(50)
  );
  `);
  await client.query(`
      ALTER TABLE inventory
        ADD COLUMN IF NOT EXISTS damaged_quantity INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS lost_quantity INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS used_quantity INTEGER DEFAULT 0,
        ADD COLUMN IF NOT EXISTS asset_type VARCHAR(50) NOT NULL DEFAULT 'usable',
        ADD COLUMN IF NOT EXISTS catalog_product_id VARCHAR(100),
        ADD COLUMN IF NOT EXISTS purchase_transaction_id VARCHAR(100),
        ADD COLUMN IF NOT EXISTS activity_id VARCHAR(100),
        ADD COLUMN IF NOT EXISTS meeting_id VARCHAR(100);
  `);
  await client.query(`
      CREATE TABLE IF NOT EXISTS activities(
    id VARCHAR(100) PRIMARY KEY,
    title TEXT NOT NULL,
    ceb_title TEXT,
    category VARCHAR(100),
    scheduled_date VARCHAR(50),
    date_scheduled VARCHAR(50),
    scheduled_time VARCHAR(100),
    time_scheduled VARCHAR(100),
    location TEXT,
    description TEXT,
    organizer TEXT,
    status VARCHAR(50),
    status_reason TEXT,
    documented_notes TEXT,
    attendees_count INTEGER DEFAULT 0,
    target_audience TEXT,
    image_url TEXT
  );
  `);
  await client.query(`
      CREATE TABLE IF NOT EXISTS financial_audits(
    id VARCHAR(100) PRIMARY KEY,
    transaction_id VARCHAR(100) NOT NULL UNIQUE REFERENCES financial_transactions(id) ON DELETE CASCADE,
    auditor_id VARCHAR(100) REFERENCES users(id) ON DELETE SET NULL,
    activity_id VARCHAR(100) REFERENCES activities(id) ON DELETE SET NULL,
    approved_amount NUMERIC NOT NULL DEFAULT 0,
    liquidated_amount NUMERIC,
    variance_amount NUMERIC,
    receipt_number VARCHAR(100),
    receipt_image_url TEXT,
    additional_receipt_urls JSONB DEFAULT '[]'::jsonb,
    receipt_hash VARCHAR(128),
    liquidation_opened_date VARCHAR(50),
    liquidation_deadline VARCHAR(50),
    receipt_submitted_by TEXT,
    receipt_submitted_date VARCHAR(50),
    audit_status VARCHAR(50) NOT NULL DEFAULT 'Pending Receipts',
    auditor_name TEXT,
    audited_date VARCHAR(50),
    audit_notes TEXT,
    checklist JSONB
  );
  `);
  await client.query(`
      CREATE TABLE IF NOT EXISTS achievements(
    id VARCHAR(100) PRIMARY KEY,
    year VARCHAR(20) NOT NULL,
    title TEXT NOT NULL,
    ceb_title TEXT,
    description TEXT NOT NULL,
    icon VARCHAR(50) NOT NULL DEFAULT 'Trophy'
  );
  `);
  await client.query(`
      CREATE TABLE IF NOT EXISTS organization_funds(
    id VARCHAR(100) PRIMARY KEY,
    name TEXT NOT NULL,
    code VARCHAR(50) NOT NULL,
    initial_fund NUMERIC DEFAULT 0,
    current_balance NUMERIC DEFAULT 0,
    description TEXT,
    custodian TEXT,
    last_updated VARCHAR(50)
  );
  `);
  await client.query(`
      ALTER TABLE organization_funds
        ADD COLUMN IF NOT EXISTS category TEXT,
    ADD COLUMN IF NOT EXISTS source_origin TEXT,
      ADD COLUMN IF NOT EXISTS initial_fund NUMERIC DEFAULT 0,
      ADD COLUMN IF NOT EXISTS initial_fcct NUMERIC,
      ADD COLUMN IF NOT EXISTS initial_cash NUMERIC,
      ADD COLUMN IF NOT EXISTS initial_collectibles NUMERIC,
      ADD COLUMN IF NOT EXISTS savings_deposit_fcct NUMERIC,
      ADD COLUMN IF NOT EXISTS cash_on_hand NUMERIC,
      ADD COLUMN IF NOT EXISTS collectibles NUMERIC;
  `);
  await client.query(`
      DO $$
  BEGIN
        IF EXISTS(SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'organization_funds' AND column_name = 'allocated_amount') THEN
          UPDATE organization_funds SET initial_fund = allocated_amount
  WHERE(initial_fund IS NULL OR initial_fund = 0) AND allocated_amount IS NOT NULL AND allocated_amount <> 0;
        END IF;
      END $$;
  `);
  await client.query(`
      ALTER TABLE organization_funds
        DROP CONSTRAINT IF EXISTS organization_funds_code_key;
  `);
  await client.query(`DROP TABLE IF EXISTS auditor_reports;`);
  await client.query(`
      CREATE TABLE IF NOT EXISTS delegation_requests(
    id VARCHAR(100) PRIMARY KEY,
    requested_by TEXT NOT NULL,
    reason TEXT NOT NULL,
    scopes JSONB NOT NULL DEFAULT '[]':: jsonb,
    requested_date VARCHAR(50) NOT NULL,
    effective_start VARCHAR(50),
    effective_end VARCHAR(50),
    status VARCHAR(50) DEFAULT 'Pending',
    reviewed_by TEXT,
    reviewed_date VARCHAR(50),
    remarks TEXT
  );
  `);
  await client.query(`ALTER TABLE delegation_requests ADD COLUMN IF NOT EXISTS scopes JSONB NOT NULL DEFAULT '[]':: jsonb`);
  await client.query(`
      CREATE TABLE IF NOT EXISTS membership_payments(
    id VARCHAR(100) PRIMARY KEY,
    member_id VARCHAR(100) NOT NULL,
    member_name TEXT NOT NULL,
    member_id_number VARCHAR(100),
    year INTEGER NOT NULL,
    amount NUMERIC DEFAULT 0,
    date_paid VARCHAR(50),
    method VARCHAR(50) DEFAULT 'Cash',
    reference_no VARCHAR(100),
    status VARCHAR(50) DEFAULT 'Pending',
    recorded_by TEXT,
    recorded_at VARCHAR(50),
    verified_by TEXT,
    verified_date VARCHAR(50),
    voided_by TEXT,
    voided_date VARCHAR(50),
    void_reason TEXT,
    notes TEXT,
    transaction_id VARCHAR(100)
  );
      CREATE INDEX IF NOT EXISTS membership_payments_year_idx ON membership_payments(year);
      CREATE INDEX IF NOT EXISTS membership_payments_member_idx ON membership_payments(member_id);
  `);
  await client.query(`
      CREATE TABLE IF NOT EXISTS membership_year_snapshots(
    year INTEGER PRIMARY KEY,
    closed_by TEXT,
    closed_at VARCHAR(50),
    dues_amount NUMERIC DEFAULT 0,
    total_members INTEGER DEFAULT 0,
    paid_members INTEGER DEFAULT 0,
    unpaid_members INTEGER DEFAULT 0,
    total_collected NUMERIC DEFAULT 0,
    listed_members JSONB DEFAULT '[]':: jsonb,
    unpaid_member_ids JSONB DEFAULT '[]':: jsonb,
    remarks TEXT
  );
  `);
  if (options.includeNormalized !== false) {
    for (const stmt of NORMALIZED_SCHEMA_STATEMENTS) {
      await client.query(stmt);
    }
    for (const stmt of ARCHIVE_COLUMN_MIGRATIONS) {
      await client.query(stmt);
    }
  }
  await realClient.query(joinSqlBatch(ddlBatch));
}
var schemaInitialized = false;
var schemaInitInFlight = null;
var ARCHIVABLE_TABLES = [
  "users",
  "members",
  "meetings",
  "resolutions",
  "financial_transactions",
  "announcements",
  "products",
  "inventory",
  "activities",
  "achievements",
  "organization_funds",
  "afa_igp_expenses",
  "afa_igp_sales",
  "igp_project_handlers"
];
var ARCHIVABLE_TABLE_SET = new Set(ARCHIVABLE_TABLES);
var ARCHIVE_COLUMN_MIGRATIONS = ARCHIVABLE_TABLES.map(
  (table) => `ALTER TABLE ${table}
       ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE,
       ADD COLUMN IF NOT EXISTS archived_date VARCHAR(50),
       ADD COLUMN IF NOT EXISTS archived_by TEXT,
       ADD COLUMN IF NOT EXISTS archive_reason TEXT;`
);
async function ensureDatabaseSchema(pool) {
  if (schemaInitialized) return;
  if (schemaInitInFlight) return schemaInitInFlight;
  schemaInitInFlight = (async () => {
    try {
      if (typeof pool?.query === "function") {
        const currentVer = await readCurrentSchemaVersion((sql, values) => pool.query(sql, values));
        if (currentVer === CURRENT_SCHEMA_VERSION) {
          schemaInitialized = true;
          return;
        }
      }
      console.log("[DB DEBUG] Ensuring all database tables exist...");
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL statement_timeout = '30s'; SET LOCAL lock_timeout = '10s';");
        await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [SCHEMA_INIT_LOCK_KEY]);
        const lockedVer = await readCurrentSchemaVersion(
          (sql, values) => client.query(sql, values),
          { insideTransaction: true }
        );
        if (lockedVer === CURRENT_SCHEMA_VERSION) {
          await client.query("COMMIT");
          schemaInitialized = true;
          return;
        }
        await initDatabaseSchemaOnClient(client, { includeNormalized: false });
        await runSchemaMigrations(client, { failFast: true });
        await client.query(
          `INSERT INTO schema_meta(key, value, updated_at)
           VALUES('schema_version', $1, NOW())
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();`,
          [CURRENT_SCHEMA_VERSION]
        );
        await client.query("COMMIT");
        console.log("[DB DEBUG] Database schema initialized successfully");
        schemaInitialized = true;
      } catch (innerErr) {
        await client.query("ROLLBACK").catch(() => void 0);
        throw innerErr;
      } finally {
        client.release();
      }
    } catch (err) {
      console.error("[DB DEBUG] ensureDatabaseSchema failed:", {
        message: err?.message,
        code: err?.code,
        detail: err?.detail,
        hint: err?.hint
      });
      throw err;
    } finally {
      schemaInitInFlight = null;
    }
  })();
  return schemaInitInFlight;
}

// src/api/helper.ts
function sendResponse(res, statusCode, data) {
  try {
    if (res.headersSent) return;
    if (typeof res.setHeader === "function") {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "no-store");
    }
    if (typeof res.status === "function" && typeof res.json === "function") {
      return res.status(statusCode).json(data);
    }
    res.statusCode = statusCode;
    if (typeof res.setHeader === "function") {
      res.setHeader("Content-Type", "application/json");
    }
    return res.end(JSON.stringify(data));
  } catch (err) {
    console.error("[sendResponse Error]:", err);
  }
}
async function parseRequestBody(req) {
  const maxBytes = 4 * 1024 * 1024;
  if (req.body !== void 0 && req.body !== null) {
    const body = req.body;
    const byteLength = typeof body === "string" ? Buffer.byteLength(body, "utf8") : Buffer.byteLength(JSON.stringify(body), "utf8");
    if (byteLength > maxBytes) {
      const error = new Error("Request body exceeds the 4 MiB limit.");
      error.statusCode = 413;
      throw error;
    }
    if (typeof body === "string") {
      try {
        return JSON.parse(body);
      } catch {
        return body;
      }
    }
    return body;
  }
  return new Promise((resolve, reject) => {
    let raw = "";
    let size = 0;
    let settled = false;
    req.on("data", (chunk) => {
      if (settled) return;
      const text = Buffer.isBuffer(chunk) ? chunk.toString("utf8") : chunk;
      size += Buffer.byteLength(text, "utf8");
      if (size > maxBytes) {
        settled = true;
        const error = new Error("Request body exceeds the 4 MiB limit.");
        error.statusCode = 413;
        reject(error);
        req.destroy(error);
        return;
      }
      raw += text;
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (error) {
        reject(new Error("Request body contains invalid JSON.", { cause: error }));
      }
    });
    req.on("aborted", () => {
      if (settled) return;
      settled = true;
      reject(new Error("Request body was aborted before it was fully received."));
    });
    req.on("error", (error) => {
      if (settled) return;
      settled = true;
      reject(new Error("Failed to read request body.", { cause: error }));
    });
  });
}

// src/utils/delegation.ts
var DELEGATION_SCOPES = [
  "password_change",
  "record_approval",
  "announcements_activities"
];
function getActiveDelegationScopes(requests, userId, at = /* @__PURE__ */ new Date()) {
  const today = at.toISOString().slice(0, 10);
  const activeScopes = /* @__PURE__ */ new Set();
  for (const request of requests) {
    if (request.requestedBy !== userId || request.status !== "Approved" || request.effectiveStart > today || request.effectiveEnd < today) {
      continue;
    }
    for (const scope of request.scopes || []) {
      if (DELEGATION_SCOPES.includes(scope)) activeScopes.add(scope);
    }
  }
  return activeScopes;
}

// src/utils/passwordPolicy.ts
import bcrypt from "bcryptjs";

// src/utils/audit.ts
function sha256(ascii) {
  function rightRotate(value, amount) {
    return value >>> amount | value << 32 - amount;
  }
  let i, j;
  const bytes = new TextEncoder().encode(ascii);
  const words = [];
  const byteLength = bytes.length;
  const hash = [
    1779033703,
    3144134277,
    1013904242,
    2773480762,
    1359893119,
    2600822924,
    528734635,
    1541459225
  ];
  const k = [
    1116352408,
    1899447441,
    3049323471,
    3921009573,
    961987163,
    1508970993,
    2453635748,
    2870763221,
    3624381080,
    310598401,
    607225278,
    1426881987,
    1925078388,
    2162078206,
    2614888103,
    3248222580,
    3835390401,
    4022224774,
    264347078,
    604807628,
    770255983,
    1249150122,
    1555081692,
    1996064986,
    2554220882,
    2821834349,
    2952996808,
    3210313671,
    3336571891,
    3584528711,
    113926993,
    338241895,
    666307205,
    773529912,
    1294757372,
    1396182291,
    1695183700,
    1986661051,
    2177026350,
    2456956037,
    2730485921,
    2820302411,
    3259730800,
    3345764771,
    3516065817,
    3600352804,
    4094571909,
    275423344,
    430227734,
    506948616,
    659060556,
    883997877,
    958139571,
    1322822218,
    1537002063,
    1747873779,
    1955562222,
    2024104815,
    2227730452,
    2361852424,
    2428436474,
    2756734187,
    3204031479,
    3329325298
  ];
  const wordsLength = (byteLength + 8 >> 6) + 1 << 4;
  for (i = 0; i < wordsLength; i++) {
    words[i] = 0;
  }
  for (i = 0; i < byteLength; i++) {
    words[i >> 2] |= bytes[i] << 24 - i % 4 * 8;
  }
  words[byteLength >> 2] |= 128 << 24 - byteLength % 4 * 8;
  words[wordsLength - 2] = Math.floor(byteLength / 536870912);
  words[wordsLength - 1] = byteLength << 3 >>> 0;
  for (j = 0; j < wordsLength; j += 16) {
    const w = [];
    for (i = 0; i < 16; i++) {
      w[i] = words[j + i];
    }
    for (i = 16; i < 64; i++) {
      const s0 = rightRotate(w[i - 15], 7) ^ rightRotate(w[i - 15], 18) ^ w[i - 15] >>> 3;
      const s1 = rightRotate(w[i - 2], 17) ^ rightRotate(w[i - 2], 19) ^ w[i - 2] >>> 10;
      w[i] = w[i - 16] + s0 + w[i - 7] + s1 | 0;
    }
    let [a, b, c, d, e, f, g, h] = hash;
    for (i = 0; i < 64; i++) {
      const S1 = rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25);
      const ch = e & f ^ ~e & g;
      const temp1 = h + S1 + ch + k[i] + w[i] | 0;
      const S0 = rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22);
      const maj = a & b ^ a & c ^ b & c;
      const temp2 = S0 + maj | 0;
      h = g;
      g = f;
      f = e;
      e = d + temp1 | 0;
      d = c;
      c = b;
      b = a;
      a = temp1 + temp2 | 0;
    }
    hash[0] = hash[0] + a | 0;
    hash[1] = hash[1] + b | 0;
    hash[2] = hash[2] + c | 0;
    hash[3] = hash[3] + d | 0;
    hash[4] = hash[4] + e | 0;
    hash[5] = hash[5] + f | 0;
    hash[6] = hash[6] + g | 0;
    hash[7] = hash[7] + h | 0;
  }
  let hex = "";
  for (i = 0; i < 8; i++) {
    const word = hash[i];
    for (j = 0; j < 4; j++) {
      const byte = word >>> 24 - j * 8 & 255;
      hex += (byte < 16 ? "0" : "") + byte.toString(16);
    }
  }
  return hex;
}

// src/utils/passwordPolicy.ts
function constantTimeEquals(a, b) {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}
var BCRYPT_COST = 12;
var PASSWORD_MIN_LENGTH = 12;
var PASSWORD_HISTORY_LIMIT = 5;
function validatePasswordPolicy(password, username, role, history = []) {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return "Password must be at least 12 characters long.";
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return "Use uppercase and lowercase letters, a number, and a special character.";
  }
  const lowered = password.toLowerCase();
  const prohibited = [username, role, "password", "farmers", "association", "alegria", "bafa"].filter(
    (part) => part.trim().length > 0
  );
  if (prohibited.some((part) => lowered.includes(part.toLowerCase()))) {
    return 'Password cannot contain your username, role, association name, or the word "password".';
  }
  if (/(?:january|february|march|april|may|june|july|august|september|october|november|december|christmas|welcome|admin|letmein|iloveyou|fams)/i.test(password)) {
    return "Password cannot contain a common word, season, or month name.";
  }
  if (/(.)\1{5,}/.test(password) || /^(.{1,6})\1+$/.test(password)) {
    return "Password cannot be a repeated or padded pattern.";
  }
  if (/(?:01234|12345|23456|34567|45678|56789|67890|09876|98765|87654|76543|65432|54321|43210|qwerty|asdfgh|zxcvbn)/i.test(
    password
  )) {
    return "Password cannot contain common sequential or keyboard patterns.";
  }
  const recent = (Array.isArray(history) ? history : []).slice(-PASSWORD_HISTORY_LIMIT);
  if (recent.some(
    (entry) => entry.hash?.startsWith("$2") ? bcrypt.compareSync(password, entry.hash) : entry.hash?.startsWith("sha256$") ? constantTimeEquals(createLegacySha256(password), entry.hash) : entry.hash === password
  )) {
    return "You cannot reuse any of your last 5 passwords.";
  }
  return null;
}
var LOCKOUT_DURATION_MS = 15 * 60 * 1e3;
function createLegacySha256(password) {
  return `sha256$${sha256(`bafa_secure_salt_v1:${password.trim()}`)}`;
}

// src/api/auth.ts
var SESSION_COOKIE = "fams_session";
var SESSION_SECONDS = 8 * 60 * 60;
var MAX_SESSION_LIFETIME_SECONDS = 24 * 60 * 60;
var CHALLENGE_SECONDS = 15 * 60;
var TOTP_STEP_SECONDS = 30;
var ephemeralFallbackSecret = null;
var TOKEN_AUDIENCE = "fams-auth-v2";
function signingSecret() {
  const value = process.env.SESSION_SECRET || "";
  if (value.length < 32 || new Set(value).size < 16 || /^(change.?me|secret|password)/i.test(value)) {
    const deploymentSeed = process.env.FAMS_SESSION_SEED;
    if (deploymentSeed && deploymentSeed.length >= 32) {
      return createHash("sha256").update(deploymentSeed).digest();
    }
    if (!ephemeralFallbackSecret) {
      console.warn("[Auth] SESSION_SECRET is missing or weak; using a per-process key. Sessions end on redeploy.");
      ephemeralFallbackSecret = createHash("sha256").update(randomBytes(32)).digest();
    }
    return ephemeralFallbackSecret;
  }
  return Buffer.from(value, "utf8");
}
function signToken(claims) {
  const payload = Buffer.from(JSON.stringify({ ...claims, aud: TOKEN_AUDIENCE })).toString("base64url");
  const signature = createHmac("sha256", signingSecret()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}
function verifyToken(token) {
  try {
    const [payload, signature, extra] = token.split(".");
    if (!payload || !signature || extra) return null;
    const expected = createHmac("sha256", signingSecret()).update(payload).digest();
    const actual = Buffer.from(signature, "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!claims.sub || !Number.isFinite(claims.exp) || claims.exp <= Math.floor(Date.now() / 1e3)) return null;
    if (claims.aud !== TOKEN_AUDIENCE) return null;
    return claims;
  } catch {
    return null;
  }
}
function getCookie(req, name) {
  const header = String(req.headers?.cookie || "");
  for (const entry of header.split(";")) {
    const separator = entry.indexOf("=");
    if (separator < 0) continue;
    if (entry.slice(0, separator).trim() === name) {
      try {
        return decodeURIComponent(entry.slice(separator + 1).trim());
      } catch {
        return void 0;
      }
    }
  }
  return void 0;
}
function setSessionCookie(req, res, token) {
  const forwardedProto = String(req.headers?.["x-forwarded-proto"] || "").split(",")[0].trim();
  const secure = process.env.NODE_ENV === "production" || forwardedProto === "https";
  const value = token ? `${SESSION_COOKIE}=${encodeURIComponent(token)}; Max-Age=${SESSION_SECONDS}; Path=/; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}` : `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`;
  res.setHeader("Set-Cookie", value);
}
function rejectCrossOriginMutation(req) {
  const fetchSite = String(req.headers?.["sec-fetch-site"] || "").toLowerCase();
  if (fetchSite === "cross-site") return true;
  const origin = req.headers?.origin;
  if (!origin) {
    if (process.env.NODE_ENV === "production" && !process.env.VITEST && fetchSite !== "same-origin") {
      return true;
    }
    return false;
  }
  try {
    const originUrl = new URL(String(origin));
    const configured = process.env.APP_ORIGIN;
    if (configured) return originUrl.origin !== new URL(configured).origin;
    const host = String(req.headers?.["x-forwarded-host"] || req.headers?.host || req.get?.("host") || "").split(",")[0].trim();
    const proto = String(req.headers?.["x-forwarded-proto"] || (req.secure ? "https" : "http")).split(",")[0].trim();
    return originUrl.origin !== `${proto}://${host}`;
  } catch {
    return true;
  }
}
async function getAuthenticatedUser(req) {
  const user = await readAuthenticatedUser(req);
  return user && user.isApproved && !user.isArchived ? user : null;
}
async function hasPresidentAccount() {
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
var USER_PROFILE_SELECT = `SELECT u.*,
  COALESCE(m.name, u.username) AS name,
  m.joined_date, m.farm_location, m.primary_crops, m.contact_number,
  m.status, m.avatar_url, m.member_id_number, m.rsbsa_number, m.is_rsbsa_registered
FROM users u
LEFT JOIN members m ON m.id = u.member_id`;
function issueSessionToken(user, existingIat) {
  const nowSec = Math.floor(Date.now() / 1e3);
  const iat = typeof existingIat === "number" && Number.isFinite(existingIat) ? existingIat : nowSec;
  const maxExp = iat + MAX_SESSION_LIFETIME_SECONDS;
  const exp = Math.min(nowSec + SESSION_SECONDS, maxExp);
  const sv = Number(user.session_version || 0);
  return signToken({ kind: "session", sub: user.id, exp, iat, sv });
}
async function readAuthenticatedSession(req) {
  const token = getCookie(req, SESSION_COOKIE);
  if (!token) return null;
  const claims = verifyToken(token);
  if (!claims || claims.kind !== "session") return null;
  const nowSec = Math.floor(Date.now() / 1e3);
  if (typeof claims.iat === "number" && nowSec - claims.iat > MAX_SESSION_LIFETIME_SECONDS) return null;
  if (!isDatabaseConfigured()) return null;
  const pool = getPool();
  await ensureDatabaseSchema(pool);
  const result = await pool.query(`${USER_PROFILE_SELECT} WHERE u.id = $1`, [claims.sub]);
  const row = result.rows[0];
  if (!row) return null;
  const dbVersion = Number(row.session_version || 0);
  if (typeof claims.sv === "number" && claims.sv !== dbVersion) return null;
  return { user: safeUser(row), claims, sessionVersion: dbVersion };
}
async function readAuthenticatedUser(req) {
  const session = await readAuthenticatedSession(req);
  return session ? session.user : null;
}
function safeUser(row) {
  return {
    id: row.id,
    username: row.username,
    name: row.name || row.username,
    role: row.role,
    isApproved: Boolean(row.is_approved),
    joinedDate: row.joined_date || void 0,
    farmLocation: row.farm_location || void 0,
    primaryCrops: Array.isArray(row.primary_crops) ? row.primary_crops : [],
    contactNumber: row.contact_number || void 0,
    status: row.status || void 0,
    avatarUrl: row.avatar_url || void 0,
    memberIdNumber: row.member_id_number || void 0,
    rsbsaNumber: row.rsbsa_number || void 0,
    isRsbsaRegistered: Boolean(row.is_rsbsa_registered),
    mustChangePassword: Boolean(row.must_change_password),
    mfaEnabled: Boolean(row.mfa_enabled),
    isArchived: Boolean(row.is_archived)
  };
}
var MFA_ENFORCED_ROLES = [
  "president",
  "vice_president",
  "treasurer",
  "assistant_treasurer",
  "secretary",
  "auditor"
];
function isPresidentRole(role) {
  return role.trim().toLowerCase().replace(/\s+/g, "_") === "president";
}
function isVicePresidentRole(role) {
  return role.trim().toLowerCase().replace(/\s+/g, "_") === "vice_president";
}
async function getUserDelegationScopes(pool, userId) {
  const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const result = await pool.query(
    `SELECT id, requested_by, reason, scopes, requested_date, effective_start, effective_end,
            status, reviewed_by, reviewed_date, remarks
     FROM delegation_requests
     WHERE requested_by = $1 AND status = 'Approved'
       AND effective_start <= $2 AND effective_end >= $2`,
    [userId, today]
  );
  const requests = result.rows.map((row) => ({
    id: String(row.id),
    requestedBy: String(row.requested_by),
    reason: String(row.reason || ""),
    scopes: Array.isArray(row.scopes) ? row.scopes : [],
    requestedDate: String(row.requested_date || ""),
    effectiveStart: String(row.effective_start || ""),
    effectiveEnd: String(row.effective_end || ""),
    status: row.status,
    reviewedBy: row.reviewed_by || void 0,
    reviewedDate: row.reviewed_date || void 0,
    remarks: row.remarks || void 0
  }));
  return getActiveDelegationScopes(requests, userId);
}
function isSecretaryRole(role) {
  const normalized = role.trim().toLowerCase().replace(/\s+/g, "_");
  return normalized === "secretary" || normalized === "assistant_secretary";
}
function isMemberRole(role) {
  return String(role ?? "").trim().toLowerCase().replace(/\s+/g, "_") === "member";
}
var PROVISIONABLE_OFFICER_ROLES = [
  "Vice_President",
  "Secretary",
  "Assistant_Secretary",
  "Board_Member",
  "Treasurer",
  "Assistant_Treasurer",
  "Auditor",
  "PIO"
];
function canProvisionAccountRole(actorRole, targetRole) {
  if (isPresidentRole(actorRole)) {
    return isMemberRole(targetRole) || PROVISIONABLE_OFFICER_ROLES.some(
      (role) => role.toLowerCase() === targetRole.trim().toLowerCase().replace(/\s+/g, "_")
    );
  }
  return isSecretaryRole(actorRole) && isMemberRole(targetRole);
}
function newChallenge(kind, userId, options = {}) {
  return signToken({
    kind,
    sub: userId,
    exp: Math.floor(Date.now() / 1e3) + CHALLENGE_SECONDS,
    nonce: randomBytes(12).toString("base64url"),
    ...options.passwordVerified ? { passwordVerified: true } : {},
    ...options.bootstrap ? { bootstrap: true } : {}
  });
}
function encodeBase32(bytes) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of bytes) {
    value = value << 8 | byte;
    bits += 8;
    while (bits >= 5) {
      output += alphabet[value >>> bits - 5 & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += alphabet[value << 5 - bits & 31];
  return output;
}
function decodeBase322(value) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let accumulator = 0;
  const output = [];
  for (const char of value.toUpperCase().replace(/=+$/g, "")) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error("Invalid TOTP secret.");
    accumulator = accumulator << 5 | index;
    bits += 5;
    if (bits >= 8) {
      output.push(accumulator >>> bits - 8 & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}
function totpForStep(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", decodeBase322(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  const binary = (digest[offset] & 127) << 24 | (digest[offset + 1] & 255) << 16 | (digest[offset + 2] & 255) << 8 | digest[offset + 3] & 255;
  return String(binary % 1e6).padStart(6, "0");
}
function verifyTotp(secret, supplied, nowMs = Date.now(), lastStep) {
  if (!/^\d{6}$/.test(supplied)) return null;
  const currentStep = Math.floor(nowMs / 1e3 / TOTP_STEP_SECONDS);
  for (let step = currentStep - 2; step <= currentStep + 2; step++) {
    if (step < 0) continue;
    const expected = totpForStep(secret, step);
    const a = Buffer.from(expected);
    const b = Buffer.from(supplied);
    if (a.length === b.length && timingSafeEqual(a, b) && (lastStep === null || lastStep === void 0 || step > Number(lastStep))) {
      return step;
    }
  }
  return null;
}
function enrollmentPayload(user, secret, challengeToken) {
  const issuer = "FAMS";
  const label = encodeURIComponent(`${issuer}:${user.username}`);
  const otpauthUrl = `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
  return { success: true, mfaSetupRequired: true, challengeToken, secret, otpauthUrl };
}
async function clearEnrollment(pool, userId) {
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
function passwordPolicyError(password, username, role, oldHash, history) {
  const error = validatePasswordPolicy(password, username, role, Array.isArray(history) ? history : []);
  if (error) return error;
  if (oldHash && bcrypt2.compareSync(password, oldHash)) return "New password must differ from the current password.";
  return null;
}
async function recordMfaFailure(pool, userId) {
  await pool.query(`UPDATE users SET failed_login_attempts = COALESCE(failed_login_attempts, 0) + 1,
    total_failed_logins = COALESCE(total_failed_logins, 0) + 1,
    locked_until = CASE WHEN COALESCE(failed_login_attempts, 0) + 1 >= 5 THEN NOW() + INTERVAL '15 minutes' ELSE locked_until END
    WHERE id = $1`, [userId]);
}
async function initialize(pool) {
  await ensureDatabaseSchema(pool);
}
async function readBody(req) {
  try {
    return await parseRequestBody(req);
  } catch {
    return null;
  }
}
function errorResponse(res, status, message) {
  return sendResponse(res, status, { success: false, message });
}
var AUTH_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1e3;
var AUTH_RATE_LIMIT_MAX = 25;
var authRateBuckets = /* @__PURE__ */ new Map();
function isAuthRateLimited(req, bucket) {
  if (process.env.VITEST || process.env.NODE_ENV === "test") return false;
  const vercelIp = String(req?.headers?.["x-vercel-forwarded-for"] || "").split(",")[0].trim();
  const realIp = String(req?.headers?.["x-real-ip"] || "").trim();
  const forwarded = String(req?.headers?.["x-forwarded-for"] || "").split(",")[0].trim();
  const ip = vercelIp || realIp || forwarded || String(req?.socket?.remoteAddress || req?.ip || "unknown");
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
  if (authRateBuckets.size > 2e3) {
    for (const [k, stamps] of authRateBuckets) {
      if (stamps.every((ts) => ts <= cutoff)) authRateBuckets.delete(k);
    }
  }
  return false;
}
async function loginHandler(req, res) {
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, "Cross-origin requests are not allowed.");
  if (isAuthRateLimited(req, "login")) return errorResponse(res, 429, "Too many authentication attempts. Please try again shortly.");
  let pool;
  try {
    signingSecret();
    pool = getPool();
    await initialize(pool);
  } catch (error) {
    console.error("[Auth login setup failure]", error?.message || error);
    return errorResponse(res, 503, "Authentication service is unavailable.");
  }
  const body = await readBody(req);
  if (!body || typeof body.username !== "string" || typeof body.password !== "string") {
    return errorResponse(res, 400, "Username and password are required.");
  }
  if (body.username.length > 100 || body.password.length > 200) {
    return errorResponse(res, 401, "Invalid username or password.");
  }
  try {
    const result = await pool.query(`${USER_PROFILE_SELECT} WHERE lower(u.username) = lower($1) LIMIT 1`, [body.username.trim()]);
    const user = result.rows[0];
    if (!user) return errorResponse(res, 401, "Invalid username or password.");
    if (user.is_archived) {
      return errorResponse(res, 403, "This account has been archived. Contact an officer to restore access.");
    }
    if (!user.is_approved) return errorResponse(res, 401, "Invalid username or password.");
    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      return errorResponse(res, 423, "Account temporarily locked. Try again later.");
    }
    const lockExpired = Boolean(user.locked_until);
    if (lockExpired) {
      await pool.query(`UPDATE users SET failed_login_attempts = 0 WHERE id = $1 AND locked_until IS NOT NULL`, [user.id]);
    }
    const valid = typeof user.password === "string" && user.password.startsWith("$2") ? await bcrypt2.compare(body.password, user.password).catch(() => false) : false;
    if (!valid) {
      await pool.query(`UPDATE users SET failed_login_attempts = COALESCE(failed_login_attempts, 0) + 1,
        total_failed_logins = COALESCE(total_failed_logins, 0) + 1,
        locked_until = CASE WHEN COALESCE(failed_login_attempts, 0) + 1 >= 5 THEN NOW() + INTERVAL '15 minutes' ELSE locked_until END
        WHERE id = $1`, [user.id]);
      return errorResponse(res, 401, "Invalid username or password.");
    }
    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      return errorResponse(res, 423, "Account temporarily locked. Try again later.");
    }
    await pool.query("UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = $1", [user.id]);
    const isMfaEnforced = MFA_ENFORCED_ROLES.includes(user.role.trim().toLowerCase().replace(/\s+/g, "_")) || Boolean(user.mfa_enabled);
    if (isMfaEnforced) {
      const activeSecret = user.totp_secret || user.pending_totp_secret || encodeBase32(randomBytes(20));
      if (!user.totp_secret) {
        if (user.pending_totp_secret !== activeSecret) {
          await pool.query("UPDATE users SET pending_totp_secret = $1 WHERE id = $2", [activeSecret, user.id]);
          user.pending_totp_secret = activeSecret;
        }
        return sendResponse(res, 200, {
          success: true,
          mfaSetupRequired: true,
          challengeToken: newChallenge("mfa-setup", user.id, { passwordVerified: true })
        });
      }
      if (typeof body.totpCode !== "string") {
        return sendResponse(res, 200, {
          success: true,
          mfaRequired: true,
          challengeToken: newChallenge("mfa-login", user.id, { passwordVerified: true })
        });
      }
      const step = verifyTotp(activeSecret, body.totpCode, Date.now(), user.totp_last_used_step);
      if (step === null) {
        await recordMfaFailure(pool, user.id);
        return errorResponse(res, 401, "Invalid authentication code.");
      }
      const consumed = await pool.query(`UPDATE users SET totp_last_used_step = $1, mfa_enabled = TRUE
        WHERE id = $2 AND (totp_last_used_step IS NULL OR totp_last_used_step < $1) RETURNING id`, [step, user.id]);
      if (!consumed.rowCount) return errorResponse(res, 401, "Authentication code already used.");
    }
    const token = issueSessionToken(user);
    setSessionCookie(req, res, token);
    return sendResponse(res, 200, { success: true, user: safeUser(user) });
  } catch (error) {
    console.error("[Auth login failure]", error);
    return errorResponse(res, 500, "Unable to complete login.");
  }
}
async function mfaEnrollHandler(req, res) {
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, "Cross-origin requests are not allowed.");
  if (isAuthRateLimited(req, "mfa-enroll")) return errorResponse(res, 429, "Too many authentication attempts. Please try again shortly.");
  try {
    signingSecret();
    const body = await readBody(req);
    const claims = body?.challengeToken ? verifyToken(String(body.challengeToken)) : null;
    if (!claims || claims.kind !== "mfa-setup") {
      return errorResponse(res, 401, "Invalid or expired MFA challenge.");
    }
    if (!claims.bootstrap && !claims.passwordVerified) {
      return errorResponse(res, 401, "Invalid or expired MFA challenge.");
    }
    const pool = getPool();
    await initialize(pool);
    const result = await pool.query(`${USER_PROFILE_SELECT} WHERE u.id = $1`, [claims.sub]);
    const user = result.rows[0];
    if (!user || !user.is_approved) {
      return errorResponse(res, 401, "Invalid or expired MFA challenge.");
    }
    if (user.totp_secret) {
      return errorResponse(res, 409, "An authenticator is already enrolled for this account.");
    }
    const secret = user.pending_totp_secret || encodeBase32(randomBytes(20));
    if (!user.pending_totp_secret) {
      await pool.query("UPDATE users SET pending_totp_secret = $1 WHERE id = $2", [secret, user.id]);
    }
    return sendResponse(res, 200, {
      success: true,
      mfaSetupRequired: true,
      secret,
      otpauthUrl: `otpauth://totp/${encodeURIComponent(`FAMS:${user.username}`)}?secret=${secret}&issuer=FAMS&algorithm=SHA1&digits=6&period=30`
    });
  } catch (error) {
    console.error("[Auth MFA enroll failure]", error);
    return errorResponse(res, 500, "Unable to start authenticator setup.");
  }
}
async function mfaResetHandler(req, res) {
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, "Cross-origin requests are not allowed.");
  if (isAuthRateLimited(req, "mfa-reset")) return errorResponse(res, 429, "Too many attempts. Please try again shortly.");
  let actor;
  let pool;
  try {
    actor = await getAuthenticatedUser(req);
    pool = getPool();
    await initialize(pool);
  } catch (error) {
    console.error("[Auth MFA reset setup failure]", error?.message || error);
    return errorResponse(res, 503, "Authentication is not configured or unavailable.");
  }
  if (!actor) return errorResponse(res, 401, "Authentication required.");
  const body = await readBody(req);
  if (!body || typeof body.targetUserId !== "string" || typeof body.currentPassword !== "string") {
    return errorResponse(res, 400, "Target account and your current password are required.");
  }
  const delegationScopes = isVicePresidentRole(actor.role) ? await getUserDelegationScopes(pool, actor.id).catch(() => /* @__PURE__ */ new Set()) : /* @__PURE__ */ new Set();
  const hasDelegatedPasswordChange = isVicePresidentRole(actor.role) && delegationScopes.has("password_change");
  const managesOfficers = isPresidentRole(actor.role) || hasDelegatedPasswordChange;
  const managesMembers = isSecretaryRole(actor.role) || hasDelegatedPasswordChange;
  const canEnrolSelf = MFA_ENFORCED_ROLES.includes(
    actor.role.trim().toLowerCase().replace(/\s+/g, "_")
  );
  const isSelf = body.targetUserId === actor.id && canEnrolSelf;
  if (!managesOfficers && !managesMembers && !isSelf) {
    return errorResponse(
      res,
      403,
      isVicePresidentRole(actor.role) ? "An active password-change delegation from the President is required." : "President or Secretary access is required."
    );
  }
  try {
    const actorRow = (await pool.query("SELECT * FROM users WHERE id = $1", [actor.id])).rows[0];
    if (!actorRow || !await bcrypt2.compare(body.currentPassword, actorRow.password)) {
      return errorResponse(res, 401, "Current password is incorrect.");
    }
    const target = (await pool.query("SELECT * FROM users WHERE id = $1", [body.targetUserId])).rows[0];
    if (!target) return errorResponse(res, 404, "Target account was not found.");
    if (isPresidentRole(target.role) && !isSelf) {
      return errorResponse(res, 403, "The President resets their own two-factor authentication.");
    }
    if (!isSelf && managesMembers) {
      if (!managesOfficers && !isMemberRole(target.role)) {
        return errorResponse(res, 403, "Secretary access can reset Member accounts only.");
      }
    }
    const secret = await clearEnrollment(pool, target.id);
    return sendResponse(res, 200, {
      success: true,
      message: "Two-factor authentication was reset. The account must enrol an authenticator at its next sign-in.",
      // Only the account's own console sees the fresh key; an officer resetting a
      // colleague never learns their secret.
      ...isSelf ? { secret } : {}
    });
  } catch (error) {
    console.error("[Auth MFA reset failure]", error);
    return errorResponse(res, 500, "Unable to reset two-factor authentication.");
  }
}
async function mfaConfirmHandler(req, res) {
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, "Cross-origin requests are not allowed.");
  if (isAuthRateLimited(req, "mfa-confirm")) return errorResponse(res, 429, "Too many verification attempts. Please try again shortly.");
  try {
    signingSecret();
    const body = await readBody(req);
    const claims = body?.challengeToken ? verifyToken(String(body.challengeToken)) : null;
    if (!claims || !["mfa-login", "mfa-setup"].includes(claims.kind) || typeof body.totpCode !== "string") {
      return errorResponse(res, 401, "Invalid or expired MFA challenge.");
    }
    const pool = getPool();
    await initialize(pool);
    const client = await pool.connect();
    let user;
    try {
      await client.query("BEGIN");
      const result = await client.query(`${USER_PROFILE_SELECT} WHERE u.id = $1 FOR UPDATE OF u`, [claims.sub]);
      user = result.rows[0];
      if (!user) {
        await client.query("ROLLBACK");
        return errorResponse(res, 401, "Invalid or expired MFA challenge.");
      }
      if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
        await client.query("ROLLBACK");
        return errorResponse(res, 423, "Account temporarily locked. Try again later.");
      }
      if (claims.kind === "mfa-setup") {
        if (!claims.bootstrap && !claims.passwordVerified) {
          await client.query("ROLLBACK");
          return errorResponse(res, 401, "Invalid or expired MFA challenge.");
        }
        const secret = user.pending_totp_secret || user.totp_secret;
        const step = secret ? verifyTotp(secret, body.totpCode) : null;
        if (step === null) {
          await recordMfaFailure(client, user.id);
          await client.query("COMMIT");
          return errorResponse(res, 401, "Invalid authentication code.");
        }
        if (secret && !await verifyTotpCode(secret, body.totpCode)) {
          await recordMfaFailure(client, user.id);
          await client.query("COMMIT");
          return errorResponse(res, 401, "Invalid authentication code.");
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
          await client.query("ROLLBACK");
          return errorResponse(res, 401, "Invalid or expired MFA challenge.");
        }
        const step = verifyTotp(secret, body.totpCode, Date.now(), user.totp_last_used_step);
        if (step === null) {
          await recordMfaFailure(client, user.id);
          await client.query("COMMIT");
          return errorResponse(res, 401, "Invalid authentication code.");
        }
        await client.query(`UPDATE users SET totp_last_used_step = $1, totp_secret = COALESCE(totp_secret, $2), mfa_enabled = TRUE
          WHERE id = $3 AND (totp_last_used_step IS NULL OR totp_last_used_step < $1)`, [step, secret, user.id]);
        user.mfa_enabled = true;
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {
      });
      throw error;
    } finally {
      client.release();
    }
    const token = issueSessionToken(user);
    setSessionCookie(req, res, token);
    return sendResponse(res, 200, { success: true, user: safeUser(user) });
  } catch (error) {
    console.error("[Auth MFA confirm failure]", error);
    return errorResponse(res, 500, "Unable to complete MFA verification.");
  }
}
async function bootstrapHandler(req, res) {
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, "Cross-origin requests are not allowed.");
  if (isAuthRateLimited(req, "bootstrap")) return errorResponse(res, 429, "Too many bootstrap attempts. Please try again shortly.");
  const bootstrapSecret = process.env.FAMS_BOOTSTRAP_SECRET || process.env.BOOTSTRAP_SECRET || "";
  if (!bootstrapSecret || bootstrapSecret.length < 32) return errorResponse(res, 503, "Bootstrap is not configured.");
  let pool;
  try {
    signingSecret();
    pool = getPool();
    await initialize(pool);
  } catch (error) {
    console.error("[Auth bootstrap setup failure]", error?.message || error);
    return errorResponse(res, 503, "Authentication service is unavailable.");
  }
  const body = await readBody(req);
  if (!body || typeof body.bootstrapSecret !== "string" || typeof body.name !== "string" || typeof body.username !== "string" || typeof body.password !== "string") {
    return errorResponse(res, 400, "Bootstrap details are required.");
  }
  const supplied = Buffer.from(body.bootstrapSecret);
  const expected = Buffer.from(bootstrapSecret);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return errorResponse(res, 401, "Invalid bootstrap credentials.");
  }
  const username = body.username.trim().toLowerCase();
  const policyError = validatePasswordPolicy(body.password, username, "President", []);
  if (!body.name.trim() || !/^[a-z0-9._-]{3,100}$/.test(username) || policyError) {
    return errorResponse(res, 400, policyError || "Name or username is invalid.");
  }
  const hash = await bcrypt2.hash(body.password, BCRYPT_COST);
  const secret = encodeBase32(randomBytes(20));
  const client = await pool.connect();
  let row;
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('fams:first-president-bootstrap'))");
    const existing = await client.query(`SELECT id FROM users
      WHERE lower(replace(role, ' ', '_')) = 'president' OR lower(username) = lower($1) LIMIT 1 FOR UPDATE`, [username]);
    if (existing.rows.length) {
      await client.query("ROLLBACK");
      return errorResponse(res, 409, "The first President account has already been initialized.");
    }
    const presidentId = randomBytes(16).toString("hex");
    const presidentName = cleanText(body.name.trim(), 200) || username;
    const joinedDate = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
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
    row = { ...inserted.rows[0], name: presidentName, joined_date: joinedDate, status: "Active" };
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {
    });
    if (error?.code === "23505") return errorResponse(res, 409, "A unique President seat or username is already present.");
    console.error("[Auth bootstrap failure]", error);
    return errorResponse(res, 500, "Unable to initialize the first President account.");
  } finally {
    client.release();
  }
  const challengeToken = newChallenge("mfa-setup", row.id, { bootstrap: true });
  return sendResponse(res, 200, enrollmentPayload(row, secret, challengeToken));
}
async function sessionHandler(req, res) {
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
  } catch (error) {
    console.error("[Auth session check failure]", error?.message || error);
    return errorResponse(res, 503, "Authentication is not configured or unavailable.");
  }
}
async function logoutHandler(req, res) {
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, "Cross-origin requests are not allowed.");
  try {
    signingSecret();
  } catch (error) {
    console.error("[Auth logout config failure]", error?.message || error);
    return errorResponse(res, 503, "Authentication is not configured.");
  }
  try {
    const token = getCookie(req, SESSION_COOKIE);
    const claims = token ? verifyToken(token) : null;
    if (claims && claims.kind === "session" && isDatabaseConfigured()) {
      const pool = getPool();
      await pool.query(
        "UPDATE users SET session_version = COALESCE(session_version, 0) + 1 WHERE id = $1",
        [claims.sub]
      ).catch(() => void 0);
    }
  } catch {
  }
  setSessionCookie(req, res);
  return sendResponse(res, 200, { success: true });
}
async function passwordChangeHandler(req, res) {
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, "Cross-origin requests are not allowed.");
  if (isAuthRateLimited(req, "password-change")) return errorResponse(res, 429, "Too many attempts. Please try again shortly.");
  let user;
  let pool;
  try {
    user = await getAuthenticatedUser(req);
    pool = getPool();
    await initialize(pool);
  } catch (error) {
    console.error("[Auth password change setup failure]", error?.message || error);
    return errorResponse(res, 503, "Authentication is not configured or unavailable.");
  }
  if (!user) return errorResponse(res, 401, "Authentication required.");
  const body = await readBody(req);
  if (!body || typeof body.newPassword !== "string") return errorResponse(res, 400, "New password is required.");
  try {
    const result = await pool.query(`${USER_PROFILE_SELECT} WHERE u.id = $1`, [user.id]);
    const row = result.rows[0];
    if (!row) return errorResponse(res, 401, "Authentication required.");
    if (!(row.must_change_password && body.currentPassword === void 0)) {
      if (typeof body.currentPassword !== "string" || !await bcrypt2.compare(body.currentPassword, row.password)) {
        return errorResponse(res, 401, "Current password is incorrect.");
      }
    }
    const history = Array.isArray(row.password_history) ? row.password_history : [];
    const policyError = passwordPolicyError(body.newPassword, row.username, row.role, row.password, history);
    if (policyError) return errorResponse(res, 400, policyError);
    const newHash = await bcrypt2.hash(body.newPassword, BCRYPT_COST);
    const nextHistory = [...history, { hash: row.password, changedAt: (/* @__PURE__ */ new Date()).toISOString() }].slice(-PASSWORD_HISTORY_LIMIT);
    const updated = await pool.query(`UPDATE users SET password = $1, password_history = $2::jsonb,
      password_changed_at = NOW(), must_change_password = FALSE, failed_login_attempts = 0, locked_until = NULL,
      session_version = COALESCE(session_version, 0) + 1
      WHERE id = $3 RETURNING *`, [newHash, JSON.stringify(nextHistory), row.id]);
    if (typeof row.password === "string" && row.password) {
      await pool.query(
        "INSERT INTO user_password_history(id, user_id, password_hash, changed_at) VALUES ($1, $2, $3, NOW()) ON CONFLICT DO NOTHING",
        [randomBytes(12).toString("hex"), row.id, row.password]
      ).catch(() => void 0);
    }
    const mergedRow = { ...row, ...updated.rows[0] };
    setSessionCookie(req, res, issueSessionToken(mergedRow));
    return sendResponse(res, 200, { success: true, user: safeUser(mergedRow) });
  } catch (error) {
    console.error("[Auth password change failure]", error);
    return errorResponse(res, 500, "Unable to change password.");
  }
}
async function passwordResetHandler(req, res) {
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, "Cross-origin requests are not allowed.");
  if (isAuthRateLimited(req, "password-reset")) return errorResponse(res, 429, "Too many attempts. Please try again shortly.");
  let actor;
  let pool;
  try {
    actor = await getAuthenticatedUser(req);
    pool = getPool();
    await initialize(pool);
  } catch (error) {
    console.error("[Auth password reset setup failure]", error?.message || error);
    return errorResponse(res, 503, "Authentication is not configured or unavailable.");
  }
  if (!actor) return errorResponse(res, 401, "Authentication required.");
  const delegationScopes = isVicePresidentRole(actor.role) ? await getUserDelegationScopes(pool, actor.id).catch(() => /* @__PURE__ */ new Set()) : /* @__PURE__ */ new Set();
  const hasDelegatedPasswordChange = isVicePresidentRole(actor.role) && delegationScopes.has("password_change");
  if (!isPresidentRole(actor.role) && !isSecretaryRole(actor.role) && !hasDelegatedPasswordChange) {
    return errorResponse(
      res,
      403,
      isVicePresidentRole(actor.role) ? "An active password-change delegation from the President is required to reset passwords." : "President or Secretary access is required."
    );
  }
  const body = await readBody(req);
  if (!body || typeof body.targetUserId !== "string" || typeof body.currentPassword !== "string" || typeof body.newPassword !== "string") {
    return errorResponse(res, 400, "Current password, target user, and new password are required.");
  }
  try {
    const client = await pool.connect();
    let target;
    try {
      await client.query("BEGIN");
      const actorResult = await client.query("SELECT * FROM users WHERE id = $1 FOR UPDATE", [actor.id]);
      const actorRow = actorResult.rows[0];
      if (!actorRow || !await bcrypt2.compare(body.currentPassword, actorRow.password)) {
        await client.query("ROLLBACK");
        return errorResponse(res, 401, "Current password is incorrect.");
      }
      const targetResult = await client.query(`${USER_PROFILE_SELECT} WHERE u.id = $1 FOR UPDATE OF u`, [body.targetUserId]);
      target = targetResult.rows[0];
      if (!target) {
        await client.query("ROLLBACK");
        return errorResponse(res, 404, "Target account was not found.");
      }
      if (isPresidentRole(target.role)) {
        await client.query("ROLLBACK");
        return errorResponse(res, 403, "President accounts cannot be reset through this endpoint.");
      }
      if (isSecretaryRole(actorRow.role) && !isMemberRole(target.role)) {
        await client.query("ROLLBACK");
        return errorResponse(res, 403, "Secretary access can reset Member accounts only.");
      }
      const history = Array.isArray(target.password_history) ? target.password_history : [];
      const policyError = passwordPolicyError(body.newPassword, target.username, target.role, target.password, history);
      if (policyError) {
        await client.query("ROLLBACK");
        return errorResponse(res, 400, policyError);
      }
      const newHash = await bcrypt2.hash(body.newPassword, BCRYPT_COST);
      const nextHistory = typeof target.password === "string" && target.password.startsWith("$2") ? [...history, { hash: target.password, changedAt: (/* @__PURE__ */ new Date()).toISOString() }].slice(-PASSWORD_HISTORY_LIMIT) : history.slice(-PASSWORD_HISTORY_LIMIT);
      const updated = await client.query(
        `UPDATE users SET password = $1, password_history = $2::jsonb,
        password_changed_at = NOW(), must_change_password = TRUE, failed_login_attempts = 0,
        locked_until = NULL, reset_requested = FALSE,
        session_version = COALESCE(session_version, 0) + 1,
        is_approved = CASE WHEN password IS NULL OR password = '' OR password NOT LIKE '$2%' THEN TRUE ELSE is_approved END
        WHERE id = $3 RETURNING *`,
        [newHash, JSON.stringify(nextHistory), target.id]
      );
      if (typeof target.password === "string" && target.password.startsWith("$2")) {
        await client.query(
          "INSERT INTO user_password_history(id, user_id, password_hash, changed_at) VALUES ($1, $2, $3, NOW()) ON CONFLICT DO NOTHING",
          [randomBytes(12).toString("hex"), target.id, target.password]
        ).catch(() => void 0);
      }
      target = { ...target, ...updated.rows[0] };
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {
      });
      throw error;
    } finally {
      client.release();
    }
    return sendResponse(res, 200, { success: true, user: safeUser(target) });
  } catch (error) {
    console.error("[Auth password reset failure]", error);
    return errorResponse(res, 500, "Unable to reset password.");
  }
}
async function accountProvisionHandler(req, res) {
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, "Cross-origin requests are not allowed.");
  let actor;
  let pool;
  try {
    actor = await getAuthenticatedUser(req);
    pool = getPool();
    await initialize(pool);
  } catch (error) {
    console.error("[Auth account provision setup failure]", error?.message || error);
    return errorResponse(res, 503, "Authentication is not configured or unavailable.");
  }
  if (!actor) return errorResponse(res, 401, "Authentication required.");
  if (!isPresidentRole(actor.role) && !isSecretaryRole(actor.role)) {
    return errorResponse(res, 403, "President or Secretary access is required.");
  }
  const body = await readBody(req);
  if (!body || typeof body.id !== "string" || typeof body.username !== "string" || typeof body.password !== "string" || typeof body.name !== "string" || typeof body.role !== "string") {
    return errorResponse(res, 400, "Account ID, name, username, role, and password are required.");
  }
  const id = body.id.trim();
  const username = body.username.trim().toLowerCase();
  const name = (cleanText(body.name.trim(), 200) || "").trim();
  const requestedRole = body.role.trim();
  const normalizedRole = requestedRole.toLowerCase().replace(/\s+/g, "_");
  const role = isMemberRole(requestedRole) ? "Member" : PROVISIONABLE_OFFICER_ROLES.find((candidate) => candidate.toLowerCase() === normalizedRole);
  if (!/^[a-zA-Z0-9._:-]{1,100}$/.test(id) || !/^[a-z0-9._-]{3,100}$/.test(username) || !name || name.length > 200 || body.password.length > 200) {
    return errorResponse(res, 400, "Account details are invalid.");
  }
  if (!role) return errorResponse(res, 403, "You are not allowed to create this account role.");
  if (!canProvisionAccountRole(actor.role, role)) {
    return errorResponse(res, 403, "You are not allowed to create this account role.");
  }
  const client = await pool.connect();
  let row;
  try {
    await client.query("BEGIN");
    const targetResult = await client.query(`${USER_PROFILE_SELECT} WHERE u.id = $1 FOR UPDATE OF u`, [id]);
    const target = targetResult.rows[0];
    if (target) {
      if (isPresidentRole(target.role) || !canProvisionAccountRole(actor.role, target.role)) {
        await client.query("ROLLBACK");
        return errorResponse(res, 403, "You are not allowed to manage this account.");
      }
      if (target.role.trim().toLowerCase().replace(/\s+/g, "_") !== role.toLowerCase().replace(/\s+/g, "_")) {
        await client.query("ROLLBACK");
        return errorResponse(res, 403, "Account roles cannot be changed through credential setup.");
      }
      const usernameInUse = await client.query(
        "SELECT id FROM users WHERE lower(username) = lower($1) AND id <> $2 LIMIT 1",
        [username, id]
      );
      if (usernameInUse.rows.length) {
        await client.query("ROLLBACK");
        return errorResponse(res, 409, "That username is already in use.");
      }
      const history = Array.isArray(target.password_history) ? target.password_history : [];
      const policyError = passwordPolicyError(body.password, username, target.role, target.password, history);
      if (policyError) {
        await client.query("ROLLBACK");
        return errorResponse(res, 400, policyError);
      }
      const passwordHash = await bcrypt2.hash(body.password, BCRYPT_COST);
      const nextHistory = typeof target.password === "string" && target.password.startsWith("$2") ? [...history, { hash: target.password, changedAt: (/* @__PURE__ */ new Date()).toISOString() }].slice(-PASSWORD_HISTORY_LIMIT) : history.slice(-PASSWORD_HISTORY_LIMIT);
      const linkedMemberId = target.member_id || id;
      const isTargetMemberRole = isMemberRole(target.role);
      await client.query(
        `INSERT INTO members (id, name, joined_date, status, registration_status)
         VALUES ($1, $2, NOW()::text, $3, $4)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name`,
        [
          linkedMemberId,
          name,
          isTargetMemberRole ? "Inactive" : "Active",
          isTargetMemberRole ? "Awaiting Treasurer Fee" : "Confirmed"
        ]
      );
      const updated = await client.query(
        `UPDATE users SET username = $1, password = $2, member_id = COALESCE(member_id, $3),
        password_history = $4::jsonb, password_changed_at = NOW(), must_change_password = FALSE,
        failed_login_attempts = 0, locked_until = NULL, reset_requested = FALSE,
        is_approved = CASE WHEN password IS NULL OR password = '' OR password NOT LIKE '$2%' THEN TRUE ELSE is_approved END
        WHERE id = $5 RETURNING *`,
        [username, passwordHash, linkedMemberId, JSON.stringify(nextHistory), id]
      );
      row = { ...target, ...updated.rows[0], name };
    } else {
      const usernameInUse = await client.query(
        "SELECT id FROM users WHERE lower(username) = lower($1) LIMIT 1",
        [username]
      );
      if (usernameInUse.rows.length) {
        await client.query("ROLLBACK");
        return errorResponse(res, 409, "That username is already in use.");
      }
      const policyError = validatePasswordPolicy(body.password, username, role, []);
      if (policyError) {
        await client.query("ROLLBACK");
        return errorResponse(res, 400, policyError);
      }
      const passwordHash = await bcrypt2.hash(body.password, BCRYPT_COST);
      const joinedDate = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      const isNewMemberRole = isMemberRole(role);
      await client.query(
        `INSERT INTO members (id, name, joined_date, status, registration_status)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name`,
        [
          id,
          name,
          joinedDate,
          isNewMemberRole ? "Inactive" : "Active",
          isNewMemberRole ? "Awaiting Treasurer Fee" : "Confirmed"
        ]
      );
      const inserted = await client.query(
        `INSERT INTO users
        (id, member_id, username, password, role, is_approved, password_history,
         password_changed_at, must_change_password, failed_login_attempts, locked_until, reset_requested)
        VALUES ($1, $1, $2, $3, $4, TRUE, '[]'::jsonb, NOW(), FALSE, 0, NULL, FALSE)
        RETURNING *`,
        [id, username, passwordHash, role]
      );
      row = { ...inserted.rows[0], name, joined_date: joinedDate, status: isNewMemberRole ? "Inactive" : "Active" };
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {
    });
    if (error?.code === "23505") return errorResponse(res, 409, "That account ID, username, or role is already in use.");
    console.error("[Auth account provisioning failure]", error);
    return errorResponse(res, 500, "Unable to create or update the account.");
  } finally {
    client.release();
  }
  return sendResponse(res, 200, { success: true, user: safeUser(row) });
}
async function passwordResetRequestHandler(req, res) {
  if (req.method && req.method !== "POST") return errorResponse(res, 405, "Method not allowed.");
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, "Cross-origin requests are not allowed.");
  if (isAuthRateLimited(req, "password-request")) return errorResponse(res, 429, "Too many reset requests. Please try again shortly.");
  const body = await parseRequestBody(req).catch(() => null);
  const username = typeof body?.username === "string" ? body.username.trim() : "";
  const sitio = typeof body?.sitio === "string" ? body.sitio.trim() : "";
  const validSitios = /* @__PURE__ */ new Set(["Sitio Tapon", "Sitio Pundok 1", "Sitio Pundok 2", "Sitio Lamak", "Sitio Patag 1"]);
  if (!username || username.length > 120 || !validSitios.has(sitio)) {
    return errorResponse(res, 400, "Please enter your username and select your assigned Sitio.");
  }
  const uniformMessage = "If an account matches those details, a password reset request has been sent to the AFA officers.";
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
    console.error("[Auth password reset request failure]", error);
    return errorResponse(res, 503, "Unable to record your password reset request right now.");
  }
  return sendResponse(res, 200, { success: true, message: uniformMessage });
}
async function selfRegisterHandler(req, res) {
  if (req.method && req.method !== "POST") return errorResponse(res, 405, "Method not allowed.");
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, "Cross-origin requests are not allowed.");
  if (isAuthRateLimited(req, "self-register")) return errorResponse(res, 429, "Too many registration requests. Please try again shortly.");
  const body = await readBody(req);
  if (!body || typeof body.username !== "string" || typeof body.password !== "string" || typeof body.name !== "string") {
    return errorResponse(res, 400, "Full name, username, and password are required.");
  }
  const username = body.username.trim().toLowerCase();
  const name = (cleanText(body.name.trim(), 200) || "").trim();
  const validSitios = /* @__PURE__ */ new Set(["Sitio Tapon", "Sitio Pundok 1", "Sitio Pundok 2", "Sitio Lamak", "Sitio Patag 1"]);
  const rawLocation = typeof body.farmLocation === "string" ? (cleanText(body.farmLocation, 120) || "").trim() : "";
  const farmLocation = rawLocation && validSitios.has(rawLocation) ? rawLocation : rawLocation || "Sitio Tapon";
  const contactNumber = typeof body.contactNumber === "string" ? (cleanText(body.contactNumber, 50) || "").trim() : "";
  const rsbsaNumber = typeof body.rsbsaNumber === "string" && body.rsbsaNumber.trim() ? (cleanText(body.rsbsaNumber, 100) || "").trim() || null : null;
  const isRsbsaRegistered = Boolean(body.isRsbsaRegistered);
  const validGenders = /* @__PURE__ */ new Set(["Male", "Female", "Prefer not to say"]);
  const rawGender = typeof body.gender === "string" ? body.gender.trim() : "";
  const gender = validGenders.has(rawGender) ? rawGender : "Male";
  const birthDate = cleanDateString(body.birthDate, 50);
  const cleanedCrops = cleanTextList(body.primaryCrops, 80, 15);
  const primaryCrops = cleanedCrops.length > 0 ? cleanedCrops : ["Vegetables"];
  if (!/^[a-z0-9._-]{3,100}$/.test(username) || !name || name.length > 200) {
    return errorResponse(res, 400, "Enter a valid full name and username (3+ letters/numbers).");
  }
  const policyError = validatePasswordPolicy(body.password, username, "Member", []);
  if (policyError) return errorResponse(res, 400, policyError);
  if (!isDatabaseConfigured()) {
    return sendResponse(res, 200, {
      success: true,
      offlineMode: true,
      message: "Registration submitted. Awaiting Secretary approval and Treasurer membership fee verification."
    });
  }
  let pool;
  try {
    pool = getPool();
    await initialize(pool);
  } catch (error) {
    console.error("[Auth self-register setup failure]", error?.message || error);
    return errorResponse(res, 503, "Registration service is temporarily unavailable.");
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query("SELECT id FROM users WHERE lower(username) = lower($1) LIMIT 1", [username]);
    if (existing.rows.length > 0) {
      await client.query("ROLLBACK");
      return errorResponse(res, 409, "That username is already in use.");
    }
    const id = `member-${Date.now()}-${randomBytes(3).toString("hex")}`;
    const memberIdNumber = null;
    const todayStr = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    const hash = await bcrypt2.hash(body.password, BCRYPT_COST);
    await client.query(
      `INSERT INTO members
        (id, name, farm_location, primary_crops, contact_number, status, joined_date,
         rsbsa_number, is_rsbsa_registered, gender, birth_date, registration_status)
       VALUES ($1, $2, $3, $4, $5, 'Inactive', $6, $7, $8, $9, $10, 'Pending Secretary Approval')`,
      [id, name, farmLocation, primaryCrops, contactNumber || "None", todayStr, rsbsaNumber, isRsbsaRegistered, gender, birthDate]
    );
    if (primaryCrops.length > 0) {
      await client.query(
        `INSERT INTO member_crops(member_id, crop_name)
         SELECT $1, c FROM unnest($2::text[]) AS t(c)
         ON CONFLICT DO NOTHING`,
        [id, primaryCrops]
      ).catch(() => void 0);
    }
    await client.query(
      `INSERT INTO users
        (id, member_id, username, password, role, is_approved, password_history,
         password_changed_at, must_change_password, failed_login_attempts, locked_until, reset_requested, mfa_enabled)
       VALUES ($1, $1, $2, $3, 'Member', FALSE, '[]'::jsonb, NOW(), FALSE, 0, NULL, FALSE, FALSE)`,
      [id, username, hash]
    );
    await client.query("COMMIT");
    return sendResponse(res, 200, {
      success: true,
      id,
      memberIdNumber,
      message: "Registration submitted! The Secretary will review and approve your registration, and the Treasurer will verify your membership fee."
    });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {
    });
    console.error("[Auth self-register failure]", error);
    return errorResponse(res, 500, "Unable to submit registration right now.");
  } finally {
    client.release();
  }
}
async function memberApproveHandler(req, res) {
  if (req.method && req.method !== "POST") return errorResponse(res, 405, "Method not allowed.");
  if (rejectCrossOriginMutation(req)) return errorResponse(res, 403, "Cross-origin requests are not allowed.");
  let actor;
  let pool;
  try {
    actor = await getAuthenticatedUser(req);
    pool = getPool();
    await initialize(pool);
  } catch (error) {
    console.error("[Auth member approve setup failure]", error?.message || error);
    return errorResponse(res, 503, "Authentication is not configured or unavailable.");
  }
  if (!actor) return errorResponse(res, 401, "Authentication required.");
  if (!isPresidentRole(actor.role) && !isSecretaryRole(actor.role)) {
    return errorResponse(res, 403, "Secretary or President access is required to approve member registrations.");
  }
  const body = await readBody(req);
  const targetId = typeof body?.memberId === "string" ? body.memberId.trim() : "";
  if (!targetId) return errorResponse(res, 400, "A valid member ID is required.");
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
      [targetId, actor.name, (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)]
    );
    return sendResponse(res, 200, {
      success: true,
      message: "Member registration approved by Secretary. Awaiting Treasurer membership fee payment to activate."
    });
  } catch (error) {
    console.error("[Auth member approve failure]", error);
    return errorResponse(res, 500, "Unable to approve member registration.");
  }
}
var AUTH_ROUTES = [
  ["POST", "/api/auth/login", loginHandler],
  ["POST", "/api/auth/logout", logoutHandler],
  ["GET", "/api/auth/session", sessionHandler],
  ["POST", "/api/auth/bootstrap", bootstrapHandler],
  ["POST", "/api/auth/mfa/enroll", mfaEnrollHandler],
  ["POST", "/api/auth/mfa/confirm", mfaConfirmHandler],
  ["POST", "/api/auth/mfa/reset", mfaResetHandler],
  ["POST", "/api/auth/password/change", passwordChangeHandler],
  ["POST", "/api/auth/password/reset", passwordResetHandler],
  ["POST", "/api/auth/password/request", passwordResetRequestHandler],
  ["POST", "/api/auth/accounts/provision", accountProvisionHandler],
  ["POST", "/api/auth/register", selfRegisterHandler],
  ["POST", "/api/auth/accounts/approve", memberApproveHandler]
];
function resolveAuthPath(req) {
  const candidates = [req?.headers?.["x-vercel-rewrite"], req?.headers?.["x-original-url"], req?.url];
  for (const candidate of candidates) {
    if (typeof candidate !== "string" || !candidate) continue;
    let parsed;
    try {
      parsed = new URL(candidate, "http://localhost");
    } catch {
      continue;
    }
    const pathname = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, "") : parsed.pathname;
    if (!pathname.startsWith("/api/auth")) continue;
    if (pathname === "/api/auth" || pathname === "/api/auth/") {
      const params = parsed.searchParams;
      const positional = [...params.entries()].filter(([key]) => /^\d+$/.test(key)).sort((a, b) => Number(a[0]) - Number(b[0])).map(([, value]) => value);
      if (positional.length > 0) {
        return `/api/auth/${positional.join("/")}`.replace(/\/+$/, "");
      }
      const segments = params.get("path") ?? params.get("path*");
      if (segments) {
        const rebuilt = `/api/auth/${String(segments).split("/").filter(Boolean).join("/")}`;
        return rebuilt.replace(/\/+$/, "");
      }
    }
    return pathname;
  }
  return null;
}
async function authHandler(req, res) {
  const pathname = resolveAuthPath(req);
  const route = AUTH_ROUTES.find(([, routePath]) => routePath === pathname);
  if (!route) {
    return errorResponse(res, 404, "Not found.");
  }
  const method = typeof req?.method === "string" ? req.method.trim().toUpperCase() : "";
  if (method && method !== route[0]) {
    if (typeof res?.setHeader === "function") res.setHeader("Allow", route[0]);
    return errorResponse(res, 405, "Method not allowed.");
  }
  try {
    return await route[2](req, res);
  } catch (error) {
    console.error("[Auth route failure]", error);
    return errorResponse(res, 500, "The request could not be completed.");
  }
}
export {
  authHandler as default,
  resolveAuthPath
};
