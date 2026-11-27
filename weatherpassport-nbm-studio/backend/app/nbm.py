"""NOAA NBM v5 GRIB2 retrieval and point extraction.

Uses NOMADS' GRIB filter so the application downloads only 10-m wind and
10-m gust fields for a small area around the requested forecast point.
"""
from __future__ import annotations

import io
import math
import os
import re
import threading
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from typing import Any
from zoneinfo import ZoneInfo

import requests
from eccodes import (
    codes_get,
    codes_grib_find_nearest,
    codes_grib_new_from_file,
    codes_release,
)

NOMADS_ROOT = "https://nomads.ncep.noaa.gov/pub/data/nccf/com/blend/prod"
FILTER_URL = "https://nomads.ncep.noaa.gov/cgi-bin/filter_blend.pl"
REGIONS = {"co", "ak", "hi", "pr", "gu", "oc"}
REGION_LABELS = {
    "co": "CONUS", "ak": "Alaska", "hi": "Hawaii",
    "pr": "Puerto Rico", "gu": "Guam", "oc": "Oceanic",
}
HTTP = requests.Session()
HTTP.headers.update({"User-Agent": os.getenv("WEATHERPASSPORT_USER_AGENT", "WeatherPassport-NBM-Graphics-Studio/0.2")})
CACHE: dict[str, tuple[float, bytes]] = {}
CACHE_LOCK = threading.Lock()
CACHE_TTL_SECONDS = 15 * 60
GEOCODE_CACHE: dict[str, dict[str, Any]] = {}
GEOCODE_LOCK = threading.Lock()
REQUEST_TIMEOUT = (10, 45)


class NBMError(RuntimeError):
    """Expected error while discovering, downloading, or decoding NBM data."""


def _cached_get(url: str, params: dict[str, str] | None = None) -> requests.Response:
    return HTTP.get(url, params=params, timeout=REQUEST_TIMEOUT)


def geocode_location(location: str) -> dict[str, Any]:
    """Resolve a city/place string or a 'latitude, longitude' pair."""
    raw = location.strip()
    if not raw:
        raise NBMError("Enter a city, ZIP code, airport, or latitude/longitude.")

    pair = re.fullmatch(
        r"\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*", raw
    )
    if pair:
        lat, lon = float(pair.group(1)), float(pair.group(2))
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            raise NBMError("The latitude/longitude is outside valid geographic limits.")
        return {"label": f"{lat:.4f}, {lon:.4f}", "latitude": lat,
                "longitude": lon, "geocoder": "Coordinates supplied by user"}

    key = raw.casefold()
    with GEOCODE_LOCK:
        cached = GEOCODE_CACHE.get(key)
    if cached:
        return cached

    # Nominatim is used only for the one-time place lookup; forecast data
    # itself comes directly from NOAA/NCEP NOMADS.
    try:
        response = _cached_get(
            "https://nominatim.openstreetmap.org/search",
            {"q": raw, "format": "jsonv2", "limit": "1", "addressdetails": "1"},
        )
        response.raise_for_status()
        results = response.json()
    except requests.RequestException as exc:
        raise NBMError(f"Location lookup failed: {exc}") from exc

    if not results:
        raise NBMError(f"Could not find '{raw}'. Try a more specific city or ZIP code.")
    result = results[0]
    resolved = {
        "label": result.get("display_name", raw),
        "latitude": float(result["lat"]),
        "longitude": float(result["lon"]),
        "geocoder": "© OpenStreetMap contributors",
    }
    with GEOCODE_LOCK:
        GEOCODE_CACHE[key] = resolved
    return resolved


