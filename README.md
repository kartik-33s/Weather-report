# Weather-Aware Truck Routing — Phase 3: Route Checkpoint Generation

A production-oriented full-stack application built with **React + TypeScript + Vite**, **Django 5.2 + Django REST Framework**, **SQLite** (no PostgreSQL server or Docker required), and **Google Maps Platform** (Maps JavaScript API, Places API New, and Routes API).

Phase 1 provides the modular project architecture, real SQLite connectivity checks, automated health tests, and system health dashboard. Phase 2 adds server-side route computation (`POST /api/routes/`) returning up to three alternative routes and an interactive Route Planner map. Phase 3 adds Haversine-based route checkpoint generation (`POST /api/checkpoints/generate/`) at 10, 25, or 50 mile intervals with optional proportional ETA estimation. Weather forecasts, risk scoring, load-based rules, recommendation engines, and heatmaps remain deferred to later phases.

---

## Project Structure

```text
weather-truck-routing/
├── frontend/
│   ├── src/
│   │   ├── components/       # Layout, StatusIndicator, ResponseViewer, LocationInput, RouteCard, RouteMap
│   │   ├── pages/            # RoutePlannerPage, HealthDashboardPage, ArchitecturePage, EnvironmentPage
│   │   ├── services/         # apiClient (Axios), healthService, routesService
│   │   ├── hooks/            # useHealthCheck, useAutocompleteSuggestions
│   │   ├── types/            # Shared TypeScript interfaces (health, routes)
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
│   ├── apps/
│   │   ├── routes/
│   │   │   ├── services/
│   │   │   │   └── google_routes_service.py  # Routes API computeRoutes client
│   │   │   ├── apps.py
│   │   │   ├── serializers.py
│   │   │   ├── tests.py
│   │   │   ├── urls.py
│   │   │   └── views.py
│   │   └── checkpoints/
│   │       ├── services/
│   │       │   └── checkpoint_generator.py   # Polyline decoder, Haversine, interpolation, ETAs
│   │       ├── tests/
│   │       │   └── test_checkpoints.py
│   │       ├── apps.py
│   │       ├── models.py
│   │       ├── serializers.py
│   │       ├── urls.py
│   │       └── views.py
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
| Route Planner View | `http://localhost:5173/routes` |
| Django Backend API | `http://localhost:8000` |
| Health Check Endpoint | `http://127.0.0.1:8000/api/health/` |
| Route Computation Endpoint | `http://127.0.0.1:8000/api/routes/` |
| SQLite Database File | `backend/db.sqlite3` |

---

## Google Maps Platform Key Setup (Phase 2)

Use **two separate Google Cloud API keys** with strict restrictions (never commit real keys to Git):

| Key Variable | File | APIs to Enable | Recommended Restriction |
| --- | --- | --- | --- |
| `GOOGLE_MAPS_API_KEY` | `backend/.env` (server only) | **Routes API** | Application restriction: IP addresses (in production); API restriction: Routes API only |
| `VITE_GOOGLE_MAPS_API_KEY` | `frontend/.env` (browser) | **Maps JavaScript API**, **Places API (New)** | Application restriction: HTTP referrers (e.g., `http://localhost:5173/*`); API restriction: Maps JavaScript API & Places API (New) |

- The browser **never** calls the Google Routes API directly; all route computation goes through `POST /api/routes/`.
- If `Places API (New)` is disabled or unavailable for your key, the Route Planner silently falls back to plain manual origin/destination text entry.

---

## Environment Matrix: AI Studio Cloud Preview vs. Local Windows

| Environment | Server Handling `/api/*` | Database Check Method | Frontend `VITE_API_BASE_URL` | Resulting Request URL |
| --- | --- | --- | --- | --- |
| **Google AI Studio Preview** | Express (`server.ts`, port `3000`) | Real SQLite `SELECT 1` via `node:sqlite` on `backend/db.sqlite3` | `""` (empty / unset) | Same-origin `/api/health/`, `/api/routes/` |
| **Local Windows Development** | Django 5.2 DRF (`backend/`, port `8000`) | Real SQLite `SELECT 1` via Django `sqlite3` backend on `backend/db.sqlite3` | `http://localhost:8000` | `http://localhost:8000/api/health/`, `http://localhost:8000/api/routes/` |

> Do **not** set `VITE_API_BASE_URL="/api"` because `healthService.ts` and `routesService.ts` already append `/api/...`. Leave it empty (`""`) for same-origin requests in the cloud preview.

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

### `POST /api/routes/`

Calls Google Routes API (`https://routes.googleapis.com/directions/v2:computeRoutes`) server-side with `travelMode: "DRIVE"`, `routingPreference: "TRAFFIC_AWARE"`, `computeAlternativeRoutes: true`, `units: "METRIC"`, and a minimal `X-Goog-FieldMask`. Returns up to **3** route alternatives when Google provides them.

**Request body**

```json
{
  "origin": "Palampur, Himachal Pradesh, India",
  "destination": "Chandigarh, India"
}
```

**Success response — `HTTP 200 OK`**

