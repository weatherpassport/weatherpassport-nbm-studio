import { useMemo, useRef, useState } from 'react'
import { ArrowDownToLine, CloudRain, MapPin, RefreshCw, Thermometer, Wind, Droplets, Gauge, Activity } from 'lucide-react'
import { toPng } from 'html-to-image'

const API_BASE = 'https://weatherpassport-nbm-api.onrender.com'
const VERSION = '1.0.0'
const METRICS = {
  wind: { label: 'Wind & gusts', headline: 'WIND & GUSTS', icon: Wind, series: ['wind-speed','wind-gust'], units: 'MPH', colors: ['#0869C9','#FFBD32'], convert: v => v },
  temperature: { label: 'Temperature', headline: 'TEMPERATURE', icon: Thermometer, series: ['temperature'], units: '°F', convert: v => v },
  dewpoint: { label: 'Dew point', headline: 'DEW POINT', icon: Droplets, series: ['dew point'], units: '°F', convert: v => v },
  precip: { label: 'Precipitation chance', headline: 'PRECIPITATION', icon: CloudRain, series: ['probability-of-precipitation'], units: '%', convert: v => v },
  humidity: { label: 'Relative humidity', headline: 'RELATIVE HUMIDITY', icon: Gauge, series: ['humidity'], units: '%', convert: v => v },
  chill: { label: 'Wind chill', headline: 'WIND CHILL', icon: Activity, series: ['wind-chill'], units: '°F', convert: v => v },
}
const labels = {
  'wind-speed': 'Sustained wind', 'wind-gust': 'Wind gust', temperature: 'Temperature',
  'dew point': 'Dew point', 'probability-of-precipitation': 'Precipitation chance',
  humidity: 'Relative humidity', 'wind-chill': 'Wind chill'
}
function keyFor(series, candidates) {
  const keys = Object.keys(series || {})
  for (const candidate of candidates) {
    const exact = keys.find(k => k.toLowerCase() === candidate.toLowerCase())
    if (exact) return exact
    const partial = keys.find(k => k.toLowerCase().includes(candidate.toLowerCase()))
    if (partial) return partial
  }
  return null
}
function formatTime(raw) {
  if (!raw) return '—'
  const d = new Date(raw)
  return d.toLocaleString(undefined,{hour:'numeric',weekday:'short',month:'short',day:'numeric'})
}
function chartPath(values, width, height, min, max) {
  const span = max-min || 1
  return values.map((v,i)=> {
    const x = 32 + (i/(Math.max(1,values.length-1)))*(width-48)
    const y = 18 + height - ((v-min)/span)*height
    return (i===0?'M':'L')+x.toFixed(1)+' '+y.toFixed(1)
  }).join(' ')
}
function ForecastChart({data,metric}) {
  const width=700,height=270
  const valid=data.filter(d=>d.values.some(v=>v!=null))
  const flat=valid.flatMap(d=>d.values.filter(v=>v!=null))
  const min=Math.min(0,...flat), max=Math.max(10,...flat)
  const ticks=5
  return <div className="chart-box">
    <div className="chart-top"><strong>{metric.headline} · {metric.units}</strong><span>HOURLY FORECAST</span></div>
    <svg viewBox={`0 0 ${width} 340`} role="img" aria-label={metric.headline+" hourly forecast"}>
      {Array.from({length:ticks+1},(_,i)=>{
        const value=min+(max-min)*i/ticks
        const y=18+height-(value-min)/(max-min||1)*height
        return <g key={i}><line x1="32" x2={width-10} y1={y} y2={y} className="gridline"/><text x="25" y={y-5} textAnchor="end" className="axis">{Math.round(value)}</text></g>
      })}
      {data.map((series,s)=>series.values.length>1&&<path key={series.key} d={chartPath(series.values.filter(v=>v!=null),width,height,min,max)} fill="none" stroke={metric.colors?.[s]||'#0869C9'} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/> )}
      {data[0]?.values.map((v,i)=>{
        const count=data[0].values.length
        if(i%Math.max(1,Math.ceil(count/8))!==0) return null
        const x=32+(i/Math.max(1,count-1))*(width-48)
        return <text key={i} x={x} y="322" textAnchor="middle" className="time-axis">{data[0].times[i] ? new Date(data[0].times[i]).toLocaleTimeString(undefined,{hour:'numeric'}) : i+'h'}</text>
      })}
    </svg>
    <div className="chart-legend">{data.map((d,i)=><span key={d.key}><i style={{background:metric.colors?.[i]||'#0869C9'}}/>{labels[d.key]||d.key}</span>)}</div>
  </div>
}
export default function App(){
  const [metricKey,setMetricKey]=useState('wind')
  const [period,setPeriod]=useState('24')
  const [lat,setLat]=useState('37.2781')
  const [lon,setLon]=useState('-80.0014')
  const [forecast,setForecast]=useState(null)
  const [status,setStatus]=useState('Ready. Load the latest NWS digital forecast XML to build your graphic.')
  const [busy,setBusy]=useState(false)
  const [logo,setLogo]=useState(true)
  const graphicRef=useRef(null)
  const metric=METRICS[metricKey]
  const data=useMemo(()=>{
    if(!forecast?.series) return []
    return metric.series.map(candidate=>{
      const key=keyFor(forecast.series,[candidate])
      if(!key) return {key:candidate,times:[],values:[]}
      const item=forecast.series[key]
      const n=Number(period)
      return {key,times:item.times.slice(0,n),values:item.values.slice(0,n).map(v=>v==null?null:metric.convert(v))}
    })
  },[forecast,metric,period])
  const summary=useMemo(()=>{
    const values=data.flatMap(d=>d.values).filter(v=>v!=null)
    if(!values.length)return null
    return {max:Math.max(...values),min:Math.min(...values),mean:values.reduce((a,b)=>a+b,0)/values.length}
  },[data])
  async function load(){
    setBusy(true);setForecast(null);setStatus('Retrieving latest NWS digital DWML forecast…')
    try{
      const params=new URLSearchParams({lat,lon})
      const r=await fetch(`${API_BASE}/api/dwml?${params}`)
      const j=await r.json()
      if(!r.ok)throw new Error(j.detail||'Forecast request failed')
      setForecast(j)
      const mode=j.product_metadata?.['operational-mode']||''
      setStatus(`Forecast XML loaded · ${j.location.label} · retrieved ${new Date(j.retrieved_at).toLocaleTimeString()}`)
      if(mode==='developmental')setStatus(prev=>prev+' · feed metadata: developmental')
    }catch(e){setStatus(e.message||'Unable to retrieve forecast XML')}
    finally{setBusy(false)}
  }
  async function exportGraphic(){
    if(!graphicRef.current)return
    const node=graphicRef.current, style=node.getAttribute('style')||''
    try{
      node.style.width='1080px';node.style.height='1350px';node.style.maxWidth='1080px';node.style.minHeight='0';node.style.aspectRatio='auto';node.style.margin='0';node.style.boxShadow='none'
      const image=await toPng(node,{cacheBust:true,pixelRatio:1,width:1080,height:1350})
      const a=document.createElement('a');a.download=`WeatherPassport-${metricKey}-${forecast?.location?.label?.replace(/[^a-z0-9]+/gi,'-')||'forecast'}-${new Date().toISOString().slice(0,10)}.png`;a.href=image;a.click()
    }catch(e){setStatus('PNG export issue: '+e.message)}
    finally{node.setAttribute('style',style)}
  }
  return <main className="studio">
    <header className="topbar"><div className="brand"><img src="/weatherpassport-logo.png" alt="WeatherPassport logo"/><div><b>GRAPHICS STUDIO</b><span>DWML FORECAST BUILDER</span></div></div><span className="pill"><i/>NWS XML DATA PIPELINE · v{VERSION}</span></header>
    <section className="intro"><div className="eyebrow">TRAVEL WEATHER INSIGHTS</div><h1>Forecast data.<br/><em>Clear visual stories.</em></h1><p>Build WeatherPassport-ready forecast graphics from the National Weather Service digital forecast XML feed.</p></section>
    <div className="workspace">
      <aside className="controls">
        <div className="control-title"><div><small>GRAPHIC CONTROLS</small><h2>Create your graphic</h2></div><Activity/></div>
        <label>FORECAST POINT</label><div className="coord"><MapPin/><div><input value={lat} onChange={e=>setLat(e.target.value)} aria-label="Latitude"/><input value={lon} onChange={e=>setLon(e.target.value)} aria-label="Longitude"/></div></div><small className="hint">Coordinates · Roanoke defaults · edit for any point</small>
        <label>WEATHER STORY</label><div className="metrics">{Object.entries(METRICS).map(([key,m])=>{const Icon=m.icon;return <button key={key} className={metricKey===key?'selected':''} onClick={()=>setMetricKey(key)}><Icon/>{m.label}</button>})}</div>
        <label>FORECAST WINDOW</label><div className="periods">{['12','24','48','72','168'].map(p=><button key={p} className={period===p?'active':''} onClick={()=>setPeriod(p)}>{p==='168'?'7D':p+'H'}</button>)}</div>
        <div className="toggle-line"><div><b>WeatherPassport logo</b><small>Official logo on graphic</small></div><button className={logo?'toggle on':'toggle'} onClick={()=>setLogo(v=>!v)} aria-pressed={logo}><i/></button></div>
        <div className="export-note"><b>EXPORT SIZE</b><span>1080 × 1350 · Portrait PNG</span></div>
        <button className="primary" disabled={busy} onClick={load}><RefreshCw className={busy?'spin':''}/>{busy?'Loading forecast…':'Load latest NWS forecast'}</button>
        <p className="status">{status}</p>
      </aside>
      <section className="preview"><div className="preview-head"><div><small>LIVE PREVIEW</small><h2>{metric.headline}</h2></div><span>1080 × 1350</span></div>
        <div className="graphic" ref={graphicRef}>
          <div className="graphic-header"><small>WEATHERPASSPORT · TRAVEL WEATHER INSIGHTS</small><div className="graphic-title">{metric.headline}</div><div className="place">{forecast?.location?.label||'ROANOKE, VIRGINIA'}</div><div className="period-label">{period==='168'?'7-DAY':period+'-HOUR'} FORECAST · NWS DIGITAL DWML</div></div>
          <div className="graphic-data">
            {forecast? <ForecastChart data={data} metric={metric}/>:<div className="preview-placeholder"><div className="placeholder-mark"><Wind/></div><strong>Forecast graphic preview</strong><span>Load XML forecast data to populate this graphic.</span></div>}
            {summary&&<div className="stat-panels"><div><small>FORECAST MAX</small><b>{summary.max.toFixed(0)}<sup>{metric.units}</sup></b></div><div><small>FORECAST MIN</small><b>{summary.min.toFixed(0)}<sup>{metric.units}</sup></b></div><div><small>AVERAGE</small><b>{summary.mean.toFixed(0)}<sup>{metric.units}</sup></b></div></div>}
          </div>
          <div className="graphic-footer"><div>{forecast?.retrieved_at? 'NWS FORECAST XML · '+new Date(forecast.retrieved_at).toLocaleString():'PREVIEW · LOAD DATA TO COMPLETE'}</div>{logo&&<img src="/weatherpassport-logo.png" alt="WeatherPassport"/>}</div>
          {forecast?.product_metadata?.['operational-mode']==='developmental'&&<div className="dev-note">FEED MODE: DEVELOPMENTAL</div>}
        </div>
        <button className="primary export" onClick={exportGraphic} disabled={!forecast}><ArrowDownToLine/>Export 1080 × 1350 PNG</button>
        <div className="provenance"><b>DATA SOURCE</b><span>National Weather Service digital DWML forecast XML</span>{forecast&&<><span>Point: {forecast.location.latitude.toFixed(4)}, {forecast.location.longitude.toFixed(4)}</span><span>Feed retrieved: {new Date(forecast.retrieved_at).toLocaleString()}</span><span>Source product mode: {forecast.product_metadata?.['operational-mode']||'not specified'}</span></>}</div>
      </section>
    </div>
    <footer>WEATHERPASSPORT GRAPHICS STUDIO · DWML XML · VERIFY FORECAST VALID TIMES AND SOURCE METADATA BEFORE PUBLICATION</footer>
  </main>
}
