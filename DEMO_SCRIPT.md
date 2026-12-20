# Weather-Aware Truck Routing — 5–10 Minute Loom Demo Script

**Target Duration:** ~7–8 minutes  
**Tone:** Clear, calm, conversational — explain *why* each decision matters for a dispatcher or truck driver.  
**Pre-recording setup:**
1. Start the Django backend (`python manage.py runserver 8000` in `backend/`) and Vite frontend (`npm run dev` in `frontend/`).
2. Confirm `GET http://127.0.0.1:8000/api/health/` returns `200 OK` (`database: connected`).
3. Confirm `backend/.env` has valid `GOOGLE_MAPS_API_KEY` and `WEATHERAPI_KEY`, and `frontend/.env` has a browser-restricted `VITE_GOOGLE_MAPS_API_KEY`.
4. Choose a corridor with interesting terrain/weather (e.g., **Palampur, Himachal Pradesh** → **Chandigarh**, or **Denver, CO** → **Cheyenne, WY** / **Salt Lake City, UT**).
5. Open the app at `http://localhost:5173/routes` at 100% browser zoom.

---

## 1. Project Introduction & Problem Statement (~45 sec)

*(Screen: Route Planner hero/map view)*

> "Hi everyone! This is **Weather-Aware Truck Routing**, a full-stack decision-support tool I built for freight dispatchers and commercial truck drivers.
>
> Standard navigation apps optimize for shortest travel time, not for weather hazards along the way — and for a heavy truck, a 45 mph crosswind or heavy snow over a mountain pass isn't just a slowdown, it's a rollover or jackknife risk.
>
> This app solves that by pulling up to three real alternative routes, breaking each route into distance-based checkpoints, fetching hourly arrival-time weather forecasts for every point, scoring weather risk using truck load weight, and recommending the safest eligible route with clear explanations."

---

## 2. Entering Origin & Destination with Autocomplete (~40 sec)

*(Action: Type origin city, pick a suggestion from the dropdown; repeat for destination. Mention the swap button.)*

> "Let's enter an origin and destination using Google Places API (New) autocomplete. Notice how as I type, suggestions appear directly from Google Places — and when I select a suggestion, the app captures the **exact `place_id` and latitude/longitude coordinates**, not just plain text. That ensures the backend computes routes between the exact locations the user chose, avoiding ambiguous city-name matches. I can also swap origin and destination in one click if needed."

---

## 3. Generating Three Alternative Routes (~35 sec)

*(Action: Click **Find Routes** / submit form. Point out the 3 route cards and map polylines.)*

> "When I click **Find Routes**, the browser calls my Django REST backend at `POST /api/routes/`. All Google Routes API calls happen strictly server-side so the server API key is never exposed to the browser.
>
> We get up to three real alternative routes with distance, estimated duration, and encoded road geometry, drawn right on the map and summarized in our route cards below."

---

## 4. Selecting Checkpoint Intervals (~35 sec)

*(Action: Toggle **10 mi**, **25 mi**, and **50 mi** interval pills. Show checkpoint markers updating.)*

> "Next, we can choose how densely to sample each corridor: **10, 25, or 50 miles**. Behind the scenes, the backend decodes Google's polyline, computes cumulative distance using the Haversine formula, interpolates evenly spaced checkpoints along the actual road path, and preserves `START` and `DESTINATION` points without duplicates.
>
> When I pick a departure date and time using our custom calendar picker, every checkpoint also gets an interpolated estimated arrival time that preserves the departure timezone offset."

---

## 5. Entering Truck Load Weight (~35 sec)

*(Action: Show **Truck Load Weight (lbs)** input; optionally compare `25,000 lb` vs `42,000 lb`.)*

> "Here's where truck safety becomes specific to the haul. I'll enter the truck's load weight in pounds — say `42,000 lb`. High wind affects loaded trailers differently than lighter loads, so our risk engine applies isolated load-weight wind rules:
> - Wind at or above **55 mph** is always **No Travel**.
> - Wind **45–54 mph** with a load **over 30,000 lb** escalates to **No Travel**.
> - Wind **35–44 mph** with a load **over 40,000 lb** escalates to **Severe**.
>
> Changing the weight recalculates risk instantly using our deterministic backend engine — no extra WeatherAPI calls needed."

---

## 6. Viewing Weather Conditions & Clicking a Checkpoint (~45 sec)

*(Action: Click a checkpoint marker on the map to open the floating Checkpoint Details card.)*

