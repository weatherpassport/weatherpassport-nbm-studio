# WeatherPassport NBM Graphics Studio

Initial browser-based application scaffold for a multi-region NOAA National Blend of Models (NBM) weather-graphics generator.

## Current milestone

This is **Milestone 2: NOAA NBM v5.1 wind-data adapter and browser graphic generator**.

Implemented:
- Browser application shell (React + Vite).
- WeatherPassport palette and supplied transparent logo.
- Optional logo toggle.
- All six surface-wind NBM regional domains: CONUS, Alaska, Hawaii, Puerto Rico, Guam, and Oceanic.
- Wind/gust graphic mode selected by default.
- 1080 × 1350 portrait export canvas setting.
- Location, forecast cycle, and forecast-window controls.
- Responsive wind chart preview with clearly labelled illustrative sample data until live NBM retrieval succeeds.
- FastAPI backend with NOAA NOMADS NBM v5.1 core GRIB2 adapter.
- Automatic discovery of a complete NBM cycle for the selected domain and forecast period.
- NOMADS GRIB filter requests for 10-m wind and gust fields around the selected point.
- ecCodes GRIB2 decoding and nearest-grid-point extraction.
- Wind units converted to mph, with UTC and local valid times when timezone lookup is available.
- PNG export at 1080 × 1350.
- Explicit source, model-cycle, region, and nearest-grid-point provenance.

Not yet implemented:
- Additional weather variables (temperature, precipitation, dew point, visibility, snow).
- Production caching, retry/backoff, and monitoring suitable for public deployment.
- Full end-to-end validation against a manually inspected sample GRIB2 file.

**Important:** The chart values in this first milestone are demonstration values only. They are not NBM forecasts and must not be published as forecast information.

## Requirements

- Node.js 20+
- Python 3.10+

## Run the frontend

```bash
cd frontend
npm install
npm run dev
```

Open the local URL printed by Vite (normally http://localhost:5173).

## Run the backend

In a second terminal:

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux:
source .venv/bin/activate
pip install -r requirements.txt
# ecCodes native libraries are installed by the Python eccodes wheel on supported platforms.
uvicorn app.main:app --reload --port 8000
```

Backend health: http://localhost:8000/api/health

## Project structure

```text
weatherpassport-nbm-studio/
  assets/
    weatherpassport-logo.png
  frontend/
    public/weatherpassport-logo.png
    src/App.jsx
    src/main.jsx
    src/styles.css
    index.html
    package.json
    vite.config.js
  backend/
    app/main.py
    requirements.txt
```

## Run and test the live NBM connection

1. Start the backend and frontend as described above.
2. Enter a place name (e.g. `Charlotte, NC`) or coordinates (`35.2271, -80.8431`).
3. Keep NBM domain on `Automatic` or select a domain explicitly.
4. Choose a forecast period and click **Generate from live NBM**.
5. The API discovers a complete cycle, queries NOMADS for each forecast hour, decodes the GRIB2 subset, and returns wind/gust values in mph.
6. Check the displayed model cycle and nearest-grid-point distance before using the graphic.
7. Export the graphic as a 1080 × 1350 PNG.

## Important operational notes

- NBM forecasts are guidance, not observations. Verify the cycle, valid times, units, and nearest-grid-point distance before publication.
- NOMADS is a public operational service. Requests are deliberately sequential and cached in-process for 15 minutes to limit repeat traffic.
- Place-name geocoding uses Nominatim/OpenStreetMap; coordinate input avoids the geocoder.
- The initial GRIB adapter requests only the 10-m `WIND` and `GUST` fields for a small point-centered subregion. It does not download the full regional master GRIB2 files.
- The sample values are never represented as live data; the demonstration watermark remains until the API returns a verified series.

### Regional coverage note

The surface-wind endpoint supports the six NBM regional domains: CONUS (`co`), Alaska (`ak`), Hawaii (`hi`), Puerto Rico (`pr`), Guam (`gu`), and Oceanic (`oc`). NOAA's Global core domain is a separate upper-air product at pressure levels and is not included in this 10-m surface wind/gust workflow.
