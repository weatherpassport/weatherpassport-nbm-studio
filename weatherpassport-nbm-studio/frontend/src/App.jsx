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
function colorFor(metricKey,value){
  if(metricKey==='wind'){
    if(value<35)return '#42A8E8'
    if(value<40)return '#F5C324'
    if(value<45)return '#FF8A24'
    if(value<47)return '#F04438'
    return '#EC168A'
  }
  if(metricKey==='precip'){
    if(value<20)return '#42A8E8';if(value<40)return '#27C66D';if(value<60)return '#F5D329';if(value<80)return '#FF8A24';return '#F04438'
  }
  if(metricKey==='humidity'){
    if(value<30)return '#FFBD32';if(value<60)return '#27C66D';if(value<80)return '#1687E8';return '#0869C9'
  }
  if(metricKey==='temperature'||metricKey==='dewpoint'||metricKey==='chill'){
    if(value<32)return '#1687E8';if(value<50)return '#8CCDF4';if(value<70)return '#27C66D';if(value<85)return '#FFBD32';if(value<95)return '#FF8A24';return '#F04438'
  }
  return '#1687E8'
}
function impactText(metricKey,values){
  if(!values.length)return 'Hourly forecast values show how conditions evolve through the forecast period.'
  const peak=Math.max(...values), peakIndex=values.indexOf(peak)
  if(metricKey==='wind')return `Strongest gusts reach ${peak} mph around ${peakIndex} hours into the forecast. Higher gusts can increase tree damage and power-outage risk.`
  if(metricKey==='precip')return `Precipitation probability peaks at ${peak}%, indicating the most favorable period for precipitation during this forecast window.`
  if(metricKey==='humidity')return `Relative humidity peaks at ${peak}%, highlighting the most moisture-rich portion of this forecast.`
  return `The forecast range is ${Math.min(...values)}° to ${peak}°; the highest value occurs around hour ${peakIndex} of this forecast window.`
}
function legendFor(metricKey){
 if(metricKey==='wind')return [{name:'LOWER',range:'< 35 mph',color:'#42A8E8'},{name:'MODERATE',range:'35–39 mph',color:'#F5C324'},{name:'HIGH',range:'40–44 mph',color:'#FF8A24'},{name:'VERY HIGH',range:'45–46 mph',color:'#F04438'},{name:'HIGHEST',range:'≥ 47 mph',color:'#EC168A'}]
 if(metricKey==='precip')return [{name:'LOW',range:'<20%',color:'#42A8E8'},{name:'MODERATE',range:'20–39%',color:'#27C66D'},{name:'ELEVATED',range:'40–59%',color:'#F5D329'},{name:'HIGH',range:'60–79%',color:'#FF8A24'},{name:'VERY HIGH',range:'≥80%',color:'#F04438'}]
 if(metricKey==='humidity')return [{name:'DRY',range:'<30%',color:'#FFBD32'},{name:'COMFORTABLE',range:'30–59%',color:'#27C66D'},{name:'MOIST',range:'60–79%',color:'#1687E8'},{name:'HUMID',range:'≥80%',color:'#0869C9'}]
 return [{name:'COLD',range:'<32°',color:'#1687E8'},{name:'COOL',range:'32–49°',color:'#8CCDF4'},{name:'MILD',range:'50–69°',color:'#27C66D'},{name:'WARM',range:'70–84°',color:'#FFBD32'},{name:'HOT',range:'85–94°',color:'#FF8A24'},{name:'VERY HOT',range:'≥95°',color:'#F04438'}]
}
function ForecastChart({data,metric,metricKey}){
 const rawCount=data[0]?.values.length||0
 const stride=rawCount>=168?6:rawCount>=72?3:rawCount>=48?2:1
 const sampled=data.map(series=>({...series,times:series.times.filter((_,i)=>i%stride===0),values:series.values.filter((_,i)=>i%stride===0)}))
 const n=sampled[0]?.values.length||0
 const isWind=metricKey==='wind'&&sampled.length>1
 const wind=sampled.find(s=>s.key==='wind-speed')||sampled[0]
 const gust=sampled.find(s=>s.key==='wind-gust')||sampled[1]
 const values=isWind?[...wind.values,...(gust?.values||[])].filter(v=>v!=null):sampled.flatMap(s=>s.values.filter(v=>v!=null))
 const max=Math.max(1,...values),min=0,top=max*1.10
 const step=Math.max(1,Math.ceil(n/12))
 const width=900,height=500,left=76,right=8,topPad=20,bottom=76
 const plotH=height-topPad-bottom,plotW=width-left-right
 const slot=plotW/Math.max(1,n),barW=Math.max(1,slot*.88)
 const yFor=v=>topPad+plotH-(v-min)/(top-min||1)*plotH
 return <div className="bar-chart-panel">
  <div className="chart-title-row"><strong>{metric.headline} · {metric.units}</strong><span>{stride===1?'HOURLY FORECAST':'EVERY '+stride+' HOURS'}</span></div>
  <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={metric.headline+" hourly forecast bar chart"}>
   {Array.from({length:6},(_,i)=>{const val=min+(top-min)*i/5,y=yFor(val);return <g key={i}><line x1={left} x2={width-right} y1={y} y2={y} className="bar-grid"/><text x={left-8} y={y+4} textAnchor="end" className="bar-axis">{Math.round(val)}</text></g>})}
   {isWind?wind.values.map((v,i)=>{
    if(v==null)return null
    const g=gust?.values[i],gustValue=g==null?v:Math.max(v,g),x=left+i*slot+(slot-barW)/2
    const baseY=yFor(v),topY=yFor(gustValue),baseH=plotH*(v/top),gustH=Math.max(0,baseY-topY)
    return <g key={'wind-stack-'+i}>
      <rect x={x} y={baseY} width={barW} height={Math.max(1,plotH-baseH)} fill="#1687E8" rx="1"/>
      {gustValue>v&&<rect x={x} y={topY} width={barW} height={gustH} fill="#FFBD32" rx="1"/>}
      {i%step===0&&<><text x={x+barW/2} y={topY-19} textAnchor="middle" className="bar-value">{Math.round(gustValue)}</text><text x={x+barW/2} y={baseY-6} textAnchor="middle" className="bar-segment-value">{Math.round(v)}</text></>}
    </g>
   }):sampled.map(series=>series.values.map((v,i)=>{if(v==null)return null;const x=left+i*slot+(slot-barW)/2,y=yFor(v),h=plotH*(v/top);return <g key={series.key+'-'+i}><rect x={x} y={y} width={barW} height={Math.max(1,h)} fill={colorFor(metricKey,v)} rx="1"/>{i%step===0&&<text x={x+barW/2} y={y-8} textAnchor="middle" className="bar-value">{Math.round(v)}</text>}</g>}))}
   {sampled[0]?.times.map((t,i)=>i%step===0&&<text key={i} x={left+i*slot+slot/2} y={height-14} textAnchor="middle" className="bar-time">{t?new Date(t).toLocaleTimeString(undefined,{hour:'numeric',hour12:false}):i}</text>)}
  </svg>
 </div>
}
export default function App(){
  const [metricKey,setMetricKey]=useState('wind')
  const [period,setPeriod]=useState('24')
  const [lat,setLat]=useState('37.2781')
  const [lon,setLon]=useState('-80.0014')
  const [cityName,setCityName]=useState('Roanoke, Virginia')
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
        <label>FORECAST POINT</label><div className="coord"><MapPin/><div><input value={lat} onChange={e=>setLat(e.target.value)} aria-label="Latitude"/><input value={lon} onChange={e=>setLon(e.target.value)} aria-label="Longitude"/></div></div><small className="hint">Coordinates · edit for any forecast point</small>
        <label>CITY / TOWN SUBTITLE</label><input className="city-input" value={cityName} onChange={e=>setCityName(e.target.value)} placeholder="Enter city or town name" aria-label="City or town subtitle"/>
        <label>WEATHER STORY</label><div className="metrics">{Object.entries(METRICS).map(([key,m])=>{const Icon=m.icon;return <button key={key} className={metricKey===key?'selected':''} onClick={()=>setMetricKey(key)}><Icon/>{m.label}</button>})}</div>
        <label>FORECAST WINDOW</label><div className="periods">{['12','24','48','72','168'].map(p=><button key={p} className={period===p?'active':''} onClick={()=>setPeriod(p)}>{p==='168'?'7D':p+'H'}</button>)}</div>
        <div className="toggle-line"><div><b>WeatherPassport logo</b><small>Official logo on graphic</small></div><button className={logo?'toggle on':'toggle'} onClick={()=>setLogo(v=>!v)} aria-pressed={logo}><i/></button></div>
        <div className="export-note"><b>EXPORT SIZE</b><span>1080 × 1350 · Portrait PNG</span></div>
        <button className="primary" disabled={busy} onClick={load}><RefreshCw className={busy?'spin':''}/>{busy?'Loading forecast…':'Load latest NWS forecast'}</button>
        <p className="status">{status}</p>
      </aside>
      <section className="preview"><div className="preview-head"><div><small>LIVE PREVIEW</small><h2>{metric.headline}</h2></div><span>1080 × 1350</span></div>
        <div className="graphic" ref={graphicRef}>
          <div className="graphic-title">{metric.headline}</div>
          <div className="graphic-city">{cityName}</div>
          <div className="graphic-panel">
            <div className="graphic-header"><div className="panel-headline">{metric.headline} EACH HOUR</div><div className="panel-location">{cityName} · NWS DIGITAL DWML</div><div className="period-label">{period==='168'?'7-DAY':period+'-HOUR'} FORECAST</div></div>
            <div className="graphic-data">
              {forecast? <ForecastChart data={data} metric={metric} metricKey={metricKey}/>:<div className="preview-placeholder"><div className="placeholder-mark"><Wind/></div><strong>Forecast graphic preview</strong><span>Load XML forecast data to populate this graphic.</span></div>}
            </div>
          </div>

          <div className="graphic-brand-footer"><img src="/weatherpassport-logo.png" alt="WeatherPassport Travel Weather Insights"/></div>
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