def infer_region(lat: float, lon: float) -> str:
    """Infer an NBM domain for common land locations."""
    if 17.0 <= lat <= 20.5 and -69.5 <= lon <= -64.0:
        return "pr"
    if 17.5 <= lat <= 23.5 and -162.5 <= lon <= -153.0:
        return "hi"
    if 12.0 <= lat <= 22.5 and 143.0 <= lon <= 146.5:
        return "gu"
    if 50.0 <= lat <= 73.5 and -180.0 <= lon <= -129.0:
        return "ak"
    if 24.0 <= lat <= 50.5 and -126.0 <= lon <= -65.0:
        return "co"
    # Oceanic is the fallback domain for points outside the named land grids.
    return "oc"


def _forecast_hours(period_hours: int) -> list[int]:
    # NBM 10-m wind/gust guidance is hourly through 48 h, then 3-hourly.
    # Forecast availability still varies by region and cycle; discovery checks
    # the actual file listing rather than assuming every step exists.
    hours = list(range(1, min(period_hours, 48) + 1))
    if period_hours > 48:
        hours.extend(range(51, period_hours + 1, 3))
    return hours


def _cycle_candidates(cycle: str) -> list[datetime]:
    now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    candidates: list[datetime] = []
    for back in range(0, 49):
        candidate = now - timedelta(hours=back)
        if cycle != "latest" and candidate.strftime("%H") != cycle:
            continue
        candidates.append(candidate)
    return candidates


def _available_forecast_hours(init: datetime, region: str) -> set[int]:
    day = init.strftime("%Y%m%d")
    hh = init.strftime("%H")
    url = f"{NOMADS_ROOT}/blend.{day}/{hh}/core/"
    try:
        response = _cached_get(url)
    except requests.RequestException:
        return set()
    if response.status_code != 200:
        return set()
    pattern = re.compile(
        rf"blend\.t{hh}z\.core\.f(\d{{3}})\.{re.escape(region)}\.grib2"
    )
    return {int(match.group(1)) for match in pattern.finditer(response.text)}


def discover_cycle(region: str, period_hours: int, cycle: str = "latest") -> tuple[datetime, list[int]]:
    if region not in REGIONS:
        raise NBMError(f"Unsupported NBM region: {region}")
    if cycle != "latest" and not re.fullmatch(r"(?:[01]\d|2[0-3])", cycle):
        raise NBMError("Cycle must be 'latest' or a UTC hour from 00 through 23.")

    forecast_hours = _forecast_hours(period_hours)
    for init in _cycle_candidates(cycle):
        available = _available_forecast_hours(init, region)
        if forecast_hours and all(hour in available for hour in forecast_hours):
            return init, forecast_hours

    raise NBMError(
        f"No complete NBM {REGION_LABELS[region]} cycle was found for the "
        f"{period_hours}-hour request. NOAA files may still be arriving; "
        "try again shortly or select a shorter forecast period."
    )


def _to_mph(value: float, units: str) -> float:
    u = (units or "").lower().replace(" ", "")
    if "m/s" in u or "m*s**-1" in u or "ms**-1" in u or u in {"m.s-1", "ms-1", "ms^-1"}:
        return value * 2.2369362921
    if "km/h" in u or "kmh-1" in u:
        return value * 0.6213711922
    if "knot" in u or u in {"kt", "kts"}:
        return value * 1.150779448
    if "mph" in u:
        return value
    # NBM WIND/GUST GRIB2 fields are normally encoded in m s-1.
    raise NBMError(f"Unrecognized wind units from GRIB2: '{units}'.")


def _safe_get(gid: Any, key: str, default: Any = None) -> Any:
    try:
        return codes_get(gid, key)
    except Exception:
        return default


def _classify_message(gid: Any) -> str | None:
    """Classify only the explicit NBM 10-m wind and gust parameters."""
    short_name = str(_safe_get(gid, "shortName", "")).strip().lower()
    name = str(_safe_get(gid, "name", "")).strip().lower()
    level_type = str(_safe_get(gid, "typeOfLevel", "")).strip().lower()
    level = _safe_get(gid, "level")
    # NOMADS filter requested 10 m above ground; validate metadata as well.
    if level_type not in {"heightaboveground", "height_above_ground"} or level != 10:
        return None
    if short_name in {"gust", "10fg"} or "wind gust" in name:
        return "gust"
    if short_name in {"wind", "ws", "10si"} or name in {"wind speed", "10 metre wind speed"}:
        return "sustained"
    return None

