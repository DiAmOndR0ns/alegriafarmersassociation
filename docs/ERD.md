# Alegria Farmers Association (AFA) — Implemented Database ERD

> [!NOTE]
> This ERD reflects the **exact live PostgreSQL schema** implemented in [src/api/db.ts](../src/api/db.ts) (`CURRENT_SCHEMA_VERSION = '2026-12-06-archive-columns-v9'`): **39 tables** and **2 `security_invoker = true` derived SQL views**. Paired Data Dictionary: [docs/DATA_DICTIONARY.md](./DATA_DICTIONARY.md).
> - All farmer, officer, and pending applicant profile data lives exclusively in **`members`** (`pending_members` merged via `registration_status`).
> - **`users`** stores **authentication, role, lockout, MFA, and `session_version` revocation credentials only**, linked via `users.member_id → members(id)`.
> - **14 archivable tables** carry standardized soft-archive metadata (`is_archived`, `archived_date`, `archived_by`, `archive_reason`) enforcing the Archive-First retention workflow; `system_logs` is strictly append-only.

---

## 1. Full System Relationship Overview

```mermaid
erDiagram
    members ||--o| users : "authenticates via member_id"
    members ||--o{ member_crops : "grows"
    members ||--o{ member_affiliations : "affiliated with"
    members ||--o{ meeting_attendance : "attends"
    members ||--o{ membership_payments : "pays dues"
    members ||--o{ membership_year_roster : "archived in"
    members ||--o{ products : "sells via seller_member_id"
    members ||--o{ igp_project_handlers : "assigned handler"

    users ||--o{ user_password_history : "rotates password"
    users ||--o{ financial_audits : "audits via auditor_id"

    meetings ||--o{ meeting_attendance : "records"
    meetings ||--o{ financial_transactions : "references"
    meetings ||--o{ inventory : "links"

    activities ||--o{ financial_transactions : "funds"
    activities ||--o{ financial_audits : "references"
    activities ||--o{ inventory : "uses"

    delegation_requests ||--o{ delegation_request_scopes : "grants"

    fund_channels ||--o{ organization_fund_openings : "classifies"
    organization_funds ||--o{ organization_fund_openings : "opens with"
    organization_funds ||--o{ financial_transactions : "funds"
    organization_funds ||--o{ afa_igp_expenses : "funds"
    organization_funds ||--o{ afa_igp_sales : "receives"

    financial_transactions ||--o| financial_audits : "audited by"
    financial_transactions ||--o{ membership_payments : "posted as"
    financial_transactions ||--o{ inventory : "purchases"
    financial_audits ||--o{ financial_audit_receipts : "attaches"
    financial_audits ||--o{ financial_audit_checklist_items : "checks"

    membership_year_snapshots ||--o{ membership_year_roster : "freezes"

    igp_projects ||--o{ afa_igp_livestocks : "tracks heads"
    igp_projects ||--o{ afa_igp_expenses : "incurs"
    igp_projects ||--o{ afa_igp_sales : "earns"
    igp_projects ||--o{ afa_igp_harvests : "harvests"
    igp_projects ||--o{ afa_igp_mortalities : "records deaths"
    igp_projects ||--o{ igp_project_handlers : "handled by"

    egg_grades ||--o{ afa_igp_harvest_grades : "grades"
    egg_grades ||--o{ afa_igp_sales : "sold grade"
    egg_grades ||--o{ product_grade_prices : "priced grade"
    afa_igp_harvests ||--o{ afa_igp_harvest_grades : "breaks down"

    products ||--o{ product_grade_prices : "sets grade prices"
    products ||--o{ inventory : "linked asset"
```

---

## 2. People, Authentication & Governance

