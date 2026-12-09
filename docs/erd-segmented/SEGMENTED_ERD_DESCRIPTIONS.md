# FAMS Segmented ERD — Descriptions per Segregation (3NF Schema v9)

These descriptions accompany the 7 print-ready 300 DPI Landscape ERD images in `docs/erd-segmented/` and are structured for direct inclusion in system documentation or thesis/capstone manuscripts.

---

## Figure 1 — Overview: System-Wide Module Architecture (`fams-erd-seg0-module-map.png`)
The **System-Wide Module Map** provides a high-level architectural index of the Farmers Association Management System (FAMS) database, which implements a **Third Normal Form (3NF) PostgreSQL schema** comprising **39 tables and 2 derived SQL views**. Rather than condensing all entities onto a single dense canvas, the schema is partitioned into six cohesive functional domains aligned with the Alegria Farmers Association's (AFA) officer responsibilities and Segregation of Duties (SoD) controls. Cross-domain connectors show how core entities—particularly `members`, `users`, `organization_funds`, `financial_transactions`, `igp_projects`, and `activities`—bridge adjacent modules without duplicating master records.

---

## Figure 2 — Segment 1: Membership, Identity, Annual Dues & Authentication Security (`fams-erd-seg1-identity-membership.png`)
**Tables Covered:** `members`, `member_crops`, `member_affiliations`, `users`, `user_password_history`, `membership_payments`, `membership_year_snapshots`, `membership_year_roster`  
**External Links:** `financial_transactions` (Segment 3)

This segment governs farmer enrollment, portal authentication, and annual DOLE membership compliance. To enforce 3NF and eliminate duplicate profile attributes, the unified **`members`** table serves as the single source of truth for all farmers, officers, and pending applicants (tracking RSBSA status, Sitio location, registration workflow stage, official `AFA-YYYY-NNN` ID numbers, and archive metadata). Multi-valued farmer attributes are normalized into **`member_crops`** and **`member_affiliations`** (`ON DELETE CASCADE`).

Authentication and access security are isolated in the **`users`** table, which links to a farmer's profile via `member_id` (`ON DELETE SET NULL`) and stores only credentials, role assignments (with a partial unique index enforcing single named officer seats), brute-force lockout counters, session invalidation versions, and TOTP multi-factor authentication (MFA) state. Previous password hashes are tracked in **`user_password_history`** (`ON DELETE CASCADE`) to prevent password reuse.

Annual membership fees and monthly sinking-fund collections are recorded in **`membership_payments`** (linking to `members` via `member_id` and to Segment 3's **`financial_transactions`** via `transaction_id` so every verified dues receipt flows into the treasury ledger). When the association closes its annual DOLE January 31 roster cutoff, **`membership_year_snapshots`** freezes the fiscal summary while **`membership_year_roster`** preserves each member's paid/unpaid standing for that specific year.

---

## Figure 3 — Segment 2: Governance, General Assemblies, Delegations & Tamper-Evident Audit Chain (`fams-erd-seg2-governance-audit.png`)
**Tables Covered:** `meetings`, `meeting_attendance`, `resolutions`, `delegation_requests`, `delegation_request_scopes`, `system_logs`  
**External Links:** `members` (Segment 1), `users` (Segment 1)

This segment captures the legislative, administrative, and accountability workflows of the association. General assemblies and officer meetings are stored in **`meetings`**, including agenda items, official minutes, and the President's minutes-approval workflow. Individual farmer attendance (`Present`, `Absent`, or `Excused`) is normalized out of legacy JSON fields into **`meeting_attendance`** (`ON DELETE CASCADE` on `meeting_id`), which links logically to Segment 1's **`members`** table and directly drives the attendance-weighted December IGP dividend calculations.

Formal board and assembly directives are recorded in **`resolutions`** with motion sponsors, vote tallies (`vote_in_favor`, `vote_against`, `vote_abstain`), and approval statuses. When the President grants temporary acting powers to the Vice President, **`delegation_requests`** records the justification, effective window, and review outcome, while **`delegation_request_scopes`** (`ON DELETE CASCADE`) normalizes the authorized permission scopes (`password_change`, `record_approval`, `announcements_activities`). Finally, **`system_logs`** maintains an immutable, tamper-evident audit trail linked to **`users`** and self-chained via SHA-256 hashes (`previous_hash` → `hash`) to detect unauthorized log tampering.

---

## Figure 4 — Segment 3: Treasury, Multi-Channel Fund Custody & 20-Day Financial Auditing (`fams-erd-seg3-finance-auditing.png`)
**Tables & Views Covered:** `fund_channels`, `organization_funds`, `organization_fund_openings`, `financial_transactions`, `financial_audits`, `financial_audit_receipts`, `financial_audit_checklist_items`, `v_organization_fund_balances` (View)  
**External Links:** `meetings` (Segment 2), `activities` (Segment 6), `users` (Segment 1)

This segment enforces strict financial traceability and dual-signatory oversight (Treasurer → Auditor → President). Association accounts (such as DOLE grants, operational funds, and reserve pools) are registered in **`organization_funds`**. Opening balances per custody channel are normalized across **`fund_channels`** (`fcct`, `cash`, `collectibles`) and **`organization_fund_openings`** (`ON DELETE CASCADE`). Live channel-level and consolidated fund balances are dynamically computed by the security-invoker SQL view **`v_organization_fund_balances`** by combining opening balances with transaction deltas.

Every incoming receipt and disbursement is logged in **`financial_transactions`**, which enforces foreign keys to **`organization_funds`** (`fund_id`), Segment 2's **`meetings`** (`meeting_id`), and Segment 6's **`activities`** (`activity_id`), and tracks both Auditor verification and President final sign-off. Each expense subject to the association's 20-day liquidation policy maps 1-to-1 (`UNIQUE`, `ON DELETE CASCADE`) to **`financial_audits`**, which records approved versus liquidated amounts, budget variance, receipt fingerprints, and the verifying Auditor (`auditor_id` → Segment 1's **`users`**). Supporting official receipt photographs and verification checklist ticks are normalized into **`financial_audit_receipts`** and **`financial_audit_checklist_items`** (`ON DELETE CASCADE`).

