# Data Dictionary — Alegria Farmers Association (AFA) Management System

> [!NOTE]
> **Schema Version:** `2026-12-06-archive-columns-v9` · **DBMS:** PostgreSQL (Supabase) · **Source:** [src/api/db.ts](../src/api/db.ts) · **Paired ERD:** [docs/ERD.md](./ERD.md)
> **Scope:** 39 normalized database tables and 2 derived SQL views (`Tables 3–43`). Note: Table numbers can be adjusted to match your manuscript's chapter numbering.
> **Security & Retention Controls (v8–v9):** Server-side session revocation (`users.session_version`), Archive-First soft-archiving (`is_archived`, `archived_date`, `archived_by`, `archive_reason`) across 14 archivable tables, active-roster exclusion of archived accounts/members, and strictly append-only `system_logs`.

---

## 1. People, Authentication, and Security

**Table 3**  
*Data Dictionary for Members (members)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying a farmer, officer, or applicant profile | Non-empty unique string | member-2026-001 |
| name | TEXT | Full legal name of the member or officer | Any non-empty string | Juan Dela Cruz |
| farm_location | TEXT | Assigned Sitio within Barangay Alegria where the member resides or farms | Any string or NULL | Sitio Tapon |
| primary_crops | TEXT[] | Mirrored array of primary crops or commodities (normalized in member_crops) | Array of strings or NULL | {Corn, Vegetables} |
| contact_number | VARCHAR(50) | Active mobile or contact phone number of the member | Phone string or NULL | 09171234567 |
| status | VARCHAR(50) | Current membership standing in the association | Active, Inactive, or NULL (default: Active) | Active |
| joined_date | VARCHAR(50) | Date the farmer applied or officially joined the association | ISO date (YYYY-MM-DD) or NULL | 2026-01-15 |
| member_id_number | VARCHAR(100) | Official AFA Member ID code issued upon Treasurer dues confirmation | Unique ID string or NULL | AFA-2026-001 |
| membership_paid_through | INTEGER | Latest calendar year through which annual membership dues are paid | 4-digit year integer or NULL | 2026 |
| inactive_reason | TEXT | Recorded reason explaining why a member was marked inactive | Any string or NULL | Unpaid annual dues |
| rsbsa_number | VARCHAR(100) | Department of Agriculture RSBSA registration reference number | Alphanumeric RSBSA code or NULL | 07-22-02-001-000123 |
| is_rsbsa_registered | BOOLEAN | Indicates whether the member is officially registered under RSBSA | TRUE, FALSE, or NULL (default: FALSE) | TRUE |
| avatar_url | TEXT | Profile photo hosted URL or Base64 data URI | Valid URL, data URI, or NULL | https://cdn.afa.org/avatars/m001.jpg |
| gender | VARCHAR(20) | Gender classification used for DOLE demographic compliance reporting | Male, Female, Other, or NULL | Male |
| birth_date | VARCHAR(50) | Member date of birth | ISO date (YYYY-MM-DD) or NULL | 1984-05-12 |
| affiliations | JSONB | Mirrored JSON list of external memberships and government IDs (normalized in member_affiliations) | Valid JSON array or NULL (default: []) | [{"name":"Senior Citizen","idNumber":"SC-042"}] |
| registration_status | VARCHAR(80) | Onboarding workflow stage replacing the legacy pending_members table | Pending Secretary Approval, Awaiting Treasurer Fee, Confirmed (default: Confirmed) | Confirmed |
| approved_by_secretary | TEXT | Display name of the Secretary who vetted and approved the registration | Any string or NULL | Maria Santos |
| approved_by_secretary_date | VARCHAR(50) | Date when the Secretary approved the membership application | ISO date (YYYY-MM-DD) or NULL | 2026-01-14 |
| is_archived | BOOLEAN | Soft-archive flag removing the member from active rosters, dues lists, roll calls, and dividend sheets while preserving payment history | TRUE, FALSE (default: FALSE) | FALSE |
| archived_date | VARCHAR(50) | Date the member record was moved to the Archive Vault | ISO date (YYYY-MM-DD) or NULL | 2026-12-06 |
| archived_by | TEXT | Display name and role of the officer who archived the member | Any string or NULL | Secretary (Maria Santos) |
| archive_reason | TEXT | Recorded justification for archiving the member | Any string or NULL | Relocated outside Barangay Alegria |

Table 3 presents the data dictionary for the Members (members) entity. It serves as the single source of truth for all farmer profiles, association officers, and pending self-registered applicants across Barangay Alegria.

---

**Table 4**  
*Data Dictionary for Member Crops (member_crops)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| member_id | VARCHAR(100) | Composite primary key and foreign key referencing members(id) with cascading delete | Existing members.id value | member-2026-001 |
| crop_name | TEXT | Composite primary key identifying one primary crop or commodity produced by the member | Any non-empty string | Corn |

Table 4 presents the data dictionary for the Member Crops (member_crops) entity. It normalizes each member's agricultural commodities into First Normal Form (1NF) to support accurate crop production queries and reporting.

---

**Table 5**  
*Data Dictionary for Member Affiliations (member_affiliations)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying an external affiliation or ID record | Non-empty unique string | aff-member001-1 |
| member_id | VARCHAR(100) | Foreign key referencing members(id) with cascading delete | Existing members.id value | member-2026-001 |
| name | TEXT | Name of the external organization, cooperative, or government ID program | Any non-empty string | Fatima Multi-Purpose Cooperative (FCCT) |
| id_number | VARCHAR(100) | Identification or membership number issued by the external organization | Alphanumeric string or NULL | FCCT-00984 |
| affiliation_type | VARCHAR(80) | Category grouping the external affiliation | Senior Citizen, PWD, 4Ps / DSWD, Cooperative, Other, or NULL | Cooperative |

Table 5 presents the data dictionary for the Member Affiliations (member_affiliations) entity. It stores normalized external organizational memberships and government program IDs associated with each farmer for subsidy and welfare coordination.

---

**Table 6**  
*Data Dictionary for Users (users)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying a system login account | Non-empty unique string | usr-pres-01 |
| member_id | VARCHAR(100) | Foreign key referencing members(id) linking the account to its person profile (ON DELETE SET NULL) | Existing members.id value or NULL | member-2026-001 |
| username | VARCHAR(100) | Unique lowercase login identifier used during authentication | Non-empty unique lowercase string | jdelacruz |
| password | VARCHAR(255) | Salted bcrypt password hash (never returned to client applications) | Valid bcrypt hash string | `$2b$10$9kX7pQ...` |
| role | VARCHAR(50) | Role-based access control (RBAC) designation governing system permissions | President, Vice_President, Secretary, Assistant_Secretary, Treasurer, Assistant_Treasurer, Auditor, PIO, Board_Member, Member | Treasurer |
| is_approved | BOOLEAN | Indicates whether the account is authorized to authenticate into the system | TRUE, FALSE, or NULL (default: TRUE) | TRUE |
| password_history | JSONB | Mirrored JSON list of recent password hashes (normalized in user_password_history) | Valid JSON array or NULL (default: []) | `["$2b$10$oldHash..."]` |
| password_changed_at | TIMESTAMPTZ | Timestamp when the account password was last updated | ISO-8601 timestamp or NULL | 2026-02-01T08:30:00Z |
| must_change_password | BOOLEAN | Forces the user to set a new password upon next sign-in | TRUE, FALSE, or NULL (default: FALSE) | FALSE |
| failed_login_attempts | INTEGER | Count of consecutive invalid login attempts; locks account for 15 minutes upon reaching 5 | Non-negative integer or NULL (default: 0) | 0 |
| locked_until | TIMESTAMPTZ | Expiration timestamp of an active brute-force login lockout | ISO-8601 timestamp or NULL | 2026-03-10T10:15:00Z |
| total_failed_logins | INTEGER | Cumulative lifetime audit counter of failed login attempts for the account | Non-negative integer or NULL (default: 0) | 2 |
| reset_requested | BOOLEAN | Indicates whether the user has submitted a password reset request for officer review | TRUE, FALSE, or NULL (default: FALSE) | FALSE |
| totp_secret | TEXT | Enrolled RFC 6238 Base32 secret used to verify two-factor authentication codes | Base32 TOTP secret or NULL | JBSWY3DPEHPK3PXP |
| pending_totp_secret | TEXT | Unconfirmed TOTP secret held temporarily during 2FA setup | Base32 TOTP secret or NULL | KZXW6YTBOI====== |
| mfa_enabled | BOOLEAN | Indicates whether two-factor authentication (TOTP) is active for the account | TRUE, FALSE (default: FALSE) | TRUE |
| totp_last_used_step | BIGINT | Most recent accepted 30-second TOTP time window to prevent replay attacks | Positive integer or NULL | 58943210 |
| session_version | INTEGER | Monotonic counter incremented on logout, password change/reset, and MFA reset to immediately revoke all previously issued session cookies | Non-negative integer (default: 0) | 3 |
| is_archived | BOOLEAN | Soft-archive flag pausing sign-in and removing the account from active officer/member rosters while retaining audit history | TRUE, FALSE (default: FALSE) | FALSE |
| archived_date | VARCHAR(50) | Date the user account was archived | ISO date (YYYY-MM-DD) or NULL | 2026-12-06 |
| archived_by | TEXT | Display name and role of the officer who archived the account | Any string or NULL | President (Roberto Reyes) |
| archive_reason | TEXT | Recorded justification for archiving the user account | Any string or NULL | End of officer term |

