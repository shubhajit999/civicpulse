# CivicPulse

**CivicPulse** is a local-first, privacy-preserving civic and campus issue reporting, triage, and resolution tracking platform supporting multi-tenant organizations (colleges, universities, municipalities, and other local institutions).

It combines three role-tailored interfaces inside a single React application backed by a FastAPI + PostgreSQL API:

- **Public Transparency Portal**: Exposes anonymized issue feeds, approximate grid markers on an interactive Leaflet/OpenStreetMap map, and aggregated statistics with small-group privacy suppression—never exposing personal details or private media.
- **Citizen Portal**: Enables citizens to register, submit issue reports to any active organization with exact map coordinates and optional evidence photos, privately track status milestones and anonymized duplicate progress, view private media, submit resolution feedback, and request reopens.
- **Scoped Staff & Platform Administration Portals**: Invite-only role workspaces for `Platform Super Admin`, `Organization Admin`, `Moderator`, and `Department Admin` enforced by server-side RBAC permissions and strict organization/department isolation.

> **Local Prototype Notice:** CivicPulse is built for local development, academic demonstration, and testing on Windows. It is not configured for production cloud deployment and does not integrate any paid third-party services.

---

## 1. Real-World Problem Statement

Campuses, colleges, and local municipalities frequently rely on fragmented communication channels (emails, spreadsheets, chat groups, or paper forms) to handle infrastructure and maintenance complaints. This causes several recurring problems:

- **No unified tracking:** Reporters rarely know whether an issue is under review, assigned to a department, in progress, or resolved.
- **Privacy vs. transparency conflict:** Publishing raw issue reports publicly can leak reporter identities, contact numbers, exact home/room coordinates, or sensitive photos, whereas hiding everything prevents community visibility.
- **Cross-team confusion and duplicate overload:** Multiple citizens report the same broken asset, departments lack scoped queues, and resolved issues lack verifiable completion proof or structured reopen reviews.
- **Weak access boundaries:** Simple role flags often blur responsibilities across organizations, departments, and moderation teams.

---

## 2. Proposed Solution

CivicPulse separates **public transparency**, **private citizen tracking**, **scoped departmental execution**, and **platform-level governance** inside a single multi-tenant architecture:

- **Strict PII & media isolation:** Reporter details, exact GPS coordinates, tracking codes, and uploaded images stay confined to authenticated owners and authorized organization/department staff. Public endpoints serve only anonymized summaries, rounded coordinates (`~110m` grid cells), and privacy-suppressed aggregate counts.
- **Database-backed RBAC & tenant scoping:** User identities (`users`) are separated from scoped assignments (`user_memberships`), mapping each user to roles and granular permissions at the `platform`, `organization`, or `department` level.
- **Audited issue lifecycle:** Every status transition, department assignment, duplicate link, resolution proof upload, feedback entry, and reopen moderation decision is validated against an explicit transition graph and logged in audit tables.
- **Invite-only staff onboarding:** Staff accounts (`organization_admin`, `department_admin`, `moderator`) are provisioned exclusively via single-use, time-limited, SHA-256-hashed invitations.

---

## 3. Main Features

### Citizens
- Public self-registration (`/register`) and JWT sign-in (`/login`).
- Multi-membership workspace selector (`/select-workspace`) and live workspace switcher when an account holds multiple roles.
- Browse active organizations and their available categories (global + organization custom categories).
- Submit issues (`/citizen/issues/new`) with title, description, location label, interactive Leaflet location picker (`Latitude`/`Longitude` or optional browser geolocation), custom label when selecting reserved `Other`, and optional image upload (`.jpg`, `.jpeg`, `.png`, `.webp`, max 5 MB).
- View personal issue dashboard (`/citizen`) with organization, status, and pagination filters.
- Inspect private issue detail (`/citizen/issues/:issueId`) including chronological status milestones, authenticated private photo & resolution-proof viewer, and anonymized progress of linked canonical issues for duplicates.
- Submit or update 1–5 star resolution feedback (`PUT /api/v1/citizen/issues/{issue_id}/feedback`) and request issue reopening (`POST /api/v1/citizen/issues/{issue_id}/reopen`) on resolved issues.

