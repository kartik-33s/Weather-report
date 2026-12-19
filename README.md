# Weather-Aware Truck Routing — Phase 1: Project Foundation

A production-oriented full-stack foundation built with **React + TypeScript + Vite**, **Django 5.2 + Django REST Framework**, and a locally installed **PostgreSQL 17** server (no Docker required).

Phase 1 implements project architecture, environment configuration, real PostgreSQL connectivity checks, automated health tests, and a clean system health dashboard. Routing, geocoding, weather calls, ETA calculations, risk engines, and recommendations are intentionally deferred to subsequent phases.

---

## Project Structure

```text
weather-truck-routing/
├── frontend/
│   ├── src/
│   │   ├── components/       # Layout, StatusIndicator, ResponseViewer
│   │   ├── pages/            # HealthDashboardPage, ArchitecturePage, EnvironmentPage
│   │   ├── services/         # apiClient (Axios), healthService
│   │   ├── hooks/            # useHealthCheck
│   │   ├── types/            # Shared TypeScript interfaces
│   │   ├── utils/            # Timestamp, latency, URL formatters
│   │   ├── App.tsx
│   │   ├── index.css
│   │   └── main.tsx
│   ├── .env.example
│   ├── index.html
│   ├── package.json
│   ├── tsconfig.json
│   └── vite.config.ts
├── backend/
│   ├── config/
│   │   ├── settings/
│   │   │   ├── base.py
│   │   │   ├── development.py
│   │   │   └── production.py
│   │   ├── asgi.py
│   │   ├── urls.py
│   │   └── wsgi.py
│   ├── apps/                 # Reserved for Phase 2+ domain apps
│   ├── core/
│   │   ├── services/
│   │   │   └── health_service.py
│   │   ├── apps.py
│   │   ├── tests.py
│   │   ├── urls.py
│   │   └── views.py
│   ├── .env.example
│   ├── manage.py
│   └── requirements.txt
├── .gitignore
└── README.md
```

---

## Prerequisites (Windows 10/11)

1. **Install Python 3.12+** (Python 3.14 recommended; check **"Add python.exe to PATH"** during install): `https://www.python.org/downloads/windows/`
2. **Install Node.js 22+ LTS** (includes `npm`): `https://nodejs.org/`
3. **Install PostgreSQL 17** (keep default port `5432`, note the `postgres` superuser password, and include Command Line Tools for `psql`): `https://www.postgresql.org/download/windows/`
4. **Install Git**: `https://git-scm.com/download/win`

Confirm all tools are available in a new PowerShell window:

```powershell
python --version
node --version
npm --version
psql --version
git --version
```

---

## Local Setup (Windows PowerShell — No Docker)

### 1. Create the PostgreSQL Database and User

Ensure the Windows PostgreSQL 17 service is running (adjust the service name if yours differs):

```powershell
Get-Service -Name "postgresql-x64-17"
Start-Service -Name "postgresql-x64-17"
```

Connect using `psql` as the `postgres` superuser (enter the superuser password set during PostgreSQL installation):

```powershell
psql -U postgres -h 127.0.0.1 -p 5432
```

Inside the `psql` prompt, create the user and database (replace `your_secure_password` with a strong password):

```sql
CREATE USER truck_admin WITH PASSWORD 'your_secure_password';
CREATE DATABASE truck_routing OWNER truck_admin;
GRANT ALL PRIVILEGES ON DATABASE truck_routing TO truck_admin;
\c truck_routing
GRANT ALL ON SCHEMA public TO truck_admin;
\q
```

Verify the new user can connect:

```powershell
psql -U truck_admin -d truck_routing -h 127.0.0.1 -p 5432 -c "SELECT 1;"
```

*(Note: If `psql` is not on your `PATH`, use `"C:\Program Files\PostgreSQL\17\bin\psql.exe"` instead of `psql`.)*

---

### 2. Create and Activate a Python Virtual Environment

From the repository root:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
```

---

### 3. Install Backend Dependencies

```powershell
python -m pip install --upgrade pip
pip install -r requirements.txt
```

`requirements.txt` includes `Django>=5.2,<5.3`, `djangorestframework`, `django-cors-headers`, `python-dotenv`, and `psycopg[binary]`.

---

### 4. Configure `backend/.env`

```powershell
Copy-Item .env.example .env
```

Generate a random Django `SECRET_KEY`:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(50))"
```

Edit `backend\.env` and set your real local values:

```env
SECRET_KEY=paste-your-generated-secret-key
DEBUG=True
ALLOWED_HOSTS=localhost,127.0.0.1
CORS_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173

DB_NAME=truck_routing
DB_USER=truck_admin
DB_PASSWORD=your_secure_password
DB_HOST=127.0.0.1
DB_PORT=5432

GOOGLE_MAPS_API_KEY=your-google-maps-api-key
WEATHERAPI_KEY=your-weatherapi-key
```

Keep `SECRET_KEY`, `DB_PASSWORD`, `GOOGLE_MAPS_API_KEY`, and `WEATHERAPI_KEY` strictly in `backend\.env` (excluded from Git via `.gitignore`).

---

### 5. Run Django System Checks and Migrations

```powershell
python manage.py check
python manage.py showmigrations
python manage.py migrate
python manage.py migrate --check
```

---

### 6. Run Django Tests

```powershell
python manage.py test core
```

The test suite verifies:
1. `GET /api/health/` returns HTTP `200` with the expected JSON schema when PostgreSQL responds.
2. The service executes an actual `SELECT 1` SQL query through the database cursor.
3. `GET /api/health/` returns HTTP `503` with `database: "disconnected"` (and no leaked credentials or stack traces) when the database connection fails.

