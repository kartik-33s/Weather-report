# Weather-Aware Truck Routing — Phase 7: Weather Heatmap & 0–48 Hour Forecast Visualization

A production-oriented full-stack application built with **React + TypeScript + Vite**, **Django 5.2 + Django REST Framework**, **SQLite** (no PostgreSQL server or Docker required), **Google Maps Platform** (Maps JavaScript API, Places API New, and Routes API), and **WeatherAPI.com** (`forecast.json`).

Phase 1 provides the modular project architecture, real SQLite connectivity checks, automated health tests, and system health dashboard. Phase 2 adds server-side route computation (`POST /api/routes/`) returning up to three alternative routes and an interactive Route Planner map. Phase 3 adds Haversine-based route checkpoint generation (`POST /api/checkpoints/generate/`) at 10, 25, or 50 mile intervals with offset-preserving proportional ETA estimation. Phase 4 adds arrival-time weather retrieval (`POST /api/weather/route/`), coordinate-grid caching, checkpoint weather details, and non-risk route weather summaries. Phase 5 adds an independent, explainable weather risk assessment engine (`POST /api/risk/route/`) evaluating wind, rain, snow, and truck load-weight rules across all routes with midpoint distance-exposure summaries. Phase 6 adds a deterministic, rule-based route recommendation engine (`POST /api/recommendations/`) comparing all alternative routes strictly on Phase 5 risk summaries with an 80% coverage threshold. Phase 7 adds a risk-colored weather heatmap along the selected route geometry and an interactive 0–48 hour forecast timeline (`POST /api/weather/route-forecast/`) with multi-day cache reuse, explicit forecast-unavailable handling, and side-by-side arrival ETA vs. viewed forecast hour details.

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
│   │   ├── checkpoints/
│   │   │   ├── services/
│   │   │   │   └── checkpoint_generator.py   # Polyline decoder, Haversine, interpolation, ETAs
│   │   │   ├── tests/
│   │   │   │   └── test_checkpoints.py
│   │   │   ├── apps.py
│   │   │   ├── models.py
│   │   │   ├── serializers.py
│   │   │   ├── urls.py
│   │   │   └── views.py
│   │   ├── weather/
│   │   │   ├── services/
│   │   │   │   ├── weatherapi_client.py      # WeatherAPI.com v1 forecast.json client
│   │   │   │   └── weather_service.py        # Epoch matching, caching, normalization, 0-48h forecast
│   │   │   ├── tests/
│   │   │   │   ├── test_weather.py
│   │   │   │   └── test_route_forecast.py    # Phase 7 forecast timeline & cache reuse tests
│   │   │   ├── apps.py
│   │   │   ├── models.py
│   │   │   ├── serializers.py
│   │   │   ├── urls.py
│   │   │   └── views.py
│   │   ├── risk_engine/
│   │   │   ├── services/
│   │   │   │   ├── risk_calculator.py        # Centralized thresholds & hazard classifiers
│   │   │   │   ├── load_risk_rules.py        # Isolated truck load-weight wind rules
│   │   │   │   └── route_risk_analyzer.py    # Checkpoint risk, summaries, distance exposure
│   │   │   ├── tests/
│   │   │   │   ├── test_risk_calculator.py
│   │   │   │   ├── test_load_risk_rules.py
│   │   │   │   └── test_route_risk_analyzer.py
│   │   │   ├── apps.py
│   │   │   ├── models.py
│   │   │   ├── serializers.py
│   │   │   ├── urls.py
│   │   │   └── views.py
│   │   └── recommendations/
│   │       ├── services/
│   │       │   ├── route_comparator.py           # Eligibility, 80% coverage, lexicographic key
│   │       │   ├── recommendation_explainer.py   # Deterministic rule-based explanations
│   │       │   └── recommendation_engine.py      # Recommendation orchestration & statuses
│   │       ├── tests/
│   │       │   ├── test_route_comparator.py
│   │       │   ├── test_recommendation_engine.py
│   │       │   └── test_recommendation_api.py
│   │       ├── apps.py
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
| Checkpoint Generation Endpoint | `http://127.0.0.1:8000/api/checkpoints/generate/` |
| Weather Retrieval Endpoint | `http://127.0.0.1:8000/api/weather/route/` |
| Forecast Timeline Endpoint | `http://127.0.0.1:8000/api/weather/route-forecast/` |
| Risk Assessment Endpoint | `http://127.0.0.1:8000/api/risk/route/` |
| Route Recommendation Endpoint | `http://127.0.0.1:8000/api/recommendations/` |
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

