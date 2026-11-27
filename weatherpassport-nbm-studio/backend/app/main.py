from datetime import datetime
from xml.etree import ElementTree as ET

import requests
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(
    title="WeatherPassport XML Forecast Graphics API",
    version="1.0.0",
    description="NWS DWML forecast XML retrieval and parsing for WeatherPassport graphics."
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

DEFAULT_LAT = 37.2781
DEFAULT_LON = -80.0014
NWS_URL = "https://forecast.weather.gov/MapClick.php"

@app.get("/api/health")
def health():
    return {"status": "ok", "service": "weatherpassport-xml-forecast-studio", "version": "1.0.0"}

@app.get("/api/dwml")
def dwml_forecast(
    lat: float = Query(DEFAULT_LAT, ge=-90, le=90),
    lon: float = Query(DEFAULT_LON, ge=-180, le=180),
):
    params = {"lat": lat, "lon": lon, "FcstType": "digitalDWML"}
    try:
        response = requests.get(
            NWS_URL, params=params, timeout=(10, 35),
            headers={"User-Agent": "WeatherPassport Travel Weather Insights (forecast graphics)"}
        )
        response.raise_for_status()
        root = ET.fromstring(response.content)
    except requests.RequestException as exc:
        raise HTTPException(status_code=502, detail=f"NWS forecast retrieval failed: {exc}") from exc
    except ET.ParseError as exc:
        raise HTTPException(status_code=502, detail="NWS response could not be parsed as DWML XML.") from exc

    def text_of(parent, tag):
        node = parent.find(tag)
        return node.text.strip() if node is not None and node.text else None

    location = root.find(".//location")
    point = location.find("point") if location is not None else None
    area = text_of(location, "area-description") if location is not None else "Forecast location"
    lat_value = float(point.get("latitude", lat)) if point is not None else lat
    lon_value = float(point.get("longitude", lon)) if point is not None else lon
    elevation = point.get("elevation") if point is not None else None

    layouts = {}
    for layout in root.findall(".//time-layout"):
        key = text_of(layout, "layout-key")
        starts = [n.text for n in layout.findall("start-valid-time") if n.text]
        ends = [n.text for n in layout.findall("end-valid-time") if n.text]
        if key:
            layouts[key] = {"starts": starts, "ends": ends}

    series = {}
    for element in root.findall(".//parameters/*"):
        name = element.tag.split("}")[-1]
        attrs = dict(element.attrib)
        parameter_type = attrs.get("type", "")
        # DWML repeats element names (temperature, wind-speed); type is the discriminator.
        series_key = name
        if name == "temperature" and parameter_type in {"dew point", "wind chill"}:
            series_key = parameter_type
        elif name == "wind-speed":
            series_key = "wind-gust" if parameter_type == "gust" else "wind-speed"
        layout_key = attrs.get("time-layout")
        layout = layouts.get(layout_key, {})
        values = []
        for value in list(element):
            tag = value.tag.split("}")[-1]
            if tag not in {"value", "hourly-value"}:
                continue
            raw = value.text.strip() if value.text else None
            try:
                numeric = float(raw) if raw is not None else None
                if numeric is not None and not (numeric == numeric and abs(numeric) < 1e20):
                    numeric = None
            except (ValueError, TypeError):
                numeric = None
            values.append(numeric)
        if values:
            series[series_key] = {
                "attributes": attrs,
                "times": layout.get("starts", []),
                "values": values,
            }

    metadata = {}
    for product in root.findall(".//product"):
        metadata.update(product.attrib)
    return {
        "status": "ok",
        "source": "National Weather Service digital DWML forecast XML",
        "source_url": response.url,
        "retrieved_at": datetime.utcnow().isoformat(timespec="seconds") + "Z",
        "product_metadata": metadata,
        "location": {
            "label": area,
            "latitude": lat_value,
            "longitude": lon_value,
            "elevation_msl": float(elevation) if elevation else None,
        },
        "forecast_time_layouts": layouts,
        "series": series,
    }
