// src/api/db.ts
import pg from "pg";

// src/types.ts
var EGG_SIZES = [
  "Small",
  "Medium",
  "Large",
  "Extra Large (XL)",
  "Jumbo",
  "Cracked / Slightly Broken"
];

// src/utils/eggInventory.ts
function normalizeEggSize(value) {
  if (typeof value !== "string") return void 0;
  const clean = value.trim().toLowerCase();
  if (!clean) return void 0;
  if (clean === "small" || clean === "s") return "Small";
  if (clean === "medium" || clean === "m") return "Medium";
  if (clean === "large" || clean === "l") return "Large";
  if (clean === "extra large (xl)" || clean === "extra large" || clean === "xl" || clean === "x-large") return "Extra Large (XL)";
  if (clean === "jumbo") return "Jumbo";
  if (clean === "cracked / slightly broken" || clean === "cracked" || clean === "slightly broken" || clean === "broken" || clean === "cracked eggs") {
    return "Cracked / Slightly Broken";
  }
  return EGG_SIZES.find((size) => size.toLowerCase() === clean);
}
function sanitizeEggSizeBreakdown(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return void 0;
  const result = {};
  let hasPositive = false;
  for (const [key, val] of Object.entries(raw)) {
    const size = normalizeEggSize(key);
    if (!size) continue;
    const count = Math.max(0, Math.floor(Number(val) || 0));
    if (count > 0) {
      result[size] = (result[size] || 0) + count;
      hasPositive = true;
    }
  }
  return hasPositive ? result : void 0;
}
function sumEggSizeBreakdown(breakdown) {
  if (!breakdown) return 0;
  return EGG_SIZES.reduce((sum, size) => sum + Math.max(0, Math.floor(Number(breakdown[size]) || 0)), 0);
}
function extractEggSizeBreakdownFromRow(row) {
  if (!row || typeof row !== "object") return void 0;
  const fromColumns = {};
  let hasColumnValue = false;
  const columnMap = [
    ["Small", "small_count"],
    ["Medium", "medium_count"],
    ["Large", "large_count"],
    ["Extra Large (XL)", "xl_count"],
    ["Jumbo", "jumbo_count"],
    ["Cracked / Slightly Broken", "cracked_count"]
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
function extractEggSizePricesFromRow(row) {
  if (!row || typeof row !== "object") return void 0;
  const fromColumns = {};
  let hasColumnValue = false;
  const columnMap = [
    ["Small", "small_price"],
    ["Medium", "medium_price"],
    ["Large", "large_price"],
    ["Extra Large (XL)", "xl_price"],
    ["Jumbo", "jumbo_price"],
    ["Cracked / Slightly Broken", "cracked_price"]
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
    return { ...fromJson || {}, ...fromColumns };
  }
  return fromJson;
}
function sanitizeEggSizePrices(raw) {
  let obj = raw;
  if (typeof raw === "string" && raw.trim()) {
    try {
      obj = JSON.parse(raw);
    } catch {
      return void 0;
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return void 0;
  const result = {};
  let hasPositive = false;
  for (const [key, val] of Object.entries(obj)) {
    const size = normalizeEggSize(key);
    if (!size) continue;
    const price = Math.round((Number(val) || 0) * 100) / 100;
    if (Number.isFinite(price) && price > 0) {
      result[size] = price;
      hasPositive = true;
    }
  }
  return hasPositive ? result : void 0;
}

// src/utils/financialAudit.ts
var LIQUIDATION_WINDOW_DAYS = 20;
function computeLiquidationDeadline(loggedDateStr, days = LIQUIDATION_WINDOW_DAYS) {
  const clean = (loggedDateStr || "").trim().slice(0, 10);
  const base = /^\d{4}-\d{2}-\d{2}$/.test(clean) ? /* @__PURE__ */ new Date(`${clean}T00:00:00Z`) : /* @__PURE__ */ new Date();
  if (Number.isNaN(base.getTime())) {
    const fallback = /* @__PURE__ */ new Date();
    fallback.setUTCDate(fallback.getUTCDate() + days);
    return fallback.toISOString().slice(0, 10);
  }
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

// src/utils/fundBalance.ts
function normalizeFundChannel(channel) {
  const normalized = String(channel || "").trim().toLowerCase();
  if (normalized === "fcct" || normalized === "savings" || normalized === "bank") return "fcct";
  if (normalized === "collectibles" || normalized === "collectible" || normalized === "receivable" || normalized === "receivables") {
    return "collectibles";
  }
  return "cash";
}

// src/api/db.ts
function cleanOptionalFundChannel(value) {
  if (value === void 0 || value === null || value === "") return null;
  return normalizeFundChannel(value);
}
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
var EGG_SIZE_BY_GRADE_CODE = {
  small: "Small",
  medium: "Medium",
  large: "Large",
  xl: "Extra Large (XL)",
  jumbo: "Jumbo",
  cracked: "Cracked / Slightly Broken"
};
function gradeCodeToEggSize(code) {
  if (typeof code !== "string") return void 0;
  const key = code.trim().toLowerCase();
  return EGG_SIZE_BY_GRADE_CODE[key] || normalizeEggSize(code);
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
function mapArchiveFields(r) {
  return {
    ...r?.is_archived ? { isArchived: true } : {},
    ...r?.archived_date ? { archivedDate: r.archived_date } : {},
    ...r?.archived_by ? { archivedBy: r.archived_by } : {},
    ...r?.archive_reason ? { archiveReason: r.archive_reason } : {}
  };
}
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
function mergeIgpExpenses(segmentedRows) {
  return segmentedRows.map((row) => {
    const legacy = row.expense_data && typeof row.expense_data === "object" ? row.expense_data : {};
    const legacyString = (key) => typeof legacy[key] === "string" ? legacy[key] : void 0;
    const legacyNumber = (key) => {
      const value = legacy[key];
      if (typeof value !== "number" && typeof value !== "string") return void 0;
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : void 0;
    };
    const resolvedChannel = row.fund_channel || legacyString("fundChannel");
    return {
      id: row.id,
      ...row.produce || legacyString("produce") ? { produce: row.produce || legacyString("produce") } : {},
      ...row.date || legacyString("date") ? { date: row.date || legacyString("date") } : {},
      ...row.category || legacyString("category") ? { category: row.category || legacyString("category") } : {},
      ...row.quantity != null || legacyNumber("quantity") != null ? { quantity: Number(row.quantity ?? legacyNumber("quantity")) } : {},
      ...row.description || legacyString("description") ? { description: row.description || legacyString("description") } : {},
      ...row.amount != null || legacyNumber("amount") != null ? { amount: Number(row.amount ?? legacyNumber("amount")) } : {},
      ...row.recorded_by || legacyString("recordedBy") ? { recordedBy: row.recorded_by || legacyString("recordedBy") } : {},
      ...row.fund_source || legacyString("fundSource") ? { fundSource: row.fund_source || legacyString("fundSource") } : {},
      ...resolvedChannel ? { fundChannel: normalizeFundChannel(resolvedChannel) } : {},
      ...row.stage || legacyString("stage") || legacyString("hogStage") ? { stage: row.stage || legacyString("stage") || legacyString("hogStage") } : {},
      ...row.is_archived || legacy.isArchived === true ? { isArchived: true } : {},
      ...row.archived_date || legacyString("archivedDate") ? { archivedDate: row.archived_date || legacyString("archivedDate") } : {},
      ...row.archived_by || legacyString("archivedBy") ? { archivedBy: row.archived_by || legacyString("archivedBy") } : {},
      ...row.archive_reason || legacyString("archiveReason") ? { archiveReason: row.archive_reason || legacyString("archiveReason") } : {}
    };
  });
}
function mergeIgpRecords(normalized, legacy) {
  const records = /* @__PURE__ */ new Map();
  for (const record of legacy) {
    if (typeof record?.id === "string" && record.id) records.set(record.id, record);
  }
  for (const record of normalized) {
    if (typeof record?.id !== "string" || !record.id) continue;
    const existing = records.get(record.id);
    records.set(record.id, existing ? { ...existing, ...record } : record);
  }
  return Array.from(records.values());
}
function normalizeLegacyIgpExpense(expense) {
  const { hogStage, ...record } = expense;
  const stage = record.stage || hogStage;
  return { ...record, ...stage ? { stage } : {} };
}
function normalizeLegacyIgpSale(sale) {
  const { hogStage, hogsCount, produceCount, ...record } = sale;
  const quantity = Number(record.quantity ?? produceCount ?? hogsCount ?? 0);
  return {
    ...record,
    ...record.stage || hogStage ? { stage: record.stage || hogStage } : {},
    quantity: Number.isFinite(quantity) ? Math.max(0, quantity) : 0
  };
}
async function fetchAllDataFromPostgres(pool) {
  await ensureDatabaseSchema(pool);
  const usePoolQuery = typeof pool?.query === "function";
  const client = usePoolQuery ? null : await pool.connect();
  try {
    const runQuery = (sql) => usePoolQuery ? pool.query(sql) : client.query(sql);
    const safeQuery = async (sql) => {
      try {
        return await runQuery(sql);
      } catch {
        return { rows: [] };
      }
    };
    const querySpecs = [
      {
        sql: `SELECT u.*,
                     COALESCE(m.name, u.username) AS member_name,
                     m.farm_location, m.primary_crops, m.contact_number,
                     m.status AS member_status, m.joined_date, m.avatar_url,
                     m.member_id_number, m.rsbsa_number, m.is_rsbsa_registered,
                     m.membership_paid_through, m.inactive_reason
              FROM users u
              LEFT JOIN members m ON m.id = u.member_id
              ORDER BY COALESCE(m.name, u.username) ASC`
      },
      { sql: "SELECT * FROM members ORDER BY name ASC" },
      { sql: "SELECT * FROM meetings ORDER BY date DESC" },
      { sql: "SELECT * FROM resolutions ORDER BY date_agreed DESC" },
      { sql: "SELECT * FROM financial_transactions ORDER BY date DESC" },
      { sql: "SELECT * FROM announcements ORDER BY date_posted DESC" },
      { sql: "SELECT * FROM system_logs ORDER BY timestamp DESC" },
      { sql: "SELECT * FROM afa_igp WHERE id IN ('main_state', 'afa_igp_main', 'hog_raising_main') ORDER BY (id = 'main_state') DESC LIMIT 1" },
      { sql: "SELECT produce, stage, head_count FROM afa_igp_livestocks ORDER BY produce ASC, stage ASC" },
      { sql: "SELECT * FROM afa_igp_expenses ORDER BY date DESC, id ASC" },
      { sql: "SELECT * FROM afa_igp_sales ORDER BY date DESC, id ASC" },
      { sql: "SELECT * FROM afa_igp_harvests ORDER BY date DESC, time DESC, id ASC" },
      { sql: "SELECT * FROM products ORDER BY name ASC" },
      { sql: "SELECT * FROM inventory ORDER BY name ASC" },
      { sql: "SELECT * FROM activities ORDER BY scheduled_date DESC" },
      { sql: "SELECT * FROM achievements ORDER BY year DESC, title ASC" },
      { sql: "SELECT * FROM organization_funds ORDER BY name ASC" },
      { sql: "SELECT * FROM delegation_requests ORDER BY requested_date DESC", safe: true },
      { sql: "SELECT * FROM membership_payments ORDER BY year DESC, date_paid DESC", safe: true },
      { sql: "SELECT * FROM membership_year_snapshots ORDER BY year DESC", safe: true },
      { sql: "SELECT * FROM financial_audits ORDER BY liquidation_deadline ASC, id ASC", safe: true },
      { sql: "SELECT * FROM afa_igp_mortalities ORDER BY date DESC, id ASC", safe: true },
      { sql: "SELECT id, name, project_type, is_active FROM igp_projects ORDER BY name ASC", safe: true },
      { sql: "SELECT year FROM igp_closed_years ORDER BY year ASC", safe: true },
      { sql: "SELECT harvest_id, grade_code, quantity FROM afa_igp_harvest_grades", safe: true },
      { sql: "SELECT product_id, grade_code, price FROM product_grade_prices", safe: true },
      { sql: "SELECT fund_id, channel_code, opening_amount FROM organization_fund_openings", safe: true },
      { sql: "SELECT member_id, crop_name FROM member_crops ORDER BY crop_name ASC", safe: true },
      { sql: "SELECT id, member_id, name, id_number, affiliation_type FROM member_affiliations ORDER BY id ASC", safe: true },
      { sql: "SELECT meeting_id, member_id, attendance_status FROM meeting_attendance", safe: true },
      { sql: "SELECT request_id, scope FROM delegation_request_scopes ORDER BY scope ASC", safe: true },
      { sql: "SELECT id, audit_id, receipt_number, image_url, receipt_hash, is_primary, submitted_by, submitted_date FROM financial_audit_receipts ORDER BY is_primary DESC, id ASC", safe: true },
      { sql: "SELECT audit_id, item_key, is_checked FROM financial_audit_checklist_items", safe: true },
      { sql: "SELECT year, member_id, member_name_snapshot, member_id_number_snapshot, farm_location_snapshot, amount_paid, date_paid, is_paid FROM membership_year_roster ORDER BY year DESC, member_name_snapshot ASC", safe: true },
      { sql: "SELECT id, project_id, produce, member_id, member_name, role_label, assigned_date, status, assigned_by, notes, is_archived, archived_date, archived_by, archive_reason FROM igp_project_handlers ORDER BY produce ASC, assigned_date ASC, id ASC", safe: true }
    ];
    let queryResults;
    if (usePoolQuery) {
      queryResults = await Promise.all(
        querySpecs.map((spec) => spec.safe ? safeQuery(spec.sql) : runQuery(spec.sql))
      );
    } else {
      queryResults = [];
      for (const spec of querySpecs) {
        queryResults.push(spec.safe ? await safeQuery(spec.sql) : await runQuery(spec.sql));
      }
    }
    const [
      usersRes,
      membersRes,
      meetingsRes,
      resolutionsRes,
      transactionsRes,
      announcementsRes,
      logsRes,
      hogQuery,
      igpLivestockRows,
      igpExpenseRows,
      igpSalesRows,
      igpHarvestRows,
      productsRes,
      inventoryRes,
      activitiesRes,
      achievementsRes,
      fundsRes,
      delRes,
      payRes,
      snapRes,
      auditsRes,
      igpMortalityRows,
      igpProjectsRes,
      igpClosedYearsRes,
      harvestGradesRes,
      productGradePricesRes,
      fundOpeningsRes,
      memberCropsRes,
      memberAffiliationsRes,
      meetingAttendanceRes,
      delegationScopesRes,
      auditReceiptsRes,
      auditChecklistRes,
      membershipRosterRes,
      igpHandlersRes
    ] = queryResults;
    const hogRes = hogQuery.rows.length > 0 ? hogQuery : await runQuery("SELECT * FROM afa_igp LIMIT 1");
    const harvestGradesById = /* @__PURE__ */ new Map();
    for (const row of harvestGradesRes?.rows || []) {
      const size = gradeCodeToEggSize(row.grade_code);
      const qty = Math.max(0, Math.floor(Number(row.quantity) || 0));
      if (!row.harvest_id || !size || qty <= 0) continue;
      const existing = harvestGradesById.get(row.harvest_id) || {};
      existing[size] = qty;
      harvestGradesById.set(row.harvest_id, existing);
    }
    const productPricesById = /* @__PURE__ */ new Map();
    for (const row of productGradePricesRes?.rows || []) {
      const size = gradeCodeToEggSize(row.grade_code);
      const price = Number(row.price);
      if (!row.product_id || !size || !Number.isFinite(price) || price <= 0) continue;
      const existing = productPricesById.get(row.product_id) || {};
      existing[size] = price;
      productPricesById.set(row.product_id, existing);
    }
    const fundOpeningsById = /* @__PURE__ */ new Map();
    for (const row of fundOpeningsRes?.rows || []) {
      const channel = cleanOptionalFundChannel(row.channel_code);
      if (!row.fund_id || !channel) continue;
      const existing = fundOpeningsById.get(row.fund_id) || {};
      existing[channel] = Number(row.opening_amount || 0);
      fundOpeningsById.set(row.fund_id, existing);
    }
    const cropsByMemberId = /* @__PURE__ */ new Map();
    for (const row of memberCropsRes?.rows || []) {
      if (!row.member_id || !row.crop_name) continue;
      const list = cropsByMemberId.get(row.member_id) || [];
      list.push(String(row.crop_name));
      cropsByMemberId.set(row.member_id, list);
    }
    const affiliationsByMemberId = /* @__PURE__ */ new Map();
    for (const row of memberAffiliationsRes?.rows || []) {
      if (!row.member_id || !row.name) continue;
      const list = affiliationsByMemberId.get(row.member_id) || [];
      list.push({
        id: row.id,
        name: row.name,
        ...row.id_number ? { idNumber: row.id_number } : {},
        ...row.affiliation_type ? { type: row.affiliation_type } : {}
      });
      affiliationsByMemberId.set(row.member_id, list);
    }
    const attendanceByMeetingId = /* @__PURE__ */ new Map();
    for (const row of meetingAttendanceRes?.rows || []) {
      if (!row.meeting_id || !row.member_id) continue;
      const rec = attendanceByMeetingId.get(row.meeting_id) || {};
      rec[row.member_id] = row.attendance_status === "Absent" || row.attendance_status === "Excused" ? row.attendance_status : "Present";
      attendanceByMeetingId.set(row.meeting_id, rec);
    }
    const scopesByRequestId = /* @__PURE__ */ new Map();
    for (const row of delegationScopesRes?.rows || []) {
      if (!row.request_id || !row.scope) continue;
      const list = scopesByRequestId.get(row.request_id) || [];
      list.push(String(row.scope));
      scopesByRequestId.set(row.request_id, list);
    }
    const receiptsByAuditId = /* @__PURE__ */ new Map();
    for (const row of auditReceiptsRes?.rows || []) {
      if (!row.audit_id || !row.image_url) continue;
      const bucket = receiptsByAuditId.get(row.audit_id) || { extras: [] };
      if (row.is_primary && !bucket.primary) {
        bucket.primary = row;
      } else {
        bucket.extras.push(String(row.image_url));
      }
      receiptsByAuditId.set(row.audit_id, bucket);
    }
    const checklistByAuditId = /* @__PURE__ */ new Map();
    for (const row of auditChecklistRes?.rows || []) {
      if (!row.audit_id || !row.item_key) continue;
      const map = checklistByAuditId.get(row.audit_id) || {};
      map[String(row.item_key)] = Boolean(row.is_checked);
      checklistByAuditId.set(row.audit_id, map);
    }
    const rosterByYear = /* @__PURE__ */ new Map();
    for (const row of membershipRosterRes?.rows || []) {
      const y = Number(row.year);
      if (!y || !row.member_id) continue;
      const bucket = rosterByYear.get(y) || { listed: [], unpaid: [] };
      if (row.is_paid) {
        bucket.listed.push({
          memberId: row.member_id,
          name: row.member_name_snapshot || "",
          ...row.member_id_number_snapshot ? { memberIdNumber: row.member_id_number_snapshot } : {},
          farmLocation: row.farm_location_snapshot || "",
          amountPaid: Number(row.amount_paid || 0),
          ...row.date_paid ? { datePaid: row.date_paid } : {}
        });
      } else {
        bucket.unpaid.push(String(row.member_id));
      }
      rosterByYear.set(y, bucket);
    }
    const normalizedActiveProduces = (igpProjectsRes?.rows || []).filter((r) => r.is_active !== false && r.name && String(r.name).trim()).map((r) => String(r.name).trim());
    const normalizedClosedYears = (igpClosedYearsRes?.rows || []).map((r) => Number(r.year)).filter((y) => Number.isFinite(y) && y >= 2e3 && y <= 2100);
    const usernameByMemberId = /* @__PURE__ */ new Map();
    for (const u of usersRes.rows) {
      if (u.username) {
        if (u.member_id) usernameByMemberId.set(u.member_id, u.username);
        if (u.id) usernameByMemberId.set(u.id, u.username);
      }
    }
    const isPendingMemberRow = (r) => r.registration_status === "Pending Secretary Approval" || r.registration_status === "Awaiting Treasurer Fee";
    const pendingMembers = membersRes.rows.filter(isPendingMemberRow).map((r) => {
      const normalizedCrops = cropsByMemberId.get(r.id);
      const normalizedAffiliations = affiliationsByMemberId.get(r.id);
      return {
        id: r.id,
        name: r.name,
        username: usernameByMemberId.get(r.id) || r.username || void 0,
        farmLocation: r.farm_location || "Sitio Tapon",
        primaryCrops: normalizedCrops && normalizedCrops.length > 0 ? normalizedCrops : r.primary_crops || [],
        contactNumber: r.contact_number || "None",
        joinedDate: r.joined_date || "",
        rsbsaNumber: r.rsbsa_number || void 0,
        isRsbsaRegistered: Boolean(r.is_rsbsa_registered),
        avatarUrl: r.avatar_url || void 0,
        gender: r.gender || void 0,
        birthDate: r.birth_date || void 0,
        affiliations: normalizedAffiliations && normalizedAffiliations.length > 0 ? normalizedAffiliations : Array.isArray(r.affiliations) ? r.affiliations : [],
        registrationStatus: r.registration_status === "Awaiting Treasurer Fee" ? "Awaiting Treasurer Fee" : "Pending Secretary Approval",
        approvedBySecretary: r.approved_by_secretary || void 0,
        approvedBySecretaryDate: r.approved_by_secretary_date || void 0
      };
    });
    const delegationRequests = delRes.rows.map((r) => {
      const normalizedScopes = scopesByRequestId.get(r.id);
      return {
        id: r.id,
        requestedBy: r.requested_by,
        reason: r.reason,
        scopes: normalizedScopes && normalizedScopes.length > 0 ? normalizedScopes : Array.isArray(r.scopes) ? r.scopes : [],
        requestedDate: r.requested_date,
        effectiveStart: r.effective_start,
        effectiveEnd: r.effective_end,
        status: r.status,
        reviewedBy: r.reviewed_by,
        reviewedDate: r.reviewed_date,
        remarks: r.remarks
      };
    });
    const membershipPayments = payRes.rows.map((r) => ({
      id: r.id,
      memberId: r.member_id,
      memberName: r.member_name,
      memberIdNumber: r.member_id_number || void 0,
      year: Number(r.year),
      amount: Number(r.amount || 0),
      datePaid: r.date_paid || "",
      method: r.method || "Cash",
      referenceNo: r.reference_no || void 0,
      status: r.status || "Pending",
      recordedBy: r.recorded_by || "",
      recordedAt: r.recorded_at || "",
      verifiedBy: r.verified_by || void 0,
      verifiedDate: r.verified_date || void 0,
      voidedBy: r.voided_by || void 0,
      voidedDate: r.voided_date || void 0,
      voidReason: r.void_reason || void 0,
      notes: r.notes || void 0,
      transactionId: r.transaction_id || void 0
    }));
    const membershipYearSnapshots = snapRes.rows.map((r) => {
      const year = Number(r.year);
      const roster = rosterByYear.get(year);
      return {
        year,
        closedBy: r.closed_by || "",
        closedAt: r.closed_at || "",
        duesAmount: Number(r.dues_amount || 0),
        totalMembers: Number(r.total_members || 0),
        paidMembers: Number(r.paid_members || 0),
        unpaidMembers: Number(r.unpaid_members || 0),
        totalCollected: Number(r.total_collected || 0),
        listedMembers: roster && roster.listed.length > 0 ? roster.listed : Array.isArray(r.listed_members) ? r.listed_members : [],
        unpaidMemberIds: roster && (roster.unpaid.length > 0 || roster.listed.length > 0) ? roster.unpaid : Array.isArray(r.unpaid_member_ids) ? r.unpaid_member_ids : [],
        remarks: r.remarks || void 0
      };
    });
    let hogState = {
      livestockInventory: [],
      produces: [],
      projectHandlers: [],
      expenses: [],
      sales: [],
      mortalityLogs: [],
      choreLogs: [],
      eggHarvests: [],
      closedYears: []
    };
    const normalizedHandlers = (igpHandlersRes?.rows || []).map((r) => ({
      id: r.id,
      produce: r.produce || "Poultry Raising (RTL)",
      memberId: r.member_id || "",
      memberName: r.member_name || "",
      ...r.role_label ? { roleLabel: r.role_label } : {},
      assignedDate: r.assigned_date || "",
      status: r.status === "Inactive" ? "Inactive" : "Active",
      ...r.assigned_by ? { assignedBy: r.assigned_by } : {},
      ...r.notes ? { notes: r.notes } : {},
      ...mapArchiveFields(r)
    }));
    const normalizedMortalities = (igpMortalityRows?.rows || []).map((r) => ({
      id: r.id,
      produce: r.produce || "Poultry Raising (RTL)",
      ...r.stage ? { stage: r.stage } : {},
      date: r.date || "",
      quantity: Math.max(0, Math.floor(Number(r.quantity || 0))),
      ...r.cause ? { cause: r.cause } : {},
      ...r.notes ? { notes: r.notes } : {},
      recordedBy: r.recorded_by || ""
    }));
    const normalizedSales = igpSalesRows.rows.map((r) => {
      const parsedEggSize = gradeCodeToEggSize(r.egg_grade_code) || normalizeEggSize(r.egg_size);
      return {
        id: r.id,
        date: r.date || "",
        quantity: Number(r.quantity || 0),
        revenue: Number(r.revenue || 0),
        recordedBy: r.recorded_by || "",
        ...r.produce ? { produce: r.produce } : {},
        ...r.stage ? { stage: r.stage } : {},
        ...parsedEggSize ? { eggSize: parsedEggSize } : {},
        ...r.notes ? { notes: r.notes } : {},
        ...r.fund_source ? { fundSource: r.fund_source } : {},
        ...r.fund_channel ? { fundChannel: normalizeFundChannel(r.fund_channel) } : {},
        ...mapArchiveFields(r)
      };
    });
    const normalizedHarvests = igpHarvestRows.rows.map((r) => {
      const parsedBreakdown = sanitizeEggSizeBreakdown(harvestGradesById.get(r.id)) || extractEggSizeBreakdownFromRow(r);
      const breakdownTotal = sumEggSizeBreakdown(parsedBreakdown);
      const rawEggCount = Number(r.egg_count || 0);
      return {
        id: r.id,
        date: r.date || "",
        time: r.time || "",
        collectedBy: r.collected_by || "",
        eggCount: rawEggCount > 0 ? rawEggCount : breakdownTotal,
        status: r.status || "Pending Audit",
        ...r.produce ? { produce: r.produce } : {},
        ...parsedBreakdown ? { sizeBreakdown: parsedBreakdown } : {},
        ...r.notes ? { notes: r.notes } : {},
        ...r.audited_by ? { auditedBy: r.audited_by } : {},
        ...r.audited_date ? { auditedDate: r.audited_date } : {},
        ...r.audit_remarks ? { auditRemarks: r.audit_remarks } : {},
        ...r.signed_by ? { signedBy: r.signed_by } : {},
        ...r.signed_date ? { signedDate: r.signed_date } : {},
        ...r.signature_remarks ? { signatureRemarks: r.signature_remarks } : {}
      };
    });
    const livestockByProduce = /* @__PURE__ */ new Map();
    for (const r of igpLivestockRows.rows) {
      const produce = String(r.produce || "").trim();
      const stage = String(r.stage || "").trim();
      if (!produce || !stage) continue;
      const existing = livestockByProduce.get(produce) || {};
      existing[stage] = Math.max(0, Math.floor(Number(r.head_count) || 0));
      livestockByProduce.set(produce, existing);
    }
    const normalizedLivestock = Array.from(livestockByProduce.entries()).map(
      ([produce, stageBreakdown]) => ({ produce, stageBreakdown })
    );
    if (hogRes.rows.length > 0) {
      const row = hogRes.rows[0];
      const rawProduces = Array.isArray(row.produces) && row.produces.length > 0 ? row.produces : normalizedActiveProduces;
      const cleanProduces = rawProduces.filter((p) => Boolean(p && p.trim()) && p !== "Tilapia Breeding" && !p.toLowerCase().includes("tilapia"));
      hogState = {
        livestockInventory: normalizedLivestock,
        produces: cleanProduces,
        projectHandlers: normalizedHandlers,
        expenses: mergeIgpRecords(
          mergeIgpExpenses(igpExpenseRows.rows),
          Array.isArray(row.expenses) ? row.expenses.map(normalizeLegacyIgpExpense) : []
        ),
        sales: mergeIgpRecords(normalizedSales, Array.isArray(row.sales) ? row.sales.map(normalizeLegacyIgpSale) : []),
        mortalityLogs: normalizedMortalities,
        choreLogs: mergeIgpRecords(normalizedHarvests, Array.isArray(row.chore_logs) ? row.chore_logs : []),
        eggHarvests: mergeIgpRecords(normalizedHarvests, Array.isArray(row.chore_logs) ? row.chore_logs : []),
        closedYears: Array.isArray(row.closed_years) && row.closed_years.length > 0 ? row.closed_years : normalizedClosedYears
      };
    } else {
      hogState.livestockInventory = normalizedLivestock;
      hogState.produces = normalizedActiveProduces.filter((p) => p !== "Tilapia Breeding" && !p.toLowerCase().includes("tilapia"));
      hogState.projectHandlers = normalizedHandlers;
      hogState.expenses = mergeIgpExpenses(igpExpenseRows.rows);
      hogState.sales = normalizedSales;
      hogState.mortalityLogs = normalizedMortalities;
      hogState.choreLogs = normalizedHarvests;
      hogState.eggHarvests = normalizedHarvests;
      hogState.closedYears = normalizedClosedYears;
    }
    const members = membersRes.rows.filter((r) => !isPendingMemberRow(r)).map((r) => {
      const normalizedCrops = cropsByMemberId.get(r.id);
      const normalizedAffiliations = affiliationsByMemberId.get(r.id);
      return {
        id: r.id,
        name: r.name || "",
        farmLocation: r.farm_location || "",
        primaryCrops: normalizedCrops && normalizedCrops.length > 0 ? normalizedCrops : Array.isArray(r.primary_crops) ? r.primary_crops : [],
        contactNumber: r.contact_number || "",
        status: r.status || "Active",
        joinedDate: r.joined_date || "",
        memberIdNumber: r.member_id_number || void 0,
        rsbsaNumber: r.rsbsa_number || void 0,
        isRsbsaRegistered: Boolean(r.is_rsbsa_registered),
        avatarUrl: r.avatar_url || void 0,
        gender: r.gender || void 0,
        birthDate: r.birth_date || void 0,
        ...normalizedAffiliations && normalizedAffiliations.length > 0 ? { affiliations: normalizedAffiliations } : {},
        membershipPaidThrough: r.membership_paid_through == null ? void 0 : Number(r.membership_paid_through),
        inactiveReason: r.inactive_reason || void 0,
        ...mapArchiveFields(r)
      };
    });
    const users = usersRes.rows.map((r) => {
      const linkedMemberId = r.member_id || r.id;
      const normalizedCrops = cropsByMemberId.get(linkedMemberId);
      return {
        id: r.id,
        ...r.member_id ? { memberId: r.member_id } : {},
        username: r.username,
        name: r.member_name || r.name || r.username,
        role: r.role,
        isApproved: r.is_approved,
        joinedDate: r.joined_date || "",
        farmLocation: r.farm_location || "",
        primaryCrops: normalizedCrops && normalizedCrops.length > 0 ? normalizedCrops : Array.isArray(r.primary_crops) ? r.primary_crops : [],
        contactNumber: r.contact_number || "",
        status: r.member_status || r.status || "Active",
        avatarUrl: r.avatar_url || void 0,
        memberIdNumber: r.member_id_number || void 0,
        rsbsaNumber: r.rsbsa_number || void 0,
        isRsbsaRegistered: Boolean(r.is_rsbsa_registered),
        membershipPaidThrough: r.membership_paid_through == null ? void 0 : Number(r.membership_paid_through),
        inactiveReason: r.inactive_reason || void 0,
        resetRequested: Boolean(r.reset_requested),
        mfaEnabled: Boolean(r.mfa_enabled),
        ...mapArchiveFields(r)
      };
    });
    const meetings = meetingsRes.rows.map((r) => {
      const normalizedAttendance = attendanceByMeetingId.get(r.id);
      const attendanceRecord = normalizedAttendance && Object.keys(normalizedAttendance).length > 0 ? normalizedAttendance : r.attendance_record || {};
      return {
        id: r.id,
        title: r.title,
        date: r.date,
        location: r.location,
        attendanceCount: Number(r.attendance_count || 0),
        agenda: r.agenda,
        minutes: r.minutes,
        officerInCharge: r.officer_in_charge,
        attendanceRecord,
        minutesApprovalStatus: r.minutes_approval_status || void 0,
        approvedBy: r.approved_by || void 0,
        approvedDate: r.approved_date || void 0,
        approvalRemarks: r.approval_remarks || void 0,
        ...mapArchiveFields(r)
      };
    });
    const resolutions = resolutionsRes.rows.map((r) => ({
      id: r.id,
      resolutionNumber: r.resolution_number,
      title: r.title,
      description: r.description,
      dateAgreed: r.date_agreed,
      movedBy: r.moved_by,
      secondedBy: r.seconded_by,
      voteInFavor: Number(r.vote_in_favor || 0),
      voteAgainst: Number(r.vote_against || 0),
      voteAbstain: Number(r.vote_abstain || 0),
      status: r.status,
      ...mapArchiveFields(r)
    }));
    const financialAudits = auditsRes.rows.map((r) => {
      const normReceipts = receiptsByAuditId.get(r.id);
      const normChecklist = checklistByAuditId.get(r.id);
      return {
        id: r.id,
        transactionId: r.transaction_id,
        auditorId: r.auditor_id || void 0,
        activityId: r.activity_id || void 0,
        approvedAmount: Number(r.approved_amount ?? 0),
        liquidatedAmount: r.liquidated_amount == null ? void 0 : Number(r.liquidated_amount),
        varianceAmount: r.variance_amount == null ? void 0 : Number(r.variance_amount),
        receiptNumber: normReceipts?.primary?.receipt_number || r.receipt_number || void 0,
        receiptImageUrl: normReceipts?.primary?.image_url || r.receipt_image_url || void 0,
        additionalReceiptUrls: normReceipts && normReceipts.extras.length > 0 ? normReceipts.extras : Array.isArray(r.additional_receipt_urls) ? r.additional_receipt_urls : void 0,
        receiptHash: normReceipts?.primary?.receipt_hash || r.receipt_hash || void 0,
        liquidationOpenedDate: r.liquidation_opened_date || "",
        liquidationDeadline: r.liquidation_deadline || "",
        receiptSubmittedBy: normReceipts?.primary?.submitted_by || r.receipt_submitted_by || void 0,
        receiptSubmittedDate: normReceipts?.primary?.submitted_date || r.receipt_submitted_date || void 0,
        auditStatus: ["Pending Receipts", "Receipts Submitted", "Audited", "Flagged"].includes(r.audit_status) ? r.audit_status : "Pending Receipts",
        auditorName: r.auditor_name || void 0,
        auditedDate: r.audited_date || void 0,
        auditNotes: r.audit_notes || void 0,
        checklist: normChecklist && Object.keys(normChecklist).length > 0 ? normChecklist : r.checklist && typeof r.checklist === "object" ? r.checklist : void 0
      };
    });
    const auditByTxId = /* @__PURE__ */ new Map();
    for (const a of financialAudits) {
      if (a.transactionId) auditByTxId.set(a.transactionId, a);
    }
    const transactions = transactionsRes.rows.map((r) => {
      const linkedAudit = auditByTxId.get(r.id);
      const openedDate = linkedAudit?.liquidationOpenedDate || r.date || "";
      const deadline = linkedAudit?.liquidationDeadline || r.liquidation_deadline || (openedDate ? computeLiquidationDeadline(openedDate) : void 0);
      return {
        id: r.id,
        type: r.type,
        category: r.category,
        amount: Number(r.amount || 0),
        date: r.date,
        description: r.description,
        recordedBy: r.recorded_by,
        activityId: r.activity_id,
        meetingId: r.meeting_id || void 0,
        fundSource: r.fund_source,
        fundChannel: r.fund_channel ? normalizeFundChannel(r.fund_channel) : void 0,
        auditedStatus: r.audited_status,
        auditorId: linkedAudit?.auditorId || void 0,
        auditedBy: r.audited_by || linkedAudit?.auditorName,
        auditedDate: r.audited_date || linkedAudit?.auditedDate,
        auditNotes: r.audit_notes || linkedAudit?.auditNotes,
        purpose: r.purpose || void 0,
        liquidationOpenedDate: openedDate || void 0,
        liquidationDeadline: deadline || void 0,
        auditId: linkedAudit?.id,
        auditStage: linkedAudit?.auditStatus,
        approvedAmount: linkedAudit?.approvedAmount ?? Number(r.amount || 0),
        liquidatedAmount: linkedAudit?.liquidatedAmount,
        varianceAmount: linkedAudit?.varianceAmount,
        receiptNumber: linkedAudit?.receiptNumber,
        receiptImageUrl: linkedAudit?.receiptImageUrl,
        additionalReceiptUrls: linkedAudit?.additionalReceiptUrls,
        receiptHash: linkedAudit?.receiptHash,
        receiptSubmittedBy: linkedAudit?.receiptSubmittedBy,
        receiptSubmittedDate: linkedAudit?.receiptSubmittedDate,
        auditChecklist: linkedAudit?.checklist,
        presidentApprovalStatus: r.president_approval_status || void 0,
        presidentApprovedBy: r.president_approved_by || void 0,
        presidentApprovedDate: r.president_approved_date || void 0,
        presidentApprovalRemarks: r.president_approval_remarks || void 0,
        ...mapArchiveFields(r)
      };
    });
    const announcements = announcementsRes.rows.map((r) => ({
      id: r.id,
      title: r.title,
      category: r.category,
      content: r.content,
      datePosted: r.date_posted,
      priority: r.priority,
      postedBy: r.posted_by,
      ...mapArchiveFields(r)
    }));
    const logs = logsRes.rows.map((r) => ({
      id: r.id,
      timestamp: r.timestamp,
      user: r.user_name,
      role: r.role,
      action: r.action,
      details: r.details,
      syncStatus: r.sync_status || "synced",
      hash: r.hash,
      previousHash: r.previous_hash
    }));
    const products = productsRes.rows.map((r) => {
      const parsedSizePrices = sanitizeEggSizePrices(productPricesById.get(r.id)) || extractEggSizePricesFromRow(r);
      return {
        id: r.id,
        name: r.name,
        cebName: r.ceb_name,
        category: r.category,
        description: r.description,
        unit: r.unit,
        price: Number(r.price || 0),
        ...parsedSizePrices ? { eggSizePrices: parsedSizePrices } : {},
        quantityAvailable: r.quantity_available,
        stockStatus: r.stock_status,
        ...r.seller_member_id ? { sellerMemberId: r.seller_member_id } : {},
        farmerName: r.farmer_name,
        farmerSitio: r.farmer_sitio,
        farmerPhone: r.farmer_phone,
        contactPerson: r.contact_person,
        imageUrl: r.image_url,
        isPublished: r.is_published,
        updatedBy: r.updated_by,
        managedBy: r.managed_by,
        dateUpdated: r.date_updated,
        ...mapArchiveFields(r)
      };
    });
    const inventory = inventoryRes.rows.map((r) => ({
      id: r.id,
      name: r.name,
      assetType: r.asset_type === "rental" || r.category === "Rental Assets" || Boolean(r.catalog_product_id) ? "rental" : "usable",
      category: r.category,
      quantity: Number(r.quantity || 0),
      damagedQuantity: r.damaged_quantity == null ? void 0 : Number(r.damaged_quantity),
      lostQuantity: r.lost_quantity == null ? void 0 : Number(r.lost_quantity),
      usedQuantity: r.used_quantity == null ? void 0 : Number(r.used_quantity),
      unit: r.unit,
      condition: r.item_condition,
      location: r.location || void 0,
      notes: r.notes || void 0,
      catalogProductId: r.catalog_product_id || void 0,
      purchaseTransactionId: r.purchase_transaction_id || void 0,
      activityId: r.activity_id || void 0,
      meetingId: r.meeting_id || void 0,
      recordedBy: r.recorded_by || "",
      dateRecorded: r.date_recorded || "",
      lastUpdated: r.last_updated || "",
      ...mapArchiveFields(r)
    }));
    const activities = activitiesRes.rows.map((r) => ({
      id: r.id,
      title: r.title,
      cebTitle: r.ceb_title,
      category: r.category,
      scheduledDate: r.scheduled_date || r.date_scheduled,
      dateScheduled: r.date_scheduled || r.scheduled_date,
      scheduledTime: r.scheduled_time || r.time_scheduled,
      timeScheduled: r.time_scheduled || r.scheduled_time,
      location: r.location,
      description: r.description,
      organizer: r.organizer,
      status: r.status,
      statusReason: r.status_reason,
      documentedNotes: r.documented_notes,
      attendeesCount: Number(r.attendees_count || 0),
      targetAudience: r.target_audience,
      imageUrl: r.image_url,
      ...mapArchiveFields(r)
    }));
    const achievements = achievementsRes.rows.map((r) => ({
      id: r.id,
      year: r.year,
      title: r.title,
      cebTitle: r.ceb_title,
      description: r.description,
      icon: r.icon,
      ...mapArchiveFields(r)
    }));
    const funds = fundsRes.rows.map((r) => {
      const openings = fundOpeningsById.get(r.id);
      const initialFcct = openings?.fcct ?? (r.initial_fcct != null ? Number(r.initial_fcct) : void 0);
      const initialCash = openings?.cash ?? (r.initial_cash != null ? Number(r.initial_cash) : void 0);
      const initialCollectibles = openings?.collectibles ?? (r.initial_collectibles != null ? Number(r.initial_collectibles) : void 0);
      const derivedInitialFund = openings ? (openings.fcct || 0) + (openings.cash || 0) + (openings.collectibles || 0) : Number(r.initial_fund ?? r.allocated_amount ?? 0);
      return {
        id: r.id,
        name: r.name,
        code: r.code,
        initialFund: derivedInitialFund,
        currentBalance: Number(r.current_balance || 0),
        ...initialFcct != null ? { initialFcct } : {},
        ...initialCash != null ? { initialCash } : {},
        ...initialCollectibles != null ? { initialCollectibles } : {},
        ...r.savings_deposit_fcct != null ? { savingsDepositFcct: Number(r.savings_deposit_fcct) } : {},
        ...r.cash_on_hand != null ? { cashOnHand: Number(r.cash_on_hand) } : {},
        ...r.collectibles != null ? { collectibles: Number(r.collectibles) } : {},
        category: r.category || "",
        source: r.source_origin || "",
        description: r.description,
        custodian: r.custodian,
        lastUpdated: r.last_updated,
        ...mapArchiveFields(r)
      };
    });
    return {
      users,
      members,
      pendingMembers,
      meetings,
      resolutions,
      transactions,
      financialTransactions: transactions,
      financialAudits,
      announcements,
      logs,
      systemLogs: logs,
      livestockIgp: hogState,
      products,
      inventory,
      activities,
      achievements,
      funds,
      organizationFunds: funds,
      delegationRequests,
      membershipPayments,
      membershipYearSnapshots
    };
  } finally {
    client?.release();
  }
}

// src/api/auth.ts
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import bcrypt2 from "bcryptjs";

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

// src/utils/passwordPolicy.ts
import bcrypt from "bcryptjs";
var LOCKOUT_DURATION_MS = 15 * 60 * 1e3;

// src/api/auth.ts
var SESSION_COOKIE = "fams_session";
var SESSION_SECONDS = 8 * 60 * 60;
var MAX_SESSION_LIFETIME_SECONDS = 24 * 60 * 60;
var CHALLENGE_SECONDS = 15 * 60;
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
async function getAuthenticatedUser(req) {
  const user = await readAuthenticatedUser(req);
  return user && user.isApproved && !user.isArchived ? user : null;
}
var USER_PROFILE_SELECT = `SELECT u.*,
  COALESCE(m.name, u.username) AS name,
  m.joined_date, m.farm_location, m.primary_crops, m.contact_number,
  m.status, m.avatar_url, m.member_id_number, m.rsbsa_number, m.is_rsbsa_registered
FROM users u
LEFT JOIN members m ON m.id = u.member_id`;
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
function isMemberRole(role) {
  return String(role ?? "").trim().toLowerCase().replace(/\s+/g, "_") === "member";
}
var AUTH_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1e3;

// src/api/pull.ts
function scopeDataForMember(data, user) {
  const norm = (value) => String(value || "").trim().toLowerCase();
  const userName = norm(user.name);
  const userMemberIdNo = norm(user.memberIdNumber);
  const isOwnMember = (m) => Boolean(
    userMemberIdNo && norm(m?.memberIdNumber) === userMemberIdNo || userName && norm(m?.name) === userName
  );
  const ownMemberIds = new Set(
    (Array.isArray(data.members) ? data.members : []).filter(isOwnMember).map((m) => String(m.id))
  );
  const scopedMembers = (Array.isArray(data.members) ? data.members : []).filter((m) => m && (!m.isArchived || isOwnMember(m))).map(
    (m) => isOwnMember(m) ? m : {
      id: m.id,
      name: m.name,
      farmLocation: m.farmLocation,
      primaryCrops: Array.isArray(m.primaryCrops) ? m.primaryCrops : [],
      contactNumber: "",
      status: m.status,
      joinedDate: m.joinedDate,
      isRsbsaRegistered: Boolean(m.isRsbsaRegistered),
      membershipPaidThrough: m.membershipPaidThrough
    }
  );
  const scopedUsers = (Array.isArray(data.users) ? data.users : []).filter((u) => u && (u.id === user.id || !u.isArchived && !isMemberRole(u.role))).map(
    (u) => u.id === user.id ? u : {
      id: u.id,
      name: u.name,
      role: u.role,
      isApproved: Boolean(u.isApproved)
    }
  );
  const scopedPayments = (Array.isArray(data.membershipPayments) ? data.membershipPayments : []).filter(
    (p) => ownMemberIds.has(String(p?.memberId || "")) || userMemberIdNo && norm(p?.memberIdNumber) === userMemberIdNo || userName && norm(p?.memberName) === userName
  );
  const rawTransactions = Array.isArray(data.transactions) ? data.transactions : Array.isArray(data.financialTransactions) ? data.financialTransactions : [];
  const scopedApprovedTransactions = rawTransactions.filter((tx) => tx && tx.auditedStatus === "Audited" && tx.presidentApprovalStatus === "Approved").map((tx) => ({
    id: tx.id,
    type: tx.type,
    category: tx.category,
    amount: tx.amount,
    date: tx.date,
    description: tx.description,
    purpose: tx.purpose,
    fundSource: tx.fundSource,
    activityId: tx.activityId,
    meetingId: tx.meetingId,
    recordedBy: tx.recordedBy,
    auditedStatus: tx.auditedStatus,
    auditedBy: tx.auditedBy,
    auditedDate: tx.auditedDate,
    presidentApprovalStatus: tx.presidentApprovalStatus,
    presidentApprovedBy: tx.presidentApprovedBy,
    presidentApprovedDate: tx.presidentApprovedDate
  }));
  return {
    ...data,
    users: scopedUsers,
    members: scopedMembers,
    pendingMembers: (Array.isArray(data.pendingMembers) ? data.pendingMembers : []).filter(
      (pm) => pm?.id === user.id || userName && norm(pm?.name) === userName
    ),
    membershipPayments: scopedPayments,
    transactions: scopedApprovedTransactions,
    financialTransactions: scopedApprovedTransactions,
    delegationRequests: [],
    systemLogs: [],
    logs: []
  };
}
async function handler(req, res) {
  if (req.method && req.method !== "GET") {
    return sendResponse(res, 405, { success: false, message: "Method not allowed." });
  }
  if (!isDatabaseConfigured()) {
    return sendResponse(res, 200, {
      success: false,
      offlineMode: true,
      storageMode: "local",
      provider: "Local",
      message: "DATABASE_URL is not configured. Running in local storage mode; data stays on this device."
    });
  }
  let user;
  try {
    user = await getAuthenticatedUser(req);
  } catch (error) {
    console.warn("[Cloud DB Pull Auth Warning]:", error?.message || error);
    return sendResponse(res, 503, {
      success: false,
      offlineMode: true,
      message: "Authentication service is temporarily unavailable."
    });
  }
  if (!user) {
    return sendResponse(res, 200, {
      success: false,
      offlineMode: true,
      message: "Sign in to synchronize database."
    });
  }
  try {
    const rawData = await fetchAllDataFromPostgres(getPool());
    const data = isMemberRole(user.role) ? scopeDataForMember(rawData, user) : rawData;
    return sendResponse(res, 200, { success: true, data });
  } catch (error) {
    console.warn("[Cloud DB Pull Warning]:", error?.message || error);
    return sendResponse(res, 200, {
      success: false,
      offlineMode: true,
      message: "Offline fallback: Database temporarily unavailable."
    });
  }
}
export {
  handler as default
};