### `POST /api/weather/route/`

Retrieves arrival-time hourly forecasts from **WeatherAPI.com** (`GET https://api.weatherapi.com/v1/forecast.json`) server-side for every checkpoint on a route. Matches forecast hours by UTC epoch while preserving the checkpoint's original timezone offset (`+05:30`, `-04:00`, `+00:00`, etc.). Never silently substitutes current weather for out-of-range arrival times.

**WeatherAPI Setup:** Create a free account at `https://www.weatherapi.com/`, generate an API key, and set it in `backend/.env` (never in `frontend/.env` or Git):

```env
WEATHERAPI_KEY=your-weatherapi-key
WEATHERAPI_CACHE_TTL_SECONDS=1800
WEATHERAPI_MAX_FORECAST_DAYS=14
```

**Request body**

```json
{
  "route_id": "route_1",
  "checkpoints": [
    {
      "checkpoint_id": "route_1_cp_001",
      "latitude": 32.1109,
      "longitude": 76.5363,
      "distance_from_start_miles": 0,
      "estimated_arrival_time": "2026-12-20T08:00:00+05:30"
    }
  ]
}
```

**Success response — `HTTP 200 OK`**

```json
{
  "success": true,
  "route_id": "route_1",
  "weather_summary": {
    "total_checkpoints": 1,
    "available": 1,
    "unavailable": 0,
    "max_wind_mph": 12.0,
    "max_wind_kph": 19.3,
    "max_precip_mm": 0.0,
    "max_snow_cm": 0.0,
    "overview": "Mostly partly cloudy across 1 of 1 checkpoints."
  },
  "checkpoints": [
    {
      "checkpoint_id": "route_1_cp_001",
      "latitude": 32.1109,
      "longitude": 76.5363,
      "distance_from_start_miles": 0,
      "estimated_arrival_time": "2026-12-20T08:00:00+05:30",
      "weather_status": "available",
      "weather": {
        "temperature_c": 18.5,
        "feelslike_c": 17.8,
        "wind_mph": 12.0,
        "wind_kph": 19.3,
        "wind_degree": 270,
        "wind_dir": "W",
        "precip_mm": 0.0,
        "precip_in": 0.0,
        "snow_cm": 0.0,
        "chance_of_rain": 10,
        "chance_of_snow": 0,
        "humidity": 60,
        "cloud": 40,
        "vis_km": 10.0,
        "gust_mph": 16.5,
        "condition_text": "Partly cloudy",
        "condition_icon": "https://cdn.weatherapi.com/weather/64x64/day/116.png",
        "is_day": true,
        "weather_time": "2026-12-20T08:00:00+05:30"
      },
      "message": null
    }
  ]
}
```

**Checkpoint `weather_status` values:** `available`, `forecast_unavailable`, `arrival_time_missing`, `api_error`, `configuration_error`.

**Caching Strategy:** Uses Django's built-in `LocMemCache` (no Redis required) keyed by rounded coordinate grid cell (`~1.1 km` precision) and required forecast `days`, plus per-request deduplication so checkpoints in the same grid cell share one upstream API call.

### `POST /api/risk/route/` (Phase 5 — Weather Risk Assessment Engine)

Evaluates driving risk independently of WeatherAPI by consuming normalized Phase 4 checkpoint weather data and the truck's actual load weight in pounds (`load_weight_lbs`). Does not make external API calls.

#### Risk Classification Thresholds (evaluated without pre-rounding)

