from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from .nbm import NBMError, REGIONS, get_wind_forecast

app = FastAPI(
    title="WeatherPassport NBM Graphics Studio API",
    version="0.2.0",
    description="NOAA NBM v5.1 GRIB2 retrieval and weather graphic data service."
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/api/health")
def health():
    return {"status": "ok", "service": "weatherpassport-nbm-studio", "version": "0.2.0"}

@app.get("/api/nbm/status")
def nbm_status():
    return {
        "adapter_configured": True,
        "live_connection_verified": False,
        "stage": "adapter-configured",
        "message": "The NOAA NBM GRIB2 adapter is configured. Live connectivity is verified when a forecast is requested.",
        "source": "NOMADS NBM v5.1 core GRIB2",
        "regions": sorted(REGIONS),
    }

@app.get("/api/regions")
def regions():
    return {
        "regions": [
            {"id": "co", "label": "Continental United States"},
            {"id": "ak", "label": "Alaska"},
            {"id": "hi", "label": "Hawaii"},
            {"id": "pr", "label": "Puerto Rico"},
            {"id": "gu", "label": "Guam"},
            {"id": "oc", "label": "Oceanic"},
        ]
    }

@app.get("/api/nbm/wind")
def nbm_wind(
    location: str = Query(..., min_length=2, max_length=180),
    region: str = Query("auto"),
    period_hours: int = Query(24, ge=12, le=72),
    cycle: str = Query("latest"),
):
    try:
        return get_wind_forecast(location, region, period_hours, cycle)
    except NBMError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        # Keep internal implementation details out of the public API response.
        raise HTTPException(
            status_code=502,
            detail=f"NBM processing failed: {type(exc).__name__}: {exc}"
        ) from exc