### Organization Staff (`Organization Admin`, `Moderator`, `Department Admin`)
- **Organization Admin (`/admin/org`):**
  - Full organization-wide issue queue, detail inspection, triage (`under_review` / `rejected`), department assignment, status transitions, resolution with proof upload, duplicate linking/relinking, and reopen moderation (`/admin/reopen-requests`).
  - Department management (`/admin/org/departments`): list and create organization departments.
  - Organization custom category management (`/admin/org/categories`): list, create, update, activate/deactivate, and delete unused custom categories (while keeping global categories and `Other` read-only).
  - Staff invitation management (`/admin/org/invites`): invite `Moderator` (org-wide, no department) and `Department Admin` (active department required) with 1–168 hour expiry, one-time token display, and pending invitation revocation.
- **Moderator (`/admin/moderator`):**
  - Organization-scoped issue queue, triage, department assignment, duplicate linking/relinking, and reopen request moderation (`/admin/reopen-requests`).
  - Restricted from department creation, category management, staff invitations, and resolution uploads.
- **Department Admin (`/admin/department`):**
  - Strictly scoped queue showing only issues assigned to their own `(organization_id, department_id)`.
  - Update permitted processing statuses (`assigned` ↔ `in_progress`) and upload resolution proof + note to resolve issues.
  - Restricted from triage, rejection, reassignment, duplicate marking, reopen moderation, and org admin settings.

### Platform Administrators (`Platform Super Admin`)
- Dedicated `/platform` control plane isolated from organization staff queues and citizen screens:
  - **Organizations (`/platform/organizations`):** List onboarded organizations and register new multi-tenant organizations (`name`, `slug`, `type`, `center_lat`, `center_lng`).
  - **Global Categories (`/platform/categories`):** Create, update, activate/deactivate, and delete unused global categories while protecting the reserved `Other` system category from rename, deactivation, and deletion.
  - **Organization Admin Invitations (`/platform/invites`):** Create single-use `organization_admin` invitations (1–168 hour expiry, `department_id: null`) for active organizations, view invitation history without token exposure, and revoke pending invitations.

---

## 4. Technology Stack

Verified directly from `backend/requirements.txt` and `frontend/package.json`:

### Backend
- **Framework:** FastAPI (`0.165.0`) + Uvicorn (`0.55.0`)
- **ORM & Migrations:** SQLAlchemy (`2.1.9`), Alembic (`1.20.1`), `psycopg2-binary` (`2.9.13`)
- **Database:** PostgreSQL (separate local `civicpulse_db` and isolated `civicpulse_test_db`)
- **Settings & Validation:** Pydantic v2 + `pydantic-settings` (`2.16.3`), `email-validator` (`2.4.0`), `python-multipart` (`0.0.34`)
- **Authentication & Security:** `python-jose[cryptography]` (`3.5.0`) for JWTs, `pwdlib[argon2]` (`0.4.2`) for Argon2id password hashing
- **Testing:** `pytest` (`9.2.0`), `httpx` (`0.29.0`)

### Frontend
- **UI & Routing:** React (`19.3.1`), React DOM (`19.3.1`), React Router DOM (`7.18.7`)
- **Build & Styling:** Vite (`8.4.0`), `@vitejs/plugin-react` (`6.3.0`), Tailwind CSS (`4.3.5`), `@tailwindcss/vite` (`4.3.5`)
- **HTTP & Maps:** Axios (`1.21.1`), Leaflet (`1.9.4`) with OpenStreetMap tile layer
- **Testing:** Vitest (`5.1.2`), `@testing-library/react` (`16.3.3`), `@testing-library/jest-dom` (`8.0.0`), `jsdom` (`31.0.1`)

---

## 5. System Architecture

```text
+-------------------------------------------------------------------+
|                   React + Vite SPA (localhost:5173)               |
|  Public Portal (/, /map) | Citizen (/citizen) | Staff & Platform  |
|  AuthContext (sessionStorage JWT + activeMembership) + apiClient  |
+---------------------------------+---------------------------------+
                                  | HTTP/JSON + Multipart + Blob (CORS)
                                  v
+-------------------------------------------------------------------+
|                  FastAPI Application (localhost:8000)             |
|  /health  |  /api/v1/public  |  /api/v1/auth  |  /api/v1/citizen  |
|  /api/v1/admin/* (issues, reopen, org/depts, categories, invites) |
|  /api/v1/platform/* (organizations, global categories)            |
+---------------------------------+---------------------------------+
                |                                   |
                v                                   v
+-------------------------------+   +-------------------------------+
| PostgreSQL (SQLAlchemy +      |   | Local Disk Upload Storage     |
| Alembic)                      |   | (backend/uploads/, UUID keys) |
| Users, RBAC, Orgs, Depts,     |   | Streamed only via authorized  |
| Categories, Issues, Audits,   |   | FileResponse endpoints        |
| Feedback, Reopens, Invites    |   |                               |
+-------------------------------+   +-------------------------------+
```