Table 6 presents the data dictionary for the Users (users) entity. It exclusively stores authentication credentials, role assignments, lockout controls, multi-factor authentication metadata, server-side session revocation state, and archive metadata while delegating all personal farmer details to the members table.

---

**Table 7**  
*Data Dictionary for User Password History (user_password_history)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying a historical password entry | Non-empty unique string | pwh-usr01-1 |
| user_id | VARCHAR(100) | Foreign key referencing users(id) with cascading delete | Existing users.id value | usr-pres-01 |
| password_hash | VARCHAR(255) | Historical bcrypt password hash retained to prevent password reuse | Valid bcrypt hash string | `$2b$10$7aL2mN...` |
| changed_at | TIMESTAMPTZ | Timestamp recording when the password was rotated out | ISO-8601 timestamp (default: NOW()) | 2026-01-10T09:00:00Z |

Table 7 presents the data dictionary for the User Password History (user_password_history) entity. It maintains prior password hashes per account in normalized rows to enforce password non-reuse policies.

---

## 2. Governance and Public Communications

**Table 8**  
*Data Dictionary for Meetings (meetings)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying a General Assembly or Board meeting | Non-empty unique string | mtg-2026-01 |
| title | TEXT | Official title of the meeting | Any non-empty string | First Quarter General Assembly |
| date | VARCHAR(50) | Date the meeting was held | ISO date (YYYY-MM-DD) or NULL | 2026-03-15 |
| location | TEXT | Physical venue where the meeting took place | Any string or NULL | Barangay Alegria Covered Court |
| attendance_count | INTEGER | Summary headcount of members recorded as present | Non-negative integer or NULL (default: 0) | 48 |
| agenda | TEXT | Outline of discussion topics scheduled for the meeting | Any string or NULL | Annual dues review, IGP poultry update |
| minutes | TEXT | Official narrative transcript and decisions recorded during the meeting | Any string or NULL | The assembly convened at 9:00 AM... |
| officer_in_charge | TEXT | Display name of the presiding or recording officer | Any string or NULL | Maria Santos |
| attendance_record | JSONB | Mirrored JSON attendance map by member ID (normalized in meeting_attendance) | Valid JSON object/array or NULL | {"member-2026-001":"Present"} |
| minutes_approval_status | VARCHAR(50) | Executive approval status of the recorded meeting minutes | Pending Approval, Approved, Returned, or NULL | Approved |
| approved_by | TEXT | Display name of the President or delegated Vice President who approved the minutes | Any string or NULL | Roberto Reyes |
| approved_date | VARCHAR(50) | Date when the meeting minutes were formally approved | ISO date (YYYY-MM-DD) or NULL | 2026-03-18 |
| approval_remarks | TEXT | Executive remarks or revision notes recorded during review | Any string or NULL | Minutes verified accurate and complete. |
| is_archived | BOOLEAN | Soft-archive flag moving the meeting record to the Archive Vault | TRUE, FALSE (default: FALSE) | FALSE |
| archived_date | VARCHAR(50) | Date the meeting record was archived | ISO date (YYYY-MM-DD) or NULL | 2026-12-06 |
| archived_by | TEXT | Display name and role of the officer who archived the meeting | Any string or NULL | Secretary (Maria Santos) |
| archive_reason | TEXT | Recorded justification for archiving the meeting | Any string or NULL | Duplicate draft entry |

Table 8 presents the data dictionary for the Meetings (meetings) entity. It documents General Assembly and Board meetings, official minutes, and the executive sign-off workflow managed by the Secretary and President.

---

**Table 9**  
*Data Dictionary for Meeting Attendance (meeting_attendance)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| meeting_id | VARCHAR(100) | Composite primary key and foreign key referencing meetings(id) with cascading delete | Existing meetings.id value | mtg-2026-01 |
| member_id | VARCHAR(100) | Composite primary key identifying the member whose attendance is logged | Existing members.id value | member-2026-001 |
| attendance_status | VARCHAR(30) | Attendance classification used for quorum validation and dividend eligibility | Present, Absent, Excused (default: Present) | Present |

Table 9 presents the data dictionary for the Meeting Attendance (meeting_attendance) entity. It provides a normalized junction linking members to meetings to calculate attendance rates, quorum compliance, and annual dividend shares.

---

**Table 10**  
*Data Dictionary for Resolutions (resolutions)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying an association resolution | Non-empty unique string | res-2026-01 |
| resolution_number | VARCHAR(100) | Official numbered reference assigned to the resolution | Any non-empty string | RES-2026-01 |
| title | TEXT | Subject headline of the resolution | Any non-empty string | Approval of 2026 Poultry Feed Budget |
| description | TEXT | Full body text, rationale, and stipulations of the resolution | Any string or NULL | Whereas the association operates an RTL layer project... |
| date_agreed | VARCHAR(50) | Date the resolution was voted on and agreed upon | ISO date (YYYY-MM-DD) or NULL | 2026-03-15 |
| moved_by | TEXT | Name of the member or officer who moved the motion | Any string or NULL | Elena Cruz |
| seconded_by | TEXT | Name of the member or officer who seconded the motion | Any string or NULL | Pedro Bautista |
| vote_in_favor | INTEGER | Number of affirmative votes cast | Non-negative integer or NULL (default: 0) | 42 |
| vote_against | INTEGER | Number of dissenting votes cast | Non-negative integer or NULL (default: 0) | 2 |
| vote_abstain | INTEGER | Number of abstentions recorded | Non-negative integer or NULL (default: 0) | 4 |
| status | VARCHAR(50) | Legislative lifecycle status of the resolution | Pending Approval, Approved, Returned, Archived, or NULL | Approved |
| is_archived | BOOLEAN | Soft-archive flag hiding superseded or retired resolutions from active views | TRUE, FALSE (default: FALSE) | FALSE |
| archived_date | VARCHAR(50) | Date the resolution was archived | ISO date (YYYY-MM-DD) or NULL | 2026-12-06 |
| archived_by | TEXT | Display name and role of the officer who archived the resolution | Any string or NULL | Secretary (Maria Santos) |
| archive_reason | TEXT | Recorded justification for archiving the resolution | Any string or NULL | Superseded by RES-2026-09 |

Table 10 presents the data dictionary for the Resolutions (resolutions) entity. It preserves formal policy decisions, motion sponsors, and voting tallies enacted by the association's leadership and General Assembly.

---

**Table 11**  
*Data Dictionary for Delegation Requests (delegation_requests)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying a presidential delegation request | Non-empty unique string | del-2026-01 |
| requested_by | TEXT | User ID of the Vice President requesting temporary authority | Existing users.id value | usr-vp-01 |
| reason | TEXT | Stated operational justification for requesting delegated powers | Any non-empty string | President attending municipal agriculture conference |
| scopes | JSONB | Mirrored JSON array of requested permission scopes (normalized in delegation_request_scopes) | Valid JSON array (default: []) | ["record_approval","announcements_activities"] |
| requested_date | VARCHAR(50) | Date the delegation request was submitted | ISO date (YYYY-MM-DD) | 2026-04-01 |
| effective_start | VARCHAR(50) | Start date when delegated authority becomes active | ISO date (YYYY-MM-DD) or NULL | 2026-04-02 |
| effective_end | VARCHAR(50) | Expiry date when delegated authority automatically ends | ISO date (YYYY-MM-DD) or NULL | 2026-04-05 |
| status | VARCHAR(50) | Review status of the delegation request | Pending, Approved, Declined, Revoked, or NULL (default: Pending) | Approved |
| reviewed_by | TEXT | User ID of the President who acted on the request | Existing users.id value or NULL | usr-pres-01 |
| reviewed_date | VARCHAR(50) | Date the President approved, declined, or revoked the delegation | ISO date (YYYY-MM-DD) or NULL | 2026-04-01 |
| remarks | TEXT | Optional presidential remarks explaining the decision | Any string or NULL | Approved for duration of official travel. |

Table 11 presents the data dictionary for the Delegation Requests (delegation_requests) entity. It governs time-bound executive authority transfers from the President to the Vice President with full accountability and revocation support; delegation records are immutable and cannot be hard-deleted by any role.

---

**Table 12**  
*Data Dictionary for Delegation Request Scopes (delegation_request_scopes)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| request_id | VARCHAR(100) | Composite primary key and foreign key referencing delegation_requests(id) with cascading delete | Existing delegation_requests.id value | del-2026-01 |
| scope | VARCHAR(60) | Composite primary key specifying one delegated permission scope | record_approval, announcements_activities, password_change | record_approval |

Table 12 presents the data dictionary for the Delegation Request Scopes (delegation_request_scopes) entity. It decomposes delegated permissions into atomic rows so server-side authorization checks can verify individual privileges cleanly.

---

