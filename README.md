# Weather-Aware Truck Routing

A full-stack decision-support application that combines real alternative road routing, distance-based checkpoint generation, arrival-time weather forecasting, truck load-weight risk scoring, deterministic route recommendations, a risk-colored weather heatmap, and an interactive **0–48 hour forecast timeline**.

> **Scope note:** This application uses **SQLite** (`backend/db.sqlite3`) and runs natively on Windows, macOS, or Linux with Python + Node.js — no PostgreSQL server or Docker required. Deployment is handled separately.

---

## 1. Project Overview

Commercial trucks face severe weather risks (especially high crosswinds on heavily loaded trailers, intense rain, and snowfall) that standard navigation apps do not evaluate. **Weather-Aware Truck Routing** evaluates up to three alternative corridors end-to-end and highlights *where* along each route hazards occur, *when* the truck is estimated to reach them, and *which* eligible route minimizes risk exposure.

## 2. Problem Statement

Dispatchers and truck drivers typically have to cross-reference a mapping app against separate regional weather websites — estimating their arrival time at intermediate highway segments by hand and mentally accounting for trailer weight. This manual workflow is slow, error-prone, and misses localized wind/precipitation spikes. This project automates that workflow into a single explainable, deterministic dashboard.

## 3. Main Features

- **Google Places API (New) Autocomplete:** Captures exact `place_id` and coordinates (`lat`, `lng`) with safe manual-entry fallback.
- **Up to 3 Alternative Routes:** Computed server-side via Google Routes API (`computeRoutes`) with road polylines, distances, and durations.
- **Configurable Checkpoints:** Haversine-interpolated checkpoints every **10**, **25**, or **50 miles**, including `START` and `DESTINATION`, with timezone-offset-preserving proportional ETAs.
- **WeatherAPI Integration:** Server-side arrival-time hourly forecasts with configurable coordinate-grid caching (`~11 km` default), bounded concurrent fetching, in-flight singleflight coalescing, and transient retry without retrying `4xx`/`429`.
- **Independent Risk Assessment Engine:** Scores wind, rain, snow, and truck load-weight escalation rules (`Low`, `Moderate`, `High`, `Severe`, `No Travel`, or `Unavailable`). Never treats missing weather as `Low` risk.
- **Deterministic Route Recommendation Engine:** Compares routes strictly on coverage (`>= 80%`), zero `No Travel` exposure, risk-exposure miles, average assessed risk, duration, and tie-breakers.
- **Weather Heatmap:** Color-coded polyline segments and adaptive checkpoint circles along the selected route.
- **0–48 Hour Forecast Slider:** Scrubs hourly conditions independently of arrival ETAs, with multi-day cache reuse, client-side memoization, request cancellation (`AbortController`), and explicit `Forecast Unavailable` handling.
- **Interactive Dark UI:** Pure black architectural grid theme with floating checkpoint cards (`InteractiveProductCard`), route detail glass cards (`GlassCard`), custom calendar date picker, animated border beams, and responsive layouts.

## 4. Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4, Axios, React Router 7, Lucide Icons, `@vis.gl/react-google-maps` |
| **Backend (Local / Production)** | Python 3.12+ (3.11+ compatible), Django 5.2, Django REST Framework 3.16+, `django-cors-headers`, `python-dotenv` |
| **Preview Proxy (AI Studio Cloud)** | Node.js, Express, TypeScript (`server.ts`) mirroring Django DRF API contracts |
| **Database** | SQLite (`backend/db.sqlite3`) |
| **External APIs** | Google Routes API (server), Google Maps JavaScript API & Places API New (browser), WeatherAPI.com `forecast.json` (server) |

## 5. System Architecture

