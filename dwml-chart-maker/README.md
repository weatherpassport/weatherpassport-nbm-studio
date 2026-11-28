# WeatherPassport DWML Chart Maker

Standalone browser chart maker for NWS Digital Forecast (DWML) feeds. Default feed: Roanoke area (37.2784, -79.9584). Supports 12/24/48/72/168-hour windows, wind/gust, temperature, dew point, wind chill, precipitation probability, relative humidity, and 1080 × 1350 PNG export.

## Host the page
If GitHub Pages is already enabled for this repository's main branch/root, the page is available at:
`https://weatherpassport.github.io/weatherpassport-nbm-studio/dwml-chart-maker/`
If Pages is not enabled, enable it in Settings → Pages. Do not change an existing production Pages source without checking the existing site first.

## NWS connection (one-time)
Browsers can block direct requests to NWS due to cross-origin restrictions. Deploy `worker.js` as a Cloudflare Worker. The Worker only proxies HTTPS requests to the NWS MapClick endpoint with `FcstType=digitalDWML`. Copy its workers.dev address, append `/fetch`, paste it into the chart maker's Forecast connection field, and click Save Connection. The setting is stored in that browser. No Mac server or Terminal is required.

XML file upload is available as a fallback.
