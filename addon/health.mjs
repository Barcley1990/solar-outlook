import {predict, pvId, usageId, wallId, hour} from './forecast.mjs';

export const weatherError='Open-Meteo liefert keine gültigen Wetterdaten.';
export const historyError='Die Verbrauchsstatistik für Haus oder Wallbox fehlt oder ist veraltet.';
export const dataError='Die Messwerte konnten nicht von Home Assistant abgerufen werden.';
const load='sensor.example_house_power';
const solar='sensor.example_pv_power';
const ev='sensor.example_wall_power';
const reserve='switch.example_reserve_enabled';
const reserveSoc='number.example_reserve_soc';
const soc='sensor.example_battery_soc', capacity='sensor.example_battery_capacity';
export const ids=[pvId,soc,capacity,reserve,reserveSoc,solar,load,ev];

export function report(now,weather,updated,stats,states){
  const failed=error=>({now,error});
  const day=weather?.daily, hourly=weather?.hourly;
  const start=day?.time?.[0]*1000, sunset=day?.sunset?.[0]*1000;
  if(!(start<=now && now<day.time[1]*1000 && start<sunset && sunset<day.time[1]*1000)
    || !(now-updated<hour) || !Array.isArray(hourly?.time) || !hourly.global_tilted_irradiance || !hourly.temperature_2m)
    return failed(weatherError);
  const number=id=>states[id]?.state?.trim() ? Number(states[id].state) : NaN;
  if(!(number(soc)>=0 && number(soc)<=100 && number(capacity)>0 && Number.isFinite(number(capacity))))
    return failed('Ladestand oder Kapazität des Speichers fehlt oder ist ungültig.');
  const enabled=states[reserve]?.state;
  if(!['on','off'].includes(enabled) || (enabled==='on' && !(number(reserveSoc)>=0 && number(reserveSoc)<=100)))
    return failed('Die Notstromreserve ist unbekannt.');
  // Devices may only report changes. A full battery or idle wallbox can stay constant for hours.
  const stale=id=>!(Date.parse(states[id]?.last_reported || states[id]?.last_updated)>=now-5*60000);
  if(stale(load) && stale(solar)) return failed('Seit über fünf Minuten fehlen aktuelle Haus-Leistungswerte.');
  if(![usageId,wallId].every(id=>stats?.[id]?.some(s=>s.end<=start && s.end>start-24*hour && Number.isFinite(s.change))))
    return failed(historyError);
  const warnings=[];
  const inputs={...states};
  for(const [id,label] of [[load,'Hausleistung'],[ev,'Wallbox-Leistung'],[solar,'PV-Leistung']]){
    if(!Number.isFinite(number(id)) || (id===load && stale(load)) || (id===solar && number(id)>0 && stale(solar))){
      delete inputs[id];
      warnings.push(label+' fehlt. '+(id===solar?'Einstrahlungsprognose':'Verbrauchsprofil')+' als Ersatz.');
    }
  }
  if(!Number.isFinite(number(pvId))) delete inputs[pvId];
  try{
    const p=predict(now,weather,stats,inputs);
    if(!Number.isFinite(p.actual)) warnings.push('PV-Zählerstand fehlt. Der Tagesertrag ist unbekannt.');
    return {...p,now,updated,warning:warnings.join(' ')};
  }catch(e){
    return failed(e.message==='history'?historyError:e.message==='weather'?weatherError:'Die Speicherprognose ist fehlgeschlagen.');
  }
}