```mermaid
flowchart LR
    U[Browser / React + Vite] -->|Places Autocomplete / Map Tiles| GM_B[Google Maps JS & Places API New]
    U -->|POST /api/routes/| API[Django 5.2 DRF Backend]
    U -->|POST /api/checkpoints/generate/| API
    U -->|POST /api/weather/route/ & route-forecast/| API
    U -->|POST /api/risk/route/| API
    U -->|POST /api/recommendations/| API
    U -->|GET /api/health/| API

    API -->|SQLite SELECT 1 / Migrations| DB[(backend/db.sqlite3)]
    API -->|Server-side GOOGLE_MAPS_API_KEY| GR[Google Routes API v2]
    API -->|Server-side WEATHERAPI_KEY + Grid Cache| WA[WeatherAPI.com forecast.json]
```

**Request pipeline on route submission:**

1. `LocationInput` collects `origin`/`destination` (with exact `place_id` + `{lat, lng}` when selected from autocomplete).
2. `POST /api/routes/` returns up to 3 routes with encoded polylines.
3. `POST /api/checkpoints/generate/` decodes each polyline and computes evenly spaced checkpoints (`10`, `25`, or `50 mi`) + offset-preserving ETAs.
4. `POST /api/weather/route/` resolves unique rounded coordinate grid cells concurrently with cache reuse and singleflight coalescing.
5. `POST /api/risk/route/` evaluates weather + truck `load_weight_lbs` per route (zero external API calls).
6. `POST /api/recommendations/` ranks all routes deterministically from Phase 5 summaries.
7. Moving the **0–48h slider** triggers `POST /api/weather/route-forecast/` (debounced + abortable) followed by `POST /api/risk/route/` using cached multi-day forecasts.

### Environment Matrix

| Environment | API Server | SQLite Check | `VITE_API_BASE_URL` |
| --- | --- | --- | --- |
| **Local Windows Dev** | Django 5.2 DRF (`backend/`, port `8000`) | Django `sqlite3` backend | `http://localhost:8000` |
| **Google AI Studio Preview** | Express (`server.ts`, port `3000`) | `node:sqlite` on `backend/db.sqlite3` | `""` (empty — same-origin) |

## 6. Backend Module & Service Responsibilities

| Module | Key Files | Responsibility |
| --- | --- | --- |
| `config/` | `settings/base.py`, `development.py`, `production.py`, `urls.py`, `wsgi.py`, `asgi.py` | Environment-driven settings, safe parsing, CORS/CSRF/HSTS/TLS hardening, structured logging, URL routing. |
| `core/` | `services/health_service.py`, `views.py`, `tests.py` | Real SQLite connectivity probe (`SELECT 1`) returning HTTP `200` / `503`. |
| `apps/routes/` | `services/google_routes_service.py`, `serializers.py`, `views.py`, `tests.py` | Server-side Google Routes API client, field mask, normalization, duplicate-location validation. |
| `apps/checkpoints/` | `services/checkpoint_generator.py`, `serializers.py`, `views.py`, `tests/` | Encoded polyline decoder, Haversine distance, interpolation, offset-preserving ETA calculation. |
| `apps/weather/` | `services/weatherapi_client.py`, `services/weather_service.py`, `serializers.py`, `views.py`, `tests/` | WeatherAPI HTTP client with bounded transient retry, coordinate-grid caching, `ThreadPoolExecutor` concurrency, singleflight coalescing, epoch-based hour matching, `0–48h` prefetching. |
| `apps/risk_engine/` | `services/risk_calculator.py`, `load_risk_rules.py`, `route_risk_analyzer.py`, `tests/` | Threshold classifiers, unit conversions, isolated load-weight wind rules, midpoint exposure distance allocation. |
| `apps/recommendations/` | `services/route_comparator.py`, `recommendation_explainer.py`, `recommendation_engine.py`, `tests/` | `80%` coverage eligibility, strict lexicographic comparison, deterministic explanations. |

