import test from 'node:test';
import assert from 'node:assert/strict';
import {predict,hour} from './addon/forecast.mjs';
import {configure} from './addon/configuration.mjs';
import options from './options.example.json' with {type:'json'};
const config=configure(options);
const {house_energy:usageId,wall_energy:wallId,pv_energy:pvId}=config;
const midnight=Date.parse('2026-12-20T00:00:00+01:00');
const now=midnight+12*hour, end=now+hour;
const weather={daily:{time:[midnight/1000],sunset:[end/1000]},
  hourly:{time:[end/1000],global_tilted_irradiance:[300],temperature_2m:[15]}};
function simulate(historical,live,wallPower=live,soc=40){
  const stats={[pvId]:[{end:midnight,state:10}],[usageId]:[],[wallId]:[]};
  for(const days of [1,7,8]){
    const start=now-days*24*hour;
    stats[usageId].push({start,end:start+hour,change:1+historical});
    stats[wallId].push({start,end:start+hour,change:historical});
  }
  const states={
    'sensor.example_battery_capacity':{state:'10000'},
    'sensor.example_battery_soc':{state:String(soc)},
    'sensor.example_house_power':{state:String(1000+live)},
    'sensor.example_wall_power':{state:String(wallPower)},
    [pvId]:{state:'12000'}
  };
  return predict(now,weather,stats,states,config);
}
test('Charging does not alter household demand or battery projection',()=>{
  const base=simulate(0,0);
  assert.deepEqual(simulate(10,11000),base);
  assert.deepEqual(simulate(0,11000,'unavailable'),base);
  assert.equal(base.load,1);
  assert.equal(base.full,null);
  assert.equal(base.actual,2);
  assert.equal(base.rows.length,1);
});
test('Full time is interpolated within the solar interval',()=>{
  const p=simulate(10,11000,11000,95);
  assert(p.full>now && p.full<end);
  assert.equal(p.endSoc,100);
});

import {report,weatherError,historyError} from './addon/health.mjs';
const house='sensor.example_house_power';
const solar='sensor.example_pv_power';
const charger='sensor.example_wall_power';
const battery='sensor.example_battery_soc';
function example(){
  const stats={[pvId]:[{end:midnight,state:10}],[usageId]:[],[wallId]:[]};
  for(const days of [1,7,8]){
    const start=now-days*24*hour;
    stats[usageId].push({start,end:start+hour,change:2});
    stats[wallId].push({start,end:start+hour,change:1});
  }
  const recent=new Date(now).toISOString();
  const states={
    [house]:{state:'1000',last_reported:recent},[solar]:{state:'2500',last_reported:recent},
    [charger]:{state:'0'},[pvId]:{state:'12000'},[battery]:{state:'40'},
    'sensor.example_battery_capacity':{state:'10000'},
    'switch.example_reserve_enabled':{state:'off'}
  };
  return [now,{...weather,daily:{...weather.daily,time:[midnight/1000,(midnight+24*hour)/1000]}},now,stats,states,config];
}
test('Invalid weather and history fail closed',()=>{
  const args=example();
  for(const bad of [null,{},weather,{...args[1],hourly:{...weather.hourly,global_tilted_irradiance:[null]}}]){
    assert.equal(report(now,bad,...args.slice(2)).error,weatherError);
  }
  assert.equal(report(now,args[1],now-hour,...args.slice(3)).error,weatherError);
  delete args[3][wallId];
  assert.equal(report(...args).error,historyError);
});
test('Warnings are explicit and clear on recovery',()=>{
  for(const id of [house,solar,charger,pvId]){
    const args=example(), original=args[4][id];
    for(const bad of [null,{state:'unknown'},{state:'unavailable'},{state:'12abc'}]){
      args[4][id]=bad;
      const result=report(...args);
      assert(result.warning && !result.error);
      assert(Number.isFinite(result.endSoc));
    }
    args[4][id]=original;
    assert.equal(report(...args).warning,'');
  }
});
test('Unchanged settings are valid but lost telemetry or battery data stops predictions',()=>{
  const args=example();
  assert.equal(report(...args).warning,'');
  args[4][battery].state='unavailable';
  assert.match(report(...args).error,/Speicher/);
  args[4][battery].state='30';
  for(const id of [solar,house]) args[4][id].last_reported=new Date(now-310000).toISOString();
  assert.match(report(...args).error,/Haus/);
});

