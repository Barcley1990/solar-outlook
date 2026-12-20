import {predict, hour} from './forecast.mjs';

export const weatherError='Open-Meteo liefert keine gültigen Wetterdaten.';
export const historyError='Die Verbrauchsstatistik für Haus oder Wallbox fehlt oder ist veraltet.';
export const dataError='Die Messwerte konnten nicht von Home Assistant abgerufen werden.';
export function report(now,weather,updated,stats,states,config){
  const {house_power:load,pv_power:solar,wall_power:ev,reserve_enabled:reserve,
    reserve_soc:reserveSoc,battery_soc:soc,battery_capacity:capacity,
    pv_energy:pvId,house_energy:usageId,wall_energy:wallId}=config;
  const failed=error=>({now,error});
  const day=weather?.daily, hourly=weather?.hourly;
  const start=day?.time?.[0]*1000, sunset=day?.sunset?.[0]*1000;
  if(!(start<=now && now<day.time[1]*1000 && start<sunset && sunset<day.time[1]*1000)
    || !(now-updated<hour) || !Array.isArray(hourly?.time) || !hourly.global_tilted_irradiance || !hourly.temperature_2m)
    return failed(weatherError);
  const number=id=>states[id]?.state?.trim() ? Number(states[id].state) : NaN;
  if(!(number(soc)>=0 && number(soc)<=100 && number(capacity)>0 && Number.isFinite(number(capacity))))
    return failed('Ladestand oder Kapazität des Speichers fehlt oder ist ungültig.');
  const enabled=reserve ? states[reserve]?.state : 'off';
  if(!['on','off'].includes(enabled) || (enabled==='on' && !(number(reserveSoc)>=0 && number(reserveSoc)<=100)))
    return failed('Die Notstromreserve ist unbekannt.');
  // Devices may only report changes. A full battery or idle wallbox can stay constant for hours.
  const stale=id=>!(Date.parse(states[id]?.last_reported || states[id]?.last_updated)>=now-5*60000);
  if(load && solar && stale(load) && stale(solar)) return failed('Seit über fünf Minuten fehlen aktuelle Haus-Leistungswerte.');
  if(![usageId,wallId].filter(Boolean).every(id=>stats?.[id]?.some(s=>s.end<=start && s.end>start-24*hour && Number.isFinite(s.change))))
    return failed(historyError);
  const warnings=[];
  const inputs={...states};
  for(const [id,label] of [[load,'Hausleistung'],[ev,'Wallbox-Leistung'],[solar,'PV-Leistung']]){
    if(!id) continue;
    if(!Number.isFinite(number(id)) || (id===load && stale(load)) || (id===solar && number(id)>0 && stale(solar))){
      delete inputs[id];
      warnings.push(label+' fehlt. '+(id===solar?'Einstrahlungsprognose':'Verbrauchsprofil')+' als Ersatz.');
    }
  }
  if(!Number.isFinite(number(pvId))) delete inputs[pvId];
  try{
    const p=predict(now,weather,stats,inputs,config);
    if(pvId && !Number.isFinite(p.actual)) warnings.push('PV-Zählerstand fehlt. Der Tagesertrag ist unbekannt.');
    const {timezone,peak_kwp,azimuth,tilt,history_days,live_minutes,system_loss,charge_efficiency,discharge_efficiency}=config;
    const model={timezone,peak_kwp,azimuth,tilt,history_days,live_minutes:load||solar?live_minutes:0,system_loss,charge_efficiency,discharge_efficiency,wall:!!wallId,reserve:!!reserve};
    return {...p,now,updated,model,warning:warnings.join(' ')};
  }catch(e){
    return failed(e.message==='history'?historyError:e.message==='weather'?weatherError:'Die Speicherprognose ist fehlgeschlagen.');
  }
}