- **Backend layered structure:** `api/v1/` routers validate HTTP parameters and dependencies, `schemas/` enforce strict Pydantic v2 input/output contracts (`extra="forbid"` on request payloads), `services/` enforce business rules, row locks (`with_for_update`), and RBAC/tenant isolation, and `models/` define PostgreSQL constraints and relationships.
- **Frontend architecture:** `AuthContext` hydrates the user profile and permissions from `GET /api/v1/auth/me`, `ProtectedRoute` guards routes by role and permission codes (`hasPermission`), `DashboardLayout` renders role-scoped navigation, and `apiClient` attaches Bearer tokens and normalizes FastAPI string/`422` errors.

---

## 6. Actual Project Folder Structure

```text
civic platfrom/
├── README.md
├── .gitignore
├── backend/
│   ├── .env.example
│   ├── alembic.ini
│   ├── pytest.ini
│   ├── requirements.txt
│   ├── alembic/
│   │   ├── env.py
│   │   ├── script.py.mako
│   │   └── versions/
│   │       └── 3f385bcc1a96_initial_civicpulse_schema.py
│   ├── app/
│   │   ├── main.py
│   │   ├── api/v1/
│   │   │   ├── router.py
│   │   │   ├── public.py
│   │   │   ├── auth.py
│   │   │   ├── citizen_issues.py
│   │   │   ├── admin_issues.py
│   │   │   ├── admin_org.py
│   │   │   ├── admin_categories.py
│   │   │   ├── admin_invites.py
│   │   │   └── platform_admin.py
│   │   ├── core/
│   │   │   ├── config.py
│   │   │   ├── dependencies.py
│   │   │   └── security.py
│   │   ├── database/
│   │   │   ├── base.py
│   │   │   └── session.py
│   │   ├── models/
│   │   │   ├── enums.py
│   │   │   ├── user.py
│   │   │   ├── rbac.py
│   │   │   ├── organization.py
│   │   │   ├── issue.py
│   │   │   └── invitation.py
│   │   ├── schemas/
│   │   │   ├── auth.py
│   │   │   ├── public.py
│   │   │   ├── citizen.py
│   │   │   ├── admin_issue.py
│   │   │   ├── organization.py
│   │   │   └── category.py
│   │   ├── services/
│   │   │   ├── auth_service.py
│   │   │   ├── rbac_service.py
│   │   │   ├── public_service.py
│   │   │   ├── anonymizer.py
│   │   │   ├── issue_service.py
│   │   │   ├── admin_issue_service.py
│   │   │   ├── organization_service.py
│   │   │   ├── category_service.py
│   │   │   ├── invite_service.py
│   │   │   └── storage_service.py
│   │   └── scripts/
│   │       ├── seed_rbac.py
│   │       └── create_super_admin.py
│   └── tests/
│       ├── conftest.py
│       └── test_*.py (unit, RBAC, schema, security, and *_integration.py suites)
└── frontend/
    ├── .env.example
    ├── index.html
    ├── package.json
    ├── vite.config.js
    └── src/
        ├── App.jsx
        ├── main.jsx
        ├── index.css
        ├── context/AuthContext.jsx
        ├── hooks/
        │   ├── useAuth.js
        │   └── useBlobImage.js
        ├── layouts/
        │   ├── PublicLayout.jsx
        │   └── DashboardLayout.jsx
        ├── components/
        │   ├── admin/
        │   │   ├── StaffIssueQueue.jsx
        │   │   └── ReopenDecisionControls.jsx
        │   ├── auth/ProtectedRoute.jsx
        │   ├── common/
        │   │   ├── Pagination.jsx
        │   │   └── StatusBadge.jsx
        │   ├── issues/StatusTimeline.jsx
        │   ├── map/
        │   │   ├── LocationPickerMap.jsx
        │   │   └── PublicIssueMap.jsx
        │   ├── media/SecureImage.jsx
        │   └── public/
        │       ├── PublicIssueList.jsx
        │       └── PublicStatsSection.jsx
        ├── pages/
        │   ├── UnauthorizedPage.jsx
        │   ├── auth/ (LoginPage, RegisterPage, AcceptInvitePage, SelectWorkspacePage)
        │   ├── public/ (LandingPage, PublicMapPage)
        │   ├── citizen/ (CitizenDashboardPage, ReportIssuePage, CitizenIssueDetailPage)
        │   ├── admin/ (StaffIssueDetailPage, ReopenRequestsPage, OrgDepartmentsPage, OrgCategoriesPage, OrgInvitesPage)
        │   ├── platform/ (PlatformOverviewPage, PlatformOrganizationsPage, PlatformCategoriesPage, PlatformInvitesPage)
        │   └── workspaces/RoleWorkspacePlaceholder.jsx
        ├── services/
        │   ├── apiClient.js
        │   ├── authService.js
        │   ├── publicService.js
        │   ├── citizenService.js
        │   ├── adminIssueService.js
        │   ├── reopenModerationService.js
        │   ├── orgManagementService.js
        │   └── platformService.js
        ├── utils/
        │   ├── imageValidation.js
        │   └── rbac.js
        └── test/
            ├── setup.js
            ├── apiClient.test.js
            ├── authAndRouting.test.jsx
            ├── publicStep2.test.jsx
            ├── citizenStep3.test.jsx
            ├── staffIssueStep4A.test.jsx
            ├── reopenStep4B.test.jsx
            ├── orgManagementStep4C.test.jsx
            └── platformStep4D.test.jsx
```

