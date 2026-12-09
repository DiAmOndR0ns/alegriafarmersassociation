// src/api/push.ts
import { randomUUID } from "node:crypto";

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

// src/utils/igpInventory.ts
var STOCK_CATEGORIES = ["Piglets / Stock", "Calves / Cattle Stock", "RTL Pullets Stock"];
var isIgpStockPurchaseCategory = (category) => STOCK_CATEGORIES.includes(category) || /\b(?:stock|animal purchase|livestock purchase)\b/i.test(category);
var integerCount = (value) => Math.max(0, Math.floor(Number(value) || 0));
function projectOf(record, defaultProduce) {
  return record.produce || defaultProduce || "";
}
function deriveIgpLivestockInventory(expenses = [], sales = [], defaultProduce, mortalities = []) {
  const counts = /* @__PURE__ */ new Map();
  const ensureStage = (produce, stage) => {
    let stageMap = counts.get(produce);
    if (!stageMap) {
      stageMap = /* @__PURE__ */ new Map();
      counts.set(produce, stageMap);
    }
    if (!stageMap.has(stage)) {
      stageMap.set(stage, 0);
    }
    return stageMap;
  };
  for (const expense of expenses) {
    if (!expense?.quantity || !isIgpStockPurchaseCategory(expense.category || "")) continue;
    const produce = projectOf(expense, defaultProduce).trim();
    if (!produce) continue;
    const stage = String(expense.stage || "General").trim() || "General";
    const qty = integerCount(expense.quantity);
    if (qty <= 0) continue;
    const stageMap = ensureStage(produce, stage);
    stageMap.set(stage, (stageMap.get(stage) || 0) + qty);
  }
  const deductFromStage = (produce, stage, qty) => {
    const stageMap = counts.get(produce);
    if (!stageMap) return;
    const matchedStage = Array.from(stageMap.keys()).find((key) => key.toLowerCase() === stage.toLowerCase()) || (stageMap.size === 1 ? Array.from(stageMap.keys())[0] : void 0);
    if (matchedStage) {
      stageMap.set(matchedStage, Math.max(0, (stageMap.get(matchedStage) || 0) - qty));
    }
  };
  for (const sale of sales) {
    const qty = integerCount(sale?.quantity);
    if (qty <= 0) continue;
    const stage = String(sale?.stage || "General").trim() || "General";
    if (stage.toLowerCase() === "eggs") continue;
    const produce = projectOf(sale, defaultProduce).trim();
    if (!produce) continue;
    deductFromStage(produce, stage, qty);
  }
  for (const mortality of mortalities) {
    const qty = integerCount(mortality?.quantity);
    if (qty <= 0) continue;
    const produce = projectOf(mortality, defaultProduce).trim();
    if (!produce) continue;
    const stage = String(mortality?.stage || "General").trim() || "General";
    deductFromStage(produce, stage, qty);
  }
  return Array.from(counts.entries()).map(([produce, stageMap]) => ({
    produce,
    stageBreakdown: Object.fromEntries(stageMap.entries())
  }));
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
function getTransactionReceiptUrls(tx) {
  if (!tx) return [];
  const urls = [];
  if (typeof tx.receiptImageUrl === "string" && tx.receiptImageUrl.trim()) {
    urls.push(tx.receiptImageUrl.trim());
  }
  if (Array.isArray(tx.additionalReceiptUrls)) {
    for (const u of tx.additionalReceiptUrls) {
      if (typeof u === "string" && u.trim() && !urls.includes(u.trim())) {
        urls.push(u.trim());
      }
    }
  }
  return urls;
}
function hasAttachedReceipts(tx) {
  return getTransactionReceiptUrls(tx).length > 0;
}
function deriveAuditStage(tx) {
  if (tx.auditedStatus === "Audited") return "Audited";
  if (tx.auditedStatus === "Flagged") return "Flagged";
  if (tx.type === "income") return "Receipts Submitted";
  if (hasAttachedReceipts(tx)) return "Receipts Submitted";
  return "Pending Receipts";
}
function computeBudgetVariance(approvedAmount, liquidatedAmount) {
  const approved = Math.round((Number(approvedAmount) || 0) * 100) / 100;
  const actual = liquidatedAmount !== void 0 && liquidatedAmount !== null && Number.isFinite(Number(liquidatedAmount)) && Number(liquidatedAmount) > 0 ? Math.round(Number(liquidatedAmount) * 100) / 100 : approved;
  const varianceAmount = Math.round((approved - actual) * 100) / 100;
  return {
    approvedAmount: approved,
    liquidatedAmount: actual,
    varianceAmount,
    hasVariance: Math.abs(varianceAmount) >= 0.01,
    isUnderBudget: varianceAmount >= 0.01,
    isOverBudget: varianceAmount <= -0.01
  };
}
function computeReceiptFingerprint(params) {
  const cleanUrls = (params.receiptUrls || []).map((u) => u.trim()).filter(Boolean);
  if (cleanUrls.length === 0) return "";
  const payload = [
    params.transactionId || "",
    params.receiptNumber?.trim() || "",
    params.liquidatedAmount !== void 0 ? String(params.liquidatedAmount) : "",
    ...cleanUrls
  ].join("|");
  const seeds = [
    2166136261,
    16777619,
    2654435769,
    2246822507,
    3266489909,
    668265263,
    374761393,
    3550635116
  ];
  return seeds.map((seed, lane) => {
    let h = (seed ^ lane * 521288629) >>> 0;
    for (let i = 0; i < payload.length; i++) {
      h ^= payload.charCodeAt(i) + (i + lane & 255);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  }).join("");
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
function getInitialFund(fund) {
  const initial = Number(fund.initialFund);
  if (Number.isFinite(initial)) return initial;
  const legacy = Number(fund.allocatedAmount);
  return Number.isFinite(legacy) ? legacy : 0;
}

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
function safeImageUrl(value, maxLength = 4e5) {
  if (typeof value !== "string") return null;
  const url = value.trim().slice(0, maxLength);
  if (!url) return null;
  if (/^https?:\/\/[^\s<>"]+$/i.test(url)) return url;
  if (/^\/assets\/[a-z0-9._/-]+\.(png|jpe?g|webp|gif)$/i.test(url) && !url.includes("..")) return url;
  if (/^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(url)) return url;
  return null;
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
function cleanNumber(value, max = 1e9) {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(parsed)) return 0;
  return Math.min(Math.max(parsed, 0), max);
}
var FORGED_USER_FIELDS = [
  "password",
  "passwordHash",
  "password_history",
  "passwordHistory",
  "mfaEnabled",
  "mfa_enabled",
  "totpSecret",
  "pendingTotpSecret",
  "isApproved",
  "failedLoginAttempts",
  "lockedUntil",
  "resetRequested"
];
function sanitizeUserRows(rows, options = {}) {
  const safeRows = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const clean = { ...row };
    for (const key of FORGED_USER_FIELDS) delete clean[key];
    if (options.roleAuthorized) {
      clean.roleAuthorized = true;
    } else {
      if (clean.role !== void 0 && clean.role !== "Member") {
        clean.role = "Member";
      }
      delete clean.roleAuthorized;
    }
    safeRows.push(clean);
  }
  return safeRows;
}

// src/api/db.ts
function cleanOptionalSignedNumber(value, max = 1e9) {
  if (value === void 0 || value === null || value === "") return null;
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(parsed)) return null;
  return Math.min(Math.max(parsed, -max), max);
}
function cleanOptionalFundChannel(value) {
  if (value === void 0 || value === null || value === "") return null;
  return normalizeFundChannel(value);
}
var AUDITED_STATUSES = ["Unaudited", "Audited", "Flagged"];
var ASSIGNABLE_ROLE_VALUES = [
  "Vice_President",
  "Secretary",
  "Assistant_Secretary",
  "Board_Member",
  "Treasurer",
  "Assistant_Treasurer",
  "Auditor",
  "PIO",
  "Member"
];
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
var EGG_GRADE_CODE_BY_SIZE = {
  "Small": "small",
  "Medium": "medium",
  "Large": "large",
  "Extra Large (XL)": "xl",
  "Jumbo": "jumbo",
  "Cracked / Slightly Broken": "cracked"
};
function eggSizeToGradeCode(size) {
  const normalized = normalizeEggSize(size);
  return normalized ? EGG_GRADE_CODE_BY_SIZE[normalized] : null;
}
function inferIgpProjectType(name) {
  const lower = (name || "").toLowerCase();
  if (/poultry|rtl|manok|chicken|egg|layer/.test(lower)) return "poultry";
  if (/swine|hog|baboy|pig/.test(lower)) return "swine";
  if (/cattle|baka/.test(lower)) return "cattle";
  if (/goat|kanding|sheep|duck|itik|pato|carabao|kalabaw|rabbit|livestock|animal|broiler|quail|turkey|tilapia|fish/.test(lower)) return "livestock";
  if (/rental|lingkoranan|sako/.test(lower)) return "rental";
  if (/corn|rice|palay|vegetable|crop|coconut|banana|coffee|cacao|cassava|ginger|farm/.test(lower)) return "crop";
  return "other";
}
function igpProjectIdForName(name) {
  const slug = (name || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `igp-${(slug || "project").slice(0, 88)}`;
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
var ENTITY_TABLE_MAP = {
  user: "users",
  users: "users",
  officer: "users",
  officers: "users",
  member: "members",
  members: "members",
  pendingmember: "members",
  pendingmembers: "members",
  pending_member: "members",
  pending_members: "members",
  meeting: "meetings",
  meetings: "meetings",
  resolution: "resolutions",
  resolutions: "resolutions",
  transaction: "financial_transactions",
  transactions: "financial_transactions",
  financialtransaction: "financial_transactions",
  financialtransactions: "financial_transactions",
  financial_transaction: "financial_transactions",
  financial_transactions: "financial_transactions",
  announcement: "announcements",
  announcements: "announcements",
  product: "products",
  products: "products",
  activity: "activities",
  activities: "activities",
  inventory: "inventory",
  inventories: "inventory",
  achievement: "achievements",
  achievements: "achievements",
  fund: "organization_funds",
  funds: "organization_funds",
  organizationfund: "organization_funds",
  organizationfunds: "organization_funds",
  organization_fund: "organization_funds",
  organization_funds: "organization_funds",
  delegationrequest: "delegation_requests",
  delegationrequests: "delegation_requests",
  delegation_request: "delegation_requests",
  delegation_requests: "delegation_requests",
  membershippayment: "membership_payments",
  membershippayments: "membership_payments",
  membership_payment: "membership_payments",
  membership_payments: "membership_payments",
  afa_igp: "afa_igp",
  afaigp: "afa_igp",
  igp: "afa_igp",
  igp_expense: "afa_igp_expenses",
  igp_expenses: "afa_igp_expenses",
  igpexpense: "afa_igp_expenses",
  igpexpenses: "afa_igp_expenses",
  afa_igp_expense: "afa_igp_expenses",
  afa_igp_expenses: "afa_igp_expenses",
  igp_sale: "afa_igp_sales",
  igp_sales: "afa_igp_sales",
  igpsale: "afa_igp_sales",
  igpsales: "afa_igp_sales",
  afa_igp_sale: "afa_igp_sales",
  afa_igp_sales: "afa_igp_sales",
  mortality: "afa_igp_mortalities",
  mortalities: "afa_igp_mortalities",
  mortalitylog: "afa_igp_mortalities",
  mortalitylogs: "afa_igp_mortalities",
  afa_igp_mortality: "afa_igp_mortalities",
  afa_igp_mortalities: "afa_igp_mortalities",
  handler: "igp_project_handlers",
  handlers: "igp_project_handlers",
  projecthandler: "igp_project_handlers",
  projecthandlers: "igp_project_handlers",
  igp_project_handler: "igp_project_handlers",
  igp_project_handlers: "igp_project_handlers",
  systemlog: "system_logs",
  systemlogs: "system_logs",
  log: "system_logs",
  logs: "system_logs"
};
function lookupEntityTable(entity) {
  const lower = (entity || "").toLowerCase();
  const normalized = lower.replace(/[-_]/g, "");
  return ENTITY_TABLE_MAP[entity] || ENTITY_TABLE_MAP[lower] || ENTITY_TABLE_MAP[normalized];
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
async function saveEntity(client, rows, mapping) {
  const activeRows = rows.filter((row) => row?.id && !mapping.deletedIds.has(row.id));
  if (activeRows.length === 0) return;
  const dedupedById = /* @__PURE__ */ new Map();
  for (const row of activeRows) {
    dedupedById.set(String(row.id), row);
  }
  const uniqueRows = Array.from(dedupedById.values());
  const columns = ["id", ...mapping.fields.map(([column]) => column)];
  const colCount = columns.length;
  const updates = columns.slice(1).map(
    (column) => mapping.table === "users" && column === "password" ? `password = CASE WHEN EXCLUDED.password IS NOT NULL AND EXCLUDED.password != '' THEN EXCLUDED.password ELSE users.password END` : `${column} = EXCLUDED.${column}`
  );
  const batchSize = Math.max(1, Math.min(100, Math.floor(1e4 / Math.max(1, colCount))));
  for (let start = 0; start < uniqueRows.length; start += batchSize) {
    const batch = uniqueRows.slice(start, start + batchSize);
    const values = [];
    const valueTuples = [];
    for (const row of batch) {
      const rowValues = [row.id, ...mapping.fields.map(([, , transform]) => transform(row, row))];
      const placeholders = rowValues.map((val) => {
        values.push(val);
        return `$${values.length}`;
      });
      valueTuples.push(`(${placeholders.join(", ")})`);
    }
    const query = `INSERT INTO ${mapping.table} (${columns.join(", ")}) VALUES ${valueTuples.join(", ")} ON CONFLICT (id) DO UPDATE SET ${updates.join(", ")}`;
    await client.query(query, values);
  }
}
async function saveIgpExpenseSegments(client, expenses, defaultProduce) {
  const ids = [];
  for (const expense of expenses) {
    if (typeof expense?.id !== "string" || !expense.id.trim()) {
      throw new Error("Cannot sync IGP expense without a valid id");
    }
    const category = String(expense.category || "");
    const stage = String(expense.stage || "");
    const inferredProduce = stage === "RTL" || /rtl|poultry|chicken|egg/i.test(category) ? "Poultry Raising (RTL)" : /calf|cattle|baka/i.test(category) ? "Cattle Raising (Bakahan)" : /piglet|swine|hog|baboy/i.test(category) ? "Swine Raising (Baboyan)" : void 0;
    const produce = typeof expense.produce === "string" && expense.produce.trim() ? expense.produce.trim() : inferredProduce || defaultProduce || "Swine Raising (Baboyan)";
    ids.push(expense.id);
    await client.query(`
      INSERT INTO afa_igp_expenses(
                                              id, produce, date, category, quantity, description, amount, recorded_by, fund_source, fund_channel, stage, is_archived, archived_date, archived_by, archive_reason, expense_data
                                            )
  VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
      ON CONFLICT (id) DO UPDATE SET
  produce = EXCLUDED.produce,
    date = EXCLUDED.date,
    category = EXCLUDED.category,
    quantity = EXCLUDED.quantity,
    description = EXCLUDED.description,
    amount = EXCLUDED.amount,
    recorded_by = EXCLUDED.recorded_by,
    fund_source = EXCLUDED.fund_source,
    fund_channel = EXCLUDED.fund_channel,
    stage = EXCLUDED.stage,
    is_archived = EXCLUDED.is_archived,
    archived_date = EXCLUDED.archived_date,
    archived_by = EXCLUDED.archived_by,
    archive_reason = EXCLUDED.archive_reason,
    expense_data = EXCLUDED.expense_data;
  `, [
      expense.id,
      produce,
      expense.date || null,
      cleanText(expense.category, 200),
      expense.quantity == null ? null : Math.max(0, cleanNumber(expense.quantity)),
      cleanText(expense.description, 2e3),
      cleanNumber(expense.amount),
      cleanText(expense.recordedBy, 200),
      cleanText(expense.fundSource, 200),
      cleanOptionalFundChannel(expense.fundChannel),
      cleanText(expense.stage, 100),
      Boolean(expense.isArchived),
      cleanDateString(expense.archivedDate, 50),
      cleanText(expense.archivedBy, 200),
      cleanText(expense.archiveReason, 1e3),
      JSON.stringify(expense)
    ]);
  }
  await client.query(
    "DELETE FROM afa_igp_expenses WHERE NOT (id = ANY($1::varchar[])) AND COALESCE(is_archived, FALSE) = TRUE",
    [ids]
  );
}
async function saveIgpSales(client, sales) {
  const ids = [];
  for (const sale of sales) {
    if (typeof sale?.id !== "string" || !sale.id.trim()) {
      throw new Error("Cannot sync IGP sale without a valid id");
    }
    const produce = cleanText(sale.produce, 200) || "Unspecified";
    const cleanEggSize = normalizeEggSize(sale.eggSize) || null;
    ids.push(sale.id);
    await client.query(`
      INSERT INTO afa_igp_sales(
    id, produce, date, stage, quantity, revenue, recorded_by, fund_source, fund_channel, notes, egg_size, is_archived, archived_date, archived_by, archive_reason
  )
  VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
      ON CONFLICT (id) DO UPDATE SET
  produce = EXCLUDED.produce,
    date = EXCLUDED.date,
    stage = EXCLUDED.stage,
    quantity = EXCLUDED.quantity,
    revenue = EXCLUDED.revenue,
    recorded_by = EXCLUDED.recorded_by,
    fund_source = EXCLUDED.fund_source,
    fund_channel = EXCLUDED.fund_channel,
    notes = EXCLUDED.notes,
    egg_size = EXCLUDED.egg_size,
    is_archived = EXCLUDED.is_archived,
    archived_date = EXCLUDED.archived_date,
    archived_by = EXCLUDED.archived_by,
    archive_reason = EXCLUDED.archive_reason;
  `, [
      sale.id,
      produce,
      cleanDateString(sale.date, 50),
      cleanText(sale.stage, 100),
      Math.max(0, cleanNumber(sale.quantity)),
      cleanNumber(sale.revenue),
      cleanText(sale.recordedBy, 200),
      cleanText(sale.fundSource, 200),
      cleanOptionalFundChannel(sale.fundChannel),
      cleanText(sale.notes, 2e3),
      cleanEggSize,
      Boolean(sale.isArchived),
      cleanDateString(sale.archivedDate, 50),
      cleanText(sale.archivedBy, 200),
      cleanText(sale.archiveReason, 1e3)
    ]);
  }
  await client.query("DELETE FROM afa_igp_sales WHERE NOT (id = ANY($1::varchar[])) AND COALESCE(is_archived, FALSE) = TRUE", [ids]);
}
async function saveIgpLivestock(client, livestock) {
  const activeProduces = [];
  const activeStages = [];
  for (const inventory of livestock) {
    const produce = cleanText(inventory?.produce, 200);
    if (!produce) throw new Error("Cannot sync IGP livestock inventory without a produce name");
    const entries = Object.entries(inventory.stageBreakdown || {});
    for (const [stage, count] of entries) {
      const cleanStage = cleanText(stage, 100);
      if (!cleanStage) throw new Error(`Cannot sync IGP inventory for ${produce} with a blank stage`);
      const headCount = Math.max(0, Math.floor(cleanNumber(count)));
      activeProduces.push(produce);
      activeStages.push(cleanStage);
      await client.query(`
        INSERT INTO afa_igp_livestocks (produce, stage, head_count)
        VALUES ($1, $2, $3)
        ON CONFLICT (produce, stage) DO UPDATE SET
          head_count = EXCLUDED.head_count;
      `, [
        produce,
        cleanStage,
        headCount
      ]);
    }
  }
  if (activeProduces.length === 0) {
    await client.query("DELETE FROM afa_igp_livestocks");
  } else {
    await client.query(
      `DELETE FROM afa_igp_livestocks AS t
       WHERE NOT EXISTS (
         SELECT 1
         FROM unnest($1::varchar[], $2::varchar[]) AS active(produce, stage)
         WHERE active.produce = t.produce AND active.stage = t.stage
       )`,
      [activeProduces, activeStages]
    );
  }
}
async function saveIgpHarvests(client, harvests) {
  for (const harvest of harvests) {
    if (typeof harvest?.id !== "string" || !harvest.id.trim()) {
      throw new Error("Cannot sync IGP harvest without a valid id");
    }
    const collectedBy = cleanText(harvest.collectedBy, 200);
    if (!collectedBy) throw new Error(`Cannot sync IGP harvest ${harvest.id} without a collector`);
    const cleanBreakdown = sanitizeEggSizeBreakdown(harvest.sizeBreakdown);
    const hasBreakdown = Boolean(cleanBreakdown);
    const smallCount = Math.max(0, Math.floor(Number(cleanBreakdown?.["Small"] || 0)));
    const mediumCount = Math.max(0, Math.floor(Number(cleanBreakdown?.["Medium"] || 0)));
    const largeCount = Math.max(0, Math.floor(Number(cleanBreakdown?.["Large"] || 0)));
    const xlCount = Math.max(0, Math.floor(Number(cleanBreakdown?.["Extra Large (XL)"] || 0)));
    const jumboCount = Math.max(0, Math.floor(Number(cleanBreakdown?.["Jumbo"] || 0)));
    const crackedCount = Math.max(0, Math.floor(Number(cleanBreakdown?.["Cracked / Slightly Broken"] || 0)));
    await client.query(`
      INSERT INTO afa_igp_harvests(
    id, produce, date, time, collected_by, egg_count,
    small_count, medium_count, large_count, xl_count, jumbo_count, cracked_count,
    notes, status,
    audited_by, audited_date, audit_remarks, signed_by, signed_date, signature_remarks
  )
  VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
      ON CONFLICT (id) DO UPDATE SET
  produce = COALESCE(EXCLUDED.produce, afa_igp_harvests.produce),
    date = EXCLUDED.date,
    time = EXCLUDED.time,
    collected_by = EXCLUDED.collected_by,
    egg_count = EXCLUDED.egg_count,
    small_count = CASE WHEN $21::boolean THEN EXCLUDED.small_count ELSE afa_igp_harvests.small_count END,
    medium_count = CASE WHEN $21::boolean THEN EXCLUDED.medium_count ELSE afa_igp_harvests.medium_count END,
    large_count = CASE WHEN $21::boolean THEN EXCLUDED.large_count ELSE afa_igp_harvests.large_count END,
    xl_count = CASE WHEN $21::boolean THEN EXCLUDED.xl_count ELSE afa_igp_harvests.xl_count END,
    jumbo_count = CASE WHEN $21::boolean THEN EXCLUDED.jumbo_count ELSE afa_igp_harvests.jumbo_count END,
    cracked_count = CASE WHEN $21::boolean THEN EXCLUDED.cracked_count ELSE afa_igp_harvests.cracked_count END,
    notes = EXCLUDED.notes,
    status = EXCLUDED.status,
    audited_by = EXCLUDED.audited_by,
    audited_date = EXCLUDED.audited_date,
    audit_remarks = EXCLUDED.audit_remarks,
    signed_by = EXCLUDED.signed_by,
    signed_date = EXCLUDED.signed_date,
    signature_remarks = EXCLUDED.signature_remarks;
  `, [
      harvest.id,
      cleanText(harvest.produce, 200),
      cleanDateString(harvest.date, 50),
      cleanText(harvest.time, 50),
      collectedBy,
      Math.max(0, Math.floor(cleanNumber(harvest.eggCount))),
      smallCount,
      mediumCount,
      largeCount,
      xlCount,
      jumboCount,
      crackedCount,
      cleanText(harvest.notes, 2e3),
      cleanText(harvest.status, 50) || "Pending Audit",
      cleanText(harvest.auditedBy, 200),
      cleanDateString(harvest.auditedDate, 50),
      cleanText(harvest.auditRemarks, 2e3),
      cleanText(harvest.signedBy, 200),
      cleanDateString(harvest.signedDate, 50),
      cleanText(harvest.signatureRemarks, 2e3),
      hasBreakdown
    ]);
    if (hasBreakdown && cleanBreakdown) {
      await syncIgpHarvestGrades(client, harvest.id, cleanBreakdown);
    }
  }
}
async function syncIgpProjects(client, produces, closedYears) {
  const cleanProduces = Array.from(
    new Set(
      (Array.isArray(produces) ? produces : []).map((p) => cleanText(p, 200)).filter((p) => Boolean(p))
    )
  );
  for (const name of cleanProduces) {
    const projectType = inferIgpProjectType(name);
    await client.query(`
      INSERT INTO igp_projects(id, name, project_type, is_active)
      VALUES($1, $2, $3, TRUE)
      ON CONFLICT DO NOTHING;
    `, [igpProjectIdForName(name), name, projectType]);
    await client.query(
      "UPDATE igp_projects SET project_type = $2, is_active = TRUE WHERE lower(trim(name)) = lower(trim($1));",
      [name, projectType]
    );
  }
  if (cleanProduces.length > 0) {
    await client.query(
      "UPDATE igp_projects SET is_active = (name = ANY($1::text[]))",
      [cleanProduces]
    );
  }
  if (Array.isArray(closedYears)) {
    const cleanYears = Array.from(
      new Set(
        closedYears.map((y) => Math.floor(cleanNumber(y))).filter((y) => y >= 2e3 && y <= 2100)
      )
    );
    for (const year of cleanYears) {
      await client.query(
        "INSERT INTO igp_closed_years(year) VALUES($1) ON CONFLICT (year) DO NOTHING;",
        [year]
      );
    }
    await client.query(
      "DELETE FROM igp_closed_years WHERE NOT (year = ANY($1::int[]))",
      [cleanYears]
    );
  }
}
async function syncIgpHarvestGrades(client, harvestId, cleanBreakdown) {
  await client.query("DELETE FROM afa_igp_harvest_grades WHERE harvest_id = $1", [harvestId]);
  const gradeCodes = [];
  const quantities = [];
  for (const [size, rawQty] of Object.entries(cleanBreakdown)) {
    const gradeCode = eggSizeToGradeCode(size);
    const qty = Math.max(0, Math.floor(Number(rawQty) || 0));
    if (!gradeCode || qty <= 0) continue;
    gradeCodes.push(gradeCode);
    quantities.push(qty);
  }
  if (gradeCodes.length > 0) {
    await client.query(`
      INSERT INTO afa_igp_harvest_grades(harvest_id, grade_code, quantity)
      SELECT $1, g, q FROM unnest($2::varchar[], $3::int[]) AS t(g, q)
      ON CONFLICT (harvest_id, grade_code) DO UPDATE SET quantity = EXCLUDED.quantity;
    `, [harvestId, gradeCodes, quantities]);
  }
}
async function syncProductGradePrices(client, productId, cleanSizePrices) {
  await client.query("DELETE FROM product_grade_prices WHERE product_id = $1", [productId]);
  if (!cleanSizePrices) return;
  const gradeCodes = [];
  const prices = [];
  for (const [size, rawPrice] of Object.entries(cleanSizePrices)) {
    const gradeCode = eggSizeToGradeCode(size);
    const price = Number(rawPrice);
    if (!gradeCode || !Number.isFinite(price) || price <= 0) continue;
    gradeCodes.push(gradeCode);
    prices.push(price);
  }
  if (gradeCodes.length > 0) {
    await client.query(`
      INSERT INTO product_grade_prices(product_id, grade_code, price)
      SELECT $1, g, p FROM unnest($2::varchar[], $3::numeric[]) AS t(g, p)
      ON CONFLICT (product_id, grade_code) DO UPDATE SET price = EXCLUDED.price;
    `, [productId, gradeCodes, prices]);
  }
}
async function syncFundOpenings(client, fund) {
  const initFcct = cleanOptionalSignedNumber(fund.initialFcct);
  const initCash = cleanOptionalSignedNumber(fund.initialCash);
  const initColl = cleanOptionalSignedNumber(fund.initialCollectibles);
  const hasSplit = initFcct !== null || initCash !== null || initColl !== null;
  const channels = ["fcct", "cash", "collectibles"];
  const amounts = hasSplit ? [initFcct ?? 0, initCash ?? 0, initColl ?? 0] : [0, cleanNumber(getInitialFund(fund)), 0];
  await client.query(`
    INSERT INTO organization_fund_openings(fund_id, channel_code, opening_amount)
    SELECT $1, c, a FROM unnest($2::varchar[], $3::numeric[]) AS t(c, a)
    ON CONFLICT (fund_id, channel_code) DO UPDATE SET opening_amount = EXCLUDED.opening_amount;
  `, [fund.id, channels, amounts]);
}
async function syncBulkMemberCrops(client, members, deletedMemberIds) {
  const memberIds = [];
  const cropMemberIds = [];
  const cropNames = [];
  for (const m of members) {
    if (!m?.id || deletedMemberIds.has(m.id) || m.primaryCrops === void 0) continue;
    memberIds.push(m.id);
    for (const crop of Array.from(new Set(cleanTextList(m.primaryCrops)))) {
      cropMemberIds.push(m.id);
      cropNames.push(crop);
    }
  }
  if (memberIds.length === 0) return;
  await client.query("DELETE FROM member_crops WHERE member_id = ANY($1::varchar[])", [memberIds]);
  if (cropMemberIds.length > 0) {
    await client.query(`
      INSERT INTO member_crops(member_id, crop_name)
      SELECT m, c FROM unnest($1::varchar[], $2::text[]) AS t(m, c)
      ON CONFLICT DO NOTHING;
    `, [cropMemberIds, cropNames]);
  }
}
async function syncMemberAffiliations(client, memberId, affiliations) {
  if (!Array.isArray(affiliations)) return;
  await client.query("DELETE FROM member_affiliations WHERE member_id = $1", [memberId]);
  const ids = [];
  const names = [];
  const idNumbers = [];
  const affTypes = [];
  for (let idx = 0; idx < affiliations.length; idx++) {
    const raw = affiliations[idx];
    const name = typeof raw === "string" ? cleanText(raw, 200) : cleanText(raw?.name, 200);
    if (!name) continue;
    ids.push((typeof raw === "object" && raw !== null ? cleanText(raw.id, 100) : null) || `${memberId}-aff-${idx + 1}`);
    names.push(name);
    idNumbers.push(typeof raw === "object" && raw !== null ? cleanText(raw.idNumber, 100) : null);
    affTypes.push(typeof raw === "object" && raw !== null ? cleanText(raw.type, 80) : null);
  }
  if (ids.length > 0) {
    await client.query(`
      INSERT INTO member_affiliations(id, member_id, name, id_number, affiliation_type)
      SELECT id, $1, n, idn, at FROM unnest($2::varchar[], $3::text[], $4::varchar[], $5::varchar[]) AS t(id, n, idn, at)
      ON CONFLICT (id) DO UPDATE SET
        member_id = EXCLUDED.member_id,
        name = EXCLUDED.name,
        id_number = EXCLUDED.id_number,
        affiliation_type = EXCLUDED.affiliation_type;
    `, [memberId, ids, names, idNumbers, affTypes]);
  }
}
async function syncMeetingAttendance(client, meetingId, attendanceRecord) {
  if (!attendanceRecord || typeof attendanceRecord !== "object" || Array.isArray(attendanceRecord)) return;
  const entries = Object.entries(attendanceRecord);
  await client.query("DELETE FROM meeting_attendance WHERE meeting_id = $1", [meetingId]);
  const memberIds = [];
  const statuses = [];
  for (const [rawMemberId, rawStatus] of entries) {
    const memberId = cleanText(rawMemberId, 100);
    if (!memberId) continue;
    memberIds.push(memberId);
    statuses.push(rawStatus === "Absent" || rawStatus === "Excused" ? rawStatus : "Present");
  }
  if (memberIds.length > 0) {
    await client.query(`
      INSERT INTO meeting_attendance(meeting_id, member_id, attendance_status)
      SELECT $1, m, s FROM unnest($2::varchar[], $3::varchar[]) AS t(m, s)
      ON CONFLICT (meeting_id, member_id) DO UPDATE SET attendance_status = EXCLUDED.attendance_status;
    `, [meetingId, memberIds, statuses]);
  }
}
async function syncDelegationRequestScopes(client, requestId, scopes) {
  if (!Array.isArray(scopes)) return;
  const cleanScopes = Array.from(
    new Set(
      scopes.map((s) => cleanText(s, 60)).filter((s) => Boolean(s))
    )
  );
  await client.query("DELETE FROM delegation_request_scopes WHERE request_id = $1", [requestId]);
  if (cleanScopes.length > 0) {
    await client.query(`
      INSERT INTO delegation_request_scopes(request_id, scope)
      SELECT $1, s FROM unnest($2::varchar[]) AS t(s)
      ON CONFLICT DO NOTHING;
    `, [requestId, cleanScopes]);
  }
}
async function syncFinancialAuditChildren(client, auditId, params) {
  if (params.primaryImg || params.extraImgs.length > 0) {
    await client.query("DELETE FROM financial_audit_receipts WHERE audit_id = $1", [auditId]);
    if (params.primaryImg) {
      await client.query(`
        INSERT INTO financial_audit_receipts(id, audit_id, receipt_number, image_url, receipt_hash, is_primary, submitted_by, submitted_date)
        VALUES($1, $2, $3, $4, $5, TRUE, $6, $7)
        ON CONFLICT (id) DO UPDATE SET
          receipt_number = EXCLUDED.receipt_number,
          image_url = EXCLUDED.image_url,
          receipt_hash = EXCLUDED.receipt_hash,
          submitted_by = EXCLUDED.submitted_by,
          submitted_date = EXCLUDED.submitted_date;
      `, [
        `${auditId}-primary`,
        auditId,
        params.receiptNumber,
        params.primaryImg,
        params.receiptHash,
        params.submittedBy,
        params.submittedDate
      ]);
    }
    for (let i = 0; i < params.extraImgs.length; i++) {
      await client.query(`
        INSERT INTO financial_audit_receipts(id, audit_id, receipt_number, image_url, receipt_hash, is_primary, submitted_by, submitted_date)
        VALUES($1, $2, $3, $4, NULL, FALSE, $5, $6)
        ON CONFLICT (id) DO UPDATE SET
          image_url = EXCLUDED.image_url,
          submitted_by = EXCLUDED.submitted_by,
          submitted_date = EXCLUDED.submitted_date;
      `, [
        `${auditId}-extra-${i + 1}`,
        auditId,
        params.receiptNumber,
        params.extraImgs[i],
        params.submittedBy,
        params.submittedDate
      ]);
    }
  }
  if (params.checklist && typeof params.checklist === "object" && !Array.isArray(params.checklist)) {
    for (const [key, value] of Object.entries(params.checklist)) {
      const cleanKey = cleanText(key, 100);
      if (!cleanKey) continue;
      await client.query(`
        INSERT INTO financial_audit_checklist_items(audit_id, item_key, is_checked)
        VALUES($1, $2, $3)
        ON CONFLICT (audit_id, item_key) DO UPDATE SET is_checked = EXCLUDED.is_checked;
      `, [auditId, cleanKey, Boolean(value)]);
    }
  }
}
async function syncMembershipYearRoster(client, year, listedMembers, unpaidMemberIds) {
  if (Array.isArray(listedMembers)) {
    for (const entry of listedMembers) {
      const memberId = cleanText(entry?.memberId, 100);
      if (!memberId) continue;
      await client.query(`
        INSERT INTO membership_year_roster(
          year, member_id, member_name_snapshot, member_id_number_snapshot, farm_location_snapshot, amount_paid, date_paid, is_paid
        )
        VALUES($1, $2, $3, $4, $5, $6, $7, TRUE)
        ON CONFLICT (year, member_id) DO NOTHING;
      `, [
        year,
        memberId,
        cleanText(entry?.name, 200),
        cleanText(entry?.memberIdNumber, 100),
        cleanText(entry?.farmLocation, 200),
        cleanNumber(entry?.amountPaid),
        cleanDateString(entry?.datePaid, 50)
      ]);
    }
  }
  if (Array.isArray(unpaidMemberIds)) {
    for (const rawId of unpaidMemberIds) {
      const memberId = cleanText(rawId, 100);
      if (!memberId) continue;
      await client.query(`
        INSERT INTO membership_year_roster(year, member_id, is_paid)
        VALUES($1, $2, FALSE)
        ON CONFLICT (year, member_id) DO NOTHING;
      `, [year, memberId]);
    }
  }
}
async function saveIgpMortalities(client, mortalities) {
  const ids = [];
  const produces = [];
  const stages = [];
  const dates = [];
  const quantities = [];
  const causes = [];
  const notesList = [];
  const recordedBys = [];
  for (const entry of mortalities) {
    if (typeof entry?.id !== "string" || !entry.id.trim()) {
      throw new Error("Cannot sync IGP mortality log without a valid id");
    }
    const produce = cleanText(entry.produce, 200) || "Poultry Raising (RTL)";
    const qty = Math.max(0, Math.floor(cleanNumber(entry.quantity)));
    if (qty <= 0) continue;
    ids.push(entry.id);
    produces.push(produce);
    stages.push(cleanText(entry.stage, 100) || "General");
    dates.push(cleanDateString(entry.date, 50));
    quantities.push(qty);
    causes.push(cleanText(entry.cause, 200));
    notesList.push(cleanText(entry.notes, 2e3));
    recordedBys.push(cleanText(entry.recordedBy, 200) || "Officer");
  }
  if (ids.length === 0) return;
  await client.query(`
    INSERT INTO afa_igp_mortalities(
      id, produce, stage, date, quantity, cause, notes, recorded_by
    )
    SELECT * FROM unnest(
      $1::varchar[], $2::text[], $3::text[], $4::varchar[],
      $5::integer[], $6::text[], $7::text[], $8::text[]
    )
    ON CONFLICT (id) DO NOTHING;
  `, [ids, produces, stages, dates, quantities, causes, notesList, recordedBys]);
}
async function saveIgpProjectHandlers(client, handlers) {
  const ids = [];
  for (const entry of handlers) {
    if (typeof entry?.id !== "string" || !entry.id.trim()) {
      throw new Error("Cannot sync IGP project handler without a valid id");
    }
    const produce = cleanText(entry.produce, 200);
    const memberId = cleanText(entry.memberId, 100);
    if (!produce || !memberId) continue;
    ids.push(entry.id);
    await client.query(`
      INSERT INTO igp_project_handlers(
        id, produce, member_id, member_name, role_label, assigned_date, status, assigned_by, notes,
        is_archived, archived_date, archived_by, archive_reason
      )
      SELECT
        $1::varchar, $2::text, $3::varchar, $4::text, $5::varchar,
        $6::varchar, $7::varchar, $8::text, $9::text,
        $10::boolean, $11::varchar, $12::text, $13::text
      WHERE EXISTS (SELECT 1 FROM members WHERE id = $3::varchar)
      ON CONFLICT (id) DO UPDATE SET
        produce = EXCLUDED.produce,
        member_id = EXCLUDED.member_id,
        member_name = EXCLUDED.member_name,
        role_label = EXCLUDED.role_label,
        assigned_date = EXCLUDED.assigned_date,
        status = EXCLUDED.status,
        assigned_by = EXCLUDED.assigned_by,
        notes = EXCLUDED.notes,
        is_archived = EXCLUDED.is_archived,
        archived_date = EXCLUDED.archived_date,
        archived_by = EXCLUDED.archived_by,
        archive_reason = EXCLUDED.archive_reason;
    `, [
      entry.id,
      produce,
      memberId,
      cleanText(entry.memberName, 200) || "Member",
      cleanText(entry.roleLabel, 80) || "Handler",
      cleanDateString(entry.assignedDate, 50),
      entry.status === "Inactive" ? "Inactive" : "Active",
      cleanText(entry.assignedBy, 200),
      cleanText(entry.notes, 1e3),
      Boolean(entry.isArchived),
      cleanDateString(entry.archivedDate, 50),
      cleanText(entry.archivedBy, 200),
      cleanText(entry.archiveReason, 1e3)
    ]);
  }
  await client.query("DELETE FROM igp_project_handlers WHERE NOT (id = ANY($1::varchar[])) AND COALESCE(is_archived, FALSE) = TRUE", [ids]);
}
async function saveFullStateToPostgres(pool, state) {
  console.log("[DB DEBUG] saveFullStateToPostgres called");
  console.log("[DB DEBUG] State keys:", Object.keys(state || {}));
  await ensureDatabaseSchema(pool);
  const client = await pool.connect();
  try {
    console.log("[DB DEBUG] Starting transaction...");
    await client.query("BEGIN");
    await client.query("SET LOCAL statement_timeout = '30s'; SET LOCAL lock_timeout = '10s';");
    const deletedUserIds = /* @__PURE__ */ new Set();
    const deletedMemberIds = /* @__PURE__ */ new Set();
    const deletedPendingMemberIds = /* @__PURE__ */ new Set();
    const deletedMeetingIds = /* @__PURE__ */ new Set();
    const deletedResolutionIds = /* @__PURE__ */ new Set();
    const deletedTxIds = /* @__PURE__ */ new Set();
    const deletedAnnouncementIds = /* @__PURE__ */ new Set();
    const deletedProductIds = /* @__PURE__ */ new Set();
    const deletedInventoryIds = /* @__PURE__ */ new Set();
    const deletedActivityIds = /* @__PURE__ */ new Set();
    const deletedAchievementIds = /* @__PURE__ */ new Set();
    const deletedFundIds = /* @__PURE__ */ new Set();
    const deletedDelegationIds = /* @__PURE__ */ new Set();
    const deletedMembershipPaymentIds = /* @__PURE__ */ new Set();
    if (state.deletedIds && typeof state.deletedIds === "object") {
      const d = state.deletedIds;
      if (Array.isArray(d.users) && d.users.length > 0) {
        d.users.forEach((id) => deletedUserIds.add(id));
        await client.query("DELETE FROM users WHERE id = ANY($1)", [d.users]);
        console.log("[DB DELETE] Batch deleted users:", d.users);
      }
      if (Array.isArray(d.members) && d.members.length > 0) {
        d.members.forEach((id) => {
          deletedMemberIds.add(id);
          deletedUserIds.add(id);
        });
        await client.query(
          `DELETE FROM users
           WHERE lower(replace(role, ' ', '_')) = 'member'
             AND (id = ANY($1) OR member_id = ANY($1))`,
          [d.members]
        );
        await client.query("DELETE FROM members WHERE id = ANY($1)", [d.members]);
        console.log("[DB DELETE] Batch deleted members:", d.members);
      }
      const pms = d.pendingMembers || d.pending_members;
      if (Array.isArray(pms) && pms.length > 0) {
        const promotedIds = new Set(
          Array.isArray(state.members) ? state.members.map((m) => typeof m?.id === "string" ? m.id.trim() : "").filter(Boolean) : []
        );
        const rejectedPmIds = pms.filter((id) => !promotedIds.has(String(id || "").trim()));
        pms.forEach((id) => {
          deletedPendingMemberIds.add(id);
          if (!promotedIds.has(String(id || "").trim())) {
            deletedUserIds.add(id);
          }
        });
        if (rejectedPmIds.length > 0) {
          await client.query(
            `DELETE FROM users
             WHERE lower(replace(role, ' ', '_')) = 'member'
               AND (id = ANY($1) OR member_id = ANY($1))`,
            [rejectedPmIds]
          );
          await client.query(
            `DELETE FROM members
             WHERE id = ANY($1)
               AND COALESCE(registration_status, 'Confirmed') <> 'Confirmed'`,
            [rejectedPmIds]
          );
        }
        console.log("[DB DELETE] Batch deleted rejected pending members:", rejectedPmIds);
      }
      if (Array.isArray(d.meetings) && d.meetings.length > 0) {
        d.meetings.forEach((id) => deletedMeetingIds.add(id));
        await client.query("DELETE FROM meetings WHERE id = ANY($1)", [d.meetings]);
        console.log("[DB DELETE] Batch deleted meetings:", d.meetings);
      }
      if (Array.isArray(d.resolutions) && d.resolutions.length > 0) {
        d.resolutions.forEach((id) => deletedResolutionIds.add(id));
        await client.query("DELETE FROM resolutions WHERE id = ANY($1)", [d.resolutions]);
        console.log("[DB DELETE] Batch deleted resolutions:", d.resolutions);
      }
      const txs = d.financialTransactions || d.transactions;
      if (Array.isArray(txs) && txs.length > 0) {
        txs.forEach((id) => deletedTxIds.add(id));
        await client.query("DELETE FROM financial_transactions WHERE id = ANY($1)", [txs]);
        console.log("[DB DELETE] Batch deleted transactions:", txs);
      }
      if (Array.isArray(d.announcements) && d.announcements.length > 0) {
        d.announcements.forEach((id) => deletedAnnouncementIds.add(id));
        await client.query("DELETE FROM announcements WHERE id = ANY($1)", [d.announcements]);
        console.log("[DB DELETE] Batch deleted announcements:", d.announcements);
      }
      if (Array.isArray(d.products) && d.products.length > 0) {
        d.products.forEach((id) => deletedProductIds.add(id));
        await client.query("DELETE FROM products WHERE id = ANY($1)", [d.products]);
        console.log("[DB DELETE] Batch deleted products:", d.products);
      }
      if (Array.isArray(d.inventory) && d.inventory.length > 0) {
        d.inventory.forEach((id) => deletedInventoryIds.add(id));
        await client.query("DELETE FROM inventory WHERE id = ANY($1)", [d.inventory]);
        console.log("[DB DELETE] Batch deleted inventory records:", d.inventory);
      }
      if (Array.isArray(d.activities) && d.activities.length > 0) {
        d.activities.forEach((id) => deletedActivityIds.add(id));
        await client.query("DELETE FROM activities WHERE id = ANY($1)", [d.activities]);
        console.log("[DB DELETE] Batch deleted activities:", d.activities);
      }
      if (Array.isArray(d.achievements) && d.achievements.length > 0) {
        d.achievements.forEach((id) => deletedAchievementIds.add(id));
        await client.query("DELETE FROM achievements WHERE id = ANY($1)", [d.achievements]);
      }
      const funds = d.funds || d.organizationFunds;
      if (Array.isArray(funds) && funds.length > 0) {
        funds.forEach((id) => deletedFundIds.add(id));
        await client.query("DELETE FROM organization_funds WHERE id = ANY($1)", [funds]);
        console.log("[DB DELETE] Batch deleted funds:", funds);
      }
      const dels = d.delegationRequests || d.delegation_requests;
      if (Array.isArray(dels) && dels.length > 0) {
        dels.forEach((id) => deletedDelegationIds.add(id));
        await client.query("DELETE FROM delegation_requests WHERE id = ANY($1)", [dels]);
      }
      const mps = d.membershipPayments || d.membership_payments;
      if (Array.isArray(mps) && mps.length > 0) {
        mps.forEach((id) => deletedMembershipPaymentIds.add(id));
        await client.query("DELETE FROM membership_payments WHERE id = ANY($1)", [mps]);
      }
    }
    for (const memberId of [...deletedMemberIds, ...Array.isArray(state.deletedIds?.members) ? state.deletedIds.members : []]) {
      await client.query("DELETE FROM membership_payments WHERE member_id = $1", [memberId]);
    }
    if (state.deleteItem && state.deleteItem.entity && state.deleteItem.id) {
      const tbl = lookupEntityTable(state.deleteItem.entity);
      if (tbl) {
        if (tbl === "members") {
          deletedMemberIds.add(state.deleteItem.id);
          deletedPendingMemberIds.add(state.deleteItem.id);
          deletedUserIds.add(state.deleteItem.id);
          await client.query(
            `DELETE FROM users
             WHERE lower(replace(role, ' ', '_')) = 'member'
               AND (id = $1 OR member_id = $1)`,
            [state.deleteItem.id]
          );
        }
        await client.query(`DELETE FROM ${tbl} WHERE id = $1`, [state.deleteItem.id]);
        if (tbl === "users") deletedUserIds.add(state.deleteItem.id);
        if (tbl === "meetings") deletedMeetingIds.add(state.deleteItem.id);
        if (tbl === "resolutions") deletedResolutionIds.add(state.deleteItem.id);
        if (tbl === "financial_transactions") deletedTxIds.add(state.deleteItem.id);
        if (tbl === "announcements") deletedAnnouncementIds.add(state.deleteItem.id);
        if (tbl === "products") deletedProductIds.add(state.deleteItem.id);
        if (tbl === "inventory") deletedInventoryIds.add(state.deleteItem.id);
        if (tbl === "activities") deletedActivityIds.add(state.deleteItem.id);
        if (tbl === "achievements") deletedAchievementIds.add(state.deleteItem.id);
        if (tbl === "organization_funds") deletedFundIds.add(state.deleteItem.id);
        if (tbl === "delegation_requests") deletedDelegationIds.add(state.deleteItem.id);
        if (tbl === "membership_payments") deletedMembershipPaymentIds.add(state.deleteItem.id);
        if (tbl === "members") await client.query("DELETE FROM membership_payments WHERE member_id = $1", [state.deleteItem.id]);
        console.log(`[DB DELETE] Single deleted ${tbl} ID: ${state.deleteItem.id} `);
      }
    }
    if (state.users && Array.isArray(state.users)) {
      const seenUsernames = /* @__PURE__ */ new Set();
      const seenUserIds = /* @__PURE__ */ new Set();
      const activeUsers = state.users.filter((u) => {
        if (!u || typeof u.username !== "string" || !u.username.trim()) return false;
        const uid = typeof u.id === "string" ? u.id.trim() : "";
        if (uid && deletedUserIds.has(uid)) return false;
        const uname = u.username.trim().toLowerCase();
        if (seenUsernames.has(uname) || uid && seenUserIds.has(uid)) return false;
        seenUsernames.add(uname);
        if (uid) seenUserIds.add(uid);
        return true;
      });
      console.log("[DB DEBUG] Saving", activeUsers.length, "users...");
      for (const u of activeUsers) {
        if (!u || typeof u.username !== "string" || !u.username.trim()) continue;
        const cleanUsername = String(u.username).trim().toLowerCase().slice(0, 100);
        const rowId = typeof u.id === "string" && u.id.trim() ? u.id.trim() : void 0;
        const existingRow = await client.query(
          rowId ? "SELECT id, role FROM users WHERE lower(username) = lower($1) OR id = $2 ORDER BY (lower(username) = lower($1)) DESC LIMIT 1" : "SELECT id, role FROM users WHERE lower(username) = lower($1) LIMIT 1",
          rowId ? [cleanUsername, rowId] : [cleanUsername]
        );
        const existingRole = existingRow.rows[0]?.role;
        const targetId = existingRow.rows[0]?.id || void 0;
        const isNewAccount = !targetId;
        const incomingRole = u.roleAuthorized === true && ASSIGNABLE_ROLE_VALUES.includes(String(u.role)) ? String(u.role) : "Member";
        const isCurrentPresident = existingRole && existingRole.toLowerCase() === "president";
        const targetRole = isCurrentPresident && incomingRole.toLowerCase() !== "president" ? existingRole : isNewAccount ? incomingRole : u.roleAuthorized === true ? incomingRole : existingRole || "Member";
        const isApproved = false;
        const cleanName = cleanText(u.name, 200) || cleanUsername;
        let resolvedId = targetId || rowId;
        if (!resolvedId) {
          console.warn("[Cloud DB Push] Skipping user row without a resolvable account id:", cleanUsername);
          continue;
        }
        const resolvedMemberId = typeof u.memberId === "string" && u.memberId.trim() ? u.memberId.trim() : resolvedId;
        const incomingPendingList = Array.isArray(state.pendingMembers || state.pending_members) ? state.pendingMembers || state.pending_members : [];
        const matchedPending = incomingPendingList.find(
          (pm) => pm?.id && (String(pm.id).trim() === resolvedMemberId || String(pm.id).trim() === resolvedId)
        );
        const userMemberIdNum = cleanText(u.memberIdNumber, 100);
        const userHasIssuedId = Boolean(
          userMemberIdNum && userMemberIdNum.trim() !== "" && !/^pending\b/i.test(userMemberIdNum.trim())
        );
        const isMemberAccount = targetRole.trim().toLowerCase().replace(/\s+/g, "_") === "member";
        const initialRegStatus = matchedPending ? matchedPending.registrationStatus === "Awaiting Treasurer Fee" ? "Awaiting Treasurer Fee" : "Pending Secretary Approval" : isMemberAccount && !userHasIssuedId && u.status === "Inactive" ? "Awaiting Treasurer Fee" : "Confirmed";
        const initialMemberStatus = initialRegStatus === "Confirmed" ? u.status === "Inactive" ? "Inactive" : "Active" : "Inactive";
        await client.query(`
          INSERT INTO members(
            id, name, farm_location, primary_crops, contact_number, status, joined_date,
            member_id_number, rsbsa_number, is_rsbsa_registered, avatar_url, registration_status
          )
          VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
          ON CONFLICT (id) DO UPDATE SET
            avatar_url = CASE WHEN $13::boolean THEN EXCLUDED.avatar_url ELSE members.avatar_url END;
        `, [
          resolvedMemberId,
          cleanName,
          cleanText(u.farmLocation, 200),
          cleanTextList(u.primaryCrops),
          cleanText(u.contactNumber, 50),
          initialMemberStatus,
          cleanDateString(u.joinedDate, 50),
          userMemberIdNum,
          cleanText(u.rsbsaNumber, 100),
          Boolean(u.isRsbsaRegistered),
          safeImageUrl(u.avatarUrl),
          initialRegStatus,
          "avatarUrl" in u
        ]);
        const userCanBeArchived = !isCurrentPresident && targetRole.toLowerCase() !== "president";
        const userArchived = userCanBeArchived ? Boolean(u.isArchived) : false;
        await client.query(`
          INSERT INTO users(id, member_id, username, password, role, is_approved, mfa_enabled, is_archived, archived_date, archived_by, archive_reason)
          VALUES($1, $2, $3, $4, $5, $6, $7, $9, $10, $11, $12)
          ON CONFLICT (id) DO UPDATE SET
            member_id = COALESCE(users.member_id, EXCLUDED.member_id),
            username = CASE
              WHEN EXISTS (SELECT 1 FROM users u2 WHERE lower(u2.username) = lower(EXCLUDED.username) AND u2.id <> users.id)
                THEN users.username
              ELSE EXCLUDED.username
            END,
            role = CASE WHEN $8::boolean THEN EXCLUDED.role ELSE users.role END,
            mfa_enabled = COALESCE(users.mfa_enabled, EXCLUDED.mfa_enabled),
            is_archived = CASE WHEN lower(replace(users.role, ' ', '_')) = 'president' THEN FALSE ELSE EXCLUDED.is_archived END,
            archived_date = CASE WHEN lower(replace(users.role, ' ', '_')) = 'president' THEN NULL ELSE EXCLUDED.archived_date END,
            archived_by = CASE WHEN lower(replace(users.role, ' ', '_')) = 'president' THEN NULL ELSE EXCLUDED.archived_by END,
            archive_reason = CASE WHEN lower(replace(users.role, ' ', '_')) = 'president' THEN NULL ELSE EXCLUDED.archive_reason END;
        `, [
          resolvedId,
          resolvedMemberId,
          cleanUsername,
          "",
          targetRole,
          isApproved,
          // MFA is enabled by enrollment only (auth endpoints), never by a sync row.
          false,
          !isNewAccount && u.roleAuthorized === true,
          userArchived,
          userArchived ? cleanDateString(u.archivedDate, 50) : null,
          userArchived ? cleanText(u.archivedBy, 200) : null,
          userArchived ? cleanText(u.archiveReason, 1e3) : null
        ]);
      }
      console.log("[DB DEBUG] Users saved");
    }
    if (state.members && Array.isArray(state.members)) {
      const dedupedMembers = /* @__PURE__ */ new Map();
      for (const m of state.members) {
        if (!m || typeof m.id !== "string" || !m.id || deletedMemberIds.has(m.id)) continue;
        if (!cleanText(m.name, 200)) continue;
        dedupedMembers.set(m.id, m);
      }
      const activeMembers = Array.from(dedupedMembers.values()).sort((a, b) => String(a.id).localeCompare(String(b.id)));
      console.log("[DB DEBUG] Saving", activeMembers.length, "members...");
      const MEMBER_BATCH_SIZE = 100;
      for (let start = 0; start < activeMembers.length; start += MEMBER_BATCH_SIZE) {
        const batch = activeMembers.slice(start, start + MEMBER_BATCH_SIZE);
        const values = [];
        const tuples = [];
        for (const m of batch) {
          const memberName = cleanText(m.name, 200);
          const cleanMemberIdNum = cleanText(m.memberIdNumber, 100);
          const hasIssuedId = Boolean(
            cleanMemberIdNum && cleanMemberIdNum.trim() !== "" && !/^pending\b/i.test(cleanMemberIdNum.trim())
          );
          const rawInactiveReason = m.inactiveReason ? cleanText(m.inactiveReason, 500) : null;
          const isOnboardingReason = !rawInactiveReason || rawInactiveReason === "Unpaid dues" || rawInactiveReason === "Pending Secretary Approval" || rawInactiveReason === "Awaiting Treasurer Fee";
          const effectiveMemberStatus = hasIssuedId && isOnboardingReason ? "Active" : m.status === "Inactive" ? "Inactive" : "Active";
          const rowValues = [
            m.id,
            memberName,
            cleanText(m.farmLocation, 200),
            cleanTextList(m.primaryCrops),
            cleanText(m.contactNumber, 50),
            effectiveMemberStatus,
            cleanDateString(m.joinedDate, 50),
            cleanMemberIdNum,
            cleanText(m.rsbsaNumber, 100),
            Boolean(m.isRsbsaRegistered),
            safeImageUrl(m.avatarUrl),
            cleanText(m.gender, 20),
            cleanDateString(m.birthDate, 50),
            Boolean(m.isArchived),
            m.isArchived ? cleanDateString(m.archivedDate, 50) : null,
            m.isArchived ? cleanText(m.archivedBy, 200) : null,
            m.isArchived ? cleanText(m.archiveReason, 1e3) : null
          ];
          const placeholders = rowValues.map((val) => {
            values.push(val);
            return `$${values.length}`;
          });
          tuples.push(`(${placeholders.join(", ")}, 'Confirmed')`);
        }
        await client.query(`
          INSERT INTO members(id, name, farm_location, primary_crops, contact_number, status, joined_date, member_id_number, rsbsa_number, is_rsbsa_registered, avatar_url, gender, birth_date, is_archived, archived_date, archived_by, archive_reason, registration_status)
          VALUES ${tuples.join(", ")}
          ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name,
            farm_location = EXCLUDED.farm_location,
            primary_crops = EXCLUDED.primary_crops,
            contact_number = EXCLUDED.contact_number,
            status = EXCLUDED.status,
            joined_date = EXCLUDED.joined_date,
            member_id_number = EXCLUDED.member_id_number,
            rsbsa_number = EXCLUDED.rsbsa_number,
            is_rsbsa_registered = EXCLUDED.is_rsbsa_registered,
            avatar_url = EXCLUDED.avatar_url,
            gender = EXCLUDED.gender,
            birth_date = EXCLUDED.birth_date,
            is_archived = EXCLUDED.is_archived,
            archived_date = EXCLUDED.archived_date,
            archived_by = EXCLUDED.archived_by,
            archive_reason = EXCLUDED.archive_reason,
            registration_status = 'Confirmed';
        `, values);
      }
      await client.query(`
        UPDATE users u
        SET is_approved = TRUE
        FROM members m
        WHERE lower(replace(u.role, ' ', '_')) = 'member'
          AND (u.member_id = m.id OR u.id = m.id)
          AND COALESCE(m.registration_status, 'Confirmed') = 'Confirmed'
          AND COALESCE(m.is_archived, FALSE) = FALSE
          AND COALESCE(u.is_archived, FALSE) = FALSE
          AND m.status = 'Active';
      `);
      console.log("[DB DEBUG] Members saved");
    }
    const rawPendingMembers = state.pendingMembers || state.pending_members;
    if (rawPendingMembers && Array.isArray(rawPendingMembers)) {
      const confirmedMembersRes = await client.query(
        "SELECT id, lower(trim(name)) AS norm_name FROM members WHERE COALESCE(registration_status, 'Confirmed') = 'Confirmed'"
      );
      const confirmedIds = new Set(
        confirmedMembersRes.rows.map((r) => String(r.id || "").trim()).filter(Boolean)
      );
      const confirmedNames = new Set(
        confirmedMembersRes.rows.map((r) => String(r.norm_name || "").trim()).filter(Boolean)
      );
      if (Array.isArray(state.members)) {
        for (const m of state.members) {
          if (m?.id && !deletedMemberIds.has(m.id)) {
            confirmedIds.add(String(m.id).trim());
            const n = cleanText(m.name, 200)?.trim().toLowerCase();
            if (n) confirmedNames.add(n);
          }
        }
      }
      const activePending = rawPendingMembers.filter((pm) => {
        if (!pm?.id || deletedPendingMemberIds.has(pm.id)) return false;
        const pmId = String(pm.id).trim();
        const pmName = (cleanText(pm.name, 200) || "").trim().toLowerCase();
        return !confirmedIds.has(pmId) && !(pmName && confirmedNames.has(pmName));
      });
      for (const pm of activePending) {
        const pmName = cleanText(pm.name, 200);
        if (!pmName) continue;
        await client.query(`
          INSERT INTO members(
            id, name, farm_location, primary_crops, contact_number, status, joined_date,
            rsbsa_number, is_rsbsa_registered, avatar_url, gender, birth_date, affiliations,
            registration_status, approved_by_secretary, approved_by_secretary_date
          )
          VALUES($1, $2, $3, $4, $5, 'Inactive', $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14, $15)
          ON CONFLICT (id) DO UPDATE SET
            name = EXCLUDED.name,
            farm_location = EXCLUDED.farm_location,
            primary_crops = EXCLUDED.primary_crops,
            contact_number = EXCLUDED.contact_number,
            joined_date = EXCLUDED.joined_date,
            rsbsa_number = EXCLUDED.rsbsa_number,
            is_rsbsa_registered = EXCLUDED.is_rsbsa_registered,
            avatar_url = EXCLUDED.avatar_url,
            gender = EXCLUDED.gender,
            birth_date = EXCLUDED.birth_date,
            affiliations = EXCLUDED.affiliations,
            registration_status = EXCLUDED.registration_status,
            approved_by_secretary = EXCLUDED.approved_by_secretary,
            approved_by_secretary_date = EXCLUDED.approved_by_secretary_date
          WHERE COALESCE(members.registration_status, 'Confirmed') <> 'Confirmed';
        `, [
          pm.id,
          pmName,
          cleanText(pm.farmLocation, 200),
          cleanTextList(pm.primaryCrops),
          cleanText(pm.contactNumber, 50),
          cleanDateString(pm.joinedDate, 50),
          cleanText(pm.rsbsaNumber, 100),
          Boolean(pm.isRsbsaRegistered),
          safeImageUrl(pm.avatarUrl),
          cleanText(pm.gender, 20),
          cleanDateString(pm.birthDate, 50),
          JSON.stringify(Array.isArray(pm.affiliations) ? pm.affiliations : []),
          pm.registrationStatus === "Awaiting Treasurer Fee" ? "Awaiting Treasurer Fee" : "Pending Secretary Approval",
          cleanText(pm.approvedBySecretary, 200),
          cleanDateString(pm.approvedBySecretaryDate, 50)
        ]);
        await syncMemberAffiliations(client, pm.id, pm.affiliations);
      }
      await syncBulkMemberCrops(client, activePending, deletedPendingMemberIds);
    }
    const upsertFinancialAuditForTx = async (tx) => {
      if (!tx?.id) return;
      const txRowRes = await client.query(
        "SELECT id, type, amount, date, activity_id, liquidation_deadline, audited_status, audited_by, audited_date, audit_notes FROM financial_transactions WHERE id = $1 LIMIT 1",
        [tx.id]
      );
      const dbTx = txRowRes.rows[0];
      if (!dbTx) return;
      const effectiveType = String(tx.type || dbTx.type || "expense").toLowerCase();
      if (effectiveType === "income") return;
      let resolvedAuditorId = null;
      const candidateAuditorId = cleanText(tx.auditorId, 100);
      if (candidateAuditorId) {
        const uRes = await client.query("SELECT id FROM users WHERE id = $1 LIMIT 1", [candidateAuditorId]);
        if (uRes.rows[0]?.id) resolvedAuditorId = uRes.rows[0].id;
      }
      if (!resolvedAuditorId) {
        const auditorRes = await client.query(
          "SELECT id FROM users WHERE lower(replace(role, ' ', '_')) = 'auditor' LIMIT 1"
        );
        if (auditorRes.rows[0]?.id) resolvedAuditorId = auditorRes.rows[0].id;
      }
      let resolvedActivityId = dbTx.activity_id || null;
      if (resolvedActivityId) {
        const actRes = await client.query("SELECT id FROM activities WHERE id = $1 LIMIT 1", [resolvedActivityId]);
        if (!actRes.rows[0]?.id) resolvedActivityId = null;
      }
      const approvedAmt = Number(tx.approvedAmount ?? dbTx.amount ?? 0);
      const rawLiquidated = tx.liquidatedAmount !== void 0 && tx.liquidatedAmount !== null && Number.isFinite(Number(tx.liquidatedAmount)) ? Number(tx.liquidatedAmount) : null;
      const variance = rawLiquidated !== null ? computeBudgetVariance(approvedAmt, rawLiquidated) : null;
      const openedDate = cleanDateString(tx.liquidationOpenedDate || dbTx.date, 50) || dbTx.date || "";
      const deadline = cleanDateString(tx.liquidationDeadline || dbTx.liquidation_deadline, 50) || (openedDate ? computeLiquidationDeadline(openedDate) : null);
      const primaryImg = safeImageUrl(tx.receiptImageUrl);
      const extraImgs = Array.isArray(tx.additionalReceiptUrls) ? tx.additionalReceiptUrls.map((u) => safeImageUrl(typeof u === "string" ? u : void 0)).filter((u) => Boolean(u)) : [];
      const allUrls = [primaryImg, ...extraImgs].filter((u) => Boolean(u));
      const cleanOrNo = cleanText(tx.receiptNumber, 100);
      const computedHash = cleanText(tx.receiptHash, 128) || (allUrls.length > 0 ? computeReceiptFingerprint({
        receiptUrls: allUrls,
        receiptNumber: cleanOrNo || void 0,
        liquidatedAmount: variance?.liquidatedAmount,
        transactionId: tx.id
      }) : null);
      const effectiveAuditedStatus = tx.auditedStatus || dbTx.audited_status || "Unaudited";
      const stage = deriveAuditStage({
        auditedStatus: effectiveAuditedStatus,
        receiptImageUrl: primaryImg || void 0,
        additionalReceiptUrls: extraImgs
      });
      const existingAuditRes = await client.query(
        "SELECT id FROM financial_audits WHERE transaction_id = $1 LIMIT 1",
        [tx.id]
      );
      const auditId = existingAuditRes.rows[0]?.id || `audit-${tx.id}`;
      await client.query(
        `INSERT INTO financial_audits (
          id, transaction_id, auditor_id, activity_id, approved_amount, liquidated_amount, variance_amount,
          receipt_number, receipt_image_url, additional_receipt_urls, receipt_hash,
          liquidation_opened_date, liquidation_deadline, receipt_submitted_by, receipt_submitted_date,
          audit_status, auditor_name, audited_date, audit_notes, checklist
        )
        VALUES (
          $1, $2, $3, $4, $5, $6, $7,
          $8, $9, $10::jsonb, $11,
          $12, $13, $14, $15,
          $16, $17, $18, $19, $20::jsonb
        )
        ON CONFLICT (transaction_id) DO UPDATE SET
          auditor_id = COALESCE(EXCLUDED.auditor_id, financial_audits.auditor_id),
          activity_id = COALESCE(EXCLUDED.activity_id, financial_audits.activity_id),
          approved_amount = COALESCE(EXCLUDED.approved_amount, financial_audits.approved_amount),
          liquidated_amount = COALESCE(EXCLUDED.liquidated_amount, financial_audits.liquidated_amount),
          variance_amount = COALESCE(EXCLUDED.variance_amount, financial_audits.variance_amount),
          receipt_number = COALESCE(EXCLUDED.receipt_number, financial_audits.receipt_number),
          receipt_image_url = COALESCE(EXCLUDED.receipt_image_url, financial_audits.receipt_image_url),
          additional_receipt_urls = CASE
            WHEN jsonb_array_length(EXCLUDED.additional_receipt_urls) > 0 THEN EXCLUDED.additional_receipt_urls
            ELSE financial_audits.additional_receipt_urls
          END,
          receipt_hash = COALESCE(EXCLUDED.receipt_hash, financial_audits.receipt_hash),
          liquidation_opened_date = COALESCE(EXCLUDED.liquidation_opened_date, financial_audits.liquidation_opened_date),
          liquidation_deadline = COALESCE(EXCLUDED.liquidation_deadline, financial_audits.liquidation_deadline),
          receipt_submitted_by = COALESCE(EXCLUDED.receipt_submitted_by, financial_audits.receipt_submitted_by),
          receipt_submitted_date = COALESCE(EXCLUDED.receipt_submitted_date, financial_audits.receipt_submitted_date),
          audit_status = CASE
            WHEN financial_audits.audit_status = 'Audited' AND $21 = FALSE THEN financial_audits.audit_status
            ELSE EXCLUDED.audit_status
          END,
          auditor_name = COALESCE(EXCLUDED.auditor_name, financial_audits.auditor_name),
          audited_date = COALESCE(EXCLUDED.audited_date, financial_audits.audited_date),
          audit_notes = COALESCE(EXCLUDED.audit_notes, financial_audits.audit_notes),
          checklist = COALESCE(EXCLUDED.checklist, financial_audits.checklist);`,
        [
          auditId,
          tx.id,
          resolvedAuditorId,
          resolvedActivityId,
          cleanNumber(approvedAmt),
          variance ? cleanNumber(variance.liquidatedAmount) : null,
          variance ? Number(variance.varianceAmount) : null,
          cleanOrNo,
          primaryImg,
          JSON.stringify(extraImgs),
          computedHash,
          openedDate || null,
          deadline || null,
          cleanText(tx.receiptSubmittedBy, 200),
          cleanDateString(tx.receiptSubmittedDate, 50),
          stage,
          cleanText(tx.auditedBy || dbTx.audited_by, 200),
          cleanDateString(tx.auditedDate || dbTx.audited_date, 50),
          cleanText(tx.auditNotes || dbTx.audit_notes, 2e3),
          tx.auditChecklist && typeof tx.auditChecklist === "object" ? JSON.stringify(tx.auditChecklist) : null,
          Boolean(state.auditorReviewOnly)
        ]
      );
      await syncFinancialAuditChildren(client, auditId, {
        receiptNumber: cleanOrNo,
        primaryImg,
        extraImgs,
        receiptHash: computedHash,
        submittedBy: cleanText(tx.receiptSubmittedBy, 200),
        submittedDate: cleanDateString(tx.receiptSubmittedDate, 50),
        checklist: tx.auditChecklist
      });
    };
    const rawTxList = state.financialTransactions || state.transactions;
    if (rawTxList && Array.isArray(rawTxList) && state.auditorReviewOnly === true) {
      for (const tx of rawTxList) {
        if (!tx?.id || deletedTxIds.has(tx.id)) continue;
        await client.query(`
          UPDATE financial_transactions SET
  audited_status = COALESCE($2, audited_status),
    audited_by = COALESCE($3, audited_by),
    audited_date = COALESCE($4, audited_date),
    audit_notes = COALESCE($5, audit_notes)
          WHERE id = $1;
  `, [
          tx.id,
          tx.auditedStatus || null,
          tx.auditedBy || null,
          tx.auditedDate || null,
          tx.auditNotes || null
        ]);
        await upsertFinancialAuditForTx(tx);
      }
      console.log("[DB DEBUG] Auditor financial reviews saved");
    } else if (rawTxList && Array.isArray(rawTxList) && state.presidentApprovalOnly === true) {
      for (const tx of rawTxList) {
        if (!tx?.id || deletedTxIds.has(tx.id)) continue;
        await client.query(`
          UPDATE financial_transactions SET
  president_approval_status = COALESCE($2, president_approval_status),
    president_approved_by = COALESCE($3, president_approved_by),
    president_approved_date = COALESCE($4, president_approved_date),
    president_approval_remarks = COALESCE($5, president_approval_remarks)
          WHERE id = $1 AND audited_status = 'Audited';
  `, [
          tx.id,
          tx.presidentApprovalStatus || null,
          tx.presidentApprovedBy || null,
          tx.presidentApprovedDate || null,
          tx.presidentApprovalRemarks || null
        ]);
      }
      console.log("[DB DEBUG] President financial approvals saved");
    } else if (rawTxList && Array.isArray(rawTxList)) {
      const txList = rawTxList.filter((tx) => !deletedTxIds.has(tx.id));
      const pendingActivityIds = new Set(
        (Array.isArray(state.activities) ? state.activities : []).filter(
          (activity) => activity?.id && !deletedActivityIds.has(activity.id) && cleanText(activity.title, 300)
        ).map((activity) => activity.id)
      );
      let existingActivityIds = null;
      let existingMeetingIds = null;
      console.log("[DB DEBUG] Saving", txList.length, "transactions...");
      for (const tx of txList) {
        if (!tx || typeof tx.id !== "string" || !tx.id) continue;
        const txType = String(tx.type || "").toLowerCase();
        if (txType !== "income" && txType !== "expense") continue;
        const txAmount = Number(tx.amount);
        if (!Number.isFinite(txAmount) || txAmount < 0) continue;
        let activityId = cleanText(tx.activityId, 100);
        if (activityId && !pendingActivityIds.has(activityId)) {
          if (!existingActivityIds) {
            const existingActivities = await client.query("SELECT id FROM activities");
            existingActivityIds = new Set(existingActivities.rows.map((row) => String(row.id)));
          }
          if (!existingActivityIds.has(activityId)) activityId = null;
        }
        let meetingId = cleanText(tx.meetingId, 100);
        if (meetingId) {
          if (!existingMeetingIds) {
            const existingMeetings = await client.query("SELECT id FROM meetings");
            existingMeetingIds = new Set(existingMeetings.rows.map((row) => String(row.id)));
          }
          if (!existingMeetingIds.has(meetingId)) meetingId = null;
        }
        const resolvedDeadline = cleanDateString(tx.liquidationDeadline, 50) || (tx.date ? computeLiquidationDeadline(String(tx.date)) : null);
        await client.query(`
          INSERT INTO financial_transactions (id, type, category, amount, date, description, recorded_by, activity_id, fund_source, fund_channel, purpose, liquidation_deadline, audited_status, audited_by, audited_date, audit_notes, meeting_id, is_archived, archived_date, archived_by, archive_reason)
  VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
          ON CONFLICT (id) DO UPDATE SET
  type = EXCLUDED.type,
    category = EXCLUDED.category,
    amount = EXCLUDED.amount,
    date = EXCLUDED.date,
    description = EXCLUDED.description,
    recorded_by = EXCLUDED.recorded_by,
    activity_id = EXCLUDED.activity_id,
    fund_source = EXCLUDED.fund_source,
    fund_channel = COALESCE(EXCLUDED.fund_channel, financial_transactions.fund_channel),
    purpose = COALESCE(EXCLUDED.purpose, financial_transactions.purpose),
    liquidation_deadline = COALESCE(EXCLUDED.liquidation_deadline, financial_transactions.liquidation_deadline),
    audited_status = CASE
      WHEN financial_transactions.audited_status = 'Audited' THEN financial_transactions.audited_status
      ELSE EXCLUDED.audited_status
    END,
    audited_by = CASE
      WHEN financial_transactions.audited_status = 'Audited' THEN financial_transactions.audited_by
      ELSE COALESCE(EXCLUDED.audited_by, financial_transactions.audited_by)
    END,
    audited_date = CASE
      WHEN financial_transactions.audited_status = 'Audited' THEN financial_transactions.audited_date
      ELSE COALESCE(EXCLUDED.audited_date, financial_transactions.audited_date)
    END,
    audit_notes = CASE
      WHEN financial_transactions.audited_status = 'Audited' THEN financial_transactions.audit_notes
      ELSE COALESCE(EXCLUDED.audit_notes, financial_transactions.audit_notes)
    END,
    meeting_id = EXCLUDED.meeting_id,
    is_archived = EXCLUDED.is_archived,
    archived_date = EXCLUDED.archived_date,
    archived_by = EXCLUDED.archived_by,
    archive_reason = EXCLUDED.archive_reason;
  `, [
          tx.id,
          txType === "income" ? "income" : "expense",
          cleanText(tx.category, 100) || "Uncategorized",
          cleanNumber(txAmount),
          cleanDateString(tx.date, 50),
          cleanText(tx.description, 2e3),
          cleanText(tx.recordedBy, 200),
          activityId,
          cleanText(tx.fundSource, 200),
          cleanOptionalFundChannel(tx.fundChannel) || "cash",
          cleanText(tx.purpose, 2e3),
          resolvedDeadline,
          AUDITED_STATUSES.includes(String(tx.auditedStatus)) ? String(tx.auditedStatus) : "Unaudited",
          cleanText(tx.auditedBy, 200),
          cleanDateString(tx.auditedDate, 50),
          cleanText(tx.auditNotes, 2e3),
          meetingId,
          Boolean(tx.isArchived),
          tx.isArchived ? cleanDateString(tx.archivedDate, 50) : null,
          tx.isArchived ? cleanText(tx.archivedBy, 200) : null,
          tx.isArchived ? cleanText(tx.archiveReason, 1e3) : null
        ]);
        await upsertFinancialAuditForTx({ ...tx, liquidationDeadline: resolvedDeadline });
      }
      console.log("[DB DEBUG] Transactions & financial_audits saved");
    }
    if (state.meetings && Array.isArray(state.meetings)) {
      const activeMeetings = state.meetings.filter((mt) => !deletedMeetingIds.has(mt.id));
      console.log("[DB DEBUG] Saving", activeMeetings.length, "meetings...");
      for (const mt of activeMeetings) {
        if (!mt || typeof mt.id !== "string" || !mt.id) continue;
        const meetingTitle = cleanText(mt.title, 300);
        if (!meetingTitle) continue;
        await client.query(`
          INSERT INTO meetings (id, title, date, location, attendance_count, agenda, minutes, officer_in_charge, attendance_record, minutes_approval_status, approved_by, approved_date, approval_remarks, is_archived, archived_date, archived_by, archive_reason)
  VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
          ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title,
    date = EXCLUDED.date,
    location = EXCLUDED.location,
    attendance_count = EXCLUDED.attendance_count,
    agenda = EXCLUDED.agenda,
    minutes = EXCLUDED.minutes,
    officer_in_charge = EXCLUDED.officer_in_charge,
    attendance_record = EXCLUDED.attendance_record,
    minutes_approval_status = CASE
      WHEN meetings.minutes_approval_status = 'Approved' AND EXCLUDED.minutes_approval_status = 'Pending Approval'
        THEN meetings.minutes_approval_status
      ELSE COALESCE(EXCLUDED.minutes_approval_status, meetings.minutes_approval_status)
    END,
    approved_by = COALESCE(EXCLUDED.approved_by, meetings.approved_by),
    approved_date = COALESCE(EXCLUDED.approved_date, meetings.approved_date),
    approval_remarks = COALESCE(EXCLUDED.approval_remarks, meetings.approval_remarks),
    is_archived = EXCLUDED.is_archived,
    archived_date = EXCLUDED.archived_date,
    archived_by = EXCLUDED.archived_by,
    archive_reason = EXCLUDED.archive_reason;
  `, [
          mt.id,
          meetingTitle,
          cleanDateString(mt.date, 50),
          cleanText(mt.location, 200),
          Math.min(Math.max(0, Math.floor(Number(mt.attendanceCount) || 0)), 1e5),
          cleanText(mt.agenda, 2e4) || "",
          cleanText(mt.minutes, 2e4) || "",
          cleanText(mt.officerInCharge, 200) || "",
          JSON.stringify(mt.attendanceRecord && typeof mt.attendanceRecord === "object" ? mt.attendanceRecord : {}),
          cleanText(mt.minutesApprovalStatus, 50),
          cleanText(mt.approvedBy, 200),
          cleanDateString(mt.approvedDate, 50),
          cleanText(mt.approvalRemarks, 2e3),
          Boolean(mt.isArchived),
          mt.isArchived ? cleanDateString(mt.archivedDate, 50) : null,
          mt.isArchived ? cleanText(mt.archivedBy, 200) : null,
          mt.isArchived ? cleanText(mt.archiveReason, 1e3) : null
        ]);
        await syncMeetingAttendance(client, mt.id, mt.attendanceRecord);
      }
      console.log("[DB DEBUG] Meetings saved");
    }
    if (state.livestockIgp) {
      console.log("[DB DEBUG] Saving AFA IGP state...");
      const legacyBreakdown = state.livestockIgp.herdBreakdown;
      const legacyInventory = legacyBreakdown && typeof legacyBreakdown === "object" ? [
        {
          produce: "Swine Raising (Baboyan)",
          stageBreakdown: {
            Fattening: Math.max(0, Math.floor(cleanNumber(legacyBreakdown.fattening))),
            Gestation: Math.max(0, Math.floor(cleanNumber(legacyBreakdown.gestation))),
            Lactating: Math.max(0, Math.floor(cleanNumber(legacyBreakdown.lactating))),
            Dispersal: Math.max(0, Math.floor(cleanNumber(legacyBreakdown.dispersal)))
          }
        },
        {
          produce: "Cattle Raising (Bakahan)",
          stageBreakdown: {
            Fattening: Math.max(0, Math.floor(cleanNumber(legacyBreakdown.cattleFattening))),
            Dispersal: Math.max(0, Math.floor(cleanNumber(legacyBreakdown.cattleDispersal)))
          }
        },
        {
          produce: "Poultry Raising (RTL)",
          stageBreakdown: { RTL: Math.max(0, Math.floor(cleanNumber(legacyBreakdown.rtlCount))) }
        }
      ] : void 0;
      const explicitInventory = Array.isArray(state.livestockIgp.livestockInventory) ? state.livestockIgp.livestockInventory : legacyInventory;
      const derivedInventory = Array.isArray(state.livestockIgp.expenses) ? deriveIgpLivestockInventory(
        state.livestockIgp.expenses,
        Array.isArray(state.livestockIgp.sales) ? state.livestockIgp.sales : [],
        state.livestockIgp.produces?.[0],
        Array.isArray(state.livestockIgp.mortalityLogs) ? state.livestockIgp.mortalityLogs : []
      ) : [];
      const livestockInventory = (() => {
        if (!explicitInventory && derivedInventory.length === 0) return void 0;
        const byProduce = /* @__PURE__ */ new Map();
        for (const item of explicitInventory || []) {
          if (item?.produce) byProduce.set(item.produce, item);
        }
        for (const item of derivedInventory) {
          if (item?.produce) byProduce.set(item.produce, item);
        }
        return Array.from(byProduce.values());
      })();
      const eggHarvests = Array.isArray(state.livestockIgp.eggHarvests) ? state.livestockIgp.eggHarvests : Array.isArray(state.livestockIgp.choreLogs) ? state.livestockIgp.choreLogs : void 0;
      await client.query(`
        INSERT INTO afa_igp (id, produces, closed_years)
        VALUES ($1, $2, $3)
        ON CONFLICT (id) DO UPDATE SET
          produces = EXCLUDED.produces,
          closed_years = COALESCE(EXCLUDED.closed_years, afa_igp.closed_years);
      `, [
        "main_state",
        state.livestockIgp.produces || [],
        Array.isArray(state.livestockIgp.closedYears) ? state.livestockIgp.closedYears : null
      ]);
      await client.query("DELETE FROM afa_igp WHERE id != 'main_state'");
      await syncIgpProjects(
        client,
        Array.isArray(state.livestockIgp.produces) ? state.livestockIgp.produces : [],
        Array.isArray(state.livestockIgp.closedYears) ? state.livestockIgp.closedYears : null
      );
      if (livestockInventory) {
        await saveIgpLivestock(client, livestockInventory);
      }
      if (Array.isArray(state.livestockIgp.expenses)) {
        await saveIgpExpenseSegments(
          client,
          state.livestockIgp.expenses,
          state.livestockIgp.produces?.[0]
        );
      }
      if (Array.isArray(state.livestockIgp.sales)) {
        await saveIgpSales(client, state.livestockIgp.sales);
      }
      if (Array.isArray(state.livestockIgp.mortalityLogs)) {
        await saveIgpMortalities(client, state.livestockIgp.mortalityLogs);
      }
      if (Array.isArray(state.livestockIgp.projectHandlers)) {
        await saveIgpProjectHandlers(client, state.livestockIgp.projectHandlers);
      }
      if (eggHarvests && eggHarvests.length > 0) await saveIgpHarvests(client, eggHarvests);
      await client.query(`
        UPDATE afa_igp_livestocks t SET project_id = p.id FROM igp_projects p WHERE lower(trim(t.produce)) = lower(trim(p.name)) AND (t.project_id IS DISTINCT FROM p.id);
        UPDATE afa_igp_expenses t SET project_id = p.id FROM igp_projects p WHERE lower(trim(t.produce)) = lower(trim(p.name)) AND (t.project_id IS DISTINCT FROM p.id);
        UPDATE afa_igp_sales t SET project_id = p.id FROM igp_projects p WHERE lower(trim(t.produce)) = lower(trim(p.name)) AND (t.project_id IS DISTINCT FROM p.id);
        UPDATE afa_igp_harvests t SET project_id = p.id FROM igp_projects p WHERE lower(trim(t.produce)) = lower(trim(p.name)) AND (t.project_id IS DISTINCT FROM p.id);
        UPDATE afa_igp_mortalities t SET project_id = p.id FROM igp_projects p WHERE lower(trim(t.produce)) = lower(trim(p.name)) AND (t.project_id IS DISTINCT FROM p.id);
        UPDATE igp_project_handlers t SET project_id = p.id FROM igp_projects p WHERE lower(trim(t.produce)) = lower(trim(p.name)) AND (t.project_id IS DISTINCT FROM p.id);
        UPDATE afa_igp_sales t SET egg_grade_code = g.code FROM egg_grades g WHERE t.egg_size IS NOT NULL AND (lower(trim(t.egg_size)) = lower(g.label) OR lower(trim(t.egg_size)) = lower(g.short_label) OR lower(trim(t.egg_size)) = g.code) AND (t.egg_grade_code IS DISTINCT FROM g.code);
      `);
      console.log("[DB DEBUG] AFA IGP state saved");
    }
    if (Array.isArray(state.eggHarvests) && !state.livestockIgp) {
      let eggHarvests = state.eggHarvests;
      if (state.appendEggHarvests) {
        const existing = await client.query("SELECT id FROM afa_igp_harvests");
        const existingIds = new Set(existing.rows.map((row) => row?.id));
        eggHarvests = eggHarvests.filter((harvest) => !existingIds.has(harvest?.id));
      }
      await saveIgpHarvests(client, eggHarvests);
      await client.query(`UPDATE afa_igp_harvests t SET project_id = p.id FROM igp_projects p WHERE lower(trim(t.produce)) = lower(trim(p.name)) AND (t.project_id IS DISTINCT FROM p.id);`);
    }
    if (Array.isArray(state.mortalityLogs) && !state.livestockIgp) {
      const existing = await client.query("SELECT id FROM afa_igp_mortalities");
      const existingIds = new Set(existing.rows.map((row) => row?.id));
      const newMortalityLogs = state.mortalityLogs.filter((entry) => !existingIds.has(entry?.id));
      await saveIgpMortalities(client, newMortalityLogs);
      await client.query(`UPDATE afa_igp_mortalities t SET project_id = p.id FROM igp_projects p WHERE lower(trim(t.produce)) = lower(trim(p.name)) AND (t.project_id IS DISTINCT FROM p.id);`);
      const [expRows, saleRows, mortRows] = await Promise.all([
        client.query("SELECT * FROM afa_igp_expenses WHERE COALESCE(is_archived, FALSE) = FALSE"),
        client.query("SELECT * FROM afa_igp_sales WHERE COALESCE(is_archived, FALSE) = FALSE"),
        client.query("SELECT * FROM afa_igp_mortalities")
      ]);
      const dbExpenses = mergeIgpExpenses(expRows.rows).map((e) => ({
        ...e,
        date: e.date || "",
        category: e.category || "",
        description: e.description || "",
        amount: Number(e.amount || 0),
        recordedBy: e.recordedBy || ""
      }));
      const dbSales = saleRows.rows.map((r) => ({
        id: r.id,
        produce: r.produce,
        stage: r.stage,
        date: r.date || "",
        quantity: Number(r.quantity || 0),
        revenue: Number(r.revenue || 0),
        recordedBy: r.recorded_by || ""
      }));
      const dbMorts = mortRows.rows.map((r) => ({
        id: r.id,
        produce: r.produce || "Poultry Raising (RTL)",
        stage: r.stage || "General",
        date: r.date || "",
        quantity: Math.max(0, Math.floor(Number(r.quantity || 0))),
        cause: r.cause || void 0,
        notes: r.notes || void 0,
        recordedBy: r.recorded_by || ""
      }));
      const recomputed = deriveIgpLivestockInventory(dbExpenses, dbSales, void 0, dbMorts);
      if (recomputed.length > 0) {
        await saveIgpLivestock(client, recomputed);
      }
    }
    const logList = state.systemLogs || state.logs;
    if (logList && Array.isArray(logList)) {
      const dedupedLogs = /* @__PURE__ */ new Map();
      for (const lg of logList) {
        if (!lg || typeof lg.id !== "string" || !lg.id) continue;
        dedupedLogs.set(lg.id, lg);
      }
      const uniqueLogs = Array.from(dedupedLogs.values());
      console.log("[DB DEBUG] Saving", uniqueLogs.length, "system logs...");
      if (uniqueLogs.length > 0) {
        await client.query(`
          INSERT INTO system_logs(id, timestamp, user_name, role, action, details, sync_status, hash, previous_hash)
          SELECT * FROM unnest(
            $1::varchar[], $2::varchar[], $3::text[], $4::varchar[],
            $5::text[], $6::text[], $7::varchar[], $8::text[], $9::text[]
          )
          ON CONFLICT (id) DO NOTHING;
        `, [
          uniqueLogs.map((lg) => lg.id),
          uniqueLogs.map((lg) => cleanDateString(lg.timestamp, 100)),
          uniqueLogs.map((lg) => cleanText(lg.user || lg.userName, 200) || "Officer"),
          uniqueLogs.map((lg) => cleanText(lg.role, 50)),
          uniqueLogs.map((lg) => cleanText(lg.action, 300)),
          uniqueLogs.map((lg) => cleanText(lg.details, 4e3)),
          uniqueLogs.map(() => "synced"),
          uniqueLogs.map((lg) => /^[a-f0-9]{64}$/i.test(String(lg.hash || "")) ? String(lg.hash) : null),
          uniqueLogs.map((lg) => /^[a-f0-9]{1,64}$/i.test(String(lg.previousHash || "")) ? String(lg.previousHash) : null)
        ]);
      }
      console.log("[DB DEBUG] System logs saved");
    }
    if (state.products && Array.isArray(state.products)) {
      const activeProducts = state.products.filter((p) => !deletedProductIds.has(p.id));
      console.log("[DB DEBUG] Saving", activeProducts.length, "products...");
      for (const p of activeProducts) {
        if (!p || typeof p.id !== "string" || !p.id || !cleanText(p.name, 300)) continue;
        const cleanSizePrices = sanitizeEggSizePrices(p.eggSizePrices);
        await client.query(`
          INSERT INTO products(
            id, name, ceb_name, category, description, unit, price,
            small_price, medium_price, large_price, xl_price, jumbo_price, cracked_price,
            quantity_available, stock_status, seller_member_id, farmer_name, farmer_sitio, farmer_phone, contact_person, image_url, is_published, updated_by, managed_by, date_updated,
            is_archived, archived_date, archived_by, archive_reason
          )
  VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29)
          ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
    ceb_name = EXCLUDED.ceb_name,
    category = EXCLUDED.category,
    description = EXCLUDED.description,
    unit = EXCLUDED.unit,
    price = EXCLUDED.price,
    small_price = EXCLUDED.small_price,
    medium_price = EXCLUDED.medium_price,
    large_price = EXCLUDED.large_price,
    xl_price = EXCLUDED.xl_price,
    jumbo_price = EXCLUDED.jumbo_price,
    cracked_price = EXCLUDED.cracked_price,
    quantity_available = EXCLUDED.quantity_available,
    stock_status = EXCLUDED.stock_status,
    seller_member_id = EXCLUDED.seller_member_id,
    farmer_name = EXCLUDED.farmer_name,
    farmer_sitio = EXCLUDED.farmer_sitio,
    farmer_phone = EXCLUDED.farmer_phone,
    contact_person = EXCLUDED.contact_person,
    image_url = EXCLUDED.image_url,
    is_published = EXCLUDED.is_published,
    updated_by = EXCLUDED.updated_by,
    managed_by = EXCLUDED.managed_by,
    date_updated = EXCLUDED.date_updated,
    is_archived = EXCLUDED.is_archived,
    archived_date = EXCLUDED.archived_date,
    archived_by = EXCLUDED.archived_by,
    archive_reason = EXCLUDED.archive_reason;
  `, [
          p.id,
          cleanText(p.name, 300) || "Unnamed product",
          cleanText(p.cebName, 300),
          cleanText(p.category, 100),
          cleanText(p.description, 5e3),
          cleanText(p.unit, 50),
          cleanNumber(p.price),
          cleanSizePrices?.["Small"] ?? null,
          cleanSizePrices?.["Medium"] ?? null,
          cleanSizePrices?.["Large"] ?? null,
          cleanSizePrices?.["Extra Large (XL)"] ?? null,
          cleanSizePrices?.["Jumbo"] ?? null,
          cleanSizePrices?.["Cracked / Slightly Broken"] ?? null,
          cleanText(p.quantityAvailable, 100),
          cleanText(p.stockStatus, 50),
          cleanText(p.sellerMemberId, 100),
          cleanText(p.farmerName, 200),
          cleanText(p.farmerSitio, 200),
          cleanText(p.farmerPhone, 50),
          cleanText(p.contactPerson, 200),
          safeImageUrl(p.imageUrl),
          p.isPublished !== false,
          cleanText(p.updatedBy, 200),
          cleanText(p.managedBy, 200),
          cleanDateString(p.dateUpdated, 50),
          Boolean(p.isArchived),
          p.isArchived ? cleanDateString(p.archivedDate, 50) : null,
          p.isArchived ? cleanText(p.archivedBy, 200) : null,
          p.isArchived ? cleanText(p.archiveReason, 1e3) : null
        ]);
        await syncProductGradePrices(client, p.id, cleanSizePrices);
      }
      console.log("[DB DEBUG] Products saved");
    }
    if (state.resolutions && Array.isArray(state.resolutions)) {
      const activeResolutions = state.resolutions.filter((r) => !deletedResolutionIds.has(r.id));
      console.log("[DB DEBUG] Saving", activeResolutions.length, "resolutions...");
      for (const r of activeResolutions) {
        if (!r || typeof r.id !== "string" || !r.id) continue;
        if (!cleanText(r.resolutionNumber, 100) || !cleanText(r.title, 300)) continue;
        await client.query(`
          INSERT INTO resolutions(id, resolution_number, title, description, date_agreed, moved_by, seconded_by, vote_in_favor, vote_against, vote_abstain, status, is_archived, archived_date, archived_by, archive_reason)
  VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
          ON CONFLICT (id) DO UPDATE SET
  resolution_number = EXCLUDED.resolution_number,
    title = EXCLUDED.title,
    description = EXCLUDED.description,
    date_agreed = EXCLUDED.date_agreed,
    moved_by = EXCLUDED.moved_by,
    seconded_by = EXCLUDED.seconded_by,
    vote_in_favor = EXCLUDED.vote_in_favor,
    vote_against = EXCLUDED.vote_against,
    vote_abstain = EXCLUDED.vote_abstain,
    status = CASE
      WHEN resolutions.status IN ('Approved', 'Archived') AND EXCLUDED.status = 'Pending Approval'
        THEN resolutions.status
      ELSE EXCLUDED.status
    END,
    is_archived = EXCLUDED.is_archived,
    archived_date = EXCLUDED.archived_date,
    archived_by = EXCLUDED.archived_by,
    archive_reason = EXCLUDED.archive_reason;
  `, [
          r.id,
          cleanText(r.resolutionNumber, 100),
          cleanText(r.title, 300),
          cleanText(r.description, 2e4),
          cleanDateString(r.dateAgreed, 50),
          cleanText(r.movedBy, 200),
          cleanText(r.secondedBy, 200),
          Math.floor(cleanNumber(r.voteInFavor, 1e5)),
          Math.floor(cleanNumber(r.voteAgainst, 1e5)),
          Math.floor(cleanNumber(r.voteAbstain, 1e5)),
          cleanText(r.status, 50),
          Boolean(r.isArchived),
          r.isArchived ? cleanDateString(r.archivedDate, 50) : null,
          r.isArchived ? cleanText(r.archivedBy, 200) : null,
          r.isArchived ? cleanText(r.archiveReason, 1e3) : null
        ]);
      }
      console.log("[DB DEBUG] Resolutions saved");
    }
    if (state.announcements && Array.isArray(state.announcements)) {
      const activeAnnouncements = state.announcements.filter((a) => !deletedAnnouncementIds.has(a.id));
      console.log("[DB DEBUG] Saving", activeAnnouncements.length, "announcements...");
      for (const a of activeAnnouncements) {
        if (!a || typeof a.id !== "string" || !a.id) continue;
        const announcementTitle = cleanText(a.title, 300);
        if (!announcementTitle) continue;
        await client.query(`
          INSERT INTO announcements(id, title, category, content, date_posted, priority, posted_by, is_archived, archived_date, archived_by, archive_reason)
  VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
          ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title,
    category = EXCLUDED.category,
    content = EXCLUDED.content,
    date_posted = EXCLUDED.date_posted,
    priority = EXCLUDED.priority,
    posted_by = EXCLUDED.posted_by,
    is_archived = EXCLUDED.is_archived,
    archived_date = EXCLUDED.archived_date,
    archived_by = EXCLUDED.archived_by,
    archive_reason = EXCLUDED.archive_reason;
  `, [
          a.id,
          announcementTitle,
          cleanText(a.category, 100),
          cleanText(a.content, 2e4),
          cleanDateString(a.datePosted, 50),
          cleanText(a.priority, 50),
          cleanText(a.postedBy, 200),
          Boolean(a.isArchived),
          cleanDateString(a.archivedDate, 50),
          cleanText(a.archivedBy, 200),
          a.isArchived ? cleanText(a.archiveReason, 1e3) : null
        ]);
      }
      console.log("[DB DEBUG] Announcements saved");
    }
    if (state.activities && Array.isArray(state.activities)) {
      const activeActivities = state.activities.filter((act) => !deletedActivityIds.has(act.id));
      console.log("[DB DEBUG] Saving", activeActivities.length, "activities...");
      for (const act of activeActivities) {
        if (!act || typeof act.id !== "string" || !act.id) continue;
        const activityTitle = cleanText(act.title, 300);
        if (!activityTitle) continue;
        await client.query(`
          INSERT INTO activities(id, title, ceb_title, category, scheduled_date, date_scheduled, scheduled_time, time_scheduled, location, description, organizer, status, status_reason, documented_notes, attendees_count, target_audience, image_url, is_archived, archived_date, archived_by, archive_reason)
  VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
          ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title,
    ceb_title = EXCLUDED.ceb_title,
    category = EXCLUDED.category,
    scheduled_date = EXCLUDED.scheduled_date,
    date_scheduled = EXCLUDED.date_scheduled,
    scheduled_time = EXCLUDED.scheduled_time,
    time_scheduled = EXCLUDED.time_scheduled,
    location = EXCLUDED.location,
    description = EXCLUDED.description,
    organizer = EXCLUDED.organizer,
    status = EXCLUDED.status,
    status_reason = EXCLUDED.status_reason,
    documented_notes = EXCLUDED.documented_notes,
    attendees_count = EXCLUDED.attendees_count,
    target_audience = EXCLUDED.target_audience,
    image_url = EXCLUDED.image_url,
    is_archived = EXCLUDED.is_archived,
    archived_date = EXCLUDED.archived_date,
    archived_by = EXCLUDED.archived_by,
    archive_reason = EXCLUDED.archive_reason;
  `, [
          act.id,
          activityTitle,
          cleanText(act.cebTitle, 300),
          cleanText(act.category, 100),
          cleanDateString(act.scheduledDate || act.dateScheduled, 50),
          cleanDateString(act.dateScheduled || act.scheduledDate, 50),
          cleanText(act.scheduledTime || act.timeScheduled, 100),
          cleanText(act.timeScheduled || act.scheduledTime, 100),
          cleanText(act.location, 200),
          cleanText(act.description, 2e4),
          cleanText(act.organizer, 200),
          cleanText(act.status, 50),
          cleanText(act.statusReason, 1e3),
          cleanText(act.documentedNotes, 2e4),
          Math.min(Math.max(0, Math.floor(Number(act.attendeesCount) || 0)), 1e5),
          cleanText(act.targetAudience, 300),
          safeImageUrl(act.imageUrl),
          Boolean(act.isArchived),
          act.isArchived ? cleanDateString(act.archivedDate, 50) : null,
          act.isArchived ? cleanText(act.archivedBy, 200) : null,
          act.isArchived ? cleanText(act.archiveReason, 1e3) : null
        ]);
      }
      console.log("[DB DEBUG] Activities saved");
    }
    const rawFundList = state.organizationFunds || state.funds;
    if (rawFundList && Array.isArray(rawFundList)) {
      const fundList = rawFundList.filter((f) => !deletedFundIds.has(f.id));
      console.log("[DB DEBUG] Saving", fundList.length, "organization funds...");
      for (const f of fundList) {
        if (!f || typeof f.id !== "string" || !f.id) continue;
        const fundName = cleanText(f.name, 200);
        if (!fundName) continue;
        const fundCode = (cleanText(f.code, 50) || fundName).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 50) || "FUND";
        await client.query(`
          INSERT INTO organization_funds(id, name, code, initial_fund, current_balance, initial_fcct, initial_cash, initial_collectibles, savings_deposit_fcct, cash_on_hand, collectibles, description, custodian, last_updated, category, source_origin, is_archived, archived_date, archived_by, archive_reason)
  VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
          ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
    code = EXCLUDED.code,
    initial_fund = EXCLUDED.initial_fund,
    current_balance = EXCLUDED.current_balance,
    initial_fcct = EXCLUDED.initial_fcct,
    initial_cash = EXCLUDED.initial_cash,
    initial_collectibles = EXCLUDED.initial_collectibles,
    savings_deposit_fcct = EXCLUDED.savings_deposit_fcct,
    cash_on_hand = EXCLUDED.cash_on_hand,
    collectibles = EXCLUDED.collectibles,
    description = EXCLUDED.description,
    custodian = EXCLUDED.custodian,
    last_updated = EXCLUDED.last_updated,
    category = EXCLUDED.category,
    source_origin = EXCLUDED.source_origin,
    is_archived = EXCLUDED.is_archived,
    archived_date = EXCLUDED.archived_date,
    archived_by = EXCLUDED.archived_by,
    archive_reason = EXCLUDED.archive_reason;
  `, [
          f.id,
          fundName,
          fundCode,
          cleanNumber(getInitialFund(f)),
          cleanNumber(f.currentBalance),
          cleanOptionalSignedNumber(f.initialFcct),
          cleanOptionalSignedNumber(f.initialCash),
          cleanOptionalSignedNumber(f.initialCollectibles),
          cleanOptionalSignedNumber(f.savingsDepositFcct),
          cleanOptionalSignedNumber(f.cashOnHand),
          cleanOptionalSignedNumber(f.collectibles),
          cleanText(f.description, 2e3) || "",
          cleanText(f.custodian, 200) || "",
          cleanDateString(f.lastUpdated, 50) || (/* @__PURE__ */ new Date()).toISOString().split("T")[0],
          cleanText(f.category, 100),
          cleanText(f.source, 200),
          Boolean(f.isArchived),
          f.isArchived ? cleanDateString(f.archivedDate, 50) : null,
          f.isArchived ? cleanText(f.archivedBy, 200) : null,
          f.isArchived ? cleanText(f.archiveReason, 1e3) : null
        ]);
        await syncFundOpenings(client, f);
      }
      console.log("[DB DEBUG] Organization funds saved");
    }
    if (state.membershipPayments && Array.isArray(state.membershipPayments)) {
      const activePayments = state.membershipPayments.filter(
        (p) => p && typeof p.id === "string" && !deletedMembershipPaymentIds.has(p.id)
      );
      console.log("[DB DEBUG] Saving", activePayments.length, "membership payments...");
      for (const p of activePayments) {
        const year = Math.floor(cleanNumber(p.year));
        if (!year || year < 2e3 || year > 2100) continue;
        await client.query(`
          INSERT INTO membership_payments(id, member_id, member_name, member_id_number, year, amount, date_paid, method, reference_no, status, recorded_by, recorded_at, verified_by, verified_date, voided_by, voided_date, void_reason, notes, transaction_id)
  VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
          ON CONFLICT (id) DO UPDATE SET
  member_id = EXCLUDED.member_id,
    member_name = EXCLUDED.member_name,
    member_id_number = EXCLUDED.member_id_number,
    year = EXCLUDED.year,
    amount = EXCLUDED.amount,
    date_paid = EXCLUDED.date_paid,
    method = EXCLUDED.method,
    reference_no = EXCLUDED.reference_no,
    status = EXCLUDED.status,
    recorded_by = EXCLUDED.recorded_by,
    recorded_at = EXCLUDED.recorded_at,
    verified_by = EXCLUDED.verified_by,
    verified_date = EXCLUDED.verified_date,
    voided_by = EXCLUDED.voided_by,
    voided_date = EXCLUDED.voided_date,
    void_reason = EXCLUDED.void_reason,
    notes = EXCLUDED.notes,
    transaction_id = EXCLUDED.transaction_id;
  `, [
          p.id,
          cleanText(p.memberId, 100),
          cleanText(p.memberName, 200) || "Member",
          cleanText(p.memberIdNumber, 100),
          year,
          cleanNumber(p.amount),
          cleanDateString(p.datePaid, 50),
          cleanText(p.method, 50) || "Cash",
          cleanText(p.referenceNo, 100),
          String(p.status) === "Voided" ? "Voided" : "Verified",
          cleanText(p.recordedBy, 200),
          cleanDateString(p.recordedAt, 50),
          cleanText(p.verifiedBy, 200) || cleanText(p.recordedBy, 200) || "Treasurer",
          cleanDateString(p.verifiedDate, 50) || cleanDateString(p.datePaid, 50),
          cleanText(p.voidedBy, 200),
          cleanDateString(p.voidedDate, 50),
          cleanText(p.voidReason, 2e3),
          cleanText(p.notes, 2e3),
          cleanText(p.transactionId, 100)
        ]);
      }
    }
    if (state.membershipYearSnapshots && Array.isArray(state.membershipYearSnapshots)) {
      for (const snap of state.membershipYearSnapshots) {
        const year = Math.floor(cleanNumber(snap.year));
        if (!year || year < 2e3 || year > 2100) continue;
        await client.query(`
          INSERT INTO membership_year_snapshots(year, closed_by, closed_at, dues_amount, total_members, paid_members, unpaid_members, total_collected, listed_members, unpaid_member_ids, remarks)
  VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
          ON CONFLICT(year) DO NOTHING;
  `, [
          year,
          cleanText(snap.closedBy, 200),
          cleanDateString(snap.closedAt, 50),
          cleanNumber(snap.duesAmount),
          Math.floor(cleanNumber(snap.totalMembers)),
          Math.floor(cleanNumber(snap.paidMembers)),
          Math.floor(cleanNumber(snap.unpaidMembers)),
          cleanNumber(snap.totalCollected),
          JSON.stringify(Array.isArray(snap.listedMembers) ? snap.listedMembers : []),
          JSON.stringify(Array.isArray(snap.unpaidMemberIds) ? snap.unpaidMemberIds : []),
          cleanText(snap.remarks, 2e3)
        ]);
        await syncMembershipYearRoster(client, year, snap.listedMembers, snap.unpaidMemberIds);
      }
    }
    const saveMappings = [
      {
        table: "members",
        deletedIds: deletedMemberIds,
        fields: [
          ["name", "name", (r) => r.name],
          ["farm_location", "farmLocation", (r) => r.farmLocation || null],
          ["primary_crops", "primaryCrops", (r) => r.primaryCrops || []],
          ["contact_number", "contactNumber", (r) => r.contactNumber || null],
          ["status", "status", (r) => {
            const code = typeof r.memberIdNumber === "string" ? r.memberIdNumber.trim() : "";
            const hasIssuedId = Boolean(code && !/^pending\b/i.test(code));
            const reason = typeof r.inactiveReason === "string" ? r.inactiveReason.trim() : "";
            const isOnboardingReason = !reason || ["Unpaid dues", "Pending Secretary Approval", "Awaiting Treasurer Fee"].includes(reason);
            if (hasIssuedId && isOnboardingReason) return "Active";
            return r.status || "Active";
          }],
          ["joined_date", "joinedDate", (r) => r.joinedDate || null],
          ["member_id_number", "memberIdNumber", (r) => r.memberIdNumber || null],
          ["rsbsa_number", "rsbsaNumber", (r) => r.rsbsaNumber || null],
          ["is_rsbsa_registered", "isRsbsaRegistered", (r) => Boolean(r.isRsbsaRegistered)],
          ["avatar_url", "avatarUrl", (r) => r.avatarUrl || null],
          ["gender", "gender", (r) => r.gender || null],
          ["birth_date", "birthDate", (r) => r.birthDate || null],
          ["membership_paid_through", "membershipPaidThrough", (r) => r.membershipPaidThrough == null ? null : Math.floor(cleanNumber(r.membershipPaidThrough))],
          ["inactive_reason", "inactiveReason", (r) => {
            const code = typeof r.memberIdNumber === "string" ? r.memberIdNumber.trim() : "";
            const hasIssuedId = Boolean(code && !/^pending\b/i.test(code));
            const reason = typeof r.inactiveReason === "string" ? r.inactiveReason.trim() : "";
            const isOnboardingReason = !reason || ["Unpaid dues", "Pending Secretary Approval", "Awaiting Treasurer Fee"].includes(reason);
            if (hasIssuedId && isOnboardingReason) return null;
            return r.inactiveReason ? cleanText(r.inactiveReason, 500) : null;
          }],
          ["is_archived", "isArchived", (r) => Boolean(r.isArchived)],
          ["archived_date", "archivedDate", (r) => r.isArchived ? cleanDateString(r.archivedDate, 50) : null],
          ["archived_by", "archivedBy", (r) => r.isArchived ? cleanText(r.archivedBy, 200) : null],
          ["archive_reason", "archiveReason", (r) => r.isArchived ? cleanText(r.archiveReason, 1e3) : null]
        ]
      },
      {
        table: "meetings",
        deletedIds: deletedMeetingIds,
        fields: [
          ["title", "title", (r) => r.title],
          ["date", "date", (r) => r.date],
          ["location", "location", (r) => r.location],
          ["attendance_count", "attendanceCount", (r) => r.attendanceCount || 0],
          ["agenda", "agenda", (r) => r.agenda || ""],
          ["minutes", "minutes", (r) => r.minutes || ""],
          ["officer_in_charge", "officerInCharge", (r) => r.officerInCharge || ""],
          ["attendance_record", "attendanceRecord", (r) => JSON.stringify(r.attendanceRecord || {})],
          ["is_archived", "isArchived", (r) => Boolean(r.isArchived)],
          ["archived_date", "archivedDate", (r) => r.isArchived ? cleanDateString(r.archivedDate, 50) : null],
          ["archived_by", "archivedBy", (r) => r.isArchived ? cleanText(r.archivedBy, 200) : null],
          ["archive_reason", "archiveReason", (r) => r.isArchived ? cleanText(r.archiveReason, 1e3) : null]
        ]
      },
      {
        table: "products",
        deletedIds: deletedProductIds,
        fields: [
          ["name", "name", (r) => r.name],
          ["ceb_name", "cebName", (r) => r.cebName || null],
          ["category", "category", (r) => r.category],
          ["description", "description", (r) => r.description],
          ["unit", "unit", (r) => r.unit],
          ["price", "price", (r) => r.price],
          ["small_price", "eggSizePrices", (r) => sanitizeEggSizePrices(r.eggSizePrices)?.["Small"] ?? null],
          ["medium_price", "eggSizePrices", (r) => sanitizeEggSizePrices(r.eggSizePrices)?.["Medium"] ?? null],
          ["large_price", "eggSizePrices", (r) => sanitizeEggSizePrices(r.eggSizePrices)?.["Large"] ?? null],
          ["xl_price", "eggSizePrices", (r) => sanitizeEggSizePrices(r.eggSizePrices)?.["Extra Large (XL)"] ?? null],
          ["jumbo_price", "eggSizePrices", (r) => sanitizeEggSizePrices(r.eggSizePrices)?.["Jumbo"] ?? null],
          ["cracked_price", "eggSizePrices", (r) => sanitizeEggSizePrices(r.eggSizePrices)?.["Cracked / Slightly Broken"] ?? null],
          ["quantity_available", "quantityAvailable", (r) => r.quantityAvailable || null],
          ["stock_status", "stockStatus", (r) => r.stockStatus],
          ["farmer_name", "farmerName", (r) => r.farmerName || null],
          ["farmer_sitio", "farmerSitio", (r) => r.farmerSitio || null],
          ["farmer_phone", "farmerPhone", (r) => r.farmerPhone || null],
          ["contact_person", "contactPerson", (r) => r.contactPerson || null],
          ["image_url", "imageUrl", (r) => r.imageUrl || null],
          ["is_published", "isPublished", (r) => r.isPublished ?? true],
          ["updated_by", "updatedBy", (r) => r.updatedBy || null],
          ["managed_by", "managedBy", (r) => r.managedBy || null],
          ["date_updated", "dateUpdated", (r) => r.dateUpdated || null],
          ["is_archived", "isArchived", (r) => Boolean(r.isArchived)],
          ["archived_date", "archivedDate", (r) => r.isArchived ? cleanDateString(r.archivedDate, 50) : null],
          ["archived_by", "archivedBy", (r) => r.isArchived ? cleanText(r.archivedBy, 200) : null],
          ["archive_reason", "archiveReason", (r) => r.isArchived ? cleanText(r.archiveReason, 1e3) : null]
        ]
      },
      {
        table: "activities",
        deletedIds: deletedActivityIds,
        fields: [
          ["title", "title", (r) => r.title],
          ["ceb_title", "cebTitle", (r) => r.cebTitle || null],
          ["category", "category", (r) => r.category],
          ["scheduled_date", "scheduledDate", (r) => r.scheduledDate || r.dateScheduled || null],
          ["date_scheduled", "dateScheduled", (r) => r.dateScheduled || r.scheduledDate || null],
          ["scheduled_time", "scheduledTime", (r) => r.scheduledTime || r.timeScheduled || null],
          ["time_scheduled", "timeScheduled", (r) => r.timeScheduled || r.scheduledTime || null],
          ["location", "location", (r) => r.location],
          ["description", "description", (r) => r.description],
          ["organizer", "organizer", (r) => r.organizer],
          ["status", "status", (r) => r.status],
          ["status_reason", "statusReason", (r) => r.statusReason || null],
          ["documented_notes", "documentedNotes", (r) => r.documentedNotes || null],
          ["attendees_count", "attendeesCount", (r) => r.attendeesCount || 0],
          ["target_audience", "targetAudience", (r) => r.targetAudience || null],
          ["image_url", "imageUrl", (r) => r.imageUrl || null],
          ["is_archived", "isArchived", (r) => Boolean(r.isArchived)],
          ["archived_date", "archivedDate", (r) => r.isArchived ? cleanDateString(r.archivedDate, 50) : null],
          ["archived_by", "archivedBy", (r) => r.isArchived ? cleanText(r.archivedBy, 200) : null],
          ["archive_reason", "archiveReason", (r) => r.isArchived ? cleanText(r.archiveReason, 1e3) : null]
        ]
      },
      {
        table: "inventory",
        deletedIds: deletedInventoryIds,
        fields: [
          ["name", "name", (r) => cleanText(r.name, 300) || "Unnamed inventory item"],
          ["asset_type", "assetType", (r) => r.assetType === "rental" || r.category === "Rental Assets" || Boolean(r.catalogProductId) ? "rental" : "usable"],
          ["category", "category", (r) => cleanText(r.category, 100) || "Other"],
          ["quantity", "quantity", (r) => Math.floor(cleanNumber(r.quantity))],
          ["damaged_quantity", "damagedQuantity", (r) => Math.min(
            Math.floor(cleanNumber(r.quantity)),
            Math.floor(cleanNumber(r.damagedQuantity))
          )],
          ["lost_quantity", "lostQuantity", (r) => Math.min(
            Math.floor(cleanNumber(r.quantity)),
            Math.floor(cleanNumber(r.lostQuantity))
          )],
          ["used_quantity", "usedQuantity", (r) => Math.min(
            Math.floor(cleanNumber(r.quantity)),
            Math.floor(cleanNumber(r.usedQuantity))
          )],
          ["unit", "unit", (r) => cleanText(r.unit, 50) || "units"],
          ["item_condition", "condition", (r) => cleanText(r.condition, 50) || "Good"],
          ["location", "location", (r) => cleanText(r.location, 500)],
          ["notes", "notes", (r) => cleanText(r.notes, 5e3)],
          ["catalog_product_id", "catalogProductId", (r) => cleanText(r.catalogProductId, 100)],
          ["purchase_transaction_id", "purchaseTransactionId", (r) => cleanText(r.purchaseTransactionId, 100)],
          ["activity_id", "activityId", (r) => cleanText(r.activityId, 100)],
          ["meeting_id", "meetingId", (r) => cleanText(r.meetingId, 100)],
          ["recorded_by", "recordedBy", (r) => cleanText(r.recordedBy, 200) || "Treasurer"],
          ["date_recorded", "dateRecorded", (r) => cleanDateString(r.dateRecorded, 50)],
          ["last_updated", "lastUpdated", (r) => cleanDateString(r.lastUpdated, 50)],
          ["is_archived", "isArchived", (r) => Boolean(r.isArchived)],
          ["archived_date", "archivedDate", (r) => r.isArchived ? cleanDateString(r.archivedDate, 50) : null],
          ["archived_by", "archivedBy", (r) => r.isArchived ? cleanText(r.archivedBy, 200) : null],
          ["archive_reason", "archiveReason", (r) => r.isArchived ? cleanText(r.archiveReason, 1e3) : null]
        ]
      },
      {
        table: "resolutions",
        deletedIds: deletedResolutionIds,
        fields: [
          ["resolution_number", "resolutionNumber", (r) => r.resolutionNumber],
          ["title", "title", (r) => r.title],
          ["description", "description", (r) => r.description],
          ["date_agreed", "dateAgreed", (r) => r.dateAgreed],
          ["moved_by", "movedBy", (r) => r.movedBy],
          ["seconded_by", "secondedBy", (r) => r.secondedBy],
          ["vote_in_favor", "voteInFavor", (r) => r.voteInFavor],
          ["vote_against", "voteAgainst", (r) => r.voteAgainst],
          ["vote_abstain", "voteAbstain", (r) => r.voteAbstain],
          ["status", "status", (r) => r.status],
          ["is_archived", "isArchived", (r) => Boolean(r.isArchived)],
          ["archived_date", "archivedDate", (r) => r.isArchived ? cleanDateString(r.archivedDate, 50) : null],
          ["archived_by", "archivedBy", (r) => r.isArchived ? cleanText(r.archivedBy, 200) : null],
          ["archive_reason", "archiveReason", (r) => r.isArchived ? cleanText(r.archiveReason, 1e3) : null]
        ]
      },
      {
        table: "announcements",
        deletedIds: deletedAnnouncementIds,
        fields: [
          ["title", "title", (r) => r.title],
          ["category", "category", (r) => r.category],
          ["content", "content", (r) => r.content],
          ["date_posted", "datePosted", (r) => r.datePosted],
          ["priority", "priority", (r) => r.priority],
          ["posted_by", "postedBy", (r) => r.postedBy],
          ["is_archived", "isArchived", (r) => Boolean(r.isArchived)],
          ["archived_date", "archivedDate", (r) => r.isArchived ? cleanDateString(r.archivedDate, 50) : null],
          ["archived_by", "archivedBy", (r) => r.isArchived ? cleanText(r.archivedBy, 200) : null],
          ["archive_reason", "archiveReason", (r) => r.isArchived ? cleanText(r.archiveReason, 1e3) : null]
        ]
      },
      {
        table: "achievements",
        deletedIds: deletedAchievementIds,
        fields: [
          ["year", "year", (r) => r.year],
          ["title", "title", (r) => r.title],
          ["ceb_title", "cebTitle", (r) => r.cebTitle || null],
          ["description", "description", (r) => r.description],
          ["icon", "icon", (r) => r.icon || "Trophy"],
          ["is_archived", "isArchived", (r) => Boolean(r.isArchived)],
          ["archived_date", "archivedDate", (r) => r.isArchived ? cleanDateString(r.archivedDate, 50) : null],
          ["archived_by", "archivedBy", (r) => r.isArchived ? cleanText(r.archivedBy, 200) : null],
          ["archive_reason", "archiveReason", (r) => r.isArchived ? cleanText(r.archiveReason, 1e3) : null]
        ]
      },
      {
        table: "organization_funds",
        deletedIds: deletedFundIds,
        fields: [
          ["name", "name", (r) => r.name],
          ["code", "code", (r) => r.code],
          ["initial_fund", "initialFund", (r) => getInitialFund(r)],
          ["current_balance", "currentBalance", (r) => r.currentBalance || 0],
          ["initial_fcct", "initialFcct", (r) => cleanOptionalSignedNumber(r.initialFcct)],
          ["initial_cash", "initialCash", (r) => cleanOptionalSignedNumber(r.initialCash)],
          ["initial_collectibles", "initialCollectibles", (r) => cleanOptionalSignedNumber(r.initialCollectibles)],
          ["savings_deposit_fcct", "savingsDepositFcct", (r) => cleanOptionalSignedNumber(r.savingsDepositFcct)],
          ["cash_on_hand", "cashOnHand", (r) => cleanOptionalSignedNumber(r.cashOnHand)],
          ["collectibles", "collectibles", (r) => cleanOptionalSignedNumber(r.collectibles)],
          ["description", "description", (r) => r.description || ""],
          ["custodian", "custodian", (r) => r.custodian || ""],
          ["last_updated", "lastUpdated", (r) => r.lastUpdated || (/* @__PURE__ */ new Date()).toISOString().split("T")[0]],
          ["category", "category", (r) => r.category || null],
          ["source_origin", "source", (r) => r.source || null],
          ["is_archived", "isArchived", (r) => Boolean(r.isArchived)],
          ["archived_date", "archivedDate", (r) => r.isArchived ? cleanDateString(r.archivedDate, 50) : null],
          ["archived_by", "archivedBy", (r) => r.isArchived ? cleanText(r.archivedBy, 200) : null],
          ["archive_reason", "archiveReason", (r) => r.isArchived ? cleanText(r.archiveReason, 1e3) : null]
        ]
      },
      {
        table: "delegation_requests",
        deletedIds: deletedDelegationIds,
        fields: [
          ["requested_by", "requestedBy", (r) => r.requestedBy],
          ["reason", "reason", (r) => r.reason],
          ["scopes", "scopes", (r) => JSON.stringify(Array.isArray(r.scopes) ? r.scopes : [])],
          ["requested_date", "requestedDate", (r) => r.requestedDate],
          ["effective_start", "effectiveStart", (r) => r.effectiveStart || null],
          ["effective_end", "effectiveEnd", (r) => r.effectiveEnd || null],
          ["status", "status", (r) => r.status || "Pending"],
          ["reviewed_by", "reviewedBy", (r) => r.reviewedBy || null],
          ["reviewed_date", "reviewedDate", (r) => r.reviewedDate || null],
          ["remarks", "remarks", (r) => r.remarks || null]
        ]
      }
    ];
    for (const mapping of saveMappings) {
      const stateKeyByTable = {
        system_logs: ["systemLogs", "logs"],
        organization_funds: ["organizationFunds", "funds"],
        delegation_requests: ["delegationRequests"]
      };
      const stateKeys = stateKeyByTable[mapping.table] || [mapping.table];
      let rows = stateKeys.map((key) => state[key]).find(Array.isArray);
      if (Array.isArray(rows) && mapping.table === "inventory" && rows.length > 0) {
        const loadIds = async (sql) => {
          const res = await client.query(sql);
          return new Set(res.rows.map((row) => String(row.id)));
        };
        const hasCatalogRef = rows.some((r) => cleanText(r?.catalogProductId, 100));
        const hasTxRef = rows.some((r) => cleanText(r?.purchaseTransactionId, 100));
        const hasActRef = rows.some((r) => cleanText(r?.activityId, 100));
        const hasMtgRef = rows.some((r) => cleanText(r?.meetingId, 100));
        const validProductIds = hasCatalogRef ? await loadIds("SELECT id FROM products") : null;
        const validTxIds = hasTxRef ? await loadIds("SELECT id FROM financial_transactions") : null;
        const validActivityIds = hasActRef ? await loadIds("SELECT id FROM activities") : null;
        const validMeetingIds = hasMtgRef ? await loadIds("SELECT id FROM meetings") : null;
        rows = rows.map((r) => {
          if (!r || typeof r !== "object") return r;
          const catalogProductId = cleanText(r.catalogProductId, 100);
          const purchaseTransactionId = cleanText(r.purchaseTransactionId, 100);
          const activityId = cleanText(r.activityId, 100);
          const meetingId = cleanText(r.meetingId, 100);
          return {
            ...r,
            catalogProductId: catalogProductId && validProductIds?.has(catalogProductId) ? catalogProductId : null,
            purchaseTransactionId: purchaseTransactionId && validTxIds?.has(purchaseTransactionId) ? purchaseTransactionId : null,
            activityId: activityId && validActivityIds?.has(activityId) ? activityId : null,
            meetingId: meetingId && validMeetingIds?.has(meetingId) ? meetingId : null
          };
        });
      }
      if (Array.isArray(rows)) {
        await saveEntity(client, rows, mapping);
        if (mapping.table === "members") {
          await syncBulkMemberCrops(client, rows, deletedMemberIds);
          for (const m of rows) {
            if (!m?.id || deletedMemberIds.has(m.id)) continue;
            if (Array.isArray(m.affiliations) && m.affiliations.length > 0) {
              await syncMemberAffiliations(client, m.id, m.affiliations);
            }
          }
        } else if (mapping.table === "delegation_requests") {
          for (const dr of rows) {
            if (!dr?.id || deletedDelegationIds.has(dr.id)) continue;
            if (Array.isArray(dr.scopes)) {
              await syncDelegationRequestScopes(client, dr.id, dr.scopes);
            }
          }
        }
      }
    }
    if (Array.isArray(state.financialTransactions || state.transactions) || Array.isArray(state.organizationFunds || state.funds)) {
      await client.query(`
        UPDATE financial_transactions ft
        SET fund_id = f.id
        FROM organization_funds f
        WHERE ft.fund_source IS NOT NULL AND trim(ft.fund_source) <> ''
          AND (
            lower(trim(ft.fund_source)) = lower(trim(f.id))
            OR lower(trim(ft.fund_source)) = lower(trim(f.code))
            OR lower(trim(ft.fund_source)) = lower(trim(f.name))
            OR lower(trim(ft.fund_source)) LIKE lower(trim(f.code)) || ' (%'
          )
          AND (ft.fund_id IS DISTINCT FROM f.id);
      `);
    }
    if (state.livestockIgp || Array.isArray(state.organizationFunds || state.funds)) {
      await client.query(`
        UPDATE afa_igp_expenses t
        SET fund_id = f.id
        FROM organization_funds f
        WHERE t.fund_source IS NOT NULL AND trim(t.fund_source) <> ''
          AND (
            lower(trim(t.fund_source)) = lower(trim(f.id))
            OR lower(trim(t.fund_source)) = lower(trim(f.code))
            OR lower(trim(t.fund_source)) = lower(trim(f.name))
            OR lower(trim(t.fund_source)) LIKE lower(trim(f.code)) || ' (%'
          )
          AND (t.fund_id IS DISTINCT FROM f.id);
      `);
      await client.query(`
        UPDATE afa_igp_sales t
        SET fund_id = f.id
        FROM organization_funds f
        WHERE t.fund_source IS NOT NULL AND trim(t.fund_source) <> ''
          AND (
            lower(trim(t.fund_source)) = lower(trim(f.id))
            OR lower(trim(t.fund_source)) = lower(trim(f.code))
            OR lower(trim(t.fund_source)) = lower(trim(f.name))
            OR lower(trim(t.fund_source)) LIKE lower(trim(f.code)) || ' (%'
          )
          AND (t.fund_id IS DISTINCT FROM f.id);
      `);
    }
    if (Array.isArray(state.members) || Array.isArray(state.users)) {
      await client.query(`
        UPDATE users u
        SET member_id = m.id
        FROM members m
        WHERE u.member_id IS NULL AND m.id = u.id;
      `);
    }
    if (Array.isArray(state.products) || Array.isArray(state.members)) {
      await client.query(`
        UPDATE products p
        SET seller_member_id = NULL
        WHERE p.seller_member_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM members m WHERE m.id = p.seller_member_id);
      `);
      await client.query(`
        UPDATE products p
        SET seller_member_id = m.id
        FROM members m
        WHERE p.seller_member_id IS NULL
          AND p.farmer_name IS NOT NULL AND trim(p.farmer_name) <> ''
          AND lower(trim(p.farmer_name)) = lower(trim(m.name));
      `);
    }
    console.log("[DB DEBUG] Committing transaction...");
    await client.query("COMMIT");
    console.log("[DB DEBUG] Transaction committed successfully");
    return { success: true };
  } catch (err) {
    console.error("[DB DEBUG] Transaction failed:", {
      message: err?.message,
      code: err?.code,
      detail: err?.detail,
      hint: err?.hint,
      where: err?.where
    });
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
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
function isValidDelegationDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = /* @__PURE__ */ new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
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
function isPresidentRole(role) {
  return role.trim().toLowerCase().replace(/\s+/g, "_") === "president";
}
function isSecretaryRole(role) {
  const normalized = role.trim().toLowerCase().replace(/\s+/g, "_");
  return normalized === "secretary" || normalized === "assistant_secretary";
}
function isTreasurerRole(role) {
  const normalized = role.trim().toLowerCase().replace(/\s+/g, "_");
  return normalized === "treasurer" || normalized === "assistant_treasurer";
}
function isMemberRole(role) {
  return String(role ?? "").trim().toLowerCase().replace(/\s+/g, "_") === "member";
}
function errorResponse(res, status, message) {
  return sendResponse(res, status, { success: false, message });
}
var AUTH_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1e3;
async function requireAuthenticated(req, res) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) errorResponse(res, 401, "Authentication required.");
    return user;
  } catch (error) {
    console.error("[Auth requireAuthenticated failure]", error?.message || error);
    errorResponse(res, 503, "Authentication service is temporarily unavailable.");
    return null;
  }
}

// src/api/push.ts
var MAX_EGG_COUNT = 1e5;
var ASSIGNABLE_ROLES = [
  "Vice_President",
  "Secretary",
  "Assistant_Secretary",
  "Board_Member",
  "Treasurer",
  "Assistant_Treasurer",
  "Auditor",
  "PIO",
  "Member"
];
function isValidSyncState(state) {
  return typeof state === "object" && state !== null && !Array.isArray(state);
}
var PRESIDENT_APPROVAL_FIELDS = [
  "presidentApprovalStatus",
  "presidentApprovedBy",
  "presidentApprovedDate",
  "presidentApprovalRemarks"
];
var AUDITOR_REVIEW_FIELDS = [
  "auditedStatus",
  "auditedBy",
  "auditedDate",
  "auditNotes",
  "auditorId",
  "auditId",
  "auditStage",
  "auditChecklist",
  "approvedAmount",
  "liquidatedAmount",
  "varianceAmount",
  "receiptNumber",
  "receiptImageUrl",
  "additionalReceiptUrls",
  "receiptHash",
  "liquidationOpenedDate",
  "liquidationDeadline",
  "receiptSubmittedBy",
  "receiptSubmittedDate"
];
function isVicePresidentRole(role) {
  return role.trim().toLowerCase().replace(/\s+/g, "_") === "vice_president";
}
function toDelegationRequest(row) {
  return {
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
  };
}
async function getUserDelegationScopes(userId) {
  const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const result = await getPool().query(
    `SELECT id, requested_by, reason, scopes, requested_date, effective_start, effective_end,
            status, reviewed_by, reviewed_date, remarks
     FROM delegation_requests
     WHERE requested_by = $1 AND status = 'Approved'
       AND effective_start <= $2 AND effective_end >= $2`,
    [userId, today]
  );
  return getActiveDelegationScopes(result.rows.map(toDelegationRequest), userId);
}
async function handleDelegationAction(action, user, res) {
  const pool = getPool();
  const actionType = action.action;
  const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  if (actionType === "request") {
    if (!isVicePresidentRole(user.role)) {
      sendResponse(res, 403, { success: false, message: "Only the Vice President may request delegated access." });
      return;
    }
    const reason = typeof action.reason === "string" ? action.reason.trim() : "";
    const scopes = Array.isArray(action.scopes) ? [...new Set(action.scopes.filter(
      (scope) => typeof scope === "string" && DELEGATION_SCOPES.includes(scope)
    ))] : [];
    const effectiveStart = typeof action.effectiveStart === "string" ? action.effectiveStart : "";
    const effectiveEnd = typeof action.effectiveEnd === "string" ? action.effectiveEnd : "";
    if (!reason || reason.length > 2e3 || scopes.length === 0 || !isValidDelegationDate(effectiveStart) || !isValidDelegationDate(effectiveEnd) || effectiveStart < today || effectiveEnd < effectiveStart) {
      sendResponse(res, 400, { success: false, message: "Provide a reason, at least one valid scope, and a valid future access period." });
      return;
    }
    const requestId2 = randomUUID();
    const inserted = await pool.query(
      `INSERT INTO delegation_requests
        (id, requested_by, reason, scopes, requested_date, effective_start, effective_end, status)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, 'Pending')
       RETURNING id, requested_by, reason, scopes, requested_date, effective_start, effective_end,
                 status, reviewed_by, reviewed_date, remarks`,
      [requestId2, user.id, reason, JSON.stringify(scopes), today, effectiveStart, effectiveEnd]
    );
    const createdId = inserted.rows[0]?.id || requestId2;
    for (const scope of scopes) {
      await pool.query(
        "INSERT INTO delegation_request_scopes(request_id, scope) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [createdId, scope]
      ).catch(() => void 0);
    }
    sendResponse(res, 200, {
      success: true,
      delegationRequest: toDelegationRequest(inserted.rows[0])
    });
    return;
  }
  if (actionType !== "approve" && actionType !== "decline" && actionType !== "revoke") {
    sendResponse(res, 400, { success: false, message: "A valid delegation action is required." });
    return;
  }
  if (!isPresidentRole(user.role)) {
    sendResponse(res, 403, { success: false, message: "Only the President may review or revoke delegated access." });
    return;
  }
  const requestId = typeof action.requestId === "string" ? action.requestId.trim() : "";
  const remarks = typeof action.remarks === "string" ? action.remarks.trim() : "";
  if (!requestId || requestId.length > 100 || remarks.length > 2e3) {
    sendResponse(res, 400, { success: false, message: "A valid request and remarks are required." });
    return;
  }
  const nextStatus = actionType === "approve" ? "Approved" : actionType === "decline" ? "Declined" : "Revoked";
  const allowedStatus = actionType === "revoke" ? "Approved" : "Pending";
  const updated = await pool.query(
    `UPDATE delegation_requests
     SET status = $1, reviewed_by = $2, reviewed_date = $3, remarks = $4
     WHERE id = $5 AND status = $6
       AND ($7 <> 'Revoked' OR effective_end >= $3)
     RETURNING id, requested_by, reason, scopes, requested_date, effective_start, effective_end,
               status, reviewed_by, reviewed_date, remarks`,
    [nextStatus, user.id, today, remarks || null, requestId, allowedStatus, nextStatus]
  );
  if (updated.rowCount === 0) {
    sendResponse(res, 409, { success: false, message: "The request is no longer pending or active." });
    return;
  }
  sendResponse(res, 200, {
    success: true,
    delegationRequest: toDelegationRequest(updated.rows[0])
  });
}
function extractAuditorReview(state, role) {
  const normalized = role.trim().toLowerCase().replace(/\s+/g, "_");
  if (normalized !== "auditor") return null;
  const incoming = state.financialTransactions ?? state.transactions;
  if (!Array.isArray(incoming)) return null;
  const reviews = [];
  for (const record of incoming) {
    if (!record || typeof record !== "object") continue;
    const row = record;
    if (typeof row.id !== "string" || !row.id) continue;
    const status = row.auditedStatus;
    const hasReceiptSubmission = Boolean(row.receiptImageUrl || row.receiptNumber);
    if (status !== "Audited" && status !== "Flagged" && !hasReceiptSubmission) continue;
    const review = { id: row.id };
    for (const field of AUDITOR_REVIEW_FIELDS) {
      if (row[field] !== void 0) review[field] = row[field];
    }
    reviews.push(review);
  }
  return reviews.length > 0 ? reviews : null;
}
function extractPresidentFinancialApproval(state, role, hasDelegatedApproval = false) {
  if (!isPresidentRole(role) && !(hasDelegatedApproval && isVicePresidentRole(role))) return null;
  const incoming = state.financialTransactions ?? state.transactions;
  if (!Array.isArray(incoming)) return null;
  const approvals = [];
  for (const record of incoming) {
    if (!record || typeof record !== "object") continue;
    const row = record;
    if (typeof row.id !== "string" || !row.id) continue;
    const status = row.presidentApprovalStatus;
    if (status !== "Approved" && status !== "Returned") continue;
    const approval = { id: row.id };
    for (const field of PRESIDENT_APPROVAL_FIELDS) {
      if (row[field] !== void 0) approval[field] = row[field];
    }
    approvals.push(approval);
  }
  return approvals.length > 0 ? approvals : null;
}
function separateEggHarvestsFromFinancialState(state, role, name, _hasDelegatedApproval = false) {
  const safeState = { ...state };
  const livestockIgp = safeState.livestockIgp;
  const eggHarvests = Array.isArray(safeState.eggHarvests) ? safeState.eggHarvests : Array.isArray(livestockIgp?.eggHarvests) ? livestockIgp.eggHarvests : [];
  const rawMortalityLogs = Array.isArray(safeState.mortalityLogs) ? safeState.mortalityLogs : Array.isArray(livestockIgp?.mortalityLogs) ? livestockIgp.mortalityLogs : [];
  const normalizedRole = role.trim().toLowerCase().replace(/\s+/g, "_");
  const isMember = normalizedRole === "member";
  const mayUpdateEggWorkflow = normalizedRole === "auditor";
  const mayManageMortalityLogs = normalizedRole.length > 0;
  for (const key of ["transactions", "financialTransactions", "funds", "organizationFunds", "livestockIgp"]) {
    delete safeState[key];
  }
  if (safeState.deletedIds && typeof safeState.deletedIds === "object") {
    const {
      transactions: _transactions,
      financialTransactions: _financialTransactions,
      funds: _funds,
      organizationFunds: _organizationFunds,
      ...allowedDeletions
    } = safeState.deletedIds;
    safeState.deletedIds = allowedDeletions;
  }
  if (safeState.deleteItem) {
    const entity = String(safeState.deleteItem.entity || "").toLowerCase().replace(/[\s-]/g, "_");
    if (["transaction", "transactions", "financial_transaction", "financial_transactions", "fund", "funds", "organization_fund", "organization_funds"].includes(entity)) {
      delete safeState.deleteItem;
    }
  }
  if (isMember) {
    safeState.eggHarvests = eggHarvests.filter(
      (entry) => entry && typeof entry === "object" && entry.status === "Pending Audit" && typeof name === "string" && entry.collectedBy === name && Number.isInteger(entry.eggCount) && entry.eggCount >= 0 && entry.eggCount <= MAX_EGG_COUNT && typeof entry.date === "string" && typeof entry.time === "string"
    ).map((entry) => {
      const cleanBreakdown = sanitizeEggSizeBreakdown(entry.sizeBreakdown);
      return {
        ...typeof entry.id === "string" ? { id: entry.id } : {},
        ...typeof entry.produce === "string" && entry.produce.trim() ? { produce: entry.produce.trim().slice(0, 200) } : {},
        collectedBy: entry.collectedBy,
        eggCount: entry.eggCount,
        ...cleanBreakdown ? { sizeBreakdown: cleanBreakdown } : {},
        date: entry.date.slice(0, 50),
        time: entry.time.slice(0, 50),
        status: "Pending Audit",
        notes: typeof entry.notes === "string" ? entry.notes.slice(0, 1e3) : void 0
      };
    });
    safeState.appendEggHarvests = true;
  } else if (mayUpdateEggWorkflow) {
    safeState.eggHarvests = eggHarvests;
    delete safeState.appendEggHarvests;
  } else {
    delete safeState.eggHarvests;
    delete safeState.appendEggHarvests;
  }
  const sanitizeMortalityEntry = (entry) => {
    if (!entry || typeof entry !== "object") return null;
    const qty = Math.floor(Number(entry.quantity) || 0);
    if (qty <= 0 || qty > MAX_EGG_COUNT) return null;
    if (typeof entry.id !== "string" || !entry.id.trim()) return null;
    if (typeof entry.produce !== "string" || !entry.produce.trim()) return null;
    if (typeof entry.date !== "string" || !entry.date.trim()) return null;
    return {
      id: entry.id.trim().slice(0, 100),
      produce: entry.produce.trim().slice(0, 200),
      stage: typeof entry.stage === "string" && entry.stage.trim() ? entry.stage.trim().slice(0, 100) : "General",
      date: entry.date.trim().slice(0, 50),
      quantity: qty,
      cause: typeof entry.cause === "string" && entry.cause.trim() ? entry.cause.trim().slice(0, 200) : void 0,
      notes: typeof entry.notes === "string" && entry.notes.trim() ? entry.notes.trim().slice(0, 1e3) : void 0,
      recordedBy: typeof entry.recordedBy === "string" && entry.recordedBy.trim() ? entry.recordedBy.trim().slice(0, 200) : name || "Caretaker"
    };
  };
  if (rawMortalityLogs.length > 0 && (isMember || mayManageMortalityLogs)) {
    safeState.mortalityLogs = rawMortalityLogs.map(sanitizeMortalityEntry).filter((entry) => Boolean(entry));
    safeState.appendMortalityLogs = true;
  } else {
    delete safeState.mortalityLogs;
    delete safeState.appendMortalityLogs;
  }
  return safeState;
}
async function handler(req, res) {
  if (req.method && req.method !== "POST") return sendResponse(res, 405, { success: false, message: "Method not allowed." });
  if (rejectCrossOriginMutation(req)) return sendResponse(res, 403, { success: false, message: "Cross-origin requests are not allowed." });
  if (!isDatabaseConfigured()) return sendResponse(res, 503, { success: false, message: "Database is not configured." });
  const user = await requireAuthenticated(req, res);
  if (!user) return;
  try {
    const rawState = await parseRequestBody(req);
    if (!isValidSyncState(rawState)) {
      return sendResponse(res, 400, { success: false, message: "A valid state object is required." });
    }
    await ensureDatabaseSchema(getPool());
    const state = rawState;
    if (state.delegationAction !== void 0) {
      if (Object.keys(state).length !== 1 || typeof state.delegationAction !== "object" || state.delegationAction === null) {
        return sendResponse(res, 400, { success: false, message: "Delegation actions must be sent separately." });
      }
      await handleDelegationAction(state.delegationAction, user, res);
      return;
    }
    if (state.delegationRequests !== void 0) {
      return sendResponse(res, 403, { success: false, message: "Delegation records can only be changed through the review workflow." });
    }
    const isVicePresident = isVicePresidentRole(user.role);
    const delegationScopes = isVicePresident ? await getUserDelegationScopes(user.id) : /* @__PURE__ */ new Set();
    if (state.roleUpdate !== void 0) {
      if (!isPresidentRole(user.role)) {
        return sendResponse(res, 403, { success: false, message: "Only the President may designate or reassign officer roles." });
      }
      if (typeof state.roleUpdate !== "object" || state.roleUpdate === null || Array.isArray(state.roleUpdate)) {
        return sendResponse(res, 400, { success: false, message: "A valid user and assignable role are required." });
      }
      const { userId, role } = state.roleUpdate;
      if (typeof userId !== "string" || !userId.trim() || typeof role !== "string" || !ASSIGNABLE_ROLES.includes(role)) {
        return sendResponse(res, 400, { success: false, message: "A valid user and assignable role are required." });
      }
      const result = await getPool().query(
        `UPDATE users
         SET role = $1
         WHERE id = $2 AND lower(replace(role, ' ', '_')) <> 'president'
         RETURNING id`,
        [role, userId]
      );
      if (result.rowCount === 0) {
        return sendResponse(res, 409, { success: false, message: "The account was not found or cannot be reassigned. Presidential changes require the turnover workflow." });
      }
      const roleLogList = Array.isArray(state.systemLogs) ? state.systemLogs : Array.isArray(state.logs) ? state.logs : null;
      if (roleLogList && roleLogList.length > 0) {
        await saveFullStateToPostgres(getPool(), { systemLogs: roleLogList });
      }
      return sendResponse(res, 200, { success: true, offlineMode: false, message: "Officer role designation saved." });
    }
    if (state.deleteItem && ["officer", "officers"].includes(String(state.deleteItem.entity).toLowerCase())) {
      return sendResponse(res, 403, { success: false, message: "User accounts cannot be deleted through bulk synchronization." });
    }
    if (state.deleteItem && ["user", "users"].includes(String(state.deleteItem.entity).toLowerCase())) {
      if (!isPresidentRole(user.role) && !isSecretaryRole(user.role)) {
        return sendResponse(res, 403, { success: false, message: "User accounts cannot be deleted through bulk synchronization." });
      }
      const targetUserId = typeof state.deleteItem.id === "string" ? state.deleteItem.id.trim() : "";
      if (!targetUserId || targetUserId === user.id) {
        return sendResponse(res, 403, { success: false, message: "User accounts cannot be deleted through bulk synchronization." });
      }
      const targetRes = await getPool().query("SELECT id, role FROM users WHERE id = $1", [targetUserId]);
      if (targetRes.rows.some((r) => !isMemberRole(r.role))) {
        return sendResponse(res, 403, { success: false, message: "User accounts cannot be deleted through bulk synchronization." });
      }
    }
    let safeState = { ...state };
    if (!isPresidentRole(user.role)) {
      if (Array.isArray(safeState.users)) {
        if (isSecretaryRole(user.role) || isTreasurerRole(user.role)) {
          safeState.users = safeState.users.filter(
            (u) => u && typeof u === "object" && (u.role === "Member" || u.id === user.id)
          );
        } else {
          const ownRows = safeState.users.filter((u) => u && typeof u === "object" && u.id === user.id);
          if (ownRows.length > 0) {
            safeState.users = ownRows;
          } else {
            delete safeState.users;
          }
        }
      } else {
        delete safeState.users;
      }
    }
    const roleAuthorized = state.roleUpdate !== void 0;
    if (Array.isArray(safeState.users)) {
      safeState.users = sanitizeUserRows(safeState.users, { roleAuthorized });
    }
    if (isVicePresident) {
      const deletedAnnouncements = Array.isArray(safeState.deletedIds?.announcements) ? safeState.deletedIds.announcements : [];
      const deletedActivities = Array.isArray(safeState.deletedIds?.activities) ? safeState.deletedIds.activities : [];
      const deleteEntity = String(safeState.deleteItem?.entity || "").toLowerCase().replace(/[\s-]/g, "_");
      if (deletedAnnouncements.length > 0 || deletedActivities.length > 0 || ["announcement", "announcements", "activity", "activities"].includes(deleteEntity)) {
        return sendResponse(res, 403, { success: false, message: "Delegated publishing does not include editing or deleting existing posts." });
      }
      const contentAllowed = delegationScopes.has("announcements_activities");
      for (const entity of ["announcements", "activities"]) {
        const incoming = safeState[entity];
        if (!Array.isArray(incoming)) continue;
        const ids = incoming.filter((record) => record && typeof record.id === "string").map((record) => String(record.id).slice(0, 100));
        const existing = ids.length > 0 ? await getPool().query(`SELECT id FROM ${entity} WHERE id = ANY($1::varchar[])`, [ids]) : { rows: [] };
        const existingIds = new Set(existing.rows.map((row) => row.id));
        const newRecords = incoming.filter(
          (record) => record && typeof record.id === "string" && !existingIds.has(String(record.id).slice(0, 100))
        );
        if (newRecords.length > 0 && !contentAllowed) {
          return sendResponse(res, 403, { success: false, message: "An active announcement and activity delegation is required to publish." });
        }
        if (!contentAllowed) {
          delete safeState[entity];
        } else if (entity === "announcements") {
          if (newRecords.some(
            (record) => typeof record.title !== "string" || !record.title.trim() || typeof record.content !== "string" || !record.content.trim()
          )) {
            return sendResponse(res, 400, { success: false, message: "A title and announcement content are required." });
          }
          safeState.announcements = newRecords.map((record) => ({
            id: String(record.id).slice(0, 100),
            title: typeof record.title === "string" ? record.title.slice(0, 200) : "",
            category: typeof record.category === "string" ? record.category.slice(0, 100) : "General",
            content: typeof record.content === "string" ? record.content.slice(0, 1e4) : "",
            datePosted: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
            priority: ["Low", "Medium", "High"].includes(record.priority) ? record.priority : "Low",
            postedBy: `Vice President (${user.name})`
          }));
        } else {
          if (newRecords.some(
            (record) => typeof record.title !== "string" || !record.title.trim() || typeof record.description !== "string" || !record.description.trim() || typeof (record.scheduledDate || record.dateScheduled) !== "string" || typeof record.location !== "string" || !record.location.trim()
          )) {
            return sendResponse(res, 400, { success: false, message: "A title, date, location, and activity description are required." });
          }
          safeState.activities = newRecords.map((record) => ({
            id: String(record.id).slice(0, 100),
            title: typeof record.title === "string" ? record.title.slice(0, 200) : "",
            cebTitle: typeof record.cebTitle === "string" ? record.cebTitle.slice(0, 200) : void 0,
            category: typeof record.category === "string" ? record.category.slice(0, 100) : "General",
            scheduledDate: typeof record.scheduledDate === "string" ? record.scheduledDate.slice(0, 50) : "",
            dateScheduled: typeof record.dateScheduled === "string" ? record.dateScheduled.slice(0, 50) : void 0,
            scheduledTime: typeof record.scheduledTime === "string" ? record.scheduledTime.slice(0, 50) : "",
            timeScheduled: typeof record.timeScheduled === "string" ? record.timeScheduled.slice(0, 50) : void 0,
            location: typeof record.location === "string" ? record.location.slice(0, 500) : "",
            description: typeof record.description === "string" ? record.description.slice(0, 1e4) : "",
            organizer: `Vice President (${user.name})`,
            status: "Scheduled",
            documentedNotes: typeof record.documentedNotes === "string" ? record.documentedNotes.slice(0, 5e3) : void 0,
            attendeesCount: 0,
            targetAudience: typeof record.targetAudience === "string" ? record.targetAudience.slice(0, 500) : void 0,
            imageUrl: typeof record.imageUrl === "string" ? record.imageUrl : void 0
          }));
        }
      }
    }
    const normalizedPushRole = user.role.trim().toLowerCase().replace(/\s+/g, "_");
    const canManageProducts = ["president", "treasurer", "assistant_treasurer", "auditor", "pio"].includes(normalizedPushRole);
    const canManagePublicFeed = normalizedPushRole === "president" || normalizedPushRole === "pio";
    if (!canManageProducts) {
      const stateKeys = Object.keys(state);
      const isProductsOnlyMutation = stateKeys.length > 0 && stateKeys.every((key) => ["products", "deletedIds", "deleteItem"].includes(key)) && ("products" in state || safeState.deleteItem && ["product", "products"].includes(String(safeState.deleteItem.entity || "").toLowerCase()) || Boolean(safeState.deletedIds && Array.isArray(safeState.deletedIds.products) && safeState.deletedIds.products.length > 0));
      if (isProductsOnlyMutation) {
        return sendResponse(res, 403, {
          success: false,
          message: "Only the President, PIO, Treasurer, Assistant Treasurer, or Auditor may manage catalog products."
        });
      }
      delete safeState.products;
      if (safeState.deletedIds && typeof safeState.deletedIds === "object") {
        const { products: _deletedProducts, ...allowedDeletions } = safeState.deletedIds;
        safeState.deletedIds = allowedDeletions;
      }
      if (safeState.deleteItem && ["product", "products"].includes(String(safeState.deleteItem.entity || "").toLowerCase())) {
        delete safeState.deleteItem;
      }
    }
    if (!canManagePublicFeed && !isVicePresident) {
      const stateKeys = Object.keys(state);
      const isPublicFeedOnlyMutation = stateKeys.length > 0 && stateKeys.every((key) => ["announcements", "activities", "deletedIds", "deleteItem"].includes(key)) && ("announcements" in state || "activities" in state || safeState.deleteItem && ["announcement", "announcements", "activity", "activities"].includes(String(safeState.deleteItem.entity || "").toLowerCase()));
      if (isPublicFeedOnlyMutation) {
        return sendResponse(res, 403, {
          success: false,
          message: "Only the President, PIO, or a delegated Vice President may publish announcements or activities."
        });
      }
      delete safeState.announcements;
      delete safeState.activities;
      if (safeState.deletedIds && typeof safeState.deletedIds === "object") {
        const {
          announcements: _deletedAnnouncements,
          activities: _deletedActivities,
          ...allowedDeletions
        } = safeState.deletedIds;
        safeState.deletedIds = allowedDeletions;
      }
      if (safeState.deleteItem && ["announcement", "announcements", "activity", "activities"].includes(String(safeState.deleteItem.entity || "").toLowerCase())) {
        delete safeState.deleteItem;
      }
    }
    if (!isPresidentRole(user.role) && normalizedPushRole !== "pio") {
      delete safeState.achievements;
      if (safeState.deletedIds && typeof safeState.deletedIds === "object") {
        const { achievements: _deletedAchievements, ...allowedDeletions } = safeState.deletedIds;
        safeState.deletedIds = allowedDeletions;
      }
      if (safeState.deleteItem && ["achievement", "achievements"].includes(String(safeState.deleteItem.entity || "").toLowerCase())) {
        delete safeState.deleteItem;
      }
    }
    if (isVicePresident && Array.isArray(state.eggHarvests) && state.eggHarvests.length > 0 && !delegationScopes.has("record_approval")) {
      return sendResponse(res, 403, { success: false, message: "An active record-approval delegation is required for egg-harvest sign-off." });
    }
    if (!isTreasurerRole(user.role)) {
      const delegatedRecordApproval = isVicePresident && delegationScopes.has("record_approval");
      const presidentApproval = extractPresidentFinancialApproval(state, user.role, delegatedRecordApproval);
      const auditorReview = extractAuditorReview(state, user.role);
      safeState = separateEggHarvestsFromFinancialState(safeState, user.role, user.name, delegatedRecordApproval);
      if (presidentApproval) {
        safeState.financialTransactions = presidentApproval;
        safeState.presidentApprovalOnly = true;
      } else if (auditorReview) {
        safeState.financialTransactions = auditorReview;
        safeState.auditorReviewOnly = true;
      }
      const allowedFinancialWrite = Boolean(presidentApproval || auditorReview);
      const stripped = ["transactions", "financialTransactions", "funds", "organizationFunds", "livestockIgp"].filter(
        (key) => key in state && !(allowedFinancialWrite && key === "financialTransactions")
      );
      if (stripped.length > 0) {
        console.warn(`[Cloud DB Push] Ignoring financial fields from role "${user.role}": ${stripped.join(", ")}`);
        return sendResponse(res, 403, {
          success: false,
          message: `Only the Treasurer or Assistant Treasurer may update financial records (${stripped.join(", ")}).`
        });
      }
      const fundDeleteEntity = String(safeState.deleteItem?.entity || "").toLowerCase().replace(/[\s-]/g, "_");
      const hasFundDeletions = ["fund", "funds", "organization_fund", "organization_funds", "organizationfund", "organizationfunds"].includes(fundDeleteEntity) || Boolean(
        safeState.deletedIds && typeof safeState.deletedIds === "object" && ["funds", "organizationFunds", "organization_funds"].some(
          (k) => Array.isArray(safeState.deletedIds[k]) && safeState.deletedIds[k].length > 0
        )
      );
      if (hasFundDeletions && !isPresidentRole(user.role)) {
        return sendResponse(res, 403, {
          success: false,
          message: "Only the Treasurer or Assistant Treasurer may remove fund sources."
        });
      }
    }
    if (safeState.deletedIds && typeof safeState.deletedIds === "object") {
      const rawDeletedUsers = safeState.deletedIds.users;
      const candidateUserIds = Array.isArray(rawDeletedUsers) ? rawDeletedUsers.filter((id) => typeof id === "string" && Boolean(id.trim()) && id !== user.id) : [];
      if (candidateUserIds.length > 0 && (isPresidentRole(user.role) || isSecretaryRole(user.role))) {
        const memberRows = await getPool().query(
          "SELECT id FROM users WHERE id = ANY($1) AND lower(replace(role, ' ', '_')) = 'member'",
          [candidateUserIds]
        );
        const safeMemberUserIds = memberRows.rows.map((r) => r.id);
        if (safeMemberUserIds.length > 0) {
          safeState.deletedIds = {
            ...safeState.deletedIds,
            users: safeMemberUserIds
          };
        } else {
          const { users: _deletedUsers, ...safeDeletedIds } = safeState.deletedIds;
          safeState.deletedIds = safeDeletedIds;
        }
      } else {
        const { users: _deletedUsers, ...safeDeletedIds } = safeState.deletedIds;
        safeState.deletedIds = safeDeletedIds;
      }
    }
    if (!isTreasurerRole(user.role)) {
      const duesFields = ["membershipPayments", "membershipYearSnapshots"].filter((key) => key in state);
      const duesDeletions = safeState.deletedIds && typeof safeState.deletedIds === "object" && (Array.isArray(safeState.deletedIds.membershipPayments) || Array.isArray(safeState.deletedIds.membership_payments));
      if (duesFields.length > 0 || duesDeletions) {
        return sendResponse(res, 403, {
          success: false,
          message: "Only the Treasurer or Assistant Treasurer may record or close membership dues."
        });
      }
    }
    const canWriteInventory = isTreasurerRole(user.role) || normalizedPushRole === "auditor" || isPresidentRole(user.role);
    if (!canWriteInventory && ("inventory" in state || safeState.deletedIds && typeof safeState.deletedIds === "object" && Array.isArray(safeState.deletedIds.inventory) && safeState.deletedIds.inventory.length > 0)) {
      return sendResponse(res, 403, {
        success: false,
        message: "Only the Treasurer (asset purchases) or Auditor (custodial inspection) may update association inventory."
      });
    }
    const hasDeletedKey = (keys) => {
      if (!safeState.deletedIds || typeof safeState.deletedIds !== "object") return false;
      const d = safeState.deletedIds;
      return keys.some((k) => Array.isArray(d[k]) && d[k].length > 0);
    };
    const deleteItemEntity = String(safeState.deleteItem?.entity || "").toLowerCase().replace(/[\s-]/g, "_");
    if (hasDeletedKey(["delegationRequests", "delegation_requests", "systemLogs", "system_logs", "logs", "mortalityLogs", "mortalities", "afa_igp_mortalities"]) || ["delegation_request", "delegation_requests", "system_log", "system_logs", "log", "logs", "mortality", "mortalities", "mortality_log", "mortality_logs", "afa_igp_mortality", "afa_igp_mortalities"].includes(deleteItemEntity)) {
      return sendResponse(res, 403, {
        success: false,
        message: "Delegation records, system audit logs, and finalized mortality records cannot be deleted through bulk synchronization."
      });
    }
    if (normalizedPushRole === "member") {
      const anyDeletion = Boolean(safeState.deleteItem) || Boolean(
        safeState.deletedIds && typeof safeState.deletedIds === "object" && Object.values(safeState.deletedIds).some((v) => Array.isArray(v) && v.length > 0)
      );
      if (anyDeletion) {
        return sendResponse(res, 403, {
          success: false,
          message: "Members are not authorized to delete association records."
        });
      }
      if ("systemLogs" in state || "logs" in state) {
        delete safeState.systemLogs;
        delete safeState.logs;
      }
    }
    const canWriteMembers = isPresidentRole(user.role) || isSecretaryRole(user.role) || isTreasurerRole(user.role);
    const canDeleteMembers = isPresidentRole(user.role) || isSecretaryRole(user.role) || isTreasurerRole(user.role);
    if (!canWriteMembers && ("members" in state || "pendingMembers" in state)) {
      return sendResponse(res, 403, {
        success: false,
        message: "Only the President, Secretary, or Treasurer may update the member registry."
      });
    }
    if (!canDeleteMembers && (hasDeletedKey(["members", "pendingMembers", "pending_members"]) || ["member", "members", "pending_member", "pending_members"].includes(deleteItemEntity))) {
      return sendResponse(res, 403, {
        success: false,
        message: "Only the President, Secretary, or Treasurer may remove member records."
      });
    }
    const canWriteMeetings = isPresidentRole(user.role) || isSecretaryRole(user.role) || isVicePresident && delegationScopes.has("record_approval");
    const canDeleteMeetings = isPresidentRole(user.role) || isSecretaryRole(user.role);
    if (!canWriteMeetings && "meetings" in state) {
      return sendResponse(res, 403, {
        success: false,
        message: "Only the President, Secretary, or a delegated Vice President may update meeting records."
      });
    }
    if (!canDeleteMeetings && (hasDeletedKey(["meetings"]) || ["meeting", "meetings"].includes(deleteItemEntity))) {
      return sendResponse(res, 403, {
        success: false,
        message: "Only the President or Secretary may delete meeting records."
      });
    }
    const canWriteResolutions = isPresidentRole(user.role) || isSecretaryRole(user.role) || isVicePresident && delegationScopes.has("record_approval");
    const canDeleteResolutions = isPresidentRole(user.role) || isSecretaryRole(user.role);
    if (!canWriteResolutions && "resolutions" in state) {
      return sendResponse(res, 403, {
        success: false,
        message: "Only the President, Secretary, or a delegated Vice President may create or approve resolutions."
      });
    }
    if (!canDeleteResolutions && (hasDeletedKey(["resolutions"]) || ["resolution", "resolutions"].includes(deleteItemEntity))) {
      return sendResponse(res, 403, {
        success: false,
        message: "Only the President or Secretary may delete resolutions."
      });
    }
    const isPendingKey = (key) => {
      const n = String(key || "").trim().toLowerCase().replace(/[-_\s]/g, "");
      return n === "pendingmember" || n === "pendingmembers";
    };
    const pendingDeletionsToCheck = [];
    if (safeState.deletedIds && typeof safeState.deletedIds === "object") {
      for (const [key, val] of Object.entries(safeState.deletedIds)) {
        const ids = Array.isArray(val) ? val.filter((v) => typeof v === "string" && Boolean(v)) : [];
        if (ids.length === 0 || isPendingKey(key)) continue;
        const table = lookupEntityTable(key);
        if (!table) continue;
        if (table === "membership_payments") {
          return sendResponse(res, 403, {
            success: false,
            message: "Membership payment records are archive/void-only and cannot be permanently deleted."
          });
        }
        if (ARCHIVABLE_TABLE_SET.has(table)) {
          if (!isPresidentRole(user.role)) {
            return sendResponse(res, 403, {
              success: false,
              message: "Only the President may permanently delete archived records. Archive the record first instead."
            });
          }
          pendingDeletionsToCheck.push({ table, ids });
        }
      }
    }
    if (safeState.deleteItem && safeState.deleteItem.entity && safeState.deleteItem.id && !isPendingKey(safeState.deleteItem.entity)) {
      const table = lookupEntityTable(safeState.deleteItem.entity);
      if (table === "membership_payments") {
        return sendResponse(res, 403, {
          success: false,
          message: "Membership payment records are archive/void-only and cannot be permanently deleted."
        });
      }
      if (table && ARCHIVABLE_TABLE_SET.has(table)) {
        if (!isPresidentRole(user.role)) {
          return sendResponse(res, 403, {
            success: false,
            message: "Only the President may permanently delete archived records. Archive the record first instead."
          });
        }
        pendingDeletionsToCheck.push({ table, ids: [String(safeState.deleteItem.id)] });
      }
    }
    if (pendingDeletionsToCheck.length > 0) {
      const pool = getPool();
      for (const { table, ids } of pendingDeletionsToCheck) {
        const resCheck = await pool.query(
          `SELECT id, COALESCE(is_archived, FALSE) AS is_archived FROM ${table} WHERE id = ANY($1)`,
          [ids]
        );
        if (resCheck.rows.some((row) => row.is_archived !== true)) {
          return sendResponse(res, 409, {
            success: false,
            message: "Records must be archived before they can be permanently deleted."
          });
        }
        if (table === "financial_transactions") {
          const txRes = await pool.query(
            `SELECT id, audited_status, president_approval_status FROM financial_transactions WHERE id = ANY($1)`,
            [ids]
          );
          if (txRes.rows.some((r) => r.audited_status === "Audited" || r.president_approval_status === "Approved")) {
            return sendResponse(res, 403, {
              success: false,
              message: "Audited or President-approved financial transactions are archive-only and cannot be permanently deleted."
            });
          }
        }
      }
    }
    await saveFullStateToPostgres(getPool(), safeState);
    return sendResponse(res, 200, { success: true, offlineMode: false, message: "State successfully synced." });
  } catch (error) {
    console.error("[Cloud DB Push Error]:", error?.message || error);
    const statusCode = error?.statusCode === 413 ? 413 : error?.code === "23505" ? 409 : 500;
    const isFundCodeConflict = error?.code === "23505" && /organization_funds/i.test(String(error?.constraint || error?.detail || ""));
    return sendResponse(res, statusCode, {
      success: false,
      message: error?.statusCode === 413 ? "Request body exceeds the allowed limit." : isFundCodeConflict ? "A fund source with that code already exists. Choose a different fund code." : error?.code === "23505" ? "That officer position is already assigned." : "Unable to sync state."
    });
  }
}
export {
  handler as default,
  extractAuditorReview,
  extractPresidentFinancialApproval,
  separateEggHarvestsFromFinancialState
};