> "Now let's click on a checkpoint right on the map. This floating card displays the exact coordinates, distance from origin, estimated arrival time, and normalized hourly forecast from WeatherAPI — temperature, wind speed, rainfall, snowfall, and condition.
>
> On the backend, WeatherAPI requests are deduplicated using a rounded coordinate grid (`~11 km` by default), cached in memory, coalesced across concurrent requests, and fetched with bounded parallelism so even dense 10-mile routes return fast without hammering provider limits."

---

## 7. Understanding Risk Levels (~40 sec)

*(Action: Point to the Risk Levels legend, checkpoint badges, and **View details** GlassCard modal on a route card.)*

> "Every checkpoint receives a clear risk rating based on wind, rain, snow, and load weight:
> - **Low** (green)
> - **Moderate** (yellow)
> - **High** (orange)
> - **Severe** (red)
> - **No Travel** (dark red)
> - **Unavailable** (grey)
>
> One crucial safety rule: **missing or unavailable weather is never treated as Low risk**. If WeatherAPI can't provide data for a checkpoint, it stays explicitly grey as **Unavailable** so a driver is never misled into thinking an unchecked road is safe."

---

## 8. Comparing Route Recommendations (~50 sec)

*(Action: Show the Recommended Route banner and Route Comparison table.)*

> "Once all routes finish risk assessment, the recommendation engine compares them deterministically using strict lexicographic priority:
> 1. Minimum 80% weather coverage required to be eligible.
> 2. Zero **No Travel** exposure to qualify as safe.
> 3. Lowest **Severe** miles, then **High** miles, then average assessed risk score, then travel duration, then coverage percentage.
>
> Notice the explanation clearly tells you *why* one route won — for example, avoiding high-risk exposure even if it adds a few extra minutes — and keeps every alternative route visible for transparency."

---

## 9. Exploring the Weather Heatmap (~35 sec)

*(Action: Zoom/pan along the selected route corridor to show the color-coded heatmap segments and checkpoint circles.)*

> "On the map itself, the selected route displays a risk-colored weather heatmap along the actual road polyline, plus translucent radial checkpoint markers. That gives dispatchers an immediate visual scan of where hazards start and end along the corridor."

---

## 10. Using the 0–48-Hour Forecast Slider (~45 sec)

*(Action: Scrub the slider through `+0h`, `+12h`, `+24h`, `+36h`, `+48h` using quick-jump buttons or step controls.)*

> "Below the map, the **0–48 hour forecast slider** lets you explore how conditions evolve relative to departure time — independently of each checkpoint's proportional ETA.
>
> Moving between hours feels nearly instant because the backend prefetches multi-day coordinate-grid payloads within provider limits, the frontend memoizes viewed hours, and any superseded in-flight request is canceled cleanly if I scrub quickly."

---

## 11. Demonstrating Unavailable Forecast Handling (~35 sec)

*(Action: Set the departure date 10–15 days out or in the past, or describe what happens beyond WeatherAPI's hourly plan limit.)*

> "To verify safe fallback behavior, if I pick a date in the past or beyond WeatherAPI's forecast horizon, the app never silently substitutes *today's* weather. Instead, those checkpoints are explicitly flagged **Forecast Unavailable** in grey, the risk engine excludes them from Low risk, and if coverage drops below 80%, the recommendation engine refuses to recommend the route as safe."

---

## 12. System Architecture & Wrap-Up (~45 sec)

*(Screen: README architecture diagram or quick overview)*

> "To wrap up, here's the stack and architecture:
> - **Frontend:** React, TypeScript, Vite, Tailwind CSS, Axios, and Google Maps JavaScript / Places API (New).
> - **Backend:** Django 5.2 with Django REST Framework and SQLite, organized into clean domain apps: `routes`, `checkpoints`, `weather`, `risk_engine`, `recommendations`, and `core`.
> - **Security:** Private `GOOGLE_MAPS_API_KEY`, `WEATHERAPI_KEY`, and Django `SECRET_KEY` stay strictly on the server; the browser only holds a referrer-restricted `VITE_GOOGLE_MAPS_API_KEY`.
> - **One important limitation:** Google Routes API `DRIVE` mode computes passenger-vehicle paths and does **not** enforce commercial truck height, weight, bridge clearance, or hazmat restrictions — so this is decision support, not a substitute for official truck-route regulations.
>
> Thanks for watching!"

---

## Quick Recording Checklist
- [ ] Microphone clear, notifications muted, browser extensions hidden.
- [ ] Both backend (`8000`) and frontend (`5173`) running with no console errors.
- [ ] Never display `.env` files or API keys on screen!
- [ ] Demonstrate autocomplete, 3 routes, interval toggle (`10`/`25`/`50 mi`), load weight escalation, clicked checkpoint card, route **View details** modal, recommendation banner, heatmap, `0–48h` slider, and unavailable forecast handling.