---

## 7. Local Installation & Setup (Windows)

### Prerequisites
- Python 3.12+ (with `venv`)
- Node.js 20+ and `npm`
- Local PostgreSQL 15+ server running on `localhost:5432`

### 1. Configure Environment Files
Copy the example environment templates (never commit `.env` files):

```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

Update `backend\.env` with your local PostgreSQL credentials (`DATABASE_URL`, `TEST_DATABASE_URL`) and a strong random `JWT_SECRET_KEY` (minimum 16 characters; placeholder `CHANGE_ME` strings are rejected by the backend).

### 2. Backend Setup
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

### 3. Frontend Setup
```powershell
cd frontend
npm install
```

---

## 8. Environment Variables (Names Only)

### Backend (`backend/.env`, loaded via `backend/app/core/config.py`)
| Variable | Purpose | Default / Notes |
|---|---|---|
| `APP_NAME` | FastAPI application title | `CivicPulse API` |
| `APP_ENV` | Runtime environment (`local`/`dev`/`development`) | `local` |
| `DEBUG` | FastAPI debug flag (forbidden outside local/dev) | Defaults to `true` in local/dev |
| `DATABASE_URL` | Primary local PostgreSQL URL (`civicpulse_db`) | Required for running app |
| `TEST_DATABASE_URL` | Isolated test PostgreSQL URL (`civicpulse_test_db`) | Required for PostgreSQL integration tests |
| `DB_ECHO` | SQLAlchemy query logging toggle | `false` |
| `DB_POOL_SIZE` | SQLAlchemy connection pool size | `5` |
| `DB_MAX_OVERFLOW` | SQLAlchemy max overflow connections | `10` |
| `DB_CONNECT_TIMEOUT_SECONDS` | PostgreSQL connection timeout | `5` |
| `JWT_SECRET_KEY` | Secret key used to sign HS256/384/512 JWTs | Required (min 16 chars, no `CHANGE_ME`) |
| `JWT_ALGORITHM` | Allowed JWT signing algorithm (`HS256`/`HS384`/`HS512`) | `HS256` |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | JWT access token lifetime in minutes | `60` |
| `CORS_ORIGINS` | Comma-separated allowed browser origins | `http://localhost:5173` |
| `UPLOAD_DIR` | Local disk directory for uploaded images | `uploads` (resolved under `backend/`) |
| `MAX_UPLOAD_SIZE_MB` | Maximum allowed upload size in MB | `5` |
| `PUBLIC_COORD_PRECISION` | Decimal rounding precision for public map coords | `3` |