```mermaid
erDiagram
    members {
        varchar id PK
        text name
        text farm_location
        text_array primary_crops
        varchar contact_number
        varchar status
        varchar joined_date
        varchar member_id_number
        int membership_paid_through
        text inactive_reason
        varchar rsbsa_number
        boolean is_rsbsa_registered
        text avatar_url
        varchar gender
        varchar birth_date
        jsonb affiliations
        varchar registration_status
        text approved_by_secretary
        varchar approved_by_secretary_date
        boolean is_archived
        varchar archived_date
        text archived_by
        text archive_reason
    }

    member_crops {
        varchar member_id PK,FK
        text crop_name PK
    }

    member_affiliations {
        varchar id PK
        varchar member_id FK
        text name
        varchar id_number
        varchar affiliation_type
    }

    users {
        varchar id PK
        varchar member_id FK
        varchar username UK
        varchar password
        varchar role
        boolean is_approved
        jsonb password_history
        timestamptz password_changed_at
        boolean must_change_password
        int failed_login_attempts
        timestamptz locked_until
        int total_failed_logins
        boolean reset_requested
        text totp_secret
        text pending_totp_secret
        boolean mfa_enabled
        bigint totp_last_used_step
        int session_version
        boolean is_archived
        varchar archived_date
        text archived_by
        text archive_reason
    }

    user_password_history {
        varchar id PK
        varchar user_id FK
        varchar password_hash
        timestamptz changed_at
    }

    meetings {
        varchar id PK
        text title
        varchar date
        text location
        int attendance_count
        text agenda
        text minutes
        text officer_in_charge
        jsonb attendance_record
        varchar minutes_approval_status
        text approved_by
        varchar approved_date
        text approval_remarks
        boolean is_archived
        varchar archived_date
        text archived_by
        text archive_reason
    }

    meeting_attendance {
        varchar meeting_id PK,FK
        varchar member_id PK
        varchar attendance_status
    }

    resolutions {
        varchar id PK
        varchar resolution_number
        text title
        text description
        varchar date_agreed
        text moved_by
        text seconded_by
        int vote_in_favor
        int vote_against
        int vote_abstain
        varchar status
        boolean is_archived
        varchar archived_date
        text archived_by
        text archive_reason
    }

    delegation_requests {
        varchar id PK
        text requested_by
        text reason
        jsonb scopes
        varchar requested_date
        varchar effective_start
        varchar effective_end
        varchar status
        text reviewed_by
        varchar reviewed_date
        text remarks
    }

    delegation_request_scopes {
        varchar request_id PK,FK
        varchar scope PK
    }

    activities {
        varchar id PK
        text title
        text ceb_title
        varchar category
        varchar scheduled_date
        varchar date_scheduled
        varchar scheduled_time
        varchar time_scheduled
        text location
        text description
        text organizer
        varchar status
        text status_reason
        text documented_notes
        int attendees_count
        text target_audience
        text image_url
        boolean is_archived
        varchar archived_date
        text archived_by
        text archive_reason
    }

    members ||--o| users : "member_id"
    members ||--o{ member_crops : "member_id"
    members ||--o{ member_affiliations : "member_id"
    users ||--o{ user_password_history : "user_id"
    meetings ||--o{ meeting_attendance : "meeting_id"
    members ||--o{ meeting_attendance : "member_id"
    delegation_requests ||--o{ delegation_request_scopes : "request_id"
```

---

## 3. Finance, Funds, Audits & Membership Dues