## 7. API Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/health/` | Executes SQLite `SELECT 1` and returns service/database health (`200` / `503`). |
| `POST` | `/api/routes/` | Computes up to 3 alternative driving routes via Google Routes API. |
| `POST` | `/api/checkpoints/generate/` | Generates checkpoints at `10`, `25`, or `50` mile intervals with optional offset-preserving ETAs. |
| `POST` | `/api/weather/route/` | Fetches arrival-time WeatherAPI forecasts per checkpoint with grid caching and partial-error isolation. |
| `POST` | `/api/weather/route-forecast/` | Fetches normalized weather at `departure_datetime + forecast_offset_hours` (`0..48` integer). |
| `POST` | `/api/risk/route/` | Evaluates wind/rain/snow/load-weight risk and midpoint exposure miles (no external API calls). |
| `POST` | `/api/recommendations/` | Deterministically ranks routes and explains why the winner was chosen or why no safe route exists. |

See inline DRF serializers in each `backend/apps/<app>/serializers.py` for complete request/response schemas and validation constraints.

## 8. Installation Instructions (Windows PowerShell)

**Prerequisites:**
- Python 3.12+ (add `python.exe` to PATH; SQLite is included)
- Node.js 22+ LTS (includes `npm`)
- Git

Verify tools:

```powershell
python --version
node --version
npm --version
git --version
```

### Backend Setup

```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
python -c "import secrets; print(secrets.token_urlsafe(50))"
python manage.py check
python manage.py migrate
```

### Frontend Setup

Open a second PowerShell window from the repository root:

```powershell
cd frontend
npm install
Copy-Item .env.example .env
```

> If PowerShell blocks `Activate.ps1`, run once:
> `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser`

## 9. Environment Configuration

### Backend (`backend/.env` — never commit)

| Variable | Default / Example | Notes |
| --- | --- | --- |
| `SECRET_KEY` | generated random string | Required in `production.py`; dev uses ephemeral key warning if unset. |
| `DEBUG` | `True` (dev) / `False` (base & prod) | Always `False` in production. |
| `ALLOWED_HOSTS` | `localhost,127.0.0.1` | Comma-separated hostnames. Wildcard `*` is rejected in `production.py`. |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Explicit origins only; credentials disabled. |
| `CSRF_TRUSTED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Required for HTTPS origins in production. |
| `LOG_LEVEL` | `INFO` | Controls root logger verbosity. |
| `SECURE_SSL_REDIRECT` | `True` (prod) | Enforces HTTPS redirects in `production.py`. |
| `SECURE_HSTS_SECONDS` | `31536000` (prod) | HSTS header max-age (`0` to disable while testing HTTP). |
| `SECURE_HSTS_INCLUDE_SUBDOMAINS` | `True` (prod) | Includes subdomains in HSTS policy. |
| `SECURE_HSTS_PRELOAD` | `False` (prod) | Enable only when ready for HSTS preload. |
| `USE_X_FORWARDED_PROTO` | `False` (prod) | Set `True` only behind a trusted TLS-terminating reverse proxy. |
| `GOOGLE_MAPS_API_KEY` | server-only key | Enable **Routes API**; restrict by server IP in production. |
| `GOOGLE_ROUTES_TIMEOUT_SECONDS` | `12` | Clamped `3..30` seconds. |
| `WEATHERAPI_KEY` | server-only key | From `weatherapi.com`; never expose to frontend. |
| `WEATHERAPI_TIMEOUT_SECONDS` | `10` | Per upstream request timeout (`3..30` s). |
| `WEATHERAPI_CACHE_TTL_SECONDS` | `1800` | Cache lifetime in seconds (`0..86400`). |
| `WEATHERAPI_MAX_FORECAST_DAYS` | `14` | Provider horizon cap (`1..14`). |
| `WEATHERAPI_GRID_PRECISION` | `1` | Decimal rounding (`0..3`); `1` (~11 km) cuts duplicate highway calls. |
| `WEATHERAPI_MAX_WORKERS` | `6` | Bounded parallel WeatherAPI workers (`1..10`). |
| `WEATHERAPI_MAX_RETRIES` | `1` | Transient retry limit (`0..2`); never retries `400`/`401`/`403`/`429`. |

### Frontend (`frontend/.env` — never commit)

| Variable | Example | Notes |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `http://localhost:8000` | Leave empty (`""`) in same-origin cloud preview. Do not set to `"/api"`. |
| `VITE_GOOGLE_MAPS_API_KEY` | browser-restricted key | Enable **Maps JavaScript API** + **Places API (New)**; restrict by HTTP referrer. |

