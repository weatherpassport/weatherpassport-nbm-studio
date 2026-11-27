import { useMemo, useRef, useState } from 'react'
import { Activity, ArrowDownToLine, Cloud, Compass, Eye, Gauge, MapPin, RefreshCw, Wind } from 'lucide-react'
import { toPng } from 'html-to-image'
const API_BASE = 'https://weatherpassport-nbm-api.onrender.com'
const STUDIO_VERSION = '0.3.0'


const sample = [
  { t: '2 PM', gust: 38, sustained: 18 }, { t: '3 PM', gust: 39, sustained: 19 },
  { t: '4 PM', gust: 40, sustained: 18 }, { t: '5 PM', gust: 41, sustained: 20 },
  { t: '6 PM', gust: 39, sustained: 19 }, { t: '7 PM', gust: 37, sustained: 18 },
  { t: '8 PM', gust: 36, sustained: 18 }, { t: '9 PM', gust: 35, sustained: 18 },
  { t: '10 PM', gust: 34, sustained: 17 }, { t: '11 PM', gust: 32, sustained: 17 },
  { t: '12 AM', gust: 31, sustained: 16 }, { t: '1 AM', gust: 29, sustained: 15 },
  { t: '2 AM', gust: 27, sustained: 14 }, { t: '3 AM', gust: 25, sustained: 13 },
  { t: '4 AM', gust: 23, sustained: 12 }, { t: '5 AM', gust: 22, sustained: 11 }
]

function WindChart({ data }) {
  const max = Math.max(50, ...data.map(d => d.gust))
  const chartH = 250
  const barW = data.length > 36 ? 12 : data.length > 28 ? 16 : data.length > 18 ? 20 : 26
  const gap = data.length > 36 ? 4 : data.length > 28 ? 5 : data.length > 18 ? 7 : 9
  const width = data.length * (barW + gap) + 30
  const labelEvery = data.length > 36 ? 6 : data.length > 24 ? 4 : data.length > 18 ? 3 : 2
  return <div className="chart-scroll">
    <svg viewBox={`0 0 ${width} 320`} role="img" aria-label="Hourly NBM wind gust and sustained wind chart">
      {[10,20,30,40,50].map(v => {
        const y = chartH - (v / max) * chartH + 10
        return <g key={v}><line x1="0" x2={width} y1={y} y2={y} className="gridline"/><text x="0" y={y-5} className="axis-label">{v}</text></g>
      })}
      {data.map((d,i) => {
        const x = 24 + i * (barW + gap)
        const gustH = d.gust / max * chartH
        const sustainedH = d.sustained / max * chartH
        return <g key={`${d.t}-${i}`}>
          <rect x={x} y={chartH + 10 - gustH} width={barW} height={gustH} rx="3" fill="#5FA5E9"/>
          <rect x={x} y={chartH + 10 - sustainedH} width={barW} height={sustainedH} rx="2" fill="#184782"/>
          {i % labelEvery === 0 && <text x={x + barW/2} y="286" textAnchor="middle" className="axis-label">{d.t}</text>}
          {d.gust === Math.max(...data.map(v=>v.gust)) && <text x={x+barW/2} y={chartH + 2 - gustH} textAnchor="middle" className="peak-label">{d.gust}</text>}
        </g>
      })}
    </svg>
  </div>
}