### Frontend (`frontend/.env`)
| Variable | Purpose | Default |
|---|---|---|
| `VITE_APP_NAME` | Display name in headers and navigation | `CivicPulse` |
| `VITE_API_BASE_URL` | Base URL for backend API requests | `http://localhost:8000/api/v1` |

---

## 9. Database Setup & Migrations

Ensure two separate local PostgreSQL databases exist before running migrations or tests:
- `civicpulse_db` (for local application development)
- `civicpulse_test_db` (strictly isolated database for automated PostgreSQL integration tests)

From `backend/` (with `.venv` activated):

```powershell
# 1. Apply Alembic schema migrations to DATABASE_URL (civicpulse_db)
alembic upgrade head

# 2. Seed RBAC roles, permissions, role-permission mappings, and 7 global categories
python -m app.scripts.seed_rbac

# 3. Bootstrap the initial Platform Super Admin (interactive password prompt)
python -m app.scripts.create_super_admin
```

To prepare `civicpulse_test_db` for integration tests, apply the same Alembic migration against your test database URL before running `pytest -m integration` (the test suite verifies `current_database() == 'civicpulse_test_db'` and the expected Alembic revision, and rolls back every test transaction automatically).

---

## 10. Running the Application Locally

Start the backend and frontend in separate PowerShell terminals:

```powershell
# Terminal 1 — Backend API (http://localhost:8000)
cd backend
.\.venv\Scripts\Activate.ps1
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

```powershell
# Terminal 2 — Frontend SPA (http://localhost:5173)
cd frontend
npm run dev
```

Health check endpoint: `GET http://localhost:8000/health` returns `{"status":"ok","database":"connected"}` when PostgreSQL is reachable.

---

## 11. Testing Commands

### Backend Tests (`backend/`)
```powershell
cd backend
.\.venv\Scripts\Activate.ps1

# Run unit, schema, security, and RBAC tests (no PostgreSQL required)
pytest -m "not integration"

# Run PostgreSQL & FastAPI HTTP integration tests (strictly uses civicpulse_test_db)
pytest -m integration

# Run full backend suite
pytest
```

### Frontend Tests & Build (`frontend/`)
```powershell
cd frontend

# Run Vitest + React Testing Library suite
npm test

# Build production static bundle into frontend/dist/
npm run build
```

---

## 12. API Overview

All application routes are mounted under `/api/v1` (plus `/health` at the root):

### Health & Public (`/api/v1/public`)
| Method & Path | Auth / Permission | Purpose |
|---|---|---|
| `GET /health` | None | API & database connectivity status |
| `GET /api/v1/public/organizations` | None | List active organizations (`org_type`, `page`, `page_size`) |
| `GET /api/v1/public/organizations/{org_id}/categories` | None | List active global + org custom categories |
| `GET /api/v1/public/issues` | None | Paginated anonymized issue summaries & rounded coordinates |
| `GET /api/v1/public/stats` | None | Aggregated counts with small-group privacy suppression |

### Authentication (`/api/v1/auth`)
| Method & Path | Auth / Permission | Purpose |
|---|---|---|
| `POST /api/v1/auth/register` | None | Public citizen signup (`citizen` role only) |
| `POST /api/v1/auth/login` | None | Authenticate user and return Bearer JWT |
| `POST /api/v1/auth/accept-invite` | None | Activate staff account using single-use invite token |
| `GET /api/v1/auth/me` | Authenticated | Return user profile, active memberships, and permission codes |

### Citizen Issues (`/api/v1/citizen/issues`)
| Method & Path | Auth / Permission | Purpose |
|---|---|---|
| `POST /api/v1/citizen/issues` | `issue:create` | Submit issue (`multipart/form-data` with optional photo) |
| `GET /api/v1/citizen/issues` | `issue:view_own` | List own reported issues |
| `GET /api/v1/citizen/issues/{issue_id}` | `issue:view_own` (owner) | View own issue detail, timeline, feedback, duplicate progress |
| `GET /api/v1/citizen/issues/{issue_id}/photo` | `issue:view_own` (owner) | Stream own uploaded issue image |
| `GET /api/v1/citizen/issues/{issue_id}/resolution-proof` | `issue:view_own` (owner) | Stream own issue's resolution proof image |
| `PUT /api/v1/citizen/issues/{issue_id}/feedback` | `issue:feedback` (owner) | Create or update resolution feedback (1–5 rating) |
| `POST /api/v1/citizen/issues/{issue_id}/reopen` | `issue:request_reopen` (owner) | Submit reopen request on own resolved issue |

