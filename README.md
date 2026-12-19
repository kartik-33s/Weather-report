# Weather-Aware Truck Routing — Phase 1: Project Foundation

A production-oriented full-stack foundation built with **React + TypeScript + Vite**, **Django 5.2 + Django REST Framework**, and **SQLite** (no PostgreSQL server or Docker required).

Phase 1 implements project architecture, environment configuration, real SQLite connectivity checks, automated health tests, and a clean system health dashboard. Routing, geocoding, weather calls, ETA calculations, risk engines, and recommendations are intentionally deferred to subsequent phases.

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
│   │   │   ├── base.py       # SQLite DATABASES config (BASE_DIR / "db.sqlite3")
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
   *(Python includes SQLite support out of the box—no database server installation is required.)*
2. **Install Node.js 22+ LTS** (includes `npm`): `https://nodejs.org/`
3. **Install Git**: `https://git-scm.com/download/win`

Confirm tools are available in PowerShell:

```powershell
python --version
node --version
npm --version
git --version
```

---

## Local Setup (Windows PowerShell — SQLite, No PostgreSQL or Docker)

### Backend Setup

```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
python manage.py check
python manage.py migrate
python manage.py test
python manage.py runserver 8000
```

#### Optional: Configure `backend/.env`

The backend runs locally out of the box with development defaults (an ephemeral runtime `SECRET_KEY` warning is logged if unset). To configure persistent local settings or future API keys:

```powershell
Copy-Item .env.example .env
python -c "import secrets; print(secrets.token_urlsafe(50))"
```

Paste the generated key into `backend\.env`:

```env
SECRET_KEY=paste-your-generated-secret-key
DEBUG=True
ALLOWED_HOSTS=localhost,127.0.0.1
CORS_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173

GOOGLE_MAPS_API_KEY=your-google-maps-api-key
WEATHERAPI_KEY=your-weatherapi-key
```

No `DB_*` variables are required for SQLite. Never commit `backend\.env` or `backend\db.sqlite3` (both are excluded in `.gitignore`).

---

### Frontend Setup

Open a second PowerShell terminal from the repository root:

```powershell
cd frontend
npm install
Copy-Item .env.example .env
npx tsc --noEmit
npm run build
npm run dev
```

Verify `frontend\.env` points to the local Django server:

```env
VITE_API_BASE_URL=http://localhost:8000
VITE_GOOGLE_MAPS_API_KEY=your-browser-restricted-google-maps-api-key
```

Never place `WEATHERAPI_KEY` or Django `SECRET_KEY` in `frontend\.env`.

---

## SQLite Database File & Inspection

Django stores the database at **`backend/db.sqlite3`** (configured via `BASE_DIR / "db.sqlite3"` in `backend/config/settings/base.py`). The file is created automatically when you run `python manage.py migrate`.

Inspect tables and run quick queries using Python's built-in `sqlite3` module (from `backend/`):

```powershell
python -c "import sqlite3; con = sqlite3.connect('db.sqlite3'); print(con.execute(\"SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;\").fetchall()); con.close()"
```

You can also inspect `backend/db.sqlite3` with [DB Browser for SQLite](https://sqlitebrowser.org/) or VS Code SQLite extensions.

To reset the local development database completely, stop Django, delete `backend\db.sqlite3`, and re-run `python manage.py migrate`.

---

## Expected Local URLs

| Service | URL / Location |
| --- | --- |
| React Frontend | `http://localhost:5173` |
| Django Backend API | `http://localhost:8000` |
| Health Check Endpoint | `http://127.0.0.1:8000/api/health/` |
| SQLite Database File | `backend/db.sqlite3` |

---

## Environment Matrix: AI Studio Cloud Preview vs. Local Windows

| Environment | Server Handling `/api/health/` | Database Check Method | Frontend `VITE_API_BASE_URL` | Resulting Request URL |
| --- | --- | --- | --- | --- |
| **Google AI Studio Preview** | Express (`server.ts`, port `3000`) | Real SQLite `SELECT 1` via `node:sqlite` on `backend/db.sqlite3` | `""` (empty / unset) | Same-origin `/api/health/` |
| **Local Windows Development** | Django 5.2 DRF (`backend/`, port `8000`) | Real SQLite `SELECT 1` via Django `sqlite3` backend on `backend/db.sqlite3` | `http://localhost:8000` | `http://localhost:8000/api/health/` |

> Do **not** set `VITE_API_BASE_URL="/api"` because `healthService.ts` already appends `/api/health/`. Leave it empty (`""`) for same-origin requests in the cloud preview.

---

## API Documentation

### `GET /api/health/`

Executes a real `SELECT 1` query against `backend/db.sqlite3` to verify SQLite connectivity.

**Healthy response — `HTTP 200 OK`**

```json
{
  "status": "healthy",
  "service": "weather-truck-routing-api",
  "database": "connected",
  "timestamp": "2026-12-18T22:00:00.123456+00:00"
}
```

**Database unavailable — `HTTP 503 Service Unavailable`**

```json
{
  "status": "unhealthy",
  "service": "weather-truck-routing-api",
  "database": "disconnected",
  "error": "Database connection unavailable. Verify SQLite file permissions for backend/db.sqlite3 and run python manage.py migrate.",
  "timestamp": "2026-12-18T22:00:00.123456+00:00"
}
```

---

## Troubleshooting

| Symptom | Likely Cause | Fix |
| --- | --- | --- |
| `Activate.ps1 cannot be loaded` | PowerShell execution policy | Run `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser`. |
| `no such table` error | Migrations have not been applied yet | Activate `venv` in `backend/` and run `python manage.py migrate`. |
| `database is locked` | Another tool is holding a write transaction on `backend/db.sqlite3` | Close external SQLite browser write locks and restart the Django server. |
| Browser shows CORS error | Frontend running on an unlisted origin | Add the frontend URL to `CORS_ALLOWED_ORIGINS` in `backend\.env` and restart Django. |

---

## Phase 1 Scope Notes

External APIs (**Google Maps Platform**, **Google Geocoding API**, **Google Routes API**, and **WeatherAPI**) are configured as environment variable placeholders only. Route generation, weather checkpoints, ETA calculations, risk engines, and heatmaps belong to later phases.
