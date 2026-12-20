import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.HTMLElement=class{attachShadow(){this.shadowRoot={querySelector:()=>null,prepend(alert){this.alert=alert;}}}};
globalThis.document={createElement:()=>({style:{},setAttribute(){}})};
let Card;
globalThis.customElements={get:()=>null,define:(tag,c)=>Card=c};
await import('./pv-prognose.js');
test('A warning keeps the estimate, an error or stale event hides it',()=>{
  const card=new Card();
  const data={now:Date.now(),updated:Date.now(),rows:[],soc:50,endSoc:52,actual:null,pv:2,load:1,sunset:Date.now()+3600000,full:null};
  const display=(forecast,severity='ok')=>{
    card.shadowRoot.alert=null;
    card.hass={states:{'sensor.pv_prognose_restproduktion':{attributes:{forecast}},
      'sensor.pv_prognose_status':{attributes:{severity},state:'Wetterdaten fehlen.'}}};
    return card.shadowRoot;
  };
  const partial=display({...data,warning:'PV-Zähler fehlt.'},'warning');
  assert.match(partial.alert.textContent,/PV-Zähler/);
  assert.match(partial.innerHTML,/PV-Ertrag heute/);
  assert.match(partial.innerHTML,/Gesamt<\/span><strong>—/);
  for(const root of [display(data,'error')]){
    assert.equal(root.innerHTML,'');
    assert.match(root.alert.textContent,/Wetterdaten/);
  }
  assert.equal(display({...data,now:Date.now()-190000}).alert.alertType,'error');
  assert.equal(display(data).alert,null);
  assert.match(card.shadowRoot.innerHTML,/PV-Ertrag heute/);
});