**Table 13**  
*Data Dictionary for Association Activities (activities)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying a cooperative event or activity | Non-empty unique string | act-2026-01 |
| title | TEXT | English title of the scheduled activity | Any non-empty string | Organic Fertilizer Training Seminar |
| ceb_title | TEXT | Optional localized Cebuano title of the activity | Any string or NULL | Bansay sa Organikong Abono |
| category | VARCHAR(100) | Classification of the cooperative event | Training, Distribution, Community Work, Meeting, Other, or NULL | Training |
| scheduled_date | VARCHAR(50) | Canonical scheduled date of the event | ISO date (YYYY-MM-DD) or NULL | 2026-05-10 |
| date_scheduled | VARCHAR(50) | Legacy date alias mirrored with scheduled_date for backwards compatibility | ISO date (YYYY-MM-DD) or NULL | 2026-05-10 |
| scheduled_time | VARCHAR(100) | Canonical scheduled start and end time | Time string or NULL | 08:30 AM - 12:00 PM |
| time_scheduled | VARCHAR(100) | Legacy time alias mirrored with scheduled_time for backwards compatibility | Time string or NULL | 08:30 AM - 12:00 PM |
| location | TEXT | Venue where the activity will be conducted | Any string or NULL | Barangay Alegria Multi-Purpose Hall |
| description | TEXT | Detailed overview and objectives of the activity | Any string or NULL | Hands-on vermicomposting seminar with DA technicians. |
| organizer | TEXT | Officer or partner agency coordinating the event | Any string or NULL | Public Information Officer / DA Alegria |
| status | VARCHAR(50) | Current execution state of the activity | Upcoming, Ongoing, Completed, Postponed, Cancelled, or NULL | Upcoming |
| status_reason | TEXT | Explanation provided when an activity is postponed or cancelled | Any string or NULL | Rescheduled due to heavy rainfall |
| documented_notes | TEXT | Post-event summary, outcomes, and lessons learned | Any string or NULL | 35 farmers completed the training and received starter kits. |
| attendees_count | INTEGER | Recorded count of participants who attended | Non-negative integer or NULL (default: 0) | 35 |
| target_audience | TEXT | Intended participant group for the event | Any string or NULL | All Active Members |
| image_url | TEXT | Event banner or documentation photograph URL | Valid URL, data URI, or NULL | https://cdn.afa.org/events/act01.jpg |
| is_archived | BOOLEAN | Soft-archive flag hiding retired activities from active schedules and public feeds | TRUE, FALSE (default: FALSE) | FALSE |
| archived_date | VARCHAR(50) | Date the activity record was archived | ISO date (YYYY-MM-DD) or NULL | 2026-12-06 |
| archived_by | TEXT | Display name and role of the officer who archived the activity | Any string or NULL | PIO (Elena Cruz) |
| archive_reason | TEXT | Recorded justification for archiving the activity | Any string or NULL | Completed prior-year event |

Table 13 presents the data dictionary for the Association Activities (activities) entity. It manages agricultural trainings, input distributions, and community programs published by the Public Information Officer and linked to related financial expenses.

---

**Table 14**  
*Data Dictionary for Public Announcements (announcements)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying a bulletin announcement | Non-empty unique string | ann-2026-01 |
| title | TEXT | Headline of the advisory or notice | Any non-empty string | Distribution of Certified Corn Seeds |
| category | VARCHAR(100) | Subject category of the advisory | Meeting, Subsidy, Market, General, Advisory, or NULL | Subsidy |
| content | TEXT | Full informational body of the announcement | Any string or NULL | RSBSA-registered members may claim seed packs on Friday... |
| date_posted | VARCHAR(50) | Date the announcement was published | ISO date (YYYY-MM-DD) or NULL | 2026-04-20 |
| priority | VARCHAR(50) | Visual urgency level controlling display emphasis | High, Medium, Normal, or NULL | High |
| posted_by | TEXT | Display name of the officer who created the notice | Any string or NULL | Elena Cruz (PIO) |
| is_archived | BOOLEAN | Soft-archive flag hiding retired notices from public and member feeds | TRUE, FALSE (default: FALSE) | FALSE |
| archived_date | VARCHAR(50) | Date the announcement was moved to the PIO archive | ISO date (YYYY-MM-DD) or NULL | 2026-05-05 |
| archived_by | TEXT | Display name of the officer who archived the announcement | Any string or NULL | Elena Cruz |
| archive_reason | TEXT | Recorded justification for archiving the announcement | Any string or NULL | Distribution window concluded |

Table 14 presents the data dictionary for the Public Announcements (announcements) entity. It powers association-wide notices on the Guest Portal and Member Dashboard while maintaining an archivable historical record.

---

**Table 15**  
*Data Dictionary for Association Achievements (achievements)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying a milestone record | Non-empty unique string | ach_2024_01 |
| year | VARCHAR(20) | Year the recognition or milestone was achieved | 4-digit year string | 2024 |
| title | TEXT | English headline of the association milestone | Any non-empty string | DOLE Registration No. 2315 |
| ceb_title | TEXT | Cebuano-localized milestone headline | Any string or NULL | Opisyal nga Rehistro sa DOLE 2315 |
| description | TEXT | Narrative description of the achievement | Any non-empty text | Officially accredited rural workers association under DOLE Region VII. |
| icon | VARCHAR(50) | Lucide icon identifier rendered on the public timeline | Trophy, Award, Sprout, Users, Shield (default: Trophy) | Trophy |
| is_archived | BOOLEAN | Soft-archive flag hiding retired milestone entries from the public portal | TRUE, FALSE (default: FALSE) | FALSE |
| archived_date | VARCHAR(50) | Date the achievement was archived | ISO date (YYYY-MM-DD) or NULL | 2026-12-06 |
| archived_by | TEXT | Display name and role of the officer who archived the achievement | Any string or NULL | PIO (Elena Cruz) |
| archive_reason | TEXT | Recorded justification for archiving the achievement | Any string or NULL | Replaced with updated milestone wording |

Table 15 presents the data dictionary for the Association Achievements (achievements) entity. It stores historical milestones, accreditations, and awards of the Alegria Farmers Association for transparent public presentation on the Guest Portal.

---

## 3. Finance, Funds, Audits, and Membership Dues

**Table 16**  
*Data Dictionary for Fund Custody Channels (fund_channels)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| code | VARCHAR(30) | Primary key uniquely identifying an official fund custody channel | fcct, cash, collectibles | fcct |
| label | VARCHAR(60) | Human-readable display label of the custody channel | Savings Deposit (FCCT), Cash on Hand, Collectibles | Savings Deposit (FCCT) |

Table 16 presents the data dictionary for the Fund Custody Channels (fund_channels) entity. It serves as a controlled reference table enforcing consistent custody classifications across fund openings and financial transactions.

---

**Table 17**  
*Data Dictionary for Organization Funds (organization_funds)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying an association fund account | Non-empty unique string | fund-slp-01 |
| name | TEXT | Official name of the fund | Any non-empty string | DSWD Sustainable Livelihood Program Fund |
| code | VARCHAR(50) | Short accounting code printed on reports and ledgers | Non-empty alphanumeric code | SLP-01 |
| category | TEXT | Broad classification of the fund | Grant, Internal, Livelihood, Sinking Fund, or NULL | Grant |
| source_origin | TEXT | Funding agency or internal source that originated the capital | Any string or NULL | DSWD Region VII |
| initial_fund | NUMERIC | Total opening principal across all custody channels in PHP | Numeric >= 0 or NULL (default: 0) | 150000.00 |
| current_balance | NUMERIC | Cached live balance in PHP (authoritatively derived in v_organization_fund_balances) | Numeric or NULL (default: 0) | 168450.50 |
| initial_fcct | NUMERIC | Mirrored opening balance in FCCT savings deposit (normalized in organization_fund_openings) | Numeric >= 0 or NULL | 120000.00 |
| initial_cash | NUMERIC | Mirrored opening Cash on Hand balance (normalized in organization_fund_openings) | Numeric >= 0 or NULL | 30000.00 |
| initial_collectibles | NUMERIC | Mirrored opening Collectibles balance (normalized in organization_fund_openings) | Numeric >= 0 or NULL | 0.00 |
| savings_deposit_fcct | NUMERIC | Cached current balance held in FCCT savings deposit | Numeric or NULL | 135000.00 |
| cash_on_hand | NUMERIC | Cached current Cash on Hand balance | Numeric or NULL | 31450.50 |
| collectibles | NUMERIC | Cached current uncollected receivables balance | Numeric or NULL | 2000.00 |
| description | TEXT | Purpose, restrictions, and governance notes for the fund | Any string or NULL | Seed capital dedicated to poultry and crop livelihood projects. |
| custodian | TEXT | Name or role of the accountable fund custodian | Any string or NULL | Treasurer |
| last_updated | VARCHAR(50) | Date the fund record was last modified | ISO date (YYYY-MM-DD) or NULL | 2026-04-12 |
| is_archived | BOOLEAN | Soft-archive flag retiring a closed fund from active disbursement pickers while preserving historical balances | TRUE, FALSE (default: FALSE) | FALSE |
| archived_date | VARCHAR(50) | Date the fund was archived | ISO date (YYYY-MM-DD) or NULL | 2026-12-06 |
| archived_by | TEXT | Display name and role of the officer who archived the fund | Any string or NULL | Treasurer (Ana Lim) |
| archive_reason | TEXT | Recorded justification for archiving the fund | Any string or NULL | Grant program fully liquidated |

Table 17 presents the data dictionary for the Organization Funds (organization_funds) entity. It catalogs every financial pool managed by the association, including government grants, membership dues, and livelihood capital.

---

**Table 18**  
*Data Dictionary for Organization Fund Openings (organization_fund_openings)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| fund_id | VARCHAR(100) | Composite primary key and foreign key referencing organization_funds(id) with cascading delete | Existing organization_funds.id value | fund-slp-01 |
| channel_code | VARCHAR(30) | Composite primary key and foreign key referencing fund_channels(code) | fcct, cash, collectibles | fcct |
| opening_amount | NUMERIC | Opening principal balance held in the specified custody channel in PHP | Numeric >= 0 (default: 0) | 120000.00 |

Table 18 presents the data dictionary for the Organization Fund Openings (organization_fund_openings) entity. It stores each fund's starting balances in normalized channel rows so live custody balances can be dynamically calculated by SQL views.

