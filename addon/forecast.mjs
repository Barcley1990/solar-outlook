// Home Assistant Supervisor app. The weather request contains no household readings.
const weatherUrl = 'https://api.open-meteo.com/v1/forecast?latitude=0&longitude=0&elevation=0&hourly=global_tilted_irradiance,temperature_2m&tilt=30&azimuth=0&daily=sunrise,sunset&timezone=UTC&timeformat=unixtime&forecast_days=2';
const wallId = 'sensor.example_wall_energy';
const usageId = 'sensor.example_house_energy';
const pvId = 'sensor.example_pv_energy';
const hour = 3600000;
const clock = new Intl.DateTimeFormat('de-DE',{timeZone:'UTC',hour:'2-digit',minute:'2-digit'});
const weekday = new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'short'});
const weekend = t => ['Sat','Sun'].includes(weekday.format(t));
function median(a) {
  a.sort((a,b)=>a-b);
  return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;
}
function predict(now, weather, stats, states) {
  const {daily, hourly} = weather;
  const day = daily.time.findLastIndex(t => t*1000 <= now);
  if(day < 0 || now >= daily.time[day]*1000+26*hour) throw Error('weather');
  const start = daily.time[day]*1000, sunset = daily.sunset[day]*1000;
  const read = id => Number.parseFloat(states[id]?.state);
  const soc = read('sensor.example_battery_soc'), capacity = read('sensor.example_battery_capacity')/1000;
  const reserve = states['switch.example_reserve_enabled']?.state === 'on'
    ? read('number.example_reserve_soc') : 0;
  if (!(capacity>0 && soc>=0 && soc<=100 && reserve>=0 && reserve<=100)) throw Error('battery');
  const base = stats[pvId]?.findLast(s=>s.end<=start && s.end>start-2*hour)?.state;
  const actual = Number.isFinite(base) ? read(pvId)/1000-base : NaN;
  const measuredPV = read('sensor.example_pv_power')/1000;
  // Missing live readings fall back to the profile, never to unadjusted grid load.
  const measuredLoad = Math.max(0,read('sensor.example_house_power')
    - read('sensor.example_wall_power'))/1000;
  const wall = new Map((stats[wallId] || []).map(s=>[s.start,s.change]));
  const profile = Array.from({length:24},()=>[[],[]]);
  for(const s of stats[usageId] || []) {
    if(s.end>start || !Number.isFinite(s.change) || s.change<0) continue;
    const charging=wall.get(s.start);
    if(!Number.isFinite(charging) || charging<0 || charging>s.change) continue;
    profile[Number(clock.format(s.start).slice(0,2))][+weekend(s.start)].push(s.change-charging);
  }
  let stored = capacity*soc/100, full = soc===100 ? now : null;
  let pv=0, load=0, until=now;
  const rows=[];
  // Open-Meteo timestamps mark the END of each irradiance interval.
  for(let i=0;i<hourly.time.length;i++){
    const end=hourly.time[i]*1000, from=Math.max(now,end-hour), to=Math.min(sunset,end);
    if(to<=from) continue;
    const g=hourly.global_tilted_irradiance[i], temp=hourly.temperature_2m[i];
    if(!Number.isFinite(end) || !Number.isFinite(g) || g<0 || !Number.isFinite(temp) || Math.abs(from-until)>1000) throw Error('weather');
    const group=profile[Number(clock.format(from).slice(0,2))];
    const similar=group[+weekend(from)];
    const demand=median(similar.length>=3 ? similar : group.flat());
    if(!Number.isFinite(demand)) throw Error('history');
    // Example array, estimated system losses and cell temperature.
    const expected=10*g/1000*0.86*Math.max(0,1-0.0035*(temp+0.03*g-25));
    let produced=0, used=0;
    for(let t=from;t<to;t+=300000){
      const dt=Math.min(300000,to-t)/hour;
      const weight=Math.max(0,1-(t-now)/(0.5*hour));
      const sun=Number.isFinite(measuredPV) ? expected+(Math.max(0,measuredPV)-expected)*weight : expected;
      const home=Number.isFinite(measuredLoad) ? demand+(Math.max(0,measuredLoad)-demand)*weight : demand;
      produced+=sun*dt; used+=home*dt;
      const net=sun-home, power=net>=0 ? net*0.95 : net/0.95;
      if(full===null && power>0 && stored+power*dt>=capacity) full=t+(capacity-stored)/power*hour;
      stored=Math.min(capacity,Math.max(Math.min(stored,capacity*reserve/100),stored+power*dt));
    }
    pv+=produced; load+=used; until=to;
    rows.push({from,to,produced,used,level:100*stored/capacity});
  }
  if(until<sunset) throw Error('weather');
  return {soc, actual:actual>=0?actual:NaN, pv, load, sunset, full, rows, endSoc:100*stored/capacity};
}

export {predict, weatherUrl, usageId, wallId, pvId, hour};