### Staff Issue Workflows & Reopen Moderation (`/api/v1/admin`)
| Method & Path | Auth / Permission | Purpose |
|---|---|---|
| `GET /api/v1/admin/issues` | `issue:view_org` or `issue:view_dept` | List SQL-scoped organization/department issues |
| `GET /api/v1/admin/issues/{issue_id}` | Scoped `issue:view_org` / `issue:view_dept` | Full staff issue detail & audit trails |
| `GET /api/v1/admin/issues/{issue_id}/photo` | Scoped view permission | Stream citizen photo for authorized staff |
| `GET /api/v1/admin/issues/{issue_id}/resolution-proof` | Scoped view permission | Stream resolution proof for authorized staff |
| `POST /api/v1/admin/issues/{issue_id}/triage` | `issue:triage` (org) | Move `submitted` to `under_review` or reject with note |
| `POST /api/v1/admin/issues/{issue_id}/assign` | `issue:assign_dept` (org) | Assign/reassign to an active department in same org |
| `PATCH /api/v1/admin/issues/{issue_id}/status` | `issue:update_status` or `issue:triage` (reject) | Update allowed lifecycle status transitions |
| `POST /api/v1/admin/issues/{issue_id}/resolve` | `issue:resolve` (scoped) | Upload resolution proof (`multipart/form-data`) & resolve |
| `POST /api/v1/admin/issues/{issue_id}/duplicate` | `issue:mark_duplicate` (org) | Link/relink duplicate to canonical issue in same org |
| `GET /api/v1/admin/reopen-requests` | `issue:review_reopen` (org) | List scoped citizen reopen requests |
| `POST /api/v1/admin/reopen-requests/{reopen_request_id}/review` | `issue:review_reopen` (org) | Approve (`under_review`) or reject pending reopen request |

### Organization & Staff Administration (`/api/v1/admin`)
| Method & Path | Auth / Permission | Purpose |
|---|---|---|
| `GET /api/v1/admin/organizations/{org_id}/departments` | `issue:view_org` | List organization departments |
| `GET /api/v1/admin/organizations/{org_id}/departments/{dept_id}` | `issue:view_org` or scoped `issue:view_dept` | View specific department details |
| `POST /api/v1/admin/organizations/{org_id}/departments` | `dept:manage` | Create organization department |
| `GET /api/v1/admin/organizations/{org_id}/categories` | `issue:view_org` | List org custom categories (optional global/inactive) |
| `POST /api/v1/admin/organizations/{org_id}/categories` | `category:manage_org` | Create org-specific custom category |
| `PATCH /api/v1/admin/organizations/{org_id}/categories/{category_id}` | `category:manage_org` | Update org-owned category metadata/active flag |
| `DELETE /api/v1/admin/organizations/{org_id}/categories/{category_id}` | `category:manage_org` | Delete unused org-owned category |
| `GET /api/v1/admin/invites` | `invite:create_org_admin` or `invite:create_org_staff` | List scoped invitations (never returns raw tokens) |
| `POST /api/v1/admin/invites` | `invite:create_org_admin` / `invite:create_org_staff` | Create single-use invitation (returns one-time token) |
| `DELETE /api/v1/admin/invites/{invite_id}` | Scoped invite permission | Revoke a pending invitation |

### Platform Super Admin (`/api/v1/platform`)
| Method & Path | Auth / Permission | Purpose |
|---|---|---|
| `GET /api/v1/platform/organizations` | `org:manage` | List all organizations on the platform |
| `POST /api/v1/platform/organizations` | `org:create` | Create a new organization |
| `GET /api/v1/platform/categories` | `category:manage_global` | List global categories |
| `POST /api/v1/platform/categories` | `category:manage_global` | Create global category (`'Other'` reserved) |
| `PATCH /api/v1/platform/categories/{category_id}` | `category:manage_global` | Update global category (`Other` protected) |
| `DELETE /api/v1/platform/categories/{category_id}` | `category:manage_global` | Delete unused global category (`Other` protected) |

---

## 13. Security & Privacy Features