---

**Table 19**  
*Data Dictionary for Financial Transactions (financial_transactions)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying a financial ledger entry | Non-empty unique string | tx-2026-0042 |
| type | VARCHAR(50) | Financial direction of the transaction | income, expense | expense |
| category | VARCHAR(100) | Accounting category describing the nature of the entry | Membership Dues, Feeds, Equipment, Egg Sales, Utilities, Other | Feeds |
| amount | NUMERIC | Monetary value of the transaction in Philippine Pesos (PHP) | Numeric >= 0 | 4250.00 |
| date | VARCHAR(50) | Date the transaction occurred | ISO date (YYYY-MM-DD) or NULL | 2026-04-10 |
| description | TEXT | Detailed narration and particulars of the entry | Any string or NULL | Purchase of 5 sacks commercial layer mash feeds |
| recorded_by | TEXT | Display name of the Treasurer or Assistant Treasurer who logged the entry | Any string or NULL | Ana Lim |
| fund_id | VARCHAR(100) | Foreign key referencing organization_funds(id) identifying the impacted fund (ON DELETE SET NULL) | Existing organization_funds.id value or NULL | fund-slp-01 |
| fund_source | TEXT | Human-readable label or code of the fund source | Any string or NULL | DSWD SLP Fund |
| fund_channel | VARCHAR(30) | Custody channel debited or credited by the transaction | fcct, cash, collectibles, or NULL (default: cash) | cash |
| activity_id | VARCHAR(100) | Optional foreign key referencing activities(id) for event-related costs (ON DELETE SET NULL) | Existing activities.id value or NULL | act-2026-01 |
| meeting_id | VARCHAR(100) | Optional foreign key referencing meetings(id) authorizing the entry (ON DELETE SET NULL) | Existing meetings.id value or NULL | mtg-2026-01 |
| purpose | TEXT | Specific operational purpose of the disbursement | Any string or NULL | Monthly layer poultry feed replenishment |
| liquidation_deadline | VARCHAR(50) | Deadline date for submitting official receipts to the Auditor | ISO date (YYYY-MM-DD) or NULL | 2026-04-17 |
| audited_status | VARCHAR(50) | Independent Auditor verification status | Unaudited, Audited, Flagged, or NULL (default: Unaudited) | Audited |
| audited_by | TEXT | Display name of the Auditor who verified the entry | Any string or NULL | Carlos Mendoza |
| audited_date | VARCHAR(50) | Date the Auditor completed verification | ISO date (YYYY-MM-DD) or NULL | 2026-04-12 |
| audit_notes | TEXT | Remarks or exceptions recorded by the Auditor | Any string or NULL | Official receipt verified and matches disbursement. |
| president_approval_status | VARCHAR(50) | Executive sign-off status for the audited transaction | Pending Approval, Approved, Returned, or NULL | Approved |
| president_approved_by | TEXT | Display name of the President or delegated Vice President who signed off | Any string or NULL | Roberto Reyes |
| president_approved_date | VARCHAR(50) | Date of executive sign-off | ISO date (YYYY-MM-DD) or NULL | 2026-04-13 |
| president_approval_remarks | TEXT | Remarks recorded by the President during approval or return | Any string or NULL | Approved for posting. |
| is_archived | BOOLEAN | Soft-archive flag removing an archived ledger entry from active reports (audited/approved entries remain archive-only protected) | TRUE, FALSE (default: FALSE) | FALSE |
| archived_date | VARCHAR(50) | Date the financial transaction was archived | ISO date (YYYY-MM-DD) or NULL | 2026-12-06 |
| archived_by | TEXT | Display name and role of the officer who archived the transaction | Any string or NULL | Treasurer (Ana Lim) |
| archive_reason | TEXT | Recorded justification for archiving the transaction | Any string or NULL | Reclassified duplicate entry |

Table 19 presents the data dictionary for the Financial Transactions (financial_transactions) entity. It functions as the association's general ledger capturing all inflows and outflows along with dual Auditor and President oversight metadata.

---

**Table 20**  
*Data Dictionary for Financial Audits (financial_audits)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying a liquidation audit record | Non-empty unique string | audit-tx-2026-0042 |
| transaction_id | VARCHAR(100) | Unique foreign key referencing financial_transactions(id) in a 1-to-1 relationship (ON DELETE CASCADE) | Existing unique financial_transactions.id value | tx-2026-0042 |
| auditor_id | VARCHAR(100) | Foreign key referencing users(id) for the assigned Auditor (ON DELETE SET NULL) | Existing users.id value or NULL | usr-aud-01 |
| activity_id | VARCHAR(100) | Optional foreign key referencing activities(id) for event liquidation tracking (ON DELETE SET NULL) | Existing activities.id value or NULL | act-2026-01 |
| approved_amount | NUMERIC | Approved disbursement budget in PHP | Numeric >= 0 (default: 0) | 4250.00 |
| liquidated_amount | NUMERIC | Total actual expenditure supported by official receipts in PHP | Numeric >= 0 or NULL | 4250.00 |
| variance_amount | NUMERIC | Computed difference between approved_amount and liquidated_amount in PHP | Numeric or NULL | 0.00 |
| receipt_number | VARCHAR(100) | Primary Official Receipt (OR) number submitted for liquidation | Alphanumeric string or NULL | OR-2026-8812 |
| receipt_image_url | TEXT | Primary receipt photo URL or data URI (normalized in financial_audit_receipts) | Valid URL, data URI, or NULL | https://cdn.afa.org/receipts/or8812.jpg |
| additional_receipt_urls | JSONB | Mirrored JSON array of supplementary receipt URLs (normalized in financial_audit_receipts) | Valid JSON array or NULL (default: []) | ["https://cdn.afa.org/receipts/or8813.jpg"] |
| receipt_hash | VARCHAR(128) | Cryptographic SHA-256 fingerprint verifying receipt file integrity | Hexadecimal hash string or NULL | e3b0c44298fc1c149afbf4c8996fb924... |
| liquidation_opened_date | VARCHAR(50) | Date the liquidation window began | ISO date (YYYY-MM-DD) or NULL | 2026-04-10 |
| liquidation_deadline | VARCHAR(50) | Target date by which receipts must be uploaded | ISO date (YYYY-MM-DD) or NULL | 2026-04-17 |
| receipt_submitted_by | TEXT | Display name of the officer who uploaded liquidation receipts | Any string or NULL | Ana Lim |
| receipt_submitted_date | VARCHAR(50) | Date liquidation receipts were submitted | ISO date (YYYY-MM-DD) or NULL | 2026-04-11 |
| audit_status | VARCHAR(50) | Current liquidation review stage | Pending Receipts, Receipts Submitted, Audited, Flagged (default: Pending Receipts) | Audited |
| auditor_name | TEXT | Snapshot of the reviewing Auditor's full name | Any string or NULL | Carlos Mendoza |
| audited_date | VARCHAR(50) | Date the audit verdict was finalized | ISO date (YYYY-MM-DD) or NULL | 2026-04-12 |
| audit_notes | TEXT | Detailed findings or discrepancy notes recorded by the Auditor | Any string or NULL | All line items match supplier invoice. |
| checklist | JSONB | Mirrored JSON verification checklist (normalized in financial_audit_checklist_items) | Valid JSON object or NULL | {"receiptLegible":true} |

Table 20 presents the data dictionary for the Financial Audits (financial_audits) entity. It tracks receipt submission, variance computation, and formal liquidation verification for every association expense transaction.

---

**Table 21**  
*Data Dictionary for Financial Audit Receipts (financial_audit_receipts)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying a receipt attachment record | Non-empty unique string | rcpt-audit0042-1 |
| audit_id | VARCHAR(100) | Foreign key referencing financial_audits(id) with cascading delete | Existing financial_audits.id value | audit-tx-2026-0042 |
| receipt_number | VARCHAR(100) | Official Receipt or invoice number printed on the attached document | Alphanumeric string or NULL | OR-2026-8812 |
| image_url | TEXT | Storage URL or Base64 data URI of the receipt photograph | Non-empty URL or data URI | https://cdn.afa.org/receipts/or8812.jpg |
| receipt_hash | VARCHAR(128) | Cryptographic fingerprint ensuring the uploaded evidence has not been altered | Hexadecimal hash string or NULL | 9f86d081884c7d659a2feaa0c55ad015... |
| is_primary | BOOLEAN | Indicates whether this attachment is the primary receipt for the audit | TRUE, FALSE (default: FALSE) | TRUE |
| submitted_by | TEXT | Display name of the officer who uploaded the receipt | Any string or NULL | Ana Lim |
| submitted_date | VARCHAR(50) | Date the receipt attachment was uploaded | ISO date (YYYY-MM-DD) or NULL | 2026-04-11 |

Table 21 presents the data dictionary for the Financial Audit Receipts (financial_audit_receipts) entity. It normalizes multiple supporting receipt scans per financial audit into individual records with integrity metadata.

---

**Table 22**  
*Data Dictionary for Financial Audit Checklist Items (financial_audit_checklist_items)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| audit_id | VARCHAR(100) | Composite primary key and foreign key referencing financial_audits(id) with cascading delete | Existing financial_audits.id value | audit-tx-2026-0042 |
| item_key | VARCHAR(100) | Composite primary key identifying a standardized audit verification criterion | receiptLegible, vendorAndDateMatch, amountAndVarianceVerified | receiptLegible |
| is_checked | BOOLEAN | Indicates whether the Auditor confirmed the criterion as passed | TRUE, FALSE (default: FALSE) | TRUE |