```mermaid
erDiagram
    fund_channels {
        varchar code PK
        varchar label
    }

    organization_funds {
        varchar id PK
        text name
        varchar code
        text category
        text source_origin
        numeric initial_fund
        numeric current_balance
        numeric initial_fcct
        numeric initial_cash
        numeric initial_collectibles
        numeric savings_deposit_fcct
        numeric cash_on_hand
        numeric collectibles
        text description
        text custodian
        varchar last_updated
        boolean is_archived
        varchar archived_date
        text archived_by
        text archive_reason
    }

    organization_fund_openings {
        varchar fund_id PK,FK
        varchar channel_code PK,FK
        numeric opening_amount
    }

    financial_transactions {
        varchar id PK
        varchar type
        varchar category
        numeric amount
        varchar date
        text description
        text recorded_by
        varchar fund_id FK
        text fund_source
        varchar fund_channel
        varchar activity_id FK
        varchar meeting_id FK
        text purpose
        varchar liquidation_deadline
        varchar audited_status
        text audited_by
        varchar audited_date
        text audit_notes
        varchar president_approval_status
        text president_approved_by
        varchar president_approved_date
        text president_approval_remarks
        boolean is_archived
        varchar archived_date
        text archived_by
        text archive_reason
    }

    financial_audits {
        varchar id PK
        varchar transaction_id FK,UK
        varchar auditor_id FK
        varchar activity_id FK
        numeric approved_amount
        numeric liquidated_amount
        numeric variance_amount
        varchar receipt_number
        text receipt_image_url
        jsonb additional_receipt_urls
        varchar receipt_hash
        varchar liquidation_opened_date
        varchar liquidation_deadline
        text receipt_submitted_by
        varchar receipt_submitted_date
        varchar audit_status
        text auditor_name
        varchar audited_date
        text audit_notes
        jsonb checklist
    }

    financial_audit_receipts {
        varchar id PK
        varchar audit_id FK
        varchar receipt_number
        text image_url
        varchar receipt_hash
        boolean is_primary
        text submitted_by
        varchar submitted_date
    }

    financial_audit_checklist_items {
        varchar audit_id PK,FK
        varchar item_key PK
        boolean is_checked
    }

    membership_payments {
        varchar id PK
        varchar member_id FK
        text member_name
        varchar member_id_number
        int year
        numeric amount
        varchar date_paid
        varchar method
        varchar reference_no
        varchar status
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

    membership_year_snapshots {
        int year PK
        text closed_by
        varchar closed_at
        numeric dues_amount
        int total_members
        int paid_members
        int unpaid_members
        numeric total_collected
        jsonb listed_members
        jsonb unpaid_member_ids
        text remarks
    }

    membership_year_roster {
        int year PK,FK
        varchar member_id PK
        text member_name_snapshot
        varchar member_id_number_snapshot
        text farm_location_snapshot
        numeric amount_paid
        varchar date_paid
        boolean is_paid
    }

    v_organization_fund_balances {
        varchar fund_id
        text name
        varchar code
        numeric initial_fcct
        numeric initial_cash
        numeric initial_collectibles
        numeric initial_fund
        numeric savings_deposit_fcct
        numeric cash_on_hand
        numeric collectibles
        numeric current_balance
    }

    organization_funds ||--o{ organization_fund_openings : "fund_id"
    fund_channels ||--o{ organization_fund_openings : "channel_code"
    organization_funds ||--o{ financial_transactions : "fund_id"
    financial_transactions ||--o| financial_audits : "transaction_id"
    financial_audits ||--o{ financial_audit_receipts : "audit_id"
    financial_audits ||--o{ financial_audit_checklist_items : "audit_id"
    financial_transactions ||--o{ membership_payments : "transaction_id"
    membership_year_snapshots ||--o{ membership_year_roster : "year"
    organization_funds ||--|| v_organization_fund_balances : "derived view"
```

---

## 4. IGP, Poultry Mortality, Egg Grading, Market Catalog & Inventory