| Hazard | Low | Moderate | High | Severe | No Travel |
| --- | --- | --- | --- | --- | --- |
| **Wind (mph)** | `< 25` | `25 – <35` | `35 – <45` | `45 – <55` | `>= 55` |
| **Rain (in/hr)** | `< 0.10` | `0.10 – 0.25` | `> 0.25 – 0.50` | `> 0.50 – 1.00` | `> 1.00` |
| **Snow (in/hr)** | `< 0.5` | `0.5 – 1.0` | `> 1.0 – 2.0` | `> 2.0 – 3.0` | `> 3.0` |

Exact unit conversions are applied only when the source unit is explicitly known (`snow_cm / 2.54`, `precip_mm / 25.4`, `wind_kph / 1.609344`). Snowfall intensity is never inferred from `condition_text`.

#### Load-Weight Wind Rules (`backend/apps/risk_engine/services/load_risk_rules.py`)

- **Wind >= 55 mph:** `No Travel` for every load weight.
- **Wind 45–54 mph AND load > 30,000 lb:** Escalated to `No Travel`.
- **Wind 35–44 mph AND load > 40,000 lb:** Escalated to `Severe`.
- Rain and snow thresholds are applied independently of load weight.

Severity order: `Low < Moderate < High < Severe < No Travel`.

#### Missing Weather Handling

- If `weather_status != "available"`, `weather` is `null`, or all three measurements are `null`, the checkpoint returns `risk_status: "unavailable"` with `final_risk: null` and is **never** counted as `Low`.
- If only 1–2 measurements are available, the checkpoint returns `risk_status: "partial"`, computes risk from the available measurements only, and explicitly lists `missing_measurements`.

#### Example Request

```json
{
  "route_id": "route-1",
  "load_weight_lbs": 42000,
  "checkpoints": [
    {
      "checkpoint_id": "cp-001",
      "distance_from_start_miles": 0,
      "estimated_arrival_time": "2026-12-20T08:30:00+05:30",
      "weather_status": "available",
      "weather": { "wind_mph": 40, "precip_in": 0.05, "snowfall_in_per_hour": 0.0 }
    },
    {
      "checkpoint_id": "cp-002",
      "distance_from_start_miles": 25,
      "estimated_arrival_time": "2026-12-20T09:30:00+05:30",
      "weather_status": "available",
      "weather": { "wind_mph": 47, "precip_in": 0.12, "snowfall_in_per_hour": 0.0 }
    }
  ]
}
```

#### Example Response — `HTTP 200 OK`

```json
{
  "success": true,
  "route_id": "route-1",
  "load_weight_lbs": 42000,
  "risk_summary": {
    "total_checkpoints": 2,
    "assessed_checkpoints": 2,
    "partial_checkpoints": 0,
    "unavailable_checkpoints": 0,
    "low": 0,
    "moderate": 0,
    "high": 0,
    "severe": 1,
    "no_travel": 1,
    "highest_risk": "no_travel",
    "distance_exposure_miles": { "low": 0.0, "moderate": 0.0, "high": 0.0, "severe": 12.5, "no_travel": 12.5, "unavailable": 0.0 },
    "total_distance_miles": 25.0,
    "distance_note": "Estimated risk-exposure distance allocated across route checkpoints using midpoint segments derived from actual checkpoint distances."
  },
  "checkpoints": [
    {
      "checkpoint_id": "cp-001",
      "risk_status": "assessed",
      "wind_risk": "high",
      "rain_risk": "low",
      "snow_risk": "low",
      "load_adjustment": "severe",
      "final_risk": "severe",
      "missing_measurements": [],
      "estimated_risk_exposure_miles": 12.5
    }
  ]
}
```

#### Running Phase 5 Tests

```powershell
cd backend
.\venv\Scripts\Activate.ps1
python manage.py check
python manage.py makemigrations --check --dry-run
python manage.py test apps.risk_engine
python manage.py test
```

### `POST /api/recommendations/` (Phase 6 — Intelligent Route Recommendation Engine)

