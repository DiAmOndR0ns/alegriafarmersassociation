# Alegria Farmers Association — Entity Relationship Diagram (ERD)

This ERD documents the complete **22-table PostgreSQL / Supabase schema** managed by [src/api/db.ts](file:///c:/Users/HP/OneDrive/Documents/Desktop/alegriafarmersassociation2/src/api/db.ts) (`initDatabaseSchema` and `runSchemaMigrations`) and [src/types.ts](file:///c:/Users/HP/OneDrive/Documents/Desktop/alegriafarmersassociation2/src/types.ts).

High-resolution visual diagram: [docs/fams-erd-highres.png](file:///c:/Users/HP/OneDrive/Documents/Desktop/alegriafarmersassociation2/docs/fams-erd-highres.png)  
Complete APA 7th Edition Data Dictionary: [docs/FAMS_Development_Process_and_Data_Dictionary.md](file:///c:/Users/HP/OneDrive/Documents/Desktop/alegriafarmersassociation2/docs/FAMS_Development_Process_and_Data_Dictionary.md) ([.docx](file:///c:/Users/HP/OneDrive/Documents/Desktop/alegriafarmersassociation2/docs/FAMS_Development_Process_and_Data_Dictionary.docx))

## ERD Diagram (Mermaid)

<!-- mermaid-checked: every attribute is `<type> <name> [<key>] ["<description>"]` with at most one of PK/FK/UK, no \n in descriptions, no {} in descriptions, every relationship label is double-quoted -->
```mermaid
erDiagram
    %% ==================== CORE IDENTITY & MEMBERSHIP ====================
    USERS {
        varchar id PK "VARCHAR(100)"
        varchar username UK "UNIQUE NOT NULL"
        varchar password "bcrypt hash"
        text name "NOT NULL"
        varchar role "President, Vice_President, Secretary, Assistant_Secretary, Treasurer, Assistant_Treasurer, Auditor, PIO, Board_Member, Member"
        boolean is_approved "DEFAULT TRUE"
        varchar joined_date
        text farm_location "Sitio Tapon | Pundok 1 | Pundok 2 | Lamak"
        text primary_crops "TEXT[]"
        varchar contact_number
        varchar status "Active | Inactive"
        text avatar_url "base64 image"
        varchar member_id_number
        varchar rsbsa_number
        boolean is_rsbsa_registered
        jsonb password_history "bcrypt hash + changedAt entries"
        timestamptz password_changed_at
        boolean must_change_password
        integer failed_login_attempts
        timestamptz locked_until
        integer total_failed_logins
        boolean reset_requested
        text totp_secret "MFA (RFC 6238)"
        text pending_totp_secret
        boolean mfa_enabled "forced TRUE for President"
        bigint totp_last_used_step
    }

    PENDING_MEMBERS {
        varchar id PK "VARCHAR(100)"
        text name "NOT NULL"
        varchar username "provisioned portal username"
        text farm_location "Sitio Tapon | Pundok 1 | Pundok 2 | Lamak"
        text primary_crops "TEXT[]"
        varchar contact_number
        varchar joined_date
        varchar rsbsa_number
        boolean is_rsbsa_registered
        text avatar_url
        varchar gender "Male | Female | Other"
        varchar birth_date
        jsonb affiliations
        varchar registration_status "Pending Secretary Approval | Awaiting Treasurer Fee"
        text approved_by_secretary
        varchar approved_by_secretary_date
    }

    MEMBERS {
        varchar id PK "VARCHAR(100)"
        text name "NOT NULL"
        varchar member_id_number "e.g. AFA-2026-001"
        varchar rsbsa_number "RSBSA registry no."
        boolean is_rsbsa_registered
        text farm_location "Sitio Tapon | Pundok 1 | Pundok 2 | Lamak"
        text primary_crops "TEXT[] e.g. Corn, Coconut, Vegetables"
        varchar contact_number
        varchar status "Active | Inactive"
        varchar joined_date
        text avatar_url
        varchar gender "Male | Female | Other"
        varchar birth_date
        integer membership_paid_through "latest paid membership year"
        text inactive_reason "cleared automatically once Active"
    }

    MEMBERSHIP_PAYMENTS {
        varchar id PK "VARCHAR(100)"
        varchar member_id FK "indexed"
        text member_name "NOT NULL"
        varchar member_id_number
        integer year "indexed; unique live per member+year"
        numeric amount "PHP 145.00 default (25 dues + 120 sinking fund)"
        varchar date_paid
        varchar method "Cash | GCash | Bank Transfer | In-Kind | Other"
        varchar reference_no
        varchar status "Pending | Verified | Voided"
        text recorded_by
        varchar recorded_at
        text verified_by
        varchar verified_date
        text voided_by
        varchar voided_date
        text void_reason
        text notes
        varchar transaction_id FK
    }

    MEMBERSHIP_YEAR_SNAPSHOTS {
        integer year PK "closed calendar year"
        text closed_by
        varchar closed_at
        numeric dues_amount
        integer total_members
        integer paid_members
        integer unpaid_members
        numeric total_collected
        jsonb listed_members
        jsonb unpaid_member_ids
        text remarks
    }

    %% ==================== GOVERNANCE, MEETINGS & RESOLUTIONS ====================
    MEETINGS {
        varchar id PK
        text title "NOT NULL"
        varchar date
        text location
        integer attendance_count "DEFAULT 0"
        text agenda
        text minutes
        text officer_in_charge
        jsonb attendance_record "memberId => Present|Absent|Excused"
        varchar minutes_approval_status "Pending Approval | Approved | Returned"
        text approved_by
        varchar approved_date
        text approval_remarks
    }

    RESOLUTIONS {
        varchar id PK
        varchar resolution_number "e.g. RES-2026-01"
        text title "NOT NULL"
        text description
        varchar date_agreed
        text moved_by
        text seconded_by
        integer vote_in_favor
        integer vote_against
        integer vote_abstain
        varchar status "Pending Approval | Approved | Archived"
    }

    DELEGATION_REQUESTS {
        varchar id PK
        text requested_by "NOT NULL (Vice President user ID)"
        text reason "NOT NULL"
        jsonb scopes "password_change, record_approval, announcements_activities"
        varchar requested_date "NOT NULL"
        varchar effective_start
        varchar effective_end
        varchar status "Pending | Approved | Declined | Revoked"
        text reviewed_by "President user ID"
        varchar reviewed_date
        text remarks
    }

    SYSTEM_LOGS {
        varchar id PK
        varchar timestamp
        text user_name
        varchar role
        text action
        text details
        varchar sync_status "synced | pending"
        text hash "SHA-256 of entry"
        text previous_hash "hash-chain (tamper-evident audit log)"
    }

    %% ==================== FINANCE & EXPENSE LIQUIDATION AUDITING ====================
    ORGANIZATION_FUNDS {
        varchar id PK
        text name "NOT NULL"
        varchar code "NOT UNIQUE"
        numeric initial_fund
        numeric current_balance
        text category
        text source_origin
        text description
        text custodian
        varchar last_updated
    }

    FINANCIAL_TRANSACTIONS {
        varchar id PK
        varchar type "income | expense"
        varchar category "Membership Dues, Donation, Fertilizer, Seeds..."
        numeric amount "NOT NULL"
        varchar date
        text description
        text purpose "required for expenses/cash advances"
        varchar liquidation_deadline "20-day deadline for expenses"
        text recorded_by "Treasurer"
        varchar activity_id FK "REFERENCES activities(id) ON DELETE SET NULL"
        varchar meeting_id FK "REFERENCES meetings(id) ON DELETE SET NULL"
        text fund_source "code and name from organization_funds"
        varchar audited_status "Unaudited | Audited | Flagged"
        text audited_by "Auditor"
        varchar audited_date
        text audit_notes
        varchar president_approval_status "Pending Approval | Approved | Returned"
        text president_approved_by
        varchar president_approved_date
        text president_approval_remarks
    }

    FINANCIAL_AUDITS {
        varchar id PK
        varchar transaction_id UK "UNIQUE FK -> financial_transactions(id) ON DELETE CASCADE"
        varchar auditor_id FK "FK -> users(id) ON DELETE SET NULL"
        varchar activity_id FK "FK -> activities(id) ON DELETE SET NULL"
        numeric approved_amount "NOT NULL DEFAULT 0"
        numeric liquidated_amount
        numeric variance_amount "approved_amount - liquidated_amount"
        varchar receipt_number "Official Receipt (OR) number"
        text receipt_image_url "primary compressed OR image"
        jsonb additional_receipt_urls "supplementary OR images"
        varchar receipt_hash "64-char SHA-256 receipt fingerprint"
        varchar liquidation_opened_date "starts upon Treasurer logging"
        varchar liquidation_deadline "liquidation_opened_date + 20 days"
        text receipt_submitted_by
        varchar receipt_submitted_date
        varchar audit_status "Pending Receipts | Ready for Audit | Audited | Flagged"
        text auditor_name
        varchar audited_date
        text audit_notes
        jsonb checklist "receiptAuthentic, amountMatches, purposeAuthorized"
    }

    %% ==================== IGP (INCOME GENERATING PROJECTS) ====================
    AFA_IGP {
        varchar id PK "singleton state row"
        text produces "TEXT[] e.g. Swine Raising (Baboyan), Poultry Raising (RTL)"
        int closed_years "INT[]"
    }

    AFA_IGP_LIVESTOCKS {
        text produce PK "composite PK (1/2)"
        text stage PK "composite PK (2/2)"
        integer head_count "NOT NULL DEFAULT 0"
    }

    AFA_IGP_EXPENSES {
        varchar id PK
        text produce "NOT NULL (indexed)"
        varchar date "VARCHAR(50)"
        jsonb expense_data "extended receipt metadata"
        text category
        numeric quantity
        text description
        numeric amount
        text recorded_by
        text fund_source
        text stage "Fattening, Gestation, Lactating, Dispersal, RTL, General"
    }

    AFA_IGP_HARVESTS {
        varchar id PK "VARCHAR(100)"
        text produce
        varchar date
        varchar time
        text collected_by "NOT NULL"
        integer egg_count "NOT NULL DEFAULT 0"
        integer small_count "NOT NULL DEFAULT 0"
        integer medium_count "NOT NULL DEFAULT 0"
        integer large_count "NOT NULL DEFAULT 0"
        integer xl_count "NOT NULL DEFAULT 0"
        integer jumbo_count "NOT NULL DEFAULT 0"
        text notes
        varchar status "Pending Audit | Audited | Signed | Returned"
        text audited_by
        varchar audited_date
        text audit_remarks
        text signed_by
        varchar signed_date
        text signature_remarks
    }

    AFA_IGP_SALES {
        varchar id PK "VARCHAR(100)"
        text produce "NOT NULL"
        varchar date
        text stage
        varchar egg_size "Small | Medium | Large | Extra Large (XL) | Jumbo"
        numeric quantity "NOT NULL DEFAULT 0"
        numeric revenue "NOT NULL DEFAULT 0"
        text recorded_by
        text fund_source
        text notes
    }

    %% ==================== MARKETPLACE, INVENTORY & PUBLIC PORTAL ====================
    PRODUCTS {
        varchar id PK
        text name "NOT NULL"
        text ceb_name "Cebuano name"
        varchar category "Poultry & Eggs, Crops, Processed, Rentals..."
        text description
        varchar unit "tray, per kilo, per sack..."
        numeric price
        numeric small_price "per-size egg price (Small)"
        numeric medium_price "per-size egg price (Medium)"
        numeric large_price "per-size egg price (Large)"
        numeric xl_price "per-size egg price (Extra Large)"
        numeric jumbo_price "per-size egg price (Jumbo)"
        varchar quantity_available
        varchar stock_status "In Stock | Low Stock | Pre-Order | Out of Stock"
        text farmer_name
        text farmer_sitio
        varchar farmer_phone
        text contact_person
        text image_url
        boolean is_published "DEFAULT TRUE"
        text updated_by
        text managed_by
        varchar date_updated
    }

    INVENTORY {
        varchar id PK
        text name
        varchar asset_type "rental | usable"
        varchar category
        integer quantity
        integer damaged_quantity
        integer lost_quantity
        integer used_quantity
        varchar unit "pieces, sacks, units"
        varchar item_condition
        text location
        text notes
        varchar catalog_product_id FK "REFERENCES products(id) ON DELETE SET NULL"
        varchar purchase_transaction_id FK "REFERENCES financial_transactions(id) ON DELETE SET NULL"
        varchar activity_id FK "REFERENCES activities(id) ON DELETE SET NULL"
        varchar meeting_id FK "REFERENCES meetings(id) ON DELETE SET NULL"
        text recorded_by
        varchar date_recorded
        varchar last_updated
    }

    ACTIVITIES {
        varchar id PK
        text title "NOT NULL"
        text ceb_title
        varchar category "Training, Outreach, Harvest Fair, LGU Event..."
        varchar scheduled_date
        varchar date_scheduled
        varchar scheduled_time
        varchar time_scheduled
        text location
        text description
        text organizer "PIO"
        varchar status "Scheduled | In Progress | Completed | Cancelled | Postponed"
        text status_reason
        text documented_notes
        integer attendees_count "DEFAULT 0"
        text target_audience
        text image_url
    }

    ACHIEVEMENTS {
        varchar id PK
        varchar year
        text title
        text ceb_title
        text description
        varchar icon
    }

    ANNOUNCEMENTS {
        varchar id PK
        text title "NOT NULL"
        varchar category "General | Meeting | Assistance | Weather | Price Advisory"
        text content
        varchar date_posted
        varchar priority "Low | Medium | High"
        text posted_by "PIO"
    }

    %% ==================== ENFORCED FOREIGN KEY RELATIONSHIPS ====================
    ACTIVITIES |o--o{ FINANCIAL_TRANSACTIONS : "FK activity_id (ON DELETE SET NULL)"
    MEETINGS |o--o{ FINANCIAL_TRANSACTIONS : "FK meeting_id (ON DELETE SET NULL)"
    FINANCIAL_TRANSACTIONS ||--o| FINANCIAL_AUDITS : "FK transaction_id (UNIQUE ON DELETE CASCADE)"
    USERS |o--o{ FINANCIAL_AUDITS : "FK auditor_id (ON DELETE SET NULL)"
    ACTIVITIES |o--o{ FINANCIAL_AUDITS : "FK activity_id (ON DELETE SET NULL)"
    PRODUCTS |o--o{ INVENTORY : "FK catalog_product_id (ON DELETE SET NULL)"
    FINANCIAL_TRANSACTIONS |o--o{ INVENTORY : "FK purchase_transaction_id (ON DELETE SET NULL)"
    ACTIVITIES |o--o{ INVENTORY : "FK activity_id (ON DELETE SET NULL)"
    MEETINGS |o--o{ INVENTORY : "FK meeting_id (ON DELETE SET NULL)"
```

## Tables in the Repository-Managed PostgreSQL Schema (22)

| # | Table | Purpose | Owner / Workflow |
|---|---|---|---|
| 1 | `users` | Officer & member login accounts, TOTP MFA, password history & lockout policy | Auth (President / Secretary / Treasurer) |
| 2 | `members` | Confirmed association member registry (RSBSA, farm profile, `membership_paid_through`, `inactive_reason`) | Secretary / Treasurer |
| 3 | `pending_members` | Two-stage farmer onboarding queue (`Pending Secretary Approval` → `Awaiting Treasurer Fee`) | Secretary → Treasurer |
| 4 | `membership_payments` | Annual membership dues & sinking fund ledger (PHP 145.00 default, `Pending` / `Verified` / `Voided`) | Treasurer |
| 5 | `membership_year_snapshots` | Immutable year-end closed membership rosters and collection summaries | Treasurer / President |
| 6 | `delegation_requests` | Time-bounded President → Vice President executive authority delegation | Vice President → President |
| 7 | `meetings` | Assembly minutes, agenda, JSONB roll-call attendance, presidential approval workflow | Secretary → President |
| 8 | `resolutions` | Board resolutions with parliamentary voting tally | Secretary → President |
| 9 | `system_logs` | SHA-256 hash-chained tamper-evident audit trail automatically synced on every officer action | System (All Officers) |
| 10 | `organization_funds` | Organizational fund accounts (`initial_fund`, `current_balance`, `category`, `source_origin`) | Treasurer |
| 11 | `financial_transactions` | Income/expense ledger with Auditor review and Presidential sign-off gate | Treasurer → Auditor → President |
| 12 | `financial_audits` | 20-day expense receipt liquidation countdown, budget variance, 64-char receipt hash, and 3-point Auditor verification checklist (expenses only) | Treasurer → Auditor |
| 13 | `activities` | Bilingual events, trainings, outreach calendar | PIO / President |
| 14 | `announcements` | Public/member bulletin board notices | PIO / President |
| 15 | `achievements` | Bilingual association milestones and awards | PIO / President |
| 16 | `products` | Farmers' Market catalog with 5 per-size egg price columns (`small_price`–`jumbo_price`) | PIO / Treasurer / Auditor |
| 17 | `inventory` | Custodial rental and usable asset registry linked to purchase transactions, products, activities, and meetings | Treasurer → Auditor |
| 18 | `afa_igp` | Root IGP configuration (`produces`, `closed_years`) | Treasurer / President |
| 19 | `afa_igp_livestocks` | Normalized livestock inventory keyed by composite PK `(produce, stage)` with `head_count` | Treasurer |
| 20 | `afa_igp_expenses` | IGP operating and stock-purchase expenses indexed by `produce` | Treasurer |
| 21 | `afa_igp_sales` | Normalized IGP sales records with `egg_size` grade tracking | Treasurer |
| 22 | `afa_igp_harvests` | Daily egg harvest logs with 5 normalized egg-size count columns (`small_count`–`jumbo_count`) and 3-stage verification (`Pending Audit` → `Audited` → `Signed`) | Member → Auditor → President |