```mermaid
erDiagram
    igp_projects {
        varchar id PK
        text name UK
        varchar project_type
        boolean is_active
    }

    igp_closed_years {
        int year PK
    }

    igp_project_handlers {
        varchar id PK
        varchar project_id FK
        text produce
        varchar member_id FK
        text member_name
        varchar role_label
        varchar assigned_date
        varchar status
        text assigned_by
        text notes
        boolean is_archived
        varchar archived_date
        text archived_by
        text archive_reason
    }

    afa_igp {
        varchar id PK
        text_array produces
        int_array closed_years
    }

    afa_igp_livestocks {
        text produce PK
        text stage PK
        varchar project_id FK
        int head_count
    }

    afa_igp_expenses {
        varchar id PK
        varchar project_id FK
        text produce
        varchar date
        text category
        numeric quantity
        text description
        numeric amount
        text recorded_by
        varchar fund_id FK
        text fund_source
        varchar fund_channel
        text stage
        jsonb expense_data
        boolean is_archived
        varchar archived_date
        text archived_by
        text archive_reason
    }

    afa_igp_sales {
        varchar id PK
        varchar project_id FK
        text produce
        varchar date
        text stage
        varchar egg_grade_code FK
        varchar egg_size
        numeric quantity
        numeric revenue
        text recorded_by
        varchar fund_id FK
        text fund_source
        varchar fund_channel
        text notes
        boolean is_archived
        varchar archived_date
        text archived_by
        text archive_reason
    }

    afa_igp_mortalities {
        varchar id PK
        varchar project_id FK
        text produce
        text stage
        varchar date
        int quantity
        text cause
        text notes
        text recorded_by
    }

    afa_igp_harvests {
        varchar id PK
        varchar project_id FK
        text produce
        varchar date
        varchar time
        text collected_by
        int egg_count
        int small_count
        int medium_count
        int large_count
        int xl_count
        int jumbo_count
        int cracked_count
        text notes
        varchar status
        text audited_by
        varchar audited_date
        text audit_remarks
        text signed_by
        varchar signed_date
        text signature_remarks
    }

    egg_grades {
        varchar code PK
        varchar label UK
        varchar short_label
        boolean is_discounted
        int sort_order
    }

    afa_igp_harvest_grades {
        varchar harvest_id PK,FK
        varchar grade_code PK,FK
        int quantity
    }

    products {
        varchar id PK
        text name
        text ceb_name
        varchar category
        text description
        varchar unit
        numeric price
        numeric small_price
        numeric medium_price
        numeric large_price
        numeric xl_price
        numeric jumbo_price
        numeric cracked_price
        varchar quantity_available
        varchar stock_status
        varchar seller_member_id FK
        text farmer_name
        text farmer_sitio
        varchar farmer_phone
        text contact_person
        text image_url
        boolean is_published
        text updated_by
        text managed_by
        varchar date_updated
        boolean is_archived
        varchar archived_date
        text archived_by
        text archive_reason
    }

    product_grade_prices {
        varchar product_id PK,FK
        varchar grade_code PK,FK
        numeric price
    }

    inventory {
        varchar id PK
        text name
        varchar category
        varchar asset_type
        int quantity
        int damaged_quantity
        int lost_quantity
        int used_quantity
        varchar unit
        varchar item_condition
        text location
        text notes
        varchar catalog_product_id FK
        varchar purchase_transaction_id FK
        varchar activity_id FK
        varchar meeting_id FK
        text recorded_by
        varchar date_recorded
        varchar last_updated
        boolean is_archived
        varchar archived_date
        text archived_by
        text archive_reason
    }

    v_igp_livestock_headcounts {
        varchar project_id
        text produce
        text stage
        int purchased
        int sold
        int died
        int head_count
    }

    igp_projects ||--o{ afa_igp_livestocks : "project_id"
    igp_projects ||--o{ afa_igp_expenses : "project_id"
    igp_projects ||--o{ afa_igp_sales : "project_id"
    igp_projects ||--o{ afa_igp_mortalities : "project_id"
    igp_projects ||--o{ afa_igp_harvests : "project_id"
    igp_projects ||--o{ igp_project_handlers : "project_id"
    afa_igp_harvests ||--o{ afa_igp_harvest_grades : "harvest_id"
    egg_grades ||--o{ afa_igp_harvest_grades : "grade_code"
    egg_grades ||--o{ afa_igp_sales : "egg_grade_code"
    products ||--o{ product_grade_prices : "product_id"
    egg_grades ||--o{ product_grade_prices : "grade_code"
    products ||--o{ inventory : "catalog_product_id"
    igp_projects ||--o{ v_igp_livestock_headcounts : "derived view"
```

---

## 5. Standalone System, Bulletin & Audit Trail Tables