Table 22 presents the data dictionary for the Financial Audit Checklist Items (financial_audit_checklist_items) entity. It stores each discrete verification check performed by the Auditor before certifying an expense liquidation.

---

**Table 23**  
*Data Dictionary for Membership Payments (membership_payments)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying a membership dues receipt | Non-empty unique string | mpay-2026-001 |
| member_id | VARCHAR(100) | Foreign key referencing members(id) with cascading delete | Existing members.id value | member-2026-001 |
| member_name | TEXT | Snapshot of the member's full name at the time of payment | Any non-empty string | Juan Dela Cruz |
| member_id_number | VARCHAR(100) | Snapshot of the member's official AFA Member ID code | Alphanumeric string or NULL | AFA-2026-001 |
| year | INTEGER | Membership calendar year settled by this payment (at most one non-voided receipt per member per year) | 4-digit year integer | 2026 |
| amount | NUMERIC | Membership dues and sinking fund amount paid in PHP | Numeric >= 0 or NULL (default: 0) | 145.00 |
| date_paid | VARCHAR(50) | Date the payment was remitted | ISO date (YYYY-MM-DD) or NULL | 2026-01-15 |
| method | VARCHAR(50) | Mode of payment used by the member | Cash, GCash, Bank Transfer, or NULL (default: Cash) | Cash |
| reference_no | VARCHAR(100) | Official receipt or digital transfer reference number | Alphanumeric string or NULL | AFA-OR-2026-001 |
| status | VARCHAR(50) | Verification lifecycle status of the payment receipt | Pending, Verified, Voided, or NULL (default: Pending) | Verified |
| recorded_by | TEXT | Display name of the officer who initially logged the payment | Any string or NULL | Ana Lim |
| recorded_at | VARCHAR(50) | Date or timestamp when the payment entry was created | ISO date/timestamp or NULL | 2026-01-15 |
| verified_by | TEXT | Display name of the Treasurer who verified receipt of funds | Any string or NULL | Ana Lim |
| verified_date | VARCHAR(50) | Date the Treasurer confirmed the payment | ISO date (YYYY-MM-DD) or NULL | 2026-01-15 |
| voided_by | TEXT | Display name of the officer who voided an erroneous receipt | Any string or NULL | Ana Lim |
| voided_date | VARCHAR(50) | Date the receipt was voided | ISO date (YYYY-MM-DD) or NULL | 2026-01-16 |
| void_reason | TEXT | Justification recorded when voiding the receipt | Any string or NULL | Duplicate entry correction |
| notes | TEXT | Optional remarks or payment breakdown details | Any string or NULL | Includes PHP 100 dues + PHP 45 sinking fund |
| transaction_id | VARCHAR(100) | Foreign key referencing financial_transactions(id) for the corresponding income ledger entry (ON DELETE SET NULL) | Existing financial_transactions.id value or NULL | tx-2026-0008 |

Table 23 presents the data dictionary for the Membership Payments (membership_payments) entity. It records annual membership dues and sinking fund collections per member, enforcing one active receipt per calendar year and linking directly to the financial ledger.

---

**Table 24**  
*Data Dictionary for Membership Year Snapshots (membership_year_snapshots)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| year | INTEGER | Primary key uniquely identifying a closed membership calendar year | 4-digit year integer | 2025 |
| closed_by | TEXT | Display name of the officer who closed the membership year | Any string or NULL | Ana Lim |
| closed_at | VARCHAR(50) | Date or timestamp when the year-end snapshot was finalized | ISO date/timestamp or NULL | 2025-12-31T17:00:00Z |
| dues_amount | NUMERIC | Standard annual membership dues rate in effect during that year in PHP | Numeric >= 0 or NULL (default: 0) | 145.00 |
| total_members | INTEGER | Total count of registered members at year-end | Non-negative integer or NULL (default: 0) | 62 |
| paid_members | INTEGER | Number of members who settled dues for that year | Non-negative integer or NULL (default: 0) | 58 |
| unpaid_members | INTEGER | Number of members who remained unpaid at year-end | Non-negative integer or NULL (default: 0) | 4 |
| total_collected | NUMERIC | Aggregate annual dues collected during the closed year in PHP | Numeric >= 0 or NULL (default: 0) | 8410.00 |
| listed_members | JSONB | Mirrored JSON list of paid members (normalized in membership_year_roster) | Valid JSON array or NULL (default: []) | [{"memberId":"member-2026-001"}] |
| unpaid_member_ids | JSONB | Mirrored JSON list of unpaid member IDs (normalized in membership_year_roster) | Valid JSON array or NULL (default: []) | ["member-2025-044"] |
| remarks | TEXT | Official closing notes prepared for DOLE compliance | Any string or NULL | Submitted with 2025 DOLE annual report. |

Table 24 presents the data dictionary for the Membership Year Snapshots (membership_year_snapshots) entity. It preserves immutable year-end membership dues summaries required for annual Department of Labor and Employment (DOLE) reporting.

---

**Table 25**  
*Data Dictionary for Membership Year Roster (membership_year_roster)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| year | INTEGER | Composite primary key and foreign key referencing membership_year_snapshots(year) with cascading delete | Existing membership_year_snapshots.year value | 2025 |
| member_id | VARCHAR(100) | Composite primary key identifying the member captured in the annual roster | Existing members.id value | member-2026-001 |
| member_name_snapshot | TEXT | Member's full name frozen at the time the membership year closed | Any string or NULL | Juan Dela Cruz |
| member_id_number_snapshot | VARCHAR(100) | Member's official ID code frozen at year-end | Alphanumeric string or NULL | AFA-2025-001 |
| farm_location_snapshot | TEXT | Member's assigned Sitio frozen at year-end | Any string or NULL | Sitio Tapon |
| amount_paid | NUMERIC | Total dues settled by the member for the closed year in PHP | Numeric >= 0 or NULL (default: 0) | 145.00 |
| date_paid | VARCHAR(50) | Date the member's dues were paid for that year | ISO date (YYYY-MM-DD) or NULL | 2025-02-10 |
| is_paid | BOOLEAN | Indicates whether the member paid dues and qualified for the official DOLE roster | TRUE, FALSE (default: FALSE) | TRUE |

Table 25 presents the data dictionary for the Membership Year Roster (membership_year_roster) entity. It normalizes per-member payment standing for closed membership years so historical rosters remain queryable without mutating live member records.

---

**Table 26**  
*Data Dictionary for Organization Fund Balances View (v_organization_fund_balances)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| fund_id | VARCHAR(100) | Derived identifier matching organization_funds.id | Existing organization_funds.id value | fund-slp-01 |
| name | TEXT | Official fund name from organization_funds | Any non-empty string | DSWD Sustainable Livelihood Program Fund |
| code | VARCHAR(50) | Accounting fund code from organization_funds | Non-empty alphanumeric code | SLP-01 |
| initial_fcct | NUMERIC | Opening FCCT deposit amount aggregated from organization_fund_openings | Numeric >= 0 | 120000.00 |
| initial_cash | NUMERIC | Opening Cash on Hand amount aggregated from organization_fund_openings | Numeric >= 0 | 30000.00 |
| initial_collectibles | NUMERIC | Opening Collectibles amount aggregated from organization_fund_openings | Numeric >= 0 | 0.00 |
| initial_fund | NUMERIC | Computed sum of initial_fcct, initial_cash, and initial_collectibles | Numeric >= 0 | 150000.00 |
| savings_deposit_fcct | NUMERIC | Live FCCT balance computed as opening FCCT plus net FCCT income/expense deltas | Numeric | 135000.00 |
| cash_on_hand | NUMERIC | Live Cash on Hand computed as opening cash plus net cash income/expense deltas | Numeric | 31450.50 |
| collectibles | NUMERIC | Live Collectibles computed as opening collectibles plus net collectible deltas | Numeric | 2000.00 |
| current_balance | NUMERIC | Live total balance across all three custody channels | Numeric | 168450.50 |

Table 26 presents the data dictionary for the Organization Fund Balances (v_organization_fund_balances) derived SQL view. Executed with `security_invoker = true`, it eliminates Third Normal Form (3NF) transitive balance drift by computing live custody balances directly from opening allocations and financial ledger entries.

---

## 4. Income-Generating Projects (IGP), Egg Grading, Market, and Inventory

**Table 27**  
*Data Dictionary for IGP Projects (igp_projects)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying an association Income-Generating Project | Deterministic slug string | igp-poultry-raising-rtl |
| name | TEXT | Unique official name of the IGP livelihood enterprise | Any non-empty unique string | Poultry Raising (RTL) |
| project_type | VARCHAR(50) | Category determining whether livestock headcount, mortality, or crop workflows apply | poultry, swine, cattle, livestock, crop, rental, other (default: other) | poultry |
| is_active | BOOLEAN | Indicates whether the project is currently operational | TRUE, FALSE (default: TRUE) | TRUE |

Table 27 presents the data dictionary for the IGP Projects (igp_projects) entity. Exclusively managed by the Treasurer and Assistant Treasurer, it acts as the parent registry linking expenses, sales, harvests, mortalities, and livestock inventories.

---

**Table 28**  
*Data Dictionary for IGP Closed Years (igp_closed_years)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| year | INTEGER | Primary key representing a closed December IGP accounting year | 4-digit year integer | 2025 |

Table 28 presents the data dictionary for the IGP Closed Years (igp_closed_years) entity. It records finalized fiscal years to lock historical IGP financial statements and patronage dividend calculations against retroactive edits.