```json
{
  "success": true,
  "routes": [
    {
      "route_id": "route_1",
      "distance_meters": 245000,
      "duration_seconds": 21600,
      "distance_text": "245 km",
      "duration_text": "6 hrs",
      "encoded_polyline": "...",
      "summary": "NH 154 and NH 503",
      "route_labels": ["DEFAULT_ROUTE"],
      "origin_location": { "lat": 32.1109, "lng": 76.5363 },
      "destination_location": { "lat": 30.7333, "lng": 76.7794 }
    }
  ],
  "notice": "Routes use Google Routes API standard DRIVE mode and are not validated for commercial truck height, width, weight, axle, or restricted-road limits."
}
```

**Error status codes**

| Status | Meaning |
| --- | --- |
| `400` | Missing or invalid `origin`/`destination`, or Google Routes API rejected the request |
| `403` | Server Google Maps API key rejected, restricted, or Routes API is not enabled |
| `429` | Google Routes API quota exceeded (`RESOURCE_EXHAUSTED`) |
| `502` | Unexpected upstream error or malformed response from Google Routes API |
| `503` | `GOOGLE_MAPS_API_KEY` is not configured on the server |
| `504` | Upstream Google Routes API request timed out (12 s limit) |

### `POST /api/checkpoints/generate/`

Decodes each route's Google encoded polyline, calculates cumulative geographical distance with the Haversine formula (`1 mile = 1.609344 km`), interpolates evenly spaced checkpoints at `10`, `25`, or `50` mile intervals along the actual road path, and includes `START` and `DESTINATION` checkpoints without duplicates.

**Request body**

```json
{
  "routes": [
    {
      "route_id": "route_1",
      "encoded_polyline": "...",
      "distance_meters": 225000,
      "duration_seconds": 20400
    }
  ],
  "interval_miles": 25,
  "departure_datetime": "2026-12-20T08:00:00+05:30"
}
```

**Success response — `HTTP 200 OK`**

```json
{
  "success": true,
  "interval_miles": 25,
  "departure_time_provided": true,
  "eta_notice": "Estimated arrival times use proportional travel-time interpolation and may differ from actual arrival times due to traffic, stops, and road conditions.",
  "routes": [
    {
      "route_id": "route_1",
      "interval_miles": 25,
      "total_distance_miles": 139.81,
      "total_distance_km": 225.0,
      "route_distance_meters": 225000,
      "duration_seconds": 20400,
      "checkpoint_count": 7,
      "checkpoints": [
        {
          "checkpoint_id": "route_1_cp_001",
          "route_id": "route_1",
          "sequence_number": 1,
          "latitude": 32.110866,
          "longitude": 76.536211,
          "distance_from_origin_miles": 0.0,
          "distance_from_origin_km": 0.0,
          "checkpoint_type": "START",
          "estimated_arrival_time": "2026-12-20T08:00:00+05:30"
        }
      ]
    }
  ]
}
```

If `departure_datetime` is omitted or empty, all `estimated_arrival_time` fields are returned as `null` with `departure_time_provided: false`.

---

## Troubleshooting

| Symptom | Likely Cause | Fix |
| --- | --- | --- |
| `Activate.ps1 cannot be loaded` | PowerShell execution policy | Run `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser`. |
| `no such table` error | Migrations have not been applied yet | Activate `venv` in `backend/` and run `python manage.py migrate`. |
| `database is locked` | Another tool is holding a write transaction on `backend/db.sqlite3` | Close external SQLite browser write locks and restart the Django server. |
| Browser shows CORS error | Frontend running on an unlisted origin | Add the frontend URL to `CORS_ALLOWED_ORIGINS` in `backend\.env` and restart Django. |
| `POST /api/routes/` returns `503` | Missing `GOOGLE_MAPS_API_KEY` on server | Set `GOOGLE_MAPS_API_KEY` in `backend/.env` and restart Django. |
| `POST /api/routes/` returns `403` | Routes API disabled or key restricted | Enable **Routes API** in Google Cloud Console and check API key restrictions/billing. |
| Autocomplete dropdown stays empty | `Places API (New)` disabled on browser key | Enable **Places API (New)** on `VITE_GOOGLE_MAPS_API_KEY` or type locations manually. |

---

## Phase 3 Scope & Known Limitations

- **Active in Phase 3:** Polyline decoding, Haversine cumulative distance checkpoint generation (`10` / `25` / `50` miles), `START` / `INTERMEDIATE` / `DESTINATION` markers, selected-route checkpoint highlighting, checkpoint details panel, and optional proportional ETA estimation.
- **ETA Approximation:** Checkpoint arrival times use linear proportional travel-time interpolation (`total_duration * (checkpoint_distance / total_distance)`) and may differ from actual arrival times due to traffic, stops, grades, and road conditions.
- **Known Limitation (`DRIVE` Mode):** Google Routes API `DRIVE` mode computes standard passenger-vehicle routes and **does not validate commercial truck height, width, weight, axle, bridge clearance, or hazmat road restrictions**.
- **Deferred to Phase 4+:** WeatherAPI calls, weather forecasts, risk scoring, load-based rules, recommendation algorithms, and weather heatmaps.