*(Note: Running `manage.py test` creates a temporary test database; if `truck_admin` lacks `CREATEDB`, run `ALTER USER truck_admin CREATEDB;` once as `postgres` in `psql`.)*

---

### 7. Start the Django Backend

```powershell
python manage.py runserver 8000
```

Verify the health endpoint in another PowerShell window:

```powershell
Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/health/"
```

---

### 8. Install Frontend Dependencies

Open a second PowerShell terminal from the repository root:

```powershell
cd frontend
npm install
```

---

### 9. Configure Frontend Environment Variables

```powershell
Copy-Item .env.example .env
```

Verify `frontend\.env`:

```env
VITE_API_BASE_URL=http://localhost:8000
VITE_GOOGLE_MAPS_API_KEY=your-browser-restricted-google-maps-api-key
```

Never place `WEATHERAPI_KEY`, `DB_PASSWORD`, or Django `SECRET_KEY` in `frontend\.env`.

---

### 10. Type-Check, Build, and Start the React Frontend

```powershell
npx tsc --noEmit
npm run build
npm run dev
```

---

## Expected Local URLs

| Service | URL / Address |
| --- | --- |
| React Frontend | `http://localhost:5173` |
| Django Backend API | `http://localhost:8000` |
| Health Check Endpoint | `http://127.0.0.1:8000/api/health/` |
| PostgreSQL 17 | `127.0.0.1:5432` |

---

## Environment Matrix: AI Studio Cloud Preview vs. Local Windows

| Environment | Server Handling `/api/health/` | Database Check Method | Frontend `VITE_API_BASE_URL` | Resulting Request URL |
| --- | --- | --- | --- | --- |
| **Google AI Studio Preview** | Express (`server.ts`, port `3000`) | TCP socket probe to `DB_HOST:DB_PORT` (returns `503` when unreachable) | `""` (empty / unset) | Same-origin `/api/health/` |
| **Local Windows Development** | Django 5.2 DRF (`backend/`, port `8000`) | Real SQL query `SELECT 1` on PostgreSQL 17 (`psycopg`) | `http://localhost:8000` | `http://localhost:8000/api/health/` |

> Do **not** set `VITE_API_BASE_URL="/api"` because `healthService.ts` already appends `/api/health/`. Leave it empty (`""`) for same-origin requests in the cloud preview.

---

## API Documentation

### `GET /api/health/`

Executes a real `SELECT 1` query against PostgreSQL 17 to verify connectivity.

**Healthy response — `HTTP 200 OK`**

```json
{
  "status": "healthy",
  "service": "weather-truck-routing-api",
  "database": "connected",
  "timestamp": "2026-12-18T20:15:00.123456+00:00"
}
```

**Database unavailable — `HTTP 503 Service Unavailable`**

```json
{
  "status": "unhealthy",
  "service": "weather-truck-routing-api",
  "database": "disconnected",
  "error": "Database connection unavailable. Verify PostgreSQL 17 is running and check DB_NAME, DB_USER, DB_PASSWORD, DB_HOST, and DB_PORT in backend/.env.",
  "timestamp": "2026-12-18T20:15:00.123456+00:00"
}
```

---

## Troubleshooting (PostgreSQL & Local Setup)

| Symptom | Likely Cause | Fix |
| --- | --- | --- |
| `connection refused` / `GET /api/health/` returns `503` | PostgreSQL 17 Windows service is stopped or running on another port | Run `Get-Service postgresql*` and `Start-Service postgresql-x64-17`; confirm `DB_HOST=127.0.0.1` and `DB_PORT=5432` match `postgresql.conf`. |
| `password authentication failed for user "truck_admin"` | Password in `backend/.env` does not match the PostgreSQL user password | Re-set in `psql` as `postgres`: `ALTER USER truck_admin WITH PASSWORD 'your_secure_password';` and update `DB_PASSWORD` in `backend\.env`. |
| `database "truck_routing" does not exist` | Step 1 was skipped or database name typo | Run `CREATE DATABASE truck_routing OWNER truck_admin;` in `psql` and confirm `DB_NAME=truck_routing`. |
| `permission denied for schema public` during `migrate` | PostgreSQL 15+ restricts `public` schema grants by default | Run `\c truck_routing` followed by `GRANT ALL ON SCHEMA public TO truck_admin;` as `postgres`. |
| `psql` is not recognized in PowerShell | PostgreSQL `bin` directory is missing from Windows `PATH` | Add `C:\Program Files\PostgreSQL\17\bin` to `PATH` or call `& "C:\Program Files\PostgreSQL\17\bin\psql.exe"`. |
| `permission denied to create database` during `manage.py test` | `truck_admin` lacks `CREATEDB` privilege | Run `ALTER USER truck_admin CREATEDB;` once as `postgres` in `psql`. |
| Browser shows CORS error | Frontend is served from an unlisted origin | Add the frontend URL to `CORS_ALLOWED_ORIGINS` in `backend\.env` and restart Django. |
| `Activate.ps1 cannot be loaded` | PowerShell execution policy | Run `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser`. |

---

## Phase 1 Scope Notes

External APIs (**Google Maps Platform**, **Google Geocoding API**, **Google Routes API**, and **WeatherAPI**) are configured as environment variable placeholders only. Route generation, weather checkpoints, ETA calculations, risk engines, and heatmaps belong to later phases.
