const num = new Intl.NumberFormat('de-DE',{minimumFractionDigits:1, maximumFractionDigits:1});
const energy = x => Number.isFinite(x) ? num.format(x)+' kWh' : '—';
const pct = n => Math.round(n)+' %';
const css = `
:host{display:block;color:var(--primary-text-color);font-variant-numeric:tabular-nums;container-type:inline-size}
ha-card{display:block;padding:20px;box-sizing:border-box}
.layout{display:grid;grid-template-columns:1.15fr 1fr;gap:12px}
h2,h3,p{margin:0}h2{font-size:clamp(21px,3cqi,29px);line-height:1.2;font-weight:600;margin:8px 0}
h3{font-size:18px;font-weight:550;margin-bottom:12px}
.sub,small,.head{color:var(--secondary-text-color,#a5b7c1);font-size:13px;line-height:1.5}
.hero{background:linear-gradient(115deg,#15434a66,transparent),var(--ha-card-background,var(--card-background-color));display:flex;flex-direction:column;justify-content:space-between}
.accent{color:#69dce6}.sun{color:#ffc270}
.bar{margin:20px 0 8px;height:9px;border-radius:6px;overflow:hidden;background:#899aaa38;display:flex}
.bar i{background:#56cedc}.bar b{background:repeating-linear-gradient(115deg,#65d8e577 0 4px,#65d8e533 4px 8px)}
.line{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
.metric{padding:9px 0}.metric:last-child{border-top:1px solid var(--divider-color);padding-bottom:0}
.wide{grid-column:1/-1}.table{display:grid;grid-template-columns:1.45fr 1fr 1fr .8fr;gap:8px;align-items:center;text-align:right;padding:10px 0;font-size:14px}
.table+.table{border-top:1px solid var(--divider-color)}.table span:first-child{text-align:left}
.head{font-size:13px}.foot{display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;margin:12px 0 0}
a{color:inherit}details{margin-top:10px}summary{cursor:pointer}
@container(max-width:670px){.layout{grid-template-columns:1fr}ha-card{padding:15px}.table{font-size:12px;gap:4px;grid-template-columns:1.3fr 1fr 1fr .8fr}}
@container(max-width:390px){.table{font-size:11px}.table span:first-child{white-space:normal}.metric{font-size:14px}}
`;
function template(p,now,updated) {
  const {soc,actual,pv,load,sunset,full,rows,endSoc}=p;
  const m=p.model || {};
  const clock=new Intl.DateTimeFormat('de-DE',{timeZone:m.timezone,hour:'2-digit',minute:'2-digit'});
  const consumption=m.wall?'Hausverbrauch ohne Wallbox':'Hausverbrauch';
  const geometry=p.model ? [Number(m.peak_kwp).toLocaleString('de-DE')+' kWp', Number(m.azimuth)+'° Azimut',Number(m.tilt)+'° Neigung'].join(' · ') : '';
  const night=now>=sunset;
  const mins=Math.ceil((full-now)/60000);
  const title=soc===100?'Speicher voll':night?'Sonne untergegangen':full ? 'Voll gegen '+clock.format(full)+' Uhr':'Heute voraussichtlich nicht voll';
  const subtitle=soc===100?'Aktuell 100 % geladen':night?'Heute keine weitere PV-Ladung erwartet':full ?
    'Noch ca. '+(mins>=60?Math.floor(mins/60)+' Std. ':'')+(mins%60?mins%60+' Min.':'') :
    'Bis Sonnenuntergang um '+clock.format(sunset)+' Uhr';
  const metric=(label,v)=>`<div class="line metric"><span>${label}</span><strong>${energy(v)}</strong></div>`;
  return `<style>${css}</style><div class="layout">
  <ha-card class="hero"><div><strong class="accent">Batteriespeicher</strong><h2>${title}</h2><p class="sub">${subtitle}</p></div>
  <div><div class="bar"><i style="width:${soc}%"></i><b style="width:${Math.max(0,endSoc-soc)}%"></b></div>
  <div class="line"><strong>${pct(soc)} jetzt</strong>${night?'':`<span class="accent">≈ ${pct(endSoc)} um ${clock.format(sunset)}</span>`}</div></div></ha-card>
  <ha-card><h3 class="sun">PV-Ertrag heute</h3>${metric('Bereits erzeugt',actual)}${metric('Noch erwartet',pv)}${metric('Gesamt',Number.isFinite(actual)?actual+pv:NaN)}</ha-card>
  ${night?'':`<ha-card class="wide"><h3>Bis Sonnenuntergang</h3>
  <div class="line sub"><span>${consumption}</span><strong>${energy(load)}</strong></div>
  <div class="table head"><span>Zeitraum</span><span>PV</span><span>Bedarf</span><span>Speicher</span></div>
  ${rows.map(r=>`<div class="table"><span>${clock.format(r.from)}–${clock.format(r.to)}</span><span class="sun">${energy(r.produced)}</span><span>${energy(r.used)}</span><strong class="accent">${pct(r.level)}</strong></div>`).join('')}
  </ha-card>`}</div>
  <div class="foot sub"><span>${geometry}</span><span>Wetter von <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> · ${clock.format(updated)} Uhr</span></div>
  ${p.model ? `<details class="sub"><summary>Wie wird geschätzt?</summary>Einstrahlung auf die Dachfläche, Temperatur und ${Number(m.system_loss)} % Systemverluste. ${consumption} nach Uhrzeit aus bis zu ${Number(m.history_days)} Tagen, getrennt nach Werktag und Wochenende. Live-Leistung für ${Number(m.live_minutes)} Minuten. Wirkungsgrad beim Laden ${Number(m.charge_efficiency)} %, beim Entladen ${Number(m.discharge_efficiency)} %. ${m.reserve?'Die eingestellte Notstromreserve wird berücksichtigt.':''} Ungeplante Lasten, Verschattung und Ladebegrenzungen können das Ergebnis verändern.</details>` : ''}`;
}
class TabletPvForecast extends HTMLElement {
  constructor(){super();this.attachShadow({mode:'open'});}
  setConfig(){}
  getCardSize(){return 9;}
  set hass(hass){
    const data=hass.states['sensor.pv_prognose_restproduktion']?.attributes.forecast;
    const status=hass.states['sensor.pv_prognose_status'];
    if(data!==this.data || status!==this.status){
      this.data=data;this.status=status;this.render();
    }
  }
  connectedCallback(){
    this.render();
    this.timer=setInterval(()=>this.render(),60000);
  }
  disconnectedCallback(){clearInterval(this.timer);}
  render(){
    const root=this.shadowRoot, p=this.data;
    const stale=!p || !Array.isArray(p.rows) || !Number.isFinite(p.now) || Date.now()-p.now>180000;
    const failed=stale || this.status?.attributes.severity==='error';
    const message=this.status?.attributes.severity==='error' ? this.status.state :
      stale ? 'Keine aktuelle Berechnung vom Raspberry Pi.' : p.warning;
    const open=root.querySelector('details')?.open;
    root.innerHTML=failed?'':template(p,p.now,p.updated);
    if(open && !failed)root.querySelector('details').open=true;
    if(message){
      const alert=document.createElement('ha-alert');
      alert.alertType=failed?'error':'warning';
      alert.setAttribute('role','alert');
      alert.style.cssText='display:block;margin-bottom:12px';
      alert.textContent=(failed?'PV-Prognose nicht verfügbar. ':'Eingeschränkte Prognose. ')+message;
      root.prepend(alert);
    }
  }
}
if(!customElements.get('tablet-pv-forecast'))customElements.define('tablet-pv-forecast',TabletPvForecast);