test('Custom meters, units and optional wallbox and reserve',()=>{
  const args=example();
  const c=configure({...options,house_energy:'sensor.meter',house_power:'sensor.current',
    wall_energy:'',wall_power:'',reserve_enabled:'',reserve_soc:'',live_minutes:0});
  const stats={...args[3],[c.house_energy]:args[3][usageId]};
  delete stats[wallId];
  const states={...args[4],[c.house_power]:args[4][house],[pvId]:{state:'12',attributes:{unit_of_measurement:'kWh'}}};
  delete states[charger];
  const result=report(now,args[1],now,stats,states,c);
  assert.equal(result.warning,'');
  assert.equal(result.load,2);
  assert.equal(result.actual,2);
  assert(!JSON.stringify(result).includes(c.house_energy));
  assert.equal(result.model.wall,false);
  assert(!c.statisticIds.includes(wallId));
});
test('Weather request includes only site and forecast parameters',()=>{
  const c=configure({...options,longitude:-1,azimuth:90,peak_kwp:5});
  const url=new URL(c.weatherUrl);
  assert.equal(url.searchParams.get('azimuth'),'-90');
  assert.equal(url.searchParams.get('longitude'),'-1');
  assert.equal(url.searchParams.get('timezone'),'UTC');
  assert(!url.href.includes('sensor.'));
  const args=example();
  delete args[4][solar]; // Isolate modeled production from the live measurement.
  assert.equal(report(...args.slice(0,5),c).pv,report(...args).pv/2);
});
test('Invalid and incomplete settings fail before any requests',()=>{
  for(const settings of [{latitude:91},{timezone:'Invalid/Zone'},{peak_kwp:0},{wall_energy:''},
    {house_energy:'../../invalid'},{reserve_enabled:''},{history_days:0},{charge_efficiency:120}]){
    assert.throws(()=>configure({...options,...settings}));
  }
});

test('Six required options suffice without live meters or PV history',()=>{
  const keys=['peak_kwp','azimuth','tilt','house_energy','battery_soc','battery_capacity'];
  const minimal=Object.fromEntries(keys.map(k=>[k,options[k]]));
  const site={latitude:1,longitude:2,elevation:3,time_zone:'UTC'};
  const c=configure(minimal,site);
  assert.deepEqual(c.statisticIds,[usageId]);
  assert.deepEqual(c.ids,[options.battery_capacity,battery]);
  assert.equal(c.timezone,'UTC');
  assert.equal(configure({...minimal,latitude:0},site).latitude,0);
  assert.throws(()=>configure(minimal));
  for(const key of keys) assert.throws(()=>configure({...minimal,[key]:undefined},site));
  const args=example();
  const states=Object.fromEntries(c.ids.map(id=>[id,args[4][id]]));
  const r=report(now,args[1],now,{[usageId]:args[3][usageId]},states,c);
  assert.equal(r.warning,'');
  assert.equal(r.load,2);
  assert.equal(r.model.live_minutes,0);
  assert(Number.isNaN(r.actual));
  assert(Number.isFinite(r.endSoc));
  const withPV=configure({...minimal,pv_power:solar},site);
  assert.match(report(now,args[1],now,args[3],states,withPV).warning,/PV-Leistung/);
});

test('EV energy alone excludes charging and ignores unadjusted live load',()=>{
  const args=example();
  args[5]=configure({...options,wall_power:''});
  args[4][house].state='9000';
  const r=report(...args);
  assert.equal(r.warning,'');
  assert.equal(r.model.wall,true);
  assert.equal(r.load,1);
});