---

## Figure 5 — Segment 4: Livestock & Poultry IGP Operations, Project Handlers & Live Headcounts (`fams-erd-seg4-igp-livestock.png`)
**Tables & Views Covered:** `igp_projects`, `igp_closed_years`, `afa_igp`, `afa_igp_livestocks`, `afa_igp_expenses`, `afa_igp_sales`, `afa_igp_mortalities`, `igp_project_handlers`, `v_igp_livestock_headcounts` (View)  
**External Links:** `members` (Segment 1), `organization_funds` (Segment 3), `egg_grades` (Segment 5)

This segment manages the association's Income-Generating Projects (IGPs), such as swine fattening, ready-to-lay (RTL) poultry, cattle, and asset rentals, supporting the official **50% Rolling Capital / 30% Project Handlers / 20% December Member Dividends** distribution policy. **`igp_projects`** serves as the 3NF master project registry (seeded from legacy root config **`afa_igp`**), while **`igp_closed_years`** locks finalized fiscal books against retroactive edits or deletion.

Operational records attach to `igp_projects(id)` via `project_id` (`ON DELETE SET NULL`):
- **`afa_igp_livestocks`** stores headcounts by growth stage;
- **`afa_igp_expenses`** logs stock purchases, feeds, and veterinary costs, linked to Segment 3's **`organization_funds`** (`fund_id`);
- **`afa_igp_sales`** records livestock and graded egg revenues, linked to **`organization_funds`** (`fund_id`) and Segment 5's **`egg_grades`** (`egg_grade_code`);
- **`afa_igp_mortalities`** tracks animal losses by stage and cause; and
- **`igp_project_handlers`** assigns association members (FK `member_id` → Segment 1's **`members`**, `ON DELETE CASCADE`) to specific IGP projects to compute equal shares of the 30% handlers cut.

The derived SQL view **`v_igp_livestock_headcounts`** reconciles live inventory automatically (`purchased - sold - died`) across stock expenses, non-egg sales, and mortality logs.

---

## Figure 6 — Segment 5: Poultry Egg Grading, Farmers' Market Catalog & Custodial Property Inventory (`fams-erd-seg5-poultry-market-inventory.png`)
**Tables Covered:** `egg_grades`, `afa_igp_harvests`, `afa_igp_harvest_grades`, `products`, `product_grade_prices`, `inventory`  
**External Links:** `igp_projects` (Segment 4), `members` (Segment 1), `financial_transactions` (Segment 3), `activities` (Segment 6), `meetings` (Segment 2)

This segment bridges agricultural production with public marketplace listings and physical asset custody. The 3NF lookup table **`egg_grades`** standardizes the six egg classifications (`small`, `medium`, `large`, `xl`, `jumbo`, `cracked`) shared by both harvests and retail pricing. Daily member egg submissions enter **`afa_igp_harvests`** (linked to Segment 4's **`igp_projects`**) under a three-stage verification workflow (`Pending Audit` → `Audited` → `Signed`), with per-grade egg counts normalized into **`afa_igp_harvest_grades`** (`ON DELETE CASCADE`).

Association and member goods published to the public Farmers' Market portal reside in **`products`** (linking optionally to Segment 1's **`members`** via `seller_member_id`), with per-size egg prices stored in **`product_grade_prices`** (`ON DELETE CASCADE`). Physical equipment and rental assets (such as monobloc chairs, tables, and farming tools) are maintained under the Auditor's custody in **`inventory`**, tracking total, used, damaged, and lost quantities alongside enforced foreign keys to **`products`** (`catalog_product_id` for rentable listings), Segment 3's **`financial_transactions`** (`purchase_transaction_id`), Segment 6's **`activities`** (`activity_id`), and Segment 2's **`meetings`** (`meeting_id`).

---

## Figure 7 — Segment 6: Public Communications, Association Events & System Metadata (`fams-erd-seg6-communications-events.png`)
**Tables Covered:** `activities`, `announcements`, `achievements`, `schema_meta`  
**External Links:** `users` (Segment 1), `financial_transactions` (Segment 3), `financial_audits` (Segment 3), `inventory` (Segment 5)

This segment manages public outreach, event coordination, historical milestones, and runtime database state. **`activities`** functions as the association's operational events hub (workshops, clean-up drives, trainings, and community programs); its primary key is directly referenced by enforced `activity_id` foreign keys in Segment 3's **`financial_transactions`** and **`financial_audits`** as well as Segment 5's **`inventory`**, enabling full event-level budgeting, liquidation auditing, and asset acquisition tracking.

Official advisories broadcast by the Public Information Officer (PIO) and leadership are stored in **`announcements`** (with priority levels and archiving), while public-facing milestones and awards displayed on the guest portal are recorded in **`achievements`**—all logically attributed to preparing officers in Segment 1's **`users`**. Finally, **`schema_meta`** stores the active migration version key (`CURRENT_SCHEMA_VERSION`) so serverless API containers can verify schema readiness on cold start without re-running DDL migrations unnecessarily.