- **Password & Token Security:** Passwords are hashed with **Argon2id** (`pwdlib[argon2]`). Access JWTs enforce explicit algorithm allowlisting (`HS256`/`HS384`/`HS512`), `sub` UUID validation, `type="access"`, and mandatory expiration (`exp`). Frontend tokens are kept in `sessionStorage` and cleared on logout or `401`.
- **Single-Use Invitation Tokens:** Generated via `secrets.token_urlsafe(32)`, stored in PostgreSQL strictly as a 64-character **SHA-256 hex digest** (`token_hash`), verified in constant time (`hmac.compare_digest`), locked with `FOR UPDATE` on acceptance, and returned in plaintext only once upon creation (never in `GET /api/v1/admin/invites` and never stored in browser storage or URLs).
- **Database-Enforced Multi-Tenant RBAC:** Composite foreign keys and `CHECK` constraints ensure issues, memberships, and invitations cannot link a department from one organization to another. Server-side dependencies (`require_platform_permission`, `require_org_permission`, `authorize_issue_scope`) enforce scope independently of the UI.
- **IDOR & Private Media Hardening:** Citizens can only access their own issues and media (`reporter_id == principal.user_id`). Uploaded files are validated by extension, size limit, and **magic bytes** (JPEG, PNG, WebP), stored under UUID filenames outside static public routes, and served via `FileResponse` with `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`.
- **Public Privacy Safeguards:** Public endpoints omit reporter PII, tracking codes, titles, descriptions, and media references. Coordinates are rounded (`PUBLIC_COORD_PRECISION=3`, capped to `1..3` in `anonymizer.py`), and `get_public_stats` suppresses non-zero group counts smaller than `DEFAULT_MIN_PUBLIC_GROUP_SIZE = 3` (`count: null, is_suppressed: true`, and masks suppressed org custom category names as `"Suppressed Custom Category"` in platform-wide stats).

---

## 14. Current Limitations

- **Local-only execution:** Designed strictly for `localhost` / local PostgreSQL development (`CORS_ORIGINS` defaults to `http://localhost:5173`) and not packaged or deployed for production hosting.
- **Out-of-band invitation sharing:** No SMTP/email or SMS gateway is integrated; invitation tokens are displayed once in the admin UI for manual local sharing.
- **Organization lifecycle:** Platform Super Admins can list and create organizations, but editing, deactivating, or deleting organizations is not implemented.
- **Category description clearing:** Updating a category (`PATCH`) with an empty description string leaves the existing non-null description unchanged because the backend only updates `description` when a non-empty value is supplied.
- **Local file storage:** Uploaded evidence and resolution-proof images are stored on local disk under `backend/uploads/`.
- **Test mocks vs. live E2E:** Standard `npm test` runs Vitest with mocked service responses for fast unit/component verification; live frontend-to-backend verification requires a running local FastAPI server and `civicpulse_test_db`.

---

## 15. Future Improvements

- Optional transactional email delivery (with local SMTP/dev sink) for invitation tokens and issue status notifications.
- Organization metadata editing and active/inactive lifecycle endpoints for Platform Super Admins.
- Route-level code splitting (`React.lazy`) to reduce the main frontend bundle size (`>500 kB` Vite build notice).
- Dedicated automated Playwright/browser end-to-end suite wired into CI against an ephemeral PostgreSQL container.
- Configurable object storage backend abstraction for deployments beyond local disk.

---

## 16. Development Status

- **Phase 1–4 (Backend & PostgreSQL Integration):** Complete — database schema, migrations, RBAC seeding, CLI Super Admin bootstrap, anonymized public APIs, citizen reporting/media/feedback/reopen APIs, and staff/org/platform admin workflows verified via `pytest`.
- **Phase 5 Steps 1–4D (React Frontend):** Complete — Authentication & workspace routing, Public Portal & Leaflet map, Citizen Portal, Staff Issue Workflows, Reopen Moderation, Organization Management, and Platform Super Admin Portal implemented and verified via `npm test` (8 test files, 40 tests) and `npm run build`.
- **Phase 5 Step 5 (Integration Audit & End-to-End Verification):** Complete — end-to-end multi-role workflows and security controls verified against the live local FastAPI server and isolated `civicpulse_test_db`. Application is ready for local review; production deployment has not been started.
#   c i v i c p u l s e  
 