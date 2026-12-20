import {report, weatherError, historyError, dataError} from "./health.mjs";
import {hour} from './forecast.mjs';
import {readFileSync} from 'node:fs';
import {configure} from './configuration.mjs';

function timestamp(timeZone='UTC'){
  return '['+new Date().toLocaleString('de-DE',{
    timeZone,year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',second:'2-digit',timeZoneName:'shortOffset'
  })+']';
}

let options, config;
try{
  // Supervisor restricts options to root. Drop privileges before parsing or networking.
  const rawOptions=readFileSync('/data/options.json','utf8');
  process.setgroups([]);
  process.setgid('node');
  process.setuid('node');
  options=JSON.parse(rawOptions);
}catch(e){
  // JSON parser errors can contain private excerpts from the options file.
  console.error(timestamp(),'Start fehlgeschlagen:',e instanceof SyntaxError?'Ungültiges JSON in options.json':e.message);
  process.exit(1);
}

const token = process.env.SUPERVISOR_TOKEN;
const headers = {Authorization:'Bearer '+token,'Content-Type':'application/json'};
const api = 'http://supervisor/core/api/';
async function json(url, options={}) {
  const res=await fetch(url,{...options,signal:AbortSignal.timeout(15000)});
  if(!res.ok) throw Error(new URL(url).hostname+' HTTP '+res.status);
  return res.json();
}
function statistics(midnight) {
  return new Promise((resolve,reject)=>{
    const ws=new WebSocket('ws://supervisor/core/websocket');
    const timer=setTimeout(()=>ws.close(),25000);
    ws.onclose=()=>{clearTimeout(timer);reject(Error('Recorder connection closed'));};
    ws.onerror=()=>reject(Error('Recorder connection failed'));
    ws.onmessage=({data})=>{
      const msg=JSON.parse(data);
      if(msg.type==='auth_required') ws.send(JSON.stringify({type:'auth',access_token:token}));
      if(msg.type==='auth_ok') ws.send(JSON.stringify({id:1,type:'recorder/statistics_during_period',
        statistic_ids:config.statisticIds,period:'hour',units:{energy:'kWh'},types:['state','change'],
        start_time:new Date(midnight-config.history_days*24*hour).toISOString(),end_time:new Date(midnight).toISOString()}));
      if(msg.type==='result'){
        if(msg.success) resolve(msg.result);
        else reject(Error(msg.error.message));
        ws.close();
      }
    };
  });
}
let weather, updated=0, stats, statsAt=0, midnight=0, previous='';
async function calculate(now){
  if(!config){
    let site;
    if(options.latitude==null || options.longitude==null || options.elevation==null || !options.timezone){
      site=await json(api+'config',{headers}).catch(()=>null);
      if(!site) return {now,error:'Standortdaten von Home Assistant fehlen.'};
    }
    try{config=configure(options,site);}
    catch(e){return {now,error:e.message};}
  }
  const {weatherUrl,ids}=config;
  if(!weather || now-updated>=hour/2 || now>=(weather.daily?.time?.[1]??0)*1000){
    const fresh=await json(weatherUrl).catch(()=>null);
    if(!(fresh?.daily?.time?.[0]*1000<=now && now<fresh.daily.time[1]*1000)) return {now,error:weatherError};
    weather=fresh;
    updated=now;
  }
  const start=weather.daily.time[0]*1000;
  if(!stats || start!==midnight || now-statsAt>=hour){
    stats=await statistics(start).catch(()=>null);
    if(!stats) return {now,error:historyError};
    statsAt=now;
    midnight=start;
  }
  const states=Object.fromEntries(await Promise.all(ids.map(async id=>{
    const state=await json(api+'states/'+id,{headers}).catch(()=>null);
    return [id,state];
  })));
  if(!Object.values(states).some(Boolean)) return {now,error:dataError};
  const event=report(now,weather,updated,stats,states,config);
  if(event.error===weatherError) weather=null;
  if(event.error===historyError) stats=null;
  return event;
}
async function run(){
  try{
    const now=Date.now();
    const event=await calculate(now).catch(()=>({now,error:'Interner Fehler bei der Prognoseberechnung.'}));
    await json(api+'events/tablet_pv_forecast',{method:'POST',headers,body:JSON.stringify(event)});
    const status=event.error || event.warning || 'OK';
    if(previous!==status) console.log(timestamp(config?.timezone),'Prognose:',status);
    previous=status;
  }catch(e){
    if(previous!==e.message) console.error(timestamp(config?.timezone),'Veröffentlichung fehlgeschlagen:',e.message);
    previous=e.message;
  }
  setTimeout(run,60000);
}
run();