---

**Table 29**  
*Data Dictionary for IGP Project Handlers (igp_project_handlers)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying a project handler assignment | Non-empty unique string | igph-2026-001 |
| project_id | VARCHAR(100) | Foreign key referencing igp_projects(id) (ON DELETE SET NULL) | Existing igp_projects.id value or NULL | igp-poultry-raising-rtl |
| produce | TEXT | Name of the IGP project handled by the assigned member | Any non-empty string | Poultry Raising (RTL) |
| member_id | VARCHAR(100) | Foreign key referencing members(id) with cascading delete | Existing members.id value | member-2026-001 |
| member_name | TEXT | Snapshot of the assigned handler's full display name | Any non-empty string | Juan Dela Cruz |
| role_label | VARCHAR(80) | Operational duty or role performed by the handler | Lead Handler, Co-Handler, Caretaker, Project Handler, or NULL | Lead Handler |
| assigned_date | VARCHAR(50) | Date the member was assigned to handle the project | ISO date (YYYY-MM-DD) or NULL | 2026-01-15 |
| status | VARCHAR(30) | Assignment status controlling eligibility for the project's 30% handlers cut | Active, Inactive (default: Active) | Active |
| assigned_by | TEXT | Display name and role of the Treasurer who assigned the handler | Any string or NULL | Treasurer (Ana Lim) |
| notes | TEXT | Optional operational notes regarding feeding, upkeep, or shift responsibilities | Any string or NULL | Morning and afternoon RTL layer care |
| is_archived | BOOLEAN | Soft-archive flag removing a retired handler assignment from active 30% payout calculations | TRUE, FALSE (default: FALSE) | FALSE |
| archived_date | VARCHAR(50) | Date the handler assignment was archived | ISO date (YYYY-MM-DD) or NULL | 2026-12-06 |
| archived_by | TEXT | Display name and role of the officer who archived the assignment | Any string or NULL | Treasurer (Ana Lim) |
| archive_reason | TEXT | Recorded justification for archiving the handler assignment | Any string or NULL | Reassigned to another livelihood project |

Table 29 presents the data dictionary for the IGP Project Handlers (igp_project_handlers) entity. Managed exclusively by the Treasurer and Assistant Treasurer, it links each Income-Generating Project to its assigned member handlers who equally share that project's 30% net income cut.

---

**Table 30**  
*Data Dictionary for Legacy IGP State (afa_igp)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key holding the singleton state row identifier | main_state | main_state |
| produces | TEXT[] | Mirrored array of active IGP project names (normalized in igp_projects) | Array of strings or NULL | {Poultry Raising (RTL), Corn Production} |
| closed_years | INT[] | Mirrored array of closed accounting years (normalized in igp_closed_years) | Array of 4-digit integers or NULL | {2024, 2025} |

Table 30 presents the data dictionary for the Legacy IGP State (afa_igp) entity. It maintains a backwards-compatible singleton configuration row synchronized alongside the normalized igp_projects and igp_closed_years tables.

---

**Table 31**  
*Data Dictionary for IGP Livestock Headcounts (afa_igp_livestocks)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| produce | TEXT | Composite primary key naming the livestock or poultry project | Any non-empty string | Poultry Raising (RTL) |
| stage | TEXT | Composite primary key specifying the production stage | RTL, Fattening, Breeding, Dispersal, General | RTL |
| project_id | VARCHAR(100) | Foreign key referencing igp_projects(id) (ON DELETE SET NULL) | Existing igp_projects.id value or NULL | igp-poultry-raising-rtl |
| head_count | INTEGER | Current active live bird or animal headcount automatically deducting sales and mortalities | Non-negative integer (default: 0) | 194 |

Table 31 presents the data dictionary for the IGP Livestock Headcounts (afa_igp_livestocks) entity. It stores active livestock counts per project and stage, automatically recalculated whenever stock purchases, live sales, or mortalities are recorded.

---

**Table 32**  
*Data Dictionary for IGP Expenses (afa_igp_expenses)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying an IGP project expense | Non-empty unique string | igp-exp-2026-015 |
| project_id | VARCHAR(100) | Foreign key referencing igp_projects(id) (ON DELETE SET NULL) | Existing igp_projects.id value or NULL | igp-poultry-raising-rtl |
| produce | TEXT | Project or produce name to which the expense is charged | Any non-empty string | Poultry Raising (RTL) |
| date | VARCHAR(50) | Date the expense was incurred | ISO date (YYYY-MM-DD) or NULL | 2026-03-02 |
| category | TEXT | Expense category (stock purchase categories automatically add to live headcounts) | Layer Feeds, RTL Pullets Stock, Piglets / Stock, Vaccines, Seeds, Maintenance, Other, or NULL | RTL Pullets Stock |
| quantity | NUMERIC | Number of units, sacks, birds, or heads procured | Numeric >= 0 or NULL | 200 |
| description | TEXT | Itemized details of the expenditure | Any string or NULL | Acquisition of 200 Ready-to-Lay (RTL) pullets |
| amount | NUMERIC | Total expenditure amount in PHP | Numeric >= 0 or NULL | 76000.00 |
| recorded_by | TEXT | Display name of the Treasurer who recorded the expense | Any string or NULL | Ana Lim |
| fund_id | VARCHAR(100) | Foreign key referencing organization_funds(id) for the funding pool (ON DELETE SET NULL) | Existing organization_funds.id value or NULL | fund-slp-01 |
| fund_source | TEXT | Display label of the funding pool debited | Any string or NULL | DSWD SLP Fund |
| fund_channel | VARCHAR(30) | Custody channel used to pay the expense | fcct, cash, collectibles, or NULL | fcct |
| stage | TEXT | Target livestock stage incremented when purchasing live stock | RTL, Fattening, Breeding, Dispersal, General, or NULL | RTL |
| expense_data | JSONB | Optional legacy JSON metadata payload preserved for backwards compatibility | Valid JSON object or NULL | {"supplier":"Cebu Agro Supply"} |
| is_archived | BOOLEAN | Soft-archive flag excluding retired IGP expenses from active project totals (closed-year rows remain archive-only protected) | TRUE, FALSE (default: FALSE) | FALSE |
| archived_date | VARCHAR(50) | Date the IGP expense was archived | ISO date (YYYY-MM-DD) or NULL | 2026-12-06 |
| archived_by | TEXT | Display name and role of the officer who archived the expense | Any string or NULL | Treasurer (Ana Lim) |
| archive_reason | TEXT | Recorded justification for archiving the expense | Any string or NULL | Cancelled supplier order |

Table 32 presents the data dictionary for the IGP Expenses (afa_igp_expenses) entity. It captures operational and capital outlays per livelihood project, including livestock acquisitions that directly increment live inventory counts.

---

**Table 33**  
*Data Dictionary for IGP Sales (afa_igp_sales)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying an IGP revenue transaction | Non-empty unique string | igp-sale-2026-088 |
| project_id | VARCHAR(100) | Foreign key referencing igp_projects(id) (ON DELETE SET NULL) | Existing igp_projects.id value or NULL | igp-poultry-raising-rtl |
| produce | TEXT | Project or produce name generating the revenue | Any non-empty string | Poultry Raising (RTL) |
| date | VARCHAR(50) | Date the sale was completed | ISO date (YYYY-MM-DD) or NULL | 2026-04-14 |
| stage | TEXT | Sale classification distinguishing egg sales from live animal, crop, or rental sales | Eggs, RTL, Fattening, Crop, Rental, General, or NULL | Eggs |
| egg_grade_code | VARCHAR(30) | Foreign key referencing egg_grades(code) identifying the egg grade sold (ON DELETE SET NULL) | small, medium, large, xl, jumbo, cracked, or NULL | cracked |
| egg_size | VARCHAR(50) | Human-readable display label of the egg grade sold | Small, Medium, Large, Extra Large (XL), Jumbo, Cracked / Slightly Broken, or NULL | Cracked / Slightly Broken |
| quantity | NUMERIC | Number of eggs, live animals, kilos, or rental days sold | Numeric >= 0 (default: 0) | 30 |
| revenue | NUMERIC | Gross sales revenue collected in PHP | Numeric >= 0 (default: 0) | 150.00 |
| recorded_by | TEXT | Display name of the Treasurer who logged the sale | Any string or NULL | Ana Lim |
| fund_id | VARCHAR(100) | Foreign key referencing organization_funds(id) for the credited fund (ON DELETE SET NULL) | Existing organization_funds.id value or NULL | fund-slp-01 |
| fund_source | TEXT | Display label of the fund credited with the proceeds | Any string or NULL | DSWD SLP Fund |
| fund_channel | VARCHAR(30) | Custody channel receiving the proceeds | fcct, cash, collectibles, or NULL | cash |
| notes | TEXT | Buyer details or discount remarks | Any string or NULL | Sold discounted cracked tray to local bakery |
| is_archived | BOOLEAN | Soft-archive flag excluding retired IGP sales from active project totals (closed-year rows remain archive-only protected) | TRUE, FALSE (default: FALSE) | FALSE |
| archived_date | VARCHAR(50) | Date the IGP sale was archived | ISO date (YYYY-MM-DD) or NULL | 2026-12-06 |
| archived_by | TEXT | Display name and role of the officer who archived the sale | Any string or NULL | Treasurer (Ana Lim) |
| archive_reason | TEXT | Recorded justification for archiving the sale | Any string or NULL | Voided duplicate sale entry |