def _extract_point(grib_bytes: bytes, latitude: float, longitude: float) -> dict[str, Any]:
    if not grib_bytes.startswith(b"GRIB"):
        excerpt = grib_bytes[:180].decode("utf-8", errors="replace")
        raise NBMError(f"NOMADS did not return a GRIB2 file. Server response: {excerpt}")

    found: dict[str, dict[str, Any]] = {}
    # ecCodes requires a real Python file handle; BytesIO and temporary wrappers
    # do not provide the FILE* binding expected by this API.
    with tempfile.NamedTemporaryFile(suffix=".grib2") as temp_file:
        temp_file.write(grib_bytes)
        temp_file.flush()
        with open(temp_file.name, "rb") as grib_stream:
            while True:
                gid = codes_grib_new_from_file(grib_stream)
                if gid is None:
                    break
                try:
                    kind = _classify_message(gid)
                    if not kind:
                        continue
                    level = _safe_get(gid, "level")
                    level_type = str(_safe_get(gid, "typeOfLevel", "")).lower()
                    if level is not None and level_type == "heightaboveground" and int(level) != 10:
                        continue
                    nearest = codes_grib_find_nearest(gid, latitude, longitude)
                    if not nearest:
                        continue
                    point = nearest[0]
                    value = float(point["value"])
                    if not math.isfinite(value) or abs(value) > 1.0e20:
                        continue
                    units = str(_safe_get(gid, "units", ""))
                    found[kind] = {
                        "mph": round(_to_mph(value, units), 1),
                        "raw_value": value,
                        "units": units,
                        "grid_latitude": float(point["lat"]),
                        "grid_longitude": float(point["lon"]),
                        "distance_km": round(float(point.get("distance", 0.0)), 2),
                        "short_name": str(_safe_get(gid, "shortName", "")),
                        "parameter_name": str(_safe_get(gid, "name", "")),
                    }
                finally:
                    codes_release(gid)

    if "sustained" not in found or "gust" not in found:
        details = ", ".join(
            f"{k}:{v.get('parameter_name')}" for k, v in found.items()
        ) or "no matching wind fields"
        raise NBMError(
            "The filtered GRIB2 file did not contain both 10-m wind speed "
            f"and gust fields ({details}). Check the NOAA product inventory."
        )
    return found

def _download_forecast_hour(
    init: datetime, region: str, forecast_hour: int, lat: float, lon: float
) -> dict[str, Any]:
    day, hh = init.strftime("%Y%m%d"), init.strftime("%H")
    filename = f"blend.t{hh}z.core.f{forecast_hour:03d}.{region}.grib2"
    cache_key = f"{day}/{hh}/{region}/{forecast_hour}/{lat:.3f}/{lon:.3f}"
    now = time.time()
    with CACHE_LOCK:
        cached = CACHE.get(cache_key)
        if cached and now - cached[0] < CACHE_TTL_SECONDS:
            data = cached[1]
        else:
            data = None

    if data is None:
        # A compact point-centered subset prevents downloading the full
        # multi-element, multi-gigabyte regional master files.
        params = {
            "file": filename,
            "lev_10_m_above_ground": "on",
            "var_WIND": "on",
            "var_GUST": "on",
            "subregion": "",
            "leftlon": f"{lon - 0.5:.3f}",
            "rightlon": f"{lon + 0.5:.3f}",
            "toplat": f"{min(90.0, lat + 0.5):.3f}",
            "bottomlat": f"{max(-90.0, lat - 0.5):.3f}",
            "dir": f"/blend.{day}/{hh}/core",
        }
        try:
            response = _cached_get(FILTER_URL, params)
            response.raise_for_status()
            data = response.content
        except requests.RequestException as exc:
            raise NBMError(f"NOAA download failed for {filename}: {exc}") from exc
        if not data.startswith(b"GRIB"):
            message = data[:240].decode("utf-8", errors="replace")
            raise NBMError(f"NOAA filter could not provide {filename}: {message}")
        with CACHE_LOCK:
            CACHE[cache_key] = (now, data)

    fields = _extract_point(data, lat, lon)
    return {
        "forecast_hour": forecast_hour,
        "valid_time_utc": (init + timedelta(hours=forecast_hour)).isoformat(),
        "gust_mph": fields["gust"]["mph"],
        "sustained_mph": fields["sustained"]["mph"],
        "grid_point": {
            "latitude": fields["gust"]["grid_latitude"],
            "longitude": fields["gust"]["grid_longitude"],
            "distance_km": fields["gust"]["distance_km"],
        },
        "source_file": filename,
    }


