import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import * as model from './addon/forecast.mjs';
import options from './options.example.json' with {type:'json'};
import {configure} from './addon/configuration.mjs';
const config=configure(options);
import * as health from './addon/health.mjs';

test('Weather and recorder outages are reported and retried. Healthy data clears the fault.', async()=>{
  const src=readFileSync(new URL('./addon/server.mjs',import.meta.url),'utf8')
    .replace(/^import .*$/gm,'').replace(/run\(\);\s*$/,'');
  const events=[],logs=[];
  let siteOK=false, weatherOK=false, recorderOK=false, liveOK=false;
  const now=Date.now(), start=now-3600000;
  const get=async(url,request)=>{
    if(url.endsWith('tablet_pv_forecast')) events.push(JSON.parse(request.body));
    else if(url==='http://supervisor/core/api/config'){
      if(!siteOK) throw Error('timeout');
      return {time_zone:options.timezone};
    }else if(url===config.weatherUrl){
      if(!weatherOK) throw Error('timeout');
      return {daily:{time:[start/1000,(start+86400000)/1000],sunset:[(now-1000)/1000]},hourly:{time:[],temperature_2m:[],global_tilted_irradiance:[]}};
    }else if(!liveOK) throw Error('offline');
    else return {state:url.includes('switch.')?'off':'20',last_reported:new Date(now).toISOString()};
  };
  const readStats=async()=>{
    if(!recorderOK) throw Error('timeout');
    return Object.fromEntries(config.statisticIds.map(id=>[id,[{start:start-3600000,end:start,change:1,state:0}]]));
  };
  const startup=[];
  const process={
    env:{},
    setgroups:groups=>startup.push(['groups',...groups]),
    setgid:group=>startup.push(['gid',group]),
    setuid:user=>startup.push(['uid',user])
  };
  const run=runInNewContext(src+'\njson=get; statistics=readStats; run;',{
    console:{log:(...args)=>logs.push(args),error:(...args)=>logs.push(args)},
    ...model,...health,configure,readFileSync:path=>{
      startup.push(['read',path]);
      return JSON.stringify({...options,timezone:undefined});
    },process,get,readStats,setTimeout:()=>{}
  });
  assert.deepEqual(startup,[['read','/data/options.json'],['groups'],['gid','node'],['uid','node']]);
  await run();
  assert.match(events.at(-1).error,/Standortdaten/);
  siteOK=true;await run();
  assert.equal(events.at(-1).error,health.weatherError);
  weatherOK=true;await run();
  assert.equal(events.at(-1).error,health.historyError);
  recorderOK=true;await run();
  assert.equal(events.at(-1).error,health.dataError);
  liveOK=true;await run();
  assert.equal(events.at(-1).warning,'');
  assert.equal(events.at(-1).soc,20);
  assert.equal(logs.at(-1)[2],'OK');
  for(const [stamp] of logs) assert.match(stamp,/^\[\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2}:\d{2} GMT.*\]$/);
});

test('Startup errors include a UTC timestamp and exit with failure',()=>{
  const src=readFileSync(new URL('./addon/server.mjs',import.meta.url),'utf8').replace(/^import .*$/gm,'');
  let line;
  assert.throws(()=>runInNewContext(src,{
    readFileSync:()=>{throw Error('EACCES');},
    console:{error:(...args)=>line=args.join(' ')},
    process:{exit:code=>{throw Error('exit '+code);}}
  }),/exit 1/);
  assert.match(line,/^\[.* GMT(?:\+0)?\] Start fehlgeschlagen: EACCES$/);
});