> Never put `WEATHERAPI_KEY`, `GOOGLE_MAPS_API_KEY` (server), or Django `SECRET_KEY` in `frontend/.env`.

## 10. Local Development Commands (Windows PowerShell)

**Terminal 1 — Backend:**

```powershell
cd backend
.\venv\Scripts\Activate.ps1
python manage.py runserver 8000
```

**Terminal 2 — Frontend:**

```powershell
cd frontend
npm run dev
```

Expected local URLs:
- Frontend UI: `http://localhost:5173/routes`
- Backend API: `http://127.0.0.1:8000/api/health/`

## 11. Weather Risk Thresholds

Thresholds are evaluated without pre-rounding in `backend/apps/risk_engine/services/risk_calculator.py`:

| Hazard | Low | Moderate | High | Severe | No Travel |
| --- | --- | --- | --- | --- | --- |
| **Wind (mph)** | `< 25` | `25 – <35` | `35 – <45` | `45 – <55` | `>= 55` |
| **Rain (in/hr)** | `< 0.10` | `0.10 – 0.25` | `> 0.25 – 0.50` | `> 0.50 – 1.00` | `> 1.00` |
| **Snow (in/hr)** | `< 0.5` | `0.5 – 1.0` | `> 1.0 – 2.0` | `> 2.0 – 3.0` | `> 3.0` |

Unit conversions apply only when the source unit is explicitly known (`wind_kph / 1.609344`, `precip_mm / 25.4`, `snow_cm / 2.54`). Snowfall is never inferred from text descriptions. Missing measurements remain `null` and produce `partial` or `unavailable` — **never `Low`**.

## 12. Truck Load-Based Risk Rules

Implemented in `backend/apps/risk_engine/services/load_risk_rules.py`:

- **Wind `>= 55 mph`:** `No Travel` for all load weights.
- **Wind `45–54 mph` and load `> 30,000 lb`:** Escalated to **`No Travel`**.
- **Wind `35–44 mph` and load `> 40,000 lb`:** Escalated to **`Severe`**.
- Rain and snow thresholds apply independently of load weight.

## 13. Route Recommendation Algorithm

Implemented in `backend/apps/recommendations/services/`:

- **Eligibility:** Valid `risk_summary`, **`>= 80.0%` weather coverage** (`assessed_checkpoints / total_checkpoints`), and **zero `No Travel` exposure**.
- **Statuses:** `recommended`, `no_safe_route` (may surface an informational-only least-risk alternative clearly flagged as *not safe*), `insufficient_weather_data`, or `invalid_route_data`.
- **Strict lexicographic sort priority:**
  1. Lower `No Travel` exposure miles
  2. Lower `Severe` exposure miles
  3. Lower `High` exposure miles
  4. Lower `average_assessed_risk` across assessed miles only (`Low=1` .. `No Travel=5`; unavailable excluded)
  5. Shorter `duration_seconds`
  6. Higher weather `coverage_percentage`
  7. Deterministic tie-break (`route_order`, `route_id`)

## 14. Weather Heatmap Explanation

The selected route renders color-coded polyline corridor segments following the decoded road geometry plus adaptive translucent checkpoint circles:

- **Low:** Green (`#16A34A`)
- **Moderate:** Yellow (`#EAB308`)
- **High:** Orange (`#F97316`)
- **Severe:** Red (`#DC2626`)
- **No Travel:** Dark Red (`#7F1D1D`)
- **Unavailable:** Grey (`#94A3B8`)