Table 33 presents the data dictionary for the IGP Sales (afa_igp_sales) entity. It logs all livelihood revenues—including grade-specific regular and discounted cracked egg sales—and deducts sold stock from available inventories.

---

**Table 34**  
*Data Dictionary for IGP Mortalities (afa_igp_mortalities)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying a livestock or poultry mortality record | Non-empty unique string | mort-2026-004 |
| project_id | VARCHAR(100) | Foreign key referencing igp_projects(id) (ON DELETE SET NULL) | Existing igp_projects.id value or NULL | igp-poultry-raising-rtl |
| produce | TEXT | Name of the livestock or poultry project experiencing the loss | Any non-empty string | Poultry Raising (RTL) |
| stage | TEXT | Livestock stage affected by the mortality | RTL, Fattening, Breeding, Dispersal, General, or NULL | RTL |
| date | VARCHAR(50) | Date the death or loss was observed and logged | ISO date (YYYY-MM-DD) or NULL | 2026-04-11 |
| quantity | INTEGER | Number of birds or animals lost (immediately deducted from live headcounts) | Positive integer (default: 0) | 2 |
| cause | TEXT | Observed or suspected cause of mortality | Heat stress, Illness, Predator, Injury, Unknown, or NULL | Heat stress |
| notes | TEXT | Additional clinical, quarantine, or disposal remarks | Any string or NULL | Properly buried; remaining flock given electrolytes. |
| recorded_by | TEXT | Display name of the Caretaker or officer who reported the mortality | Any string or NULL | Pedro Bautista |

Table 34 presents the data dictionary for the IGP Mortalities (afa_igp_mortalities) entity. It provides transparent livestock loss tracking exclusively for animal IGPs and automatically deducts recorded deaths from active flock and herd counts.

---

**Table 35**  
*Data Dictionary for IGP Egg Harvests (afa_igp_harvests)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying a daily egg harvest batch | Non-empty unique string | harv-2026-0412-am |
| project_id | VARCHAR(100) | Foreign key referencing igp_projects(id) (ON DELETE SET NULL) | Existing igp_projects.id value or NULL | igp-poultry-raising-rtl |
| produce | TEXT | Name of the poultry project producing the harvest | Any string or NULL | Poultry Raising (RTL) |
| date | VARCHAR(50) | Date the eggs were collected | ISO date (YYYY-MM-DD) or NULL | 2026-04-12 |
| time | VARCHAR(50) | Time of collection | Time string (HH:MM) or NULL | 07:30 |
| collected_by | TEXT | Display name of the poultry caretaker who gathered the batch | Any non-empty string | Pedro Bautista |
| egg_count | INTEGER | Total number of eggs collected across all grades in the batch | Non-negative integer (default: 0) | 180 |
| small_count | INTEGER | Mirrored count of Small eggs (normalized in afa_igp_harvest_grades) | Non-negative integer (default: 0) | 20 |
| medium_count | INTEGER | Mirrored count of Medium eggs | Non-negative integer (default: 0) | 75 |
| large_count | INTEGER | Mirrored count of Large eggs | Non-negative integer (default: 0) | 55 |
| xl_count | INTEGER | Mirrored count of Extra Large (XL) eggs | Non-negative integer (default: 0) | 18 |
| jumbo_count | INTEGER | Mirrored count of Jumbo eggs | Non-negative integer (default: 0) | 6 |
| cracked_count | INTEGER | Mirrored count of Cracked / Slightly Broken eggs sold at discounted price | Non-negative integer (default: 0) | 6 |
| notes | TEXT | Caretaker observations regarding shell quality or flock health | Any string or NULL | Morning collection; shells mostly clean and firm. |
| status | VARCHAR(50) | Verification state (Auditor verification immediately releases eggs into sellable stock) | Pending Audit, Audited, Returned, Signed (legacy) (default: Pending Audit) | Audited |
| audited_by | TEXT | Display name of the Auditor who physically verified the egg batch | Any string or NULL | Carlos Mendoza |
| audited_date | VARCHAR(50) | Date the Auditor verified the harvest | ISO date (YYYY-MM-DD) or NULL | 2026-04-12 |
| audit_remarks | TEXT | Auditor verification notes or reasons for returning the batch | Any string or NULL | Tray counts physically verified in storage room. |
| signed_by | TEXT | Legacy executive signatory field preserved for historical records prior to workflow streamlining | Any string or NULL | NULL |
| signed_date | VARCHAR(50) | Legacy executive sign-off date preserved for historical records | ISO date (YYYY-MM-DD) or NULL | NULL |
| signature_remarks | TEXT | Legacy executive sign-off remarks preserved for historical records | Any string or NULL | NULL |

Table 35 presents the data dictionary for the IGP Egg Harvests (afa_igp_harvests) entity. It manages daily poultry egg collection batches from caretaker submission through final Auditor verification, upon which verified eggs become immediately available for sale.

---

**Table 36**  
*Data Dictionary for Egg Grades (egg_grades)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| code | VARCHAR(30) | Primary key uniquely identifying an official sellable egg grade | small, medium, large, xl, jumbo, cracked | cracked |
| label | VARCHAR(60) | Unique full display name shown across dashboards and the public market | Small, Medium, Large, Extra Large (XL), Jumbo, Cracked / Slightly Broken | Cracked / Slightly Broken |
| short_label | VARCHAR(20) | Abbreviated badge label rendered in compact inventory tables | S, M, L, XL, Jumbo, Cracked | Cracked |
| is_discounted | BOOLEAN | Flags grades sold at a reduced price to minimize poultry waste | TRUE, FALSE (default: FALSE) | TRUE |
| sort_order | INTEGER | Numeric display sequence ordering grades from smallest to cracked | Integer 1–6 (default: 0) | 6 |

Table 36 presents the data dictionary for the Egg Grades (egg_grades) entity. It standardizes the six sellable egg classifications—including discounted Cracked / Slightly Broken eggs—across harvest records, sales, and market pricing.

---

**Table 37**  
*Data Dictionary for IGP Harvest Grades (afa_igp_harvest_grades)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| harvest_id | VARCHAR(100) | Composite primary key and foreign key referencing afa_igp_harvests(id) with cascading delete | Existing afa_igp_harvests.id value | harv-2026-0412-am |
| grade_code | VARCHAR(30) | Composite primary key and foreign key referencing egg_grades(code) | small, medium, large, xl, jumbo, cracked | medium |
| quantity | INTEGER | Number of eggs of the specified grade collected in the batch | Non-negative integer (default: 0) | 75 |

Table 37 presents the data dictionary for the IGP Harvest Grades (afa_igp_harvest_grades) entity. It decomposes each poultry egg harvest into normalized grade-level rows for accurate inventory reconciliation and sales deduction.

---

**Table 38**  
*Data Dictionary for Farmers' Market Products (products)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying a Farmers' Market catalog listing | Non-empty unique string | prod-afa-eggs-01 |
| name | TEXT | English display name of the listed product or rental service | Any non-empty string | Fresh Farm Chicken Eggs |
| ceb_name | TEXT | Optional Cebuano-localized product name | Any string or NULL | Lab-as nga Itlog sa Manok |
| category | VARCHAR(100) | Catalog category grouping products for buyer filtering | Produce, Poultry, Livestock, Rentals, Processed Goods, or NULL | Poultry |
| description | TEXT | Consumer-facing description of the product quality or terms | Any string or NULL | Daily harvested RTL farm eggs sorted by size. |
| unit | VARCHAR(50) | Pricing measurement unit | per egg, per tray, per kilo, per sack, per day, or NULL | per egg |
| price | NUMERIC | Base retail unit price in PHP | Numeric >= 0 or NULL | 8.00 |
| small_price | NUMERIC | Mirrored unit price for Small eggs (normalized in product_grade_prices) | Numeric >= 0 or NULL | 6.50 |
| medium_price | NUMERIC | Mirrored unit price for Medium eggs | Numeric >= 0 or NULL | 7.50 |
| large_price | NUMERIC | Mirrored unit price for Large eggs | Numeric >= 0 or NULL | 8.50 |
| xl_price | NUMERIC | Mirrored unit price for Extra Large (XL) eggs | Numeric >= 0 or NULL | 9.50 |
| jumbo_price | NUMERIC | Mirrored unit price for Jumbo eggs | Numeric >= 0 or NULL | 10.50 |
| cracked_price | NUMERIC | Mirrored discounted unit price for Cracked / Slightly Broken eggs | Numeric >= 0 or NULL | 5.00 |
| quantity_available | VARCHAR(100) | Human-readable stock indicator shown to buyers | Any string or NULL | 340 eggs available |
| stock_status | VARCHAR(50) | Current market availability badge | In Stock, Low Stock, Pre-Order, Out of Stock, or NULL | In Stock |
| seller_member_id | VARCHAR(100) | Foreign key referencing members(id) identifying the selling farmer (ON DELETE SET NULL) | Existing members.id value or NULL | member-2026-001 |
| farmer_name | TEXT | Display name of the selling farmer or association project | Any string or NULL | Alegria Farmers Association IGP |
| farmer_sitio | TEXT | Sitio location for buyer pickup coordination | Any string or NULL | Sitio Tapon |
| farmer_phone | VARCHAR(50) | Contact phone number for inquiries and orders | Phone string or NULL | 09171234567 |
| contact_person | TEXT | Alternate contact officer or caretaker name | Any string or NULL | Ana Lim (Treasurer) |
| image_url | TEXT | Product showcase photo URL or data URI | Valid URL, data URI, or NULL | https://cdn.afa.org/market/eggs.jpg |
| is_published | BOOLEAN | Controls whether the product is publicly visible on the Guest Portal | TRUE, FALSE, or NULL (default: TRUE) | TRUE |
| updated_by | TEXT | Display name of the officer who last updated the listing | Any string or NULL | Elena Cruz |
| managed_by | TEXT | Responsible officer or role maintaining the listing | Any string or NULL | PIO |
| date_updated | VARCHAR(50) | Date the product listing was last modified | ISO date (YYYY-MM-DD) or NULL | 2026-04-12 |
| is_archived | BOOLEAN | Soft-archive flag removing retired listings from the public Guest Portal and Member Market | TRUE, FALSE (default: FALSE) | FALSE |
| archived_date | VARCHAR(50) | Date the product listing was archived | ISO date (YYYY-MM-DD) or NULL | 2026-12-06 |
| archived_by | TEXT | Display name and role of the officer who archived the product | Any string or NULL | PIO (Elena Cruz) |
| archive_reason | TEXT | Recorded justification for archiving the product | Any string or NULL | Seasonal crop harvest ended |