def get_wind_forecast(
    location: str,
    region: str,
    period_hours: int = 24,
    cycle: str = "latest",
) -> dict[str, Any]:
    if period_hours not in {12, 24, 48, 72}:
        raise NBMError("Forecast period must be 12, 24, 48, or 72 hours.")

    resolved = geocode_location(location)
    lat, lon = resolved["latitude"], resolved["longitude"]
    inferred = infer_region(lat, lon)
    region = region.lower()
    if region == "auto":
        region = inferred
    if region not in REGIONS:
        raise NBMError(f"Unsupported surface-wind region code: {region}. Choose CONUS, Alaska, Hawaii, Puerto Rico, Guam, or Oceanic.")
    if region != inferred and not (region == "oc" and inferred == "oc"):
        raise NBMError(
            f"The selected {REGION_LABELS[region]} domain may not cover this "
            f"location (coordinates resolve to {REGION_LABELS[inferred]}). "
            "Choose the matching region or use Auto."
        )

    init, forecast_hours = discover_cycle(region, period_hours, cycle)
    # Keep NOMADS requests sequential to avoid excessive load on NOAA servers.
    series = []
    for index, forecast_hour in enumerate(forecast_hours):
        if index:
            time.sleep(0.12)
        series.append(
            _download_forecast_hour(init, region, forecast_hour, lat, lon)
        )

    peak = max(series, key=lambda item: item["gust_mph"])
    peak_sustained = max(item["sustained_mph"] for item in series)
    tz_name = None
    try:
        from timezonefinder import TimezoneFinder
        tz_name = TimezoneFinder(in_memory=True).timezone_at(lat=lat, lng=lon)
    except Exception:
        tz_name = None

    if tz_name:
        zone = ZoneInfo(tz_name)
        for item in series:
            utc_dt = datetime.fromisoformat(item["valid_time_utc"])
            item["valid_time_local"] = utc_dt.astimezone(zone).isoformat()
            item["local_label"] = utc_dt.astimezone(zone).strftime("%I %p").lstrip("0")
    else:
        for item in series:
            item["valid_time_local"] = None
            item["local_label"] = datetime.fromisoformat(
                item["valid_time_utc"]
            ).strftime("%H:%M UTC")

    return {
        "status": "ok",
        "source": "NOAA/NCEP National Blend of Models (NBM) v5.1",
        "product": "core GRIB2",
        "region": region,
        "region_label": REGION_LABELS[region],
        "location": resolved,
        "model_cycle_utc": init.isoformat(),
        "forecast_period_hours": period_hours,
        "time_zone": tz_name or "UTC",
        "units": {"wind": "mph", "gust": "mph"},
        "summary": {
            "peak_gust_mph": peak["gust_mph"],
            "peak_gust_time_local": peak["local_label"],
            "maximum_sustained_mph": round(peak_sustained, 1),
        },
        "grid_point": peak["grid_point"],
        "geocoder_attribution": resolved.get("geocoder"),
        "data": series,
    }