```mermaid
erDiagram
    announcements {
        varchar id PK
        text title
        varchar category
        text content
        varchar date_posted
        varchar priority
        text posted_by
        boolean is_archived
        varchar archived_date
        text archived_by
        text archive_reason
    }

    achievements {
        varchar id PK
        varchar year
        text title
        text ceb_title
        text description
        varchar icon
        boolean is_archived
        varchar archived_date
        text archived_by
        text archive_reason
    }

    system_logs {
        varchar id PK
        varchar timestamp
        text user_name
        varchar role
        text action
        text details
        varchar sync_status
        text hash
        text previous_hash
    }

    schema_meta {
        varchar key PK
        text value
        timestamptz updated_at
    }
```

---

## 6. Foreign Key & Derived View Inventory

| Child Table / View | Column(s) | References | On Delete |
| :--- | :--- | :--- | :--- |
| `users` | `member_id` | `members(id)` | `SET NULL` |
| `member_crops` | `member_id` | `members(id)` | `CASCADE` |
| `member_affiliations` | `member_id` | `members(id)` | `CASCADE` |
| `user_password_history` | `user_id` | `users(id)` | `CASCADE` |
| `meeting_attendance` | `meeting_id` | `meetings(id)` | `CASCADE` |
| `delegation_request_scopes` | `request_id` | `delegation_requests(id)` | `CASCADE` |
| `organization_fund_openings` | `fund_id`, `channel_code` | `organization_funds(id)`, `fund_channels(code)` | `CASCADE` / `RESTRICT` |
| `financial_transactions` | `fund_id`, `activity_id`, `meeting_id` | `organization_funds(id)`, `activities(id)`, `meetings(id)` | `SET NULL` |
| `financial_audits` | `transaction_id`, `auditor_id`, `activity_id` | `financial_transactions(id)`, `users(id)`, `activities(id)` | `CASCADE` / `SET NULL` |
| `financial_audit_receipts` | `audit_id` | `financial_audits(id)` | `CASCADE` |
| `financial_audit_checklist_items` | `audit_id` | `financial_audits(id)` | `CASCADE` |
| `membership_payments` | `member_id`, `transaction_id` | `members(id)`, `financial_transactions(id)` | `CASCADE` / `SET NULL` |
| `membership_year_roster` | `year` | `membership_year_snapshots(year)` | `CASCADE` |
| `afa_igp_livestocks` | `project_id` | `igp_projects(id)` | `SET NULL` |
| `afa_igp_expenses` | `project_id`, `fund_id` | `igp_projects(id)`, `organization_funds(id)` | `SET NULL` |
| `afa_igp_sales` | `project_id`, `fund_id`, `egg_grade_code` | `igp_projects(id)`, `organization_funds(id)`, `egg_grades(code)` | `SET NULL` |
| `afa_igp_mortalities` | `project_id` | `igp_projects(id)` | `SET NULL` |
| `afa_igp_harvests` | `project_id` | `igp_projects(id)` | `SET NULL` |
| `igp_project_handlers` | `project_id`, `member_id` | `igp_projects(id)`, `members(id)` | `SET NULL` / `CASCADE` |
| `afa_igp_harvest_grades` | `harvest_id`, `grade_code` | `afa_igp_harvests(id)`, `egg_grades(code)` | `CASCADE` / `RESTRICT` |
| `products` | `seller_member_id` | `members(id)` | `SET NULL` |
| `product_grade_prices` | `product_id`, `grade_code` | `products(id)`, `egg_grades(code)` | `CASCADE` / `RESTRICT` |
| `inventory` | `catalog_product_id`, `purchase_transaction_id`, `activity_id`, `meeting_id` | `products(id)`, `financial_transactions(id)`, `activities(id)`, `meetings(id)` | `SET NULL` |
| `v_organization_fund_balances` | *(View, `security_invoker = true`)* | `organization_funds` + `organization_fund_openings` + `financial_transactions` | — |
| `v_igp_livestock_headcounts` | *(View, `security_invoker = true`)* | `afa_igp_expenses` − `afa_igp_sales` − `afa_igp_mortalities` | — |