Table 38 presents the data dictionary for the Farmers' Market Products (products) entity. It publishes association IGP goods, member harvests, and rentable equipment to both the public Guest Portal and internal Member Market.

---

**Table 39**  
*Data Dictionary for Product Grade Prices (product_grade_prices)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| product_id | VARCHAR(100) | Composite primary key and foreign key referencing products(id) with cascading delete | Existing products.id value | prod-afa-eggs-01 |
| grade_code | VARCHAR(30) | Composite primary key and foreign key referencing egg_grades(code) | small, medium, large, xl, jumbo, cracked | cracked |
| price | NUMERIC | Retail unit price in PHP assigned to the specific egg grade | Numeric >= 0 | 5.00 |

Table 39 presents the data dictionary for the Product Grade Prices (product_grade_prices) entity. It stores per-grade egg pricing in First Normal Form (1NF), supporting separate standard rates and discounted pricing for cracked eggs.

---

**Table 40**  
*Data Dictionary for Association Inventory (inventory)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying a custodial asset or equipment item | Non-empty unique string | inv-2026-005 |
| name | TEXT | Descriptive name of the tool, facility, or rental asset | Any non-empty string | Knapsack Power Sprayer |
| category | VARCHAR(100) | Asset grouping for custodial reporting | Tools, Rental Assets, Office Equipment, Farm Machinery, Other, or NULL | Rental Assets |
| asset_type | VARCHAR(50) | Distinguishes internal usable equipment from revenue-generating rental assets | usable, rental (default: usable) | rental |
| quantity | INTEGER | Total number of units acquired by the association | Non-negative integer or NULL (default: 0) | 4 |
| damaged_quantity | INTEGER | Number of units reported damaged during Auditor inspection | Non-negative integer or NULL (default: 0) | 1 |
| lost_quantity | INTEGER | Number of units reported missing or lost | Non-negative integer or NULL (default: 0) | 0 |
| used_quantity | INTEGER | Number of consumable units expended or issued | Non-negative integer or NULL (default: 0) | 0 |
| unit | VARCHAR(50) | Counting unit for the asset | pcs, units, sets, rolls, sacks, or NULL | units |
| item_condition | VARCHAR(50) | Physical usability state assessed during inspection | Good, Needs Repair, Damaged, or NULL | Good |
| location | TEXT | Physical storage room or custodian location | Any string or NULL | AFA Storage Bodega, Sitio Centro |
| notes | TEXT | Maintenance schedule or Auditor inspection remarks | Any string or NULL | Unit #4 nozzle replaced on April 2026. |
| catalog_product_id | VARCHAR(100) | Optional foreign key referencing products(id) linking a rental asset to its public listing (ON DELETE SET NULL) | Existing products.id value or NULL | prod-rental-sprayer |
| purchase_transaction_id | VARCHAR(100) | Optional foreign key referencing financial_transactions(id) tracing the acquisition expense (ON DELETE SET NULL) | Existing financial_transactions.id value or NULL | tx-2026-0019 |
| activity_id | VARCHAR(100) | Optional foreign key referencing activities(id) if procured for a specific program (ON DELETE SET NULL) | Existing activities.id value or NULL | act-2026-01 |
| meeting_id | VARCHAR(100) | Optional foreign key referencing meetings(id) documenting acquisition approval (ON DELETE SET NULL) | Existing meetings.id value or NULL | mtg-2026-01 |
| recorded_by | TEXT | Display name of the officer who registered the asset | Any string or NULL | Ana Lim |
| date_recorded | VARCHAR(50) | Date the asset was logged into association custody | ISO date (YYYY-MM-DD) or NULL | 2026-02-20 |
| last_updated | VARCHAR(50) | Date of the most recent physical audit or condition update | ISO date (YYYY-MM-DD) or NULL | 2026-04-08 |
| is_archived | BOOLEAN | Soft-archive flag retiring decommissioned or disposed assets from active custody lists | TRUE, FALSE (default: FALSE) | FALSE |
| archived_date | VARCHAR(50) | Date the inventory item was archived | ISO date (YYYY-MM-DD) or NULL | 2026-12-06 |
| archived_by | TEXT | Display name and role of the officer who archived the item | Any string or NULL | Auditor (Carlos Mendoza) |
| archive_reason | TEXT | Recorded justification for archiving the inventory item | Any string or NULL | Equipment condemned beyond repair |

Table 40 presents the data dictionary for the Association Inventory (inventory) entity. It tracks custodial farm machinery, tools, and rentable equipment from purchase verification through ongoing Auditor condition inspections.

---

**Table 41**  
*Data Dictionary for IGP Livestock Headcounts View (v_igp_livestock_headcounts)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| project_id | VARCHAR(100) | Derived foreign key identifier referencing igp_projects(id) | Existing igp_projects.id value or NULL | igp-poultry-raising-rtl |
| produce | TEXT | Name of the livestock or poultry project | Any non-empty string | Poultry Raising (RTL) |
| stage | TEXT | Livestock production stage being aggregated | RTL, Fattening, Breeding, Dispersal, General | RTL |
| purchased | INTEGER | Cumulative heads or birds acquired via stock-purchase rows in afa_igp_expenses | Non-negative integer | 200 |
| sold | INTEGER | Cumulative live heads or birds sold in afa_igp_sales (excluding egg sales) | Non-negative integer | 4 |
| died | INTEGER | Cumulative losses recorded in afa_igp_mortalities | Non-negative integer | 2 |
| head_count | INTEGER | Live active headcount computed as GREATEST(0, purchased - sold - died) | Non-negative integer | 194 |

Table 41 presents the data dictionary for the IGP Livestock Headcounts (v_igp_livestock_headcounts) derived SQL view. Executed with `security_invoker = true`, it dynamically derives live animal and poultry inventories by subtracting sales and recorded mortalities from purchased stock.

---

## 5. System Metadata and Audit Trail

**Table 42**  
*Data Dictionary for Schema Metadata (schema_meta)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| key | VARCHAR(100) | Primary key identifying a system schema metadata parameter | schema_version | schema_version |
| value | TEXT | Current applied database migration version identifier | Non-empty version string | 2026-12-06-archive-columns-v9 |
| updated_at | TIMESTAMPTZ | Timestamp when the latest schema migration successfully committed | ISO-8601 timestamp (default: NOW()) | 2026-12-06T17:10:00Z |

Table 42 presents the data dictionary for the Schema Metadata (schema_meta) entity. It stores the active schema version marker so serverless API instances can bypass redundant DDL migrations on cold start without acquiring table locks.

---

**Table 43**  
*Data Dictionary for System Audit Logs (system_logs)*

| Field Name | Data Type | Description | Allowed Values | Example Values |
| :--- | :--- | :--- | :--- | :--- |
| id | VARCHAR(100) | Primary key uniquely identifying an immutable audit log entry | Non-empty unique string | log-20260412-0091 |
| timestamp | VARCHAR(100) | Exact date and time the audited action occurred | ISO-8601 timestamp string or NULL | 2026-04-12T08:15:32.410Z |
| user_name | TEXT | Immutable snapshot of the acting user's display name at the time of the event | Any string or NULL | Carlos Mendoza |
| role | VARCHAR(50) | Immutable snapshot of the acting user's RBAC role at the time of the event | President, Vice_President, Secretary, Treasurer, Auditor, PIO, Member, System, or NULL | Auditor |
| action | TEXT | Concise label classifying the logged operation | Any string or NULL | Verified Egg Harvest |
| details | TEXT | Detailed description of the state change or business event recorded | Any string or NULL | Audited batch harv-2026-0412-am (180 eggs released to stock). |
| sync_status | VARCHAR(50) | Synchronization status between offline client storage and cloud PostgreSQL | synced, pending, or NULL | synced |
| hash | TEXT | Cryptographic SHA-256 digest sealing this entry's content and previous_hash | 64-character hexadecimal string or NULL | 4f2a9c8e1d7b3a0e5c6f1b8d2a4e9f0c... |
| previous_hash | TEXT | SHA-256 hash pointer linking to the immediately preceding log record in the chain | 64-character hexadecimal string or GENESIS | 8b1e4d9a2c7f0e3a5d6b8c1f4e2a9d7c... |

Table 43 presents the data dictionary for the System Audit Logs (system_logs) entity. It provides a strictly append-only (`ON CONFLICT (id) DO NOTHING`), tamper-evident, hash-chained accountability trail that cannot be modified or deleted by any role—preserving historical actor snapshots even if user profiles or officer roles later change.