Deterministically compares all alternative routes from Phase 5 without calling external APIs or AI/LLM models. Preserves every route in the response so users can inspect eligible, ineligible, insufficient-data, and failed routes side by side.

#### Eligibility Rules & Coverage Threshold

- **Minimum weather coverage:** `80.0%` (`assessed_checkpoints / total_checkpoints * 100`).
- `invalid_route_data`: Missing/failed `risk_summary`, zero checkpoints, invalid distance/duration, or inconsistent exposure totals (outside `0.5 mi` tolerance of `distance_miles`).
- `insufficient_weather_data`: Coverage `< 80.0%` (including `0%`). Never recommended as safe.
- `ineligible`: Meets coverage, but contains **any** `No Travel` exposure (`no_travel > 0` or `no_travel_miles > 0`). Never recommended as safe.
- `eligible`: Valid route data, `>= 80.0%` weather coverage, and **zero** `No Travel` exposure.

#### Strict Lexicographic Comparison Priority

Among eligible routes (and when selecting an informational-only least-risk alternative for `no_safe_route`):

1. Lower `No Travel` exposure miles
2. Lower `Severe` exposure miles
3. Lower `High` exposure miles
4. Lower `average_assessed_risk` across assessed miles only (`Low=1`, `Moderate=2`, `High=3`, `Severe=4`, `No Travel=5`; unavailable miles excluded so missing weather never improves a route's score)
5. Shorter `duration_seconds`
6. Higher weather `coverage_percentage`
7. Deterministic tie-break (`route_order`, then `route_id`)

#### Recommendation Statuses

| Status | Meaning | `recommended_route_id` | `informational_alternative_route_id` |
| --- | --- | --- | --- |
| `recommended` | At least one eligible route exists | Winning route ID | `null` |
| `no_safe_route` | Zero safe routes, at least one route meets `>=80%` coverage with `No Travel` | `null` | Least-risk `No Travel` route (**not safe**) |
| `insufficient_weather_data` | No route meets `>=80%` coverage | `null` | `null` |
| `invalid_route_data` | All supplied routes are invalid (note: if all routes have `risk_summary: null`, returns HTTP `400`) | `null` | `null` |

#### Example Request

```json
{
  "routes": [
    {
      "route_id": "route_1",
      "route_order": 1,
      "distance_miles": 100.0,
      "duration_seconds": 7200,
      "summary_label": "NH 154",
      "distance_text": "161 km",
      "duration_text": "2 hrs",
      "risk_summary": {
        "total_checkpoints": 5,
        "assessed_checkpoints": 5,
        "partial_checkpoints": 0,
        "unavailable_checkpoints": 0,
        "low": 2,
        "moderate": 2,
        "high": 1,
        "severe": 0,
        "no_travel": 0,
        "highest_risk": "high",
        "distance_exposure_miles": { "low": 40.0, "moderate": 40.0, "high": 20.0, "severe": 0.0, "no_travel": 0.0, "unavailable": 0.0 },
        "total_distance_miles": 100.0
      }
    },
    {
      "route_id": "route_2",
      "route_order": 2,
      "distance_miles": 105.0,
      "duration_seconds": 8100,
      "summary_label": "NH 503",
      "distance_text": "169 km",
      "duration_text": "2 hrs 15 mins",
      "risk_summary": {
        "total_checkpoints": 5,
        "assessed_checkpoints": 5,
        "partial_checkpoints": 0,
        "unavailable_checkpoints": 0,
        "low": 5,
        "moderate": 0,
        "high": 0,
        "severe": 0,
        "no_travel": 0,
        "highest_risk": "low",
        "distance_exposure_miles": { "low": 105.0, "moderate": 0.0, "high": 0.0, "severe": 0.0, "no_travel": 0.0, "unavailable": 0.0 },
        "total_distance_miles": 105.0
      }
    }
  ]
}
```

#### Example Response — `HTTP 200 OK`

```json
{
  "success": true,
  "recommendation_status": "recommended",
  "recommended_route_id": "route_2",
  "informational_alternative_route_id": null,
  "deciding_criterion": "high_risk_exposure",
  "min_coverage_threshold_percent": 80.0,
  "routes": [
    { "route_id": "route_1", "eligibility": "eligible", "average_assessed_risk": 1.8 },
    { "route_id": "route_2", "eligibility": "eligible", "average_assessed_risk": 1.0 }
  ],
  "explanation": "Route 2 is recommended because it has lower High-risk exposure (0.0 vs 20.0 mi) despite adding 15 min of estimated travel time compared with Route 1.",
  "disclaimer": "Recommendations are deterministic decision support and not a guarantee of road safety."
}
```

#### Failed Route Handling

If a subset of routes fails Phase 5 risk assessment (`risk_summary: null`), the frontend still sends all routes so failed routes appear as `invalid_route_data` while valid routes are compared normally. If all routes fail Phase 5 risk assessment, the frontend displays an explicit error without calling `POST /api/recommendations/`, and the API itself rejects requests where every route has `risk_summary: null` with HTTP `400`.

#### Running Phase 6 Tests

```powershell
cd backend
.\venv\Scripts\Activate.ps1
python manage.py check
python manage.py makemigrations --check --dry-run
python manage.py test apps.recommendations
python manage.py test
```

### `POST /api/weather/route-forecast/` (Phase 7 — Weather Heatmap & 0–48 Hour Forecast Visualization)

Retrieves normalized hourly weather along a route for `departure_datetime + forecast_offset_hours` (`0..48`). Keeps the forecast horizon strictly separate from each checkpoint's proportional `estimated_arrival_time`, preserves the departure timezone offset, reuses cached multi-day coordinate-grid WeatherAPI payloads across slider movements, and never substitutes current weather for missing future hours.

#### Weather Heatmap & Risk Color Scale

- **Low:** Green (`#16A34A`)
- **Moderate:** Yellow (`#EAB308`)
- **High:** Orange (`#F97316`)
- **Severe:** Red (`#DC2626`)
- **No Travel:** Dark Red (`#7F1D1D`)
- **Unavailable:** Grey (`#94A3B8`) — missing forecast data is never mapped to Low risk.

The heatmap renders color-coded polyline corridor segments strictly following the decoded road geometry plus adaptive translucent radial circles around checkpoints on the selected route.

#### Forecast Slider (0–48 Hours)

- Range `0..48` hours in 1-hour increments (default `0h`), with `-1h`/`+1h` step buttons and quick jumps (`+0h`, `+12h`, `+24h`, `+36h`, `+48h`).
- Displays the selected date, local time, and timezone offset.
- Debounces uncached requests (`200 ms`), cancels stale asynchronous responses, and caches both forecast weather and Phase 5 risk results per `(route, departure, offset[, load])` in client memory so scrubbing cached hours is instant.

#### Example Request

```json
{
  "route_id": "route_1",
  "departure_datetime": "2026-12-20T08:00:00+05:30",
  "forecast_offset_hours": 12,
  "checkpoints": [
    {
      "checkpoint_id": "route_1_cp_001",
      "latitude": 32.1109,
      "longitude": 76.5363,
      "distance_from_start_miles": 0.0,
      "estimated_arrival_time": "2026-12-20T08:00:00+05:30"
    }
  ]
}
```

#### Example Response — `HTTP 200 OK`

```json
{
  "success": true,
  "route_id": "route_1",
  "departure_datetime": "2026-12-20T08:00:00+05:30",
  "forecast_offset_hours": 12,
  "forecast_time": "2026-12-20T20:00:00+05:30",
  "cache_hits": 1,
  "upstream_calls": 0,
  "weather_summary": {
    "total_checkpoints": 1,
    "available": 1,
    "unavailable": 0,
    "max_wind_mph": 18.0,
    "max_wind_kph": 29.0,
    "max_precip_mm": 0.0,
    "max_snow_cm": 0.0,
    "overview": "Mostly clear across 1 of 1 checkpoints."
  },
  "checkpoints": [
    {
      "checkpoint_id": "route_1_cp_001",
      "latitude": 32.1109,
      "longitude": 76.5363,
      "distance_from_start_miles": 0.0,
      "estimated_arrival_time": "2026-12-20T08:00:00+05:30",
      "forecast_time": "2026-12-20T20:00:00+05:30",
      "weather_status": "available",
      "weather": {
        "temperature_c": 14.0,
        "wind_mph": 18.0,
        "precip_mm": 0.0,
        "precip_in": 0.0,
        "snow_cm": 0.0,
        "condition_text": "Clear",
        "weather_time": "2026-12-20T20:00:00+05:30"
      },
      "message": null
    }
  ]
}
```

#### Running Phase 7 Tests

```powershell
cd backend
.\venv\Scripts\Activate.ps1
python manage.py check
python manage.py makemigrations --check --dry-run
python manage.py test apps.weather.tests.test_route_forecast
python manage.py test
```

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
| `POST /api/weather/route/` or `route-forecast/` returns `503` | Missing `WEATHERAPI_KEY` on server | Set `WEATHERAPI_KEY` in `backend/.env` and restart Django. |
| `POST /api/weather/route-forecast/` returns `400` | Missing/naive `departure_datetime`, offset outside `0..48`, float/boolean offset, or invalid coordinates | Send a timezone-aware ISO-8601 `departure_datetime`, integer `forecast_offset_hours` in `0..48`, and valid unique checkpoints. |
| Checkpoints show `forecast_unavailable` | Arrival/forecast time outside provider horizon or plan limit | WeatherAPI free tier supports ~3 days hourly (`forecast.json` max 14 days on paid plans); past dates and out-of-range hours are never substituted with current weather. |
| `POST /api/risk/route/` returns `400` | Invalid or missing `load_weight_lbs` / checkpoint data | Supply a positive numeric `load_weight_lbs` and 1–200 unique checkpoints. |
| `POST /api/recommendations/` returns `400` | Duplicate `route_id`, negative values, exposure mismatch (`>0.5 mi`), or all routes have `risk_summary: null` | Ensure unique route IDs, non-negative metrics, consistent Phase 5 exposure totals, and at least one assessed route summary. |
| Autocomplete dropdown stays empty | `Places API (New)` disabled on browser key | Enable **Places API (New)** on `VITE_GOOGLE_MAPS_API_KEY` or type locations manually. |

---

## Phase 7 Scope & Known Limitations

- **Active in Phase 7:** Risk-colored corridor weather heatmap along the selected route, adaptive checkpoint circles, interactive `0–48h` forecast timeline slider, `POST /api/weather/route-forecast/` with multi-day coordinate-grid cache reuse, client-side memoization, explicit `"Forecast Unavailable"` handling (grey), and checkpoint details showing both `Estimated arrival` and `Forecast viewed (+Xh)`.
- **Forecast Availability Limitation:** WeatherAPI `forecast.json` covers up to 14 days (typically ~3 days hourly on free plans). If `departure_datetime + offset` falls outside the provider's actual horizon or in the past, checkpoints are marked `forecast_unavailable` (grey) and never substituted with current weather.
- **ETA & Exposure Approximation:** Checkpoint arrival times use proportional interpolation, and distance-exposure values use midpoint segments derived from actual checkpoint distances.
- **Decision-Support Disclaimer:** Recommendations and risk heatmaps are deterministic decision support and not a guarantee of road safety. Drivers remain responsible for verifying official advisories, closures, and real-time road conditions.
- **Known Limitation (`DRIVE` Mode):** Google Routes API `DRIVE` mode computes standard passenger-vehicle routes and **does not validate commercial truck height, width, weight, axle, bridge clearance, or hazmat road restrictions**.
- **Deferred Beyond Phase 7:** Live traffic prediction, commercial truck restriction validation, automatic rerouting, and external AI/LLM recommendations.