Unavailable segments remain grey and are never colored green.

## 15. Forecast Slider Explanation

The **0–48 hour** timeline slider displays weather at `departure_datetime + offset_hours` (`0..48` whole hours), independent of each checkpoint's proportional arrival ETA:

- Quick jumps (`+0h`, `+12h`, `+24h`, `+36h`, `+48h`) and `-1h` / `+1h` buttons.
- Preserves the departure timezone offset.
- Debounces uncached slider requests (`200 ms`), cancels superseded requests via `AbortController`, prefetches multi-day WeatherAPI payloads within provider limits, and caches results client-side and server-side so scrubbing cached hours is instant.
- Out-of-range or past hours explicitly return `forecast_unavailable` (grey) — never substituted with current weather.

## 16. Google Places Autocomplete

Uses `Places API (New)` in the browser via `VITE_GOOGLE_MAPS_API_KEY` (`useAutocompleteSuggestions.ts` + `LocationInput.tsx`). Selecting a suggestion stores its exact `place_id` and `{lat, lng}` so `POST /api/routes/` builds precise coordinate waypoints rather than re-geocoding free text. If `Places API (New)` is unavailable, the input safely degrades to manual text entry.

## 17. Testing Instructions (Windows PowerShell)

### Backend Checks & Tests

```powershell
cd backend
.\venv\Scripts\Activate.ps1
python manage.py check
python manage.py makemigrations --check --dry-run
python manage.py test
```

Run focused app suites individually:

```powershell
python manage.py test core
python manage.py test apps.routes
python manage.py test apps.checkpoints
python manage.py test apps.weather
python manage.py test apps.risk_engine
python manage.py test apps.recommendations
```

### Frontend Type Checks & Build

```powershell
cd frontend
npx tsc --noEmit
npm run build
```

### Frontend Directory Sync (`src/` → `frontend/src/`)

When editing shared frontend source in this dual-layout repository, mirror `src/` into `frontend/src/` and rewrite `@/src/` imports to `@/` so standalone `frontend/` builds stay identical.

### Demo Walkthrough

See [`DEMO_SCRIPT.md`](./DEMO_SCRIPT.md) for the complete 5–10 minute Loom walkthrough script and recording checklist.

## 18. Known Limitations

- **WeatherAPI timeout root cause & fix:** Previously, checkpoints were fetched sequentially one by one over narrow `~1.1 km` grid cells, causing dense 10-mile routes to exceed the frontend's 25 s timeout. Both Django and `server.ts` now use bounded concurrent workers (`WEATHERAPI_MAX_WORKERS=6`), `~11 km` configurable grid caching (`WEATHERAPI_GRID_PRECISION=1`), in-flight singleflight coalescing, and 1 bounded transient retry — while the frontend uses a 45 s timeout with `AbortController` cancellation on slider changes.
- **Commercial truck restrictions:** Google Routes API `DRIVE` mode computes standard passenger-vehicle routes and **does not enforce commercial truck height, width, weight, axle, bridge clearance, or hazmat road restrictions**.
- **Forecast horizon:** WeatherAPI `forecast.json` covers up to 14 days (typically ~3 days hourly on free plans). Past times and out-of-range hours are marked `forecast_unavailable`.
- **Cache backend:** Uses in-process `LocMemCache` (or in-memory `Map` in `server.ts`); cache resets on server restart and is per worker process.
- **ETA & exposure estimates:** Arrival times use proportional travel-time interpolation and distance-exposure uses midpoint segments.
- **Decision-support disclaimer:** Risk ratings and recommendations are deterministic decision support, not a guarantee of road safety.
- **Sidebar / secondary pages:** `HealthDashboardPage.tsx`, `ArchitecturePage.tsx`, and `EnvironmentPage.tsx` remain accessible via direct routes (`/health`, `/architecture`, `/environment`) while the sidebar stays streamlined to **Route Planner**.
