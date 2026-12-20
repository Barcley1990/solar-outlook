const required=['house_energy','battery_capacity','battery_soc'];
const optional=['house_power','pv_energy','pv_power','wall_energy','wall_power','reserve_enabled','reserve_soc'];

export function configure(options,site={}){
  const c={history_days:28,live_minutes:30,system_loss:14,charge_efficiency:95,discharge_efficiency:95,...options};
  c.latitude??=site.latitude;
  c.longitude??=site.longitude;
  c.elevation??=site.elevation;
  c.timezone||=site.time_zone;
  for(const [key,min,max] of [
    ['latitude',-90,90],['longitude',-180,180],['elevation',-500,9000],
    ['tilt',0,90],['azimuth',0,360],['peak_kwp',0.001,100000],
    ['history_days',1,365],['live_minutes',0,180],['system_loss',0,99],
    ['charge_efficiency',1,100],['discharge_efficiency',1,100]
  ]){
    if(!Number.isFinite(c[key]) || c[key]<min || c[key]>max) throw Error('Ungültige Option: '+key);
  }
  if(!Number.isInteger(c.history_days)) throw Error('Ungültige Option: history_days');
  if(!c.timezone) throw Error('Zeitzone fehlt');
  try{new Intl.DateTimeFormat('de-DE',{timeZone:c.timezone});}
  catch{throw Error('Ungültige Zeitzone');}
  if(!!c.reserve_enabled!==!!c.reserve_soc) throw Error('Notstromreserve benötigt Schalter und Ladestand.');
  if(c.wall_power && !(c.wall_energy && c.house_power)) throw Error('Wallbox-Leistung benötigt Wallbox-Energie und Hausleistung.');
  if(c.wall_energy && !c.wall_power) delete c.house_power;
  const keys=[...required,...optional.filter(key=>c[key])];
  for(const key of keys){
    if(!/^[a-z][a-z0-9_]*\.[a-z0-9_]+$/.test(c[key])) throw Error('Ungültige Entität: '+key);
  }
  if(c.house_energy===c.wall_energy || (c.wall_power && c.house_power===c.wall_power)) throw Error('Haus und Wallbox benötigen getrennte Zähler');
  const weather=new URL('https://api.open-meteo.com/v1/forecast');
  // Solar azimuth is measured from south by Open-Meteo and from north in the settings.
  weather.search=new URLSearchParams({latitude:c.latitude,longitude:c.longitude,elevation:c.elevation,
    tilt:c.tilt,azimuth:c.azimuth-180,timezone:c.timezone,hourly:'global_tilted_irradiance,temperature_2m',
    daily:'sunrise,sunset',timeformat:'unixtime',forecast_days:2});
  const ids=keys.filter(k=>k!=='house_energy' && k!=='wall_energy').map(k=>c[k]);
  const statisticIds=[c.house_energy,c.pv_energy,c.wall_energy].filter(Boolean);
  return {...c,ids,statisticIds,weatherUrl:weather.href};
}