export default function App() {
  const [region, setRegion] = useState('auto')
  const [location, setLocation] = useState('Roanoke, VA')
  const [parameter, setParameter] = useState('wind')
  const [period, setPeriod] = useState('24')
  const [cycle, setCycle] = useState('latest')
  const [logo, setLogo] = useState(true)
  const [status, setStatus] = useState('Preview uses illustrative values. Generate a graphic to retrieve live NOAA NBM data.')
  const [apiStatus, setApiStatus] = useState('Not checked')
  const [forecast, setForecast] = useState(null)
  const [loading, setLoading] = useState(false)
  const graphicRef = useRef(null)
  const title = parameter === 'wind' ? 'WIND & GUSTS' : parameter.toUpperCase()
  const displayData = useMemo(() => {
    if (forecast?.data) {
      return forecast.data.map(d => ({
        t: d.local_label || `${d.forecast_hour}H`,
        gust: d.gust_mph,
        sustained: d.sustained_mph
      }))
    }
    return sample.slice(0, period === '12' ? 8 : period === '24' ? 16 : 16)
  }, [forecast, period])

  async function checkBackend() {
    setApiStatus('Checking…')
    try {
      const r = await fetch(`${API_BASE}/api/health`)
      const j = await r.json()
      setApiStatus(j.status === 'ok' ? 'Backend online' : 'Backend response received')
    } catch {
      setApiStatus('Backend unavailable — start FastAPI on port 8000')
    }
  }

  async function requestNbm() {
    if (parameter !== 'wind') return
    setLoading(true)
    setForecast(null)
    setStatus('Resolving location and checking NOAA NBM file availability…')
    try {
      const params = new URLSearchParams({
        location,
        region,
        period_hours: period,
        cycle
      })
      const r = await fetch(`${API_BASE}/api/nbm/wind?${params.toString()}`)
      const j = await r.json()
      if (!r.ok) throw new Error(j.detail || 'NBM request failed.')
      setForecast(j)
      setStatus(`Live NBM data loaded · ${j.region_label} · ${j.time_zone} · cycle ${new Date(j.model_cycle_utc).toISOString().slice(0,16).replace('T',' ')} UTC`)
      setApiStatus('Live NBM data retrieved')
    } catch (err) {
      setStatus(err.message || 'Unable to retrieve NBM data.')
      setApiStatus('NBM request unsuccessful')
    } finally {
      setLoading(false)
    }
  }

  async function exportPng() {
    if (!graphicRef.current) return
    const node = graphicRef.current
    const savedStyle = node.getAttribute('style') || ''
    try {
      // Capture the graphic at its actual export dimensions, not its responsive preview size.
      node.style.width = '1080px'
      node.style.maxWidth = '1080px'
      node.style.height = '1350px'
      node.style.minHeight = '0'
      node.style.aspectRatio = 'auto'
      node.style.margin = '0'
      node.style.boxShadow = 'none'
      const dataUrl = await toPng(node, {
        cacheBust: true,
        pixelRatio: 1,
        width: 1080,
        height: 1350
      })
      const link = document.createElement('a')
      link.download = `WeatherPassport-${parameter.replaceAll(' ','-')}-${forecast?.region || region}-${new Date().toISOString().slice(0,10)}.png`
      link.href = dataUrl
      link.click()
    } catch (err) {
      setStatus(`PNG export failed: ${err.message}`)
    } finally {
      node.setAttribute('style', savedStyle)
    }
  }
  const peakGust = forecast?.summary?.peak_gust_mph
  const maxSustained = forecast?.summary?.maximum_sustained_mph

  return <main className="app-shell">
    <header className="topbar">
      <div className="brand">
        <img src="/weatherpassport-logo.png" alt="WeatherPassport" />
        <div><strong>GRAPHICS STUDIO</strong><span>NBM FORECAST VISUALIZATION</span></div>
      </div>
      <div className="top-actions"><span className="status-dot"/> MILESTONE 2 · NOAA DATA ADAPTER</div>
    </header>

    <section className="intro">
      <div className="eyebrow">TRAVEL WEATHER INSIGHTS</div>
      <h1>Turn forecast data<br/><em>into clear decisions.</em></h1>
      <p>Retrieve NOAA National Blend of Models forecasts and turn them into branded, location-specific weather graphics.</p>
    </section>

    <div className="workspace">
      <aside className="controls panel">
        <div className="panel-heading"><div><span className="eyebrow">CONFIGURATION</span><h2>Build a graphic</h2></div><Gauge size={21}/></div>

        <label>NBM GEOGRAPHIC DOMAIN</label>
        <select value={region} onChange={e=>setRegion(e.target.value)}>
          <option value="auto">Automatic (based on location)</option>
          <option value="co">Continental United States</option>
          <option value="ak">Alaska</option>
          <option value="hi">Hawaii</option>
          <option value="pr">Puerto Rico</option>
          <option value="gu">Guam</option>
          <option value="oc">Oceanic</option>
        </select>

        <label>FORECAST LOCATION</label>
        <div className="input-wrap"><MapPin size={17}/><input value={location} onChange={e=>setLocation(e.target.value)} placeholder="City, ZIP, airport or lat, lon"/></div>
        <small>Enter a place name or coordinates (latitude, longitude). Geocoding uses OpenStreetMap.</small>

        <label>WEATHER PARAMETER</label>
        <div className="parameter-grid">
          <button className="selected" onClick={()=>setParameter('wind')}><Wind/>Wind & gusts</button>
          <button disabled title="Planned for a later milestone"><Activity/>Temperature <small>SOON</small></button>
          <button disabled title="Planned for a later milestone"><Cloud/>Precipitation <small>SOON</small></button>
          <button disabled title="Planned for a later milestone"><Gauge/>Dew point <small>SOON</small></button>
          <button disabled title="Planned for a later milestone"><Eye/>Visibility <small>SOON</small></button>
          <button disabled title="Planned for a later milestone"><Cloud/>Snow <small>SOON</small></button>
        </div>

        <label>FORECAST PERIOD</label>
        <div className="segmented">
          {['12','24','48','72'].map(v=><button key={v} className={period===v?'active':''} onClick={()=>{setPeriod(v);setForecast(null)}}>{v}H</button>)}
        </div>

        <label>NBM INITIALIZATION</label>
        <select value={cycle} onChange={e=>{setCycle(e.target.value);setForecast(null)}}>
          <option value="latest">Latest complete available cycle</option>
          <option value="00">00 UTC</option><option value="06">06 UTC</option>
          <option value="12">12 UTC</option><option value="18">18 UTC</option>
        </select>

        <div className="toggle-row"><div><strong>WeatherPassport logo</strong><small>Show official logo in graphic footer</small></div><button aria-pressed={logo} className={`toggle ${logo?'on':''}`} onClick={()=>setLogo(!logo)}><span/></button></div>
        <div className="format-note"><strong>EXPORT CANVAS</strong><span>1080 × 1350 · Portrait</span></div>

        <button className="primary-btn" onClick={requestNbm} disabled={loading}>
          <RefreshCw size={17} className={loading?'spin':''}/>{loading?'Retrieving NBM data…':'Generate from live NBM'}
        </button>
        <button className="secondary-btn" onClick={checkBackend}>Check application backend <span>{apiStatus}</span></button>
      </aside>

      <section className="preview-column">
        <div className="preview-header"><div><span className="eyebrow">GRAPHIC PREVIEW</span><h2>{title}</h2></div><span className="canvas-tag">1080 × 1350 · v{STUDIO_VERSION}</span></div>
        <div className="graphic-frame" ref={graphicRef}>
          <div className="graphic-title"><div className="eyebrow">HOURLY FORECAST · {forecast?.location?.label?.split(',').slice(0,2).join(',') || location || 'SELECT LOCATION'}</div><h3>{title}</h3><p>{forecast ? `${forecast.forecast_period_hours}-hour outlook · ${forecast.region_label}` : `Forecast overview · ${period}-hour outlook`}</p></div>
          <div className="chart-card">
            <div className="chart-title"><strong>WIND SPEED (MPH)</strong><span>GUSTS & SUSTAINED</span></div>
            <div className="legend"><span><i className="gust"/>GUSTS</span><span><i className="sustained"/>SUSTAINED</span></div>
            <WindChart data={displayData}/>
            <div className="chart-foot"><span>LOCAL FORECAST TIME</span><span>{forecast ? 'NOAA NBM · CORE GRIB2' : 'ILLUSTRATIVE DATA'}</span></div>
          </div>
          <div className="stat-row">
            <div><small>PEAK GUST</small><strong>{peakGust == null ? '—' : `${peakGust}`} <sup>MPH</sup></strong><span>{forecast ? `Around ${forecast.summary.peak_gust_time_local}` : 'Awaiting NBM data'}</span></div>
            <div><small>MAX SUSTAINED</small><strong>{maxSustained == null ? '—' : `${maxSustained}`} <sup>MPH</sup></strong><span>{forecast ? 'Forecast period maximum' : 'Awaiting NBM data'}</span></div>
          </div>
          {!forecast && <div className="graphic-warning">DEMONSTRATION PREVIEW — NOT AN NBM FORECAST</div>}
          {forecast && <div className="graphic-warning live-warning">NOAA NBM FORECAST · INITIALIZED {new Date(forecast.model_cycle_utc).toISOString().slice(0,16).replace('T',' ')} UTC</div>}
          {logo && <div className="graphic-logo"><img src="/weatherpassport-logo.png" alt="WeatherPassport logo"/></div>}
        </div>
        <div className="preview-status"><span className={`status-dot ${forecast?'':'amber'}`}/>{status}</div>
        {forecast && <div className="data-provenance">
          <strong>DATA PROVENANCE</strong>
          <span>Model cycle: {forecast.model_cycle_utc}</span>
          <span>Nearest NBM grid point: {forecast.grid_point.latitude.toFixed(3)}, {forecast.grid_point.longitude.toFixed(3)} · {forecast.grid_point.distance_km} km from requested point</span>
          <span>Geocoding: {forecast.geocoder_attribution}</span>
        </div>}
        <div className="export-row">
          <button className="primary-btn" onClick={exportPng}><ArrowDownToLine size={17}/> Export 1080 × 1350 PNG</button>
        </div>
        <div className="milestone-card"><Compass/><div><strong>{forecast ? 'Live NBM wind data loaded' : 'Next: validate the live NBM retrieval'}</strong><p>{forecast ? 'The chart and summary values now come from the selected NBM cycle and nearest grid point. Review the model cycle and grid-point distance before publication.' : 'The adapter discovers a complete cycle, requests only 10-m wind and gust fields through NOMADS, decodes GRIB2, and extracts the nearest grid point. The sample chart remains visibly marked until live data is returned.'}</p></div></div>
      </section>
    </div>
    <footer>WEATHERPASSPORT NBM GRAPHICS STUDIO <span>·</span> VERSION {STUDIO_VERSION} <span>·</span> MILESTONE 2 <span>·</span> CHECK MODEL CYCLE AND GRID-POINT PROVENANCE BEFORE DISSEMINATION</footer>
  </main>
}
