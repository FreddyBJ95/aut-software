import {resistance, temperature, signal, signalRanges, hydro, pressure, pressureUnits, deviation, ohm, parseNumber} from './model.mjs';
import {translator, toolIds} from './language.mjs';

const el = id => document.getElementById(id);
const make = (tag, text, css) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (css) node.className = css;
  return node;
};
const state = {
  rtd:{sensor:'100',source:'temp',value:'0'},
  loop:{type:'4–20 mA',source:'signal',lower:'0',upper:'10',unit:'bar',value:'12'},
  level:{source:'height',density:'1000',value:'2'},
  pressure:{from:'bar',to:'kPa',value:'1'},
  cal:{unit:'°C',ref:'100',measured:'100,2',tol:'0,5'},
  electric:{pair:'ur',a:'24',b:'1200'}
};
const numberLocales = {da:'da-DK',nb:'nb-NO',en:'en-GB'};
const embedded = document.body.hasAttribute('data-instrument-tool-frame');
if (!embedded) {
  const preference = matchMedia('(prefers-color-scheme: dark)');
  const updateTheme = () => {
    document.documentElement.dataset.theme = preference.matches ? 'dark' : 'light';
  };
  updateTheme();
  preference.addEventListener('change', updateTheme);
}
let locale = 'da';
if (embedded) {
  const preferred = document.body.dataset.instrumentLocale;
  if (Object.hasOwn(numberLocales, preferred)) locale = preferred;
} else {
  try { const saved = localStorage.getItem('instrument-tools-language'); if (Object.hasOwn(numberLocales,saved)) locale = saved; } catch {}
}
let t = translator(locale);
let current = 'rtd';
let offlineStatus = '';
let deferredInstall = null;
const navPaths = {
  rtd:'M10 14.5V5a2 2 0 0 1 4 0v9.5a4.5 4.5 0 1 1-4 0ZM12 8v9',
  loop:'M2 15h4l3-9 5 13 3-10 2 6h3',
  level:'M4 4v15a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V4M5 12q3-3 7 0t7 0',
  pressure:'M3 17a9 9 0 1 1 18 0M12 15l5-6M6 14h1m10 0h1M12 6v2',
  cal:'M3 7h18M3 17h18M8 4v6m8 4v6',
  electric:'M13 2 5 14h6l-1 8 9-13h-7z'
};
const names={rtd:'rtdName',loop:'loopName',level:'levelName',pressure:'pressureName',cal:'calName',electric:'electric'};
function navIcon(id) {
  const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg'), path=document.createElementNS(ns,'path');
  for(const [key,value] of Object.entries({viewBox:'0 0 24 24',width:20,height:20,fill:'none',stroke:'currentColor','stroke-width':1.6,'stroke-linejoin':'round','stroke-linecap':'round','aria-hidden':'true'})) svg.setAttribute(key,value);
  path.setAttribute('d',navPaths[id]); svg.append(path); return svg;
}
function fmt(value,digits=2) {
  if (!Number.isFinite(value)) return '—';
  if (Math.abs(value)>=1e9 || (value!==0 && Math.abs(value)<10**(-digits)/2))
    return value.toLocaleString(numberLocales[locale],{notation:'scientific',maximumFractionDigits:3});
  return value.toLocaleString(numberLocales[locale],{minimumFractionDigits:digits,maximumFractionDigits:digits});
}
function plain(x, places=6) {
  const s=String(Number(x.toFixed(places)));
  return locale === 'en' ? s : s.replace('.',',');
}
function short(x,digits=3) {return Number.isFinite(x) ? Number(x.toFixed(digits)).toLocaleString(numberLocales[locale],{maximumFractionDigits:digits}) : '—';}
function labelUnit(label,unit) { return unit ? t(label)+' ('+unit+')' : t(label); }
function formattedUnit(value, unit, digits = 2) {
  return Number.isFinite(value) ? fmt(value, digits) + ' ' + unit : '—';
}
const toolButtons = toolIds.map(id => {
  const button = make('button');
  button.type = 'button';
  button.dataset.calculator = id;
  button.append(navIcon(id), make('span'));
  button.addEventListener('click', () => {
    if (id === current) return;
    if (embedded) {
      current = id;
      initPage();
    } else {
      location.hash = id;
    }
  });
  return button;
});
el('nav').append(...toolButtons);

function initPage() {
  t=translator(locale);
  document.documentElement.lang=locale;
  document.title=t('app');
  document.querySelectorAll('[data-i]').forEach(n=>n.textContent=t(n.dataset.i));
  el('locale').value=locale;
  el('locale').setAttribute('aria-label',t('language'));
  el('nav').setAttribute('aria-label',t('toolbox'));
  el('offline').textContent=offlineStatus ? t(offlineStatus) : '';
  for (const button of toolButtons) {
    const id = button.dataset.calculator;
    button.lastElementChild.textContent = t(id);
    if (id === current) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  renderFields();
}
function setTool() {const target=location.hash.slice(1);current=toolIds.includes(target)?target:'rtd';initPage();}
el('locale').addEventListener('change',e=>{
  locale=e.target.value;
  if (!embedded) {
    try {localStorage.setItem('instrument-tools-language',locale);} catch {}
  }
  initPage();
});
window.addEventListener('hashchange',setTool);

function choices(keys) {return keys.map(k=>[k,t(k)]);}
function literalChoices(keys) {return keys.map(k=>[k,k]);}
function fieldSpecs() {
  const s=state[current];
  switch(current) {
    case 'rtd': return [
      ['sensor',t('sensor'),[['100','Pt100'],['1000','Pt1000']]],
      ['source',t('input'),choices(['temp','res'])],
      ['value',labelUnit(s.source,s.source==='temp'?'°C':'Ω')]
    ];
    case 'loop': return [
      ['type',t('type'),literalChoices(Object.keys(signalRanges))],
      ['source',t('input'),choices(['signal','process'])],['lower',t('lower')],['upper',t('upper')],
      ['unit',t('unit'),'text'],['value',labelUnit(s.source,s.source==='signal'?signalRanges[s.type][2]:s.unit)]
    ];
    case 'level': return [
      ['source',t('input'),choices(['height','dp'])],['density',labelUnit('density','kg/m³')],
      ['value',labelUnit(s.source,s.source==='height'?'m':'mbar')]
    ];
    case 'pressure': return [
      ['from',t('from'),literalChoices(Object.keys(pressureUnits))],['to',t('to'),literalChoices(Object.keys(pressureUnits))],
      ['value',labelUnit('pressureValue',s.from)]
    ];
    case 'cal': return [
      ['unit',t('unit'),'text'],['ref',labelUnit('ref',s.unit)],['measured',labelUnit('measured',s.unit)],['tol',labelUnit('tol',s.unit)]
    ];
    case 'electric': return [
      ['pair',t('pair'),[['ur','U (V) + R (Ω)'],['ui','U (V) + I (mA)'],['ir','I (mA) + R (Ω)']]],
      ['a',s.pair==='ir'?labelUnit('amp','mA'):labelUnit('volt','V')],['b',s.pair==='ui'?labelUnit('amp','mA'):labelUnit('res','Ω')]
    ];
  }
}
function changeChoice(key,next){
  const s=state[current], raw=parseNumber(s.value);
  if(current==='rtd') {
    const r0=Number(s.sensor);
    const temp=s.source==='temp'?raw:temperature(raw,r0);
    s[key]=next;
    if(Number.isFinite(temp)&&temp>=-200&&temp<=850) s.value=plain(s.source==='temp'?temp:resistance(temp,Number(s.sensor)),6);
  } else if(current==='loop') {
    const lo=parseNumber(s.lower),hi=parseNumber(s.upper);
    const old=signal(raw,lo,hi,signalRanges[s.type],s.source==='signal');
    s[key]=next;
    if(old&&key==='source') s.value=plain(old.value);
    else if(old&&key==='type'&&s.source==='signal') {const [a,b]=signalRanges[s.type];s.value=plain(a+(b-a)*old.percent/100);}
  } else if(current==='level') {
    const val=hydro(raw,parseNumber(s.density),s.source==='dp');
    s[key]=next; if(Number.isFinite(val)) s.value=plain(val);
  } else if(current==='electric') {
    const last=ohm(parseNumber(s.a),parseNumber(s.b),s.pair);
    s[key]=next;
    if(last){s.a=plain(next==='ir'?last.milliamps:last.voltage);s.b=plain(next==='ui'?last.milliamps:last.resistance);}
  } else s[key]=next;
}
function renderFields() {
  el('title').textContent=t(names[current]);el('purpose').textContent=t(current+'Intro');
  const controls=el('controls'); controls.replaceChildren();
  const group=make('div',undefined,'fields'); controls.append(group);
  for(const [key,label,options] of fieldSpecs()){
    const wrapper=make('label',undefined,'field'), caption=make('span',label); caption.dataset.keyLabel=key;
    const select=Array.isArray(options);
    const field=make(select?'select':'input');field.id='field-'+key;
    if(select) {
      for(const [value,text] of options){const option=make('option',text);option.value=value;field.append(option);}
      field.addEventListener('change',()=>{changeChoice(key,field.value);renderFields();el('field-'+key).focus();});
    } else {
      field.type='text';field.inputMode=options==='text'?'text':'decimal';field.autocomplete='off';field.maxLength=options==='text'?12:20;
      field.addEventListener('input',()=>{
        state[current][key]=field.value;
        if(key==='unit') {
          for(const [fieldKey,fieldLabel] of fieldSpecs()) document.querySelector('[data-key-label="'+fieldKey+'"]').textContent=fieldLabel;
        }
        refresh();
      });
      field.addEventListener('change',announce);
    }
    field.value=state[current][key];wrapper.append(caption,field);group.append(wrapper);
  }
  if(current==='rtd'||current==='loop') buildSlider(controls);
  refresh();
}
function updateInput(value) {
  state[current].value=plain(value,6);
  el('field-value').value=state[current].value;
  refresh();
}
function applySlide(v) {
  const s=state[current];
  if(current==='rtd') updateInput(s.source==='temp'?v:resistance(v,Number(s.sensor)));
  else {
    const range=signalRanges[s.type];const a=s.source==='signal'?range[0]:parseNumber(s.lower),b=s.source==='signal'?range[1]:parseNumber(s.upper);
    if(Number.isFinite(a)&&Number.isFinite(b)&&a!==b) updateInput(a+(b-a)*v/100);
  }
}
function buildSlider(parent) {
  const rtd=current==='rtd', section=make('div',undefined,'slider-block'),line=make('div',undefined,'slider-heading');
  const label=make('label',t(rtd?'temp':'span'));label.htmlFor='slider';
  const value=make('span');value.id='slider-value';line.append(label,value);
  const slider=make('input',undefined,'range');slider.id='slider';slider.type='range';
  slider.min=rtd?-200:0;slider.max=rtd?850:100;slider.step=rtd?'0.1':'0.1';
  slider.addEventListener('input',()=>applySlide(slider.valueAsNumber));slider.addEventListener('change',announce);
  const ticks=make('div',undefined,'slider-ticks');ticks.append(make('span',rtd?'−200 °C':'0 %'),make('span',rtd?'850 °C':'100 %'));
  const quick=make('div',undefined,'quick');quick.setAttribute('role','group');quick.setAttribute('aria-label',t('testpoints'));
  for(const v of rtd?[-1,0,100,250,650,1]:[0,25,50,75,100]){
    const relative=rtd&&Math.abs(v)===1;
    const btn=make('button',relative?(v<0?'−1 °C':'+1 °C'):v+(rtd?' °C':' %'));
    btn.type='button';if(!relative) btn.dataset.point=v;
    btn.addEventListener('click',()=>{if(!slider.disabled){applySlide(relative?Math.max(-200,Math.min(850,slider.valueAsNumber+v)):v);announce();}});
    quick.append(btn);
  }
  section.append(line,slider,ticks,quick);parent.append(section);
}
function announce(){el('announce').textContent=el('result-label').textContent+' '+el('result').textContent+' '+el('unit').textContent;}
function drawCurve(values,position,caption) {
  const plot=el('plot');plot.hidden=false;el('plot-label').textContent=caption;plot.querySelector('svg').setAttribute('aria-label',caption);
  const x=v=>4+212*v,y=v=>76-66*v;
  el('curve').setAttribute('d',values.map(([a,b],i)=>(i?'L':'M')+x(a).toFixed(2)+' '+y(b).toFixed(2)).join(' '));
  const show=position&&position.every(Number.isFinite)&&position.every(v=>v>=0&&v<=1);
  el('point').style.display=el('guide').style.display=show?'':'none';
  if(show){const [a,b]=position;el('point').setAttribute('cx',x(a));el('point').setAttribute('cy',y(b));el('guide').setAttribute('d','M'+x(a)+' 77V'+y(b)+'H4');}
}
function rows(title,entries) {
  const wrap=el('details-wrap');wrap.hidden=!entries.length;el('details-title').textContent=t(title);
  const box=el('details');box.replaceChildren();
  for(const [label,value] of entries){const row=make('div',undefined,'result-row');row.append(make('span',label),make('b',value));box.append(row);}
}
const curvePoints=Array.from({length:43},(_,i)=>{const a=i/42;return [a,(resistance(-200+a*1050,100)-resistance(-200,100))/(resistance(850,100)-resistance(-200,100))];});
function refresh(){
  const s=state[current], n=key=>parseNumber(s[key]), v=n('value');
  let label='',unit='',result=NaN,digits=2,foot='',method='',warning='',cursor=NaN,slideAllowed=true,table=[],tableTitle='other';
  el('plot').hidden=true;
  if(current==='rtd'){
    const r0=Number(s.sensor),forward=s.source==='temp',temp=forward?v:temperature(v,r0);
    result=forward?resistance(v,r0):temp;label=t(forward?'res':'temp');unit=forward?'Ω':'°C';
    method='IEC 60751 · Callendar–Van Dusen';foot='Pt'+r0+' · '+(Number.isFinite(temp)?short(temp,2)+' °C':'—');
    if(Number.isFinite(v)&&!Number.isFinite(result)) warning=t('rtdError');
    cursor=Number.isFinite(result)?temp:NaN;
    const ohms=resistance(temp,r0),min=resistance(-200,r0),max=resistance(850,r0);
    drawCurve(curvePoints,[(temp+200)/1050,(ohms-min)/(max-min)],t('curve')+' · Ω / °C');
  }else if(current==='loop'){
    const lo=n('lower'),hi=n('upper'),range=signalRanges[s.type],forward=s.source==='signal';
    const calc=signal(v,lo,hi,range,forward);result=calc?.value??NaN;label=t(forward?'process':'signal');unit=forward?s.unit:range[2];
    cursor=calc?.percent??NaN;slideAllowed=[lo,hi].every(Number.isFinite)&&lo!==hi;
    if(lo===hi) warning=t('spanError');else if(cursor<0||cursor>100) warning=t('nominal');
    const frac=cursor/100;drawCurve([[0,hi>lo?0:1],[1,hi>lo?1:0]], [frac,hi>lo?frac:1-frac],t('linear'));
    foot=s.type+' · '+short(cursor,2)+' %';method=t('linear');tableTitle='testpoints';
    table=[0,25,50,75,100].map(p=>[p+' % · '+short(range[0]+(range[1]-range[0])*p/100)+' '+range[2],
      slideAllowed ? short(lo+(hi-lo)*p/100)+' '+s.unit : '—']);
  }else if(current==='level'){
    const inv=s.source==='dp';result=hydro(v,n('density'),inv);label=t(inv?'height':'dp');unit=inv?'m':'mbar';digits=inv?3:2;
    if(v<0||n('density')<=0) warning=t('levelError');
    foot='ρ = '+short(n('density'))+' kg/m³';method='Δp = ρ · g · h';
    table=[[t('height'),formattedUnit(inv?result:v,'m',3)],[t('dp'),formattedUnit(inv?v:result,'mbar')],['g','9'+(locale==='en'?'.':',')+'80665 m/s²']];
  }else if(current==='pressure'){
    result=pressure(v,s.from,s.to);label=t('converted');unit=s.to;digits=3;foot=short(v,6)+' '+s.from;tableTitle='allUnits';
    table=Object.keys(pressureUnits).filter(k=>k!==s.to).map(k=>[k,formattedUnit(pressure(v,s.from,k),k,4)]);
  }else if(current==='cal'){
    const calc=deviation(n('measured'),n('ref'),n('tol'));result=calc?.error??NaN;label=t('error');unit=s.unit;
    if(n('tol')<0) warning=t('tolError');foot=calc?t(calc.within?'inside':'outside'):'—';method=t('delta');tableTitle='criterion';
    table=[[t('ref'),Number.isFinite(n('ref')) ? short(n('ref'),6)+' '+unit : '—'],
      [t('allowed'),calc ? short(n('ref')-n('tol'),6)+' … '+short(n('ref')+n('tol'),6)+' '+unit : '—']];
  }else{
    const calc=ohm(n('a'),n('b'),s.pair);
    const primary={ur:['amp','milliamps','mA'],ui:['res','resistance','Ω'],ir:['volt','voltage','V']}[s.pair];
    label=t(primary[0]);unit=primary[2];result=calc?.[primary[1]]??NaN;foot='U = R × I';method='P = U × I';tableTitle='calc';
    if(n('b')<=0||n('a')<0) warning=t('electricError');
    table=[[t('volt'),formattedUnit(calc?.voltage,'V')],[t('amp'),formattedUnit(calc?.milliamps,'mA')],
      [t('res'),formattedUnit(calc?.resistance,'Ω')],[t('power'),formattedUnit(calc?.watts,'W',3)]];
  }
  if(!Number.isFinite(result)&&!warning) warning=t('incomplete');
  const reading = el('result');
  const display = fmt(result,digits);
  reading.textContent = display;
  reading.toggleAttribute('data-long', display.length > 10);
  el('result-label').textContent=label;el('unit').textContent=unit;
  el('meter-foot').textContent=foot;el('method').textContent=method;
  rows(tableTitle,table);
  const feedback=el('feedback');
  if (feedback.textContent !== warning) feedback.textContent = warning;
  const slider=el('slider');
  if(slider){
    slider.disabled=!slideAllowed;
    slider.value=Number.isFinite(cursor)?cursor:Number(slider.min);
    const u=current==='rtd'?' °C':' %';el('slider-value').textContent=Number.isFinite(cursor)?short(cursor,2)+u:'—';
    slider.setAttribute('aria-valuetext',el('slider-value').textContent);
    document.querySelectorAll('.quick button').forEach(btn=>{btn.disabled=!slideAllowed;btn.classList.toggle('active',btn.hasAttribute('data-point')&&Math.abs(cursor-Number(btn.dataset.point))<1e-5);});
  }
}

setTool();
if (!embedded) {
  const installed = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  el('install').hidden=installed;
  window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();deferredInstall=event;});
  window.addEventListener('appinstalled',()=>{deferredInstall=null;el('install').hidden=true;});
  el('install').addEventListener('click',async()=>{
    if(deferredInstall){const event=deferredInstall;deferredInstall=null;try{await event.prompt();await event.userChoice;return;}catch{}}
    const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
    el('install-text').textContent=t(ios?'helpIOS':'helpBrowser');el('install-help').showModal();
  });
  if('serviceWorker' in navigator){
    navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{
      offlineStatus='offline';el('offline').textContent=t(offlineStatus);
    }).catch(()=>{offlineStatus='offlineFail';el('offline').textContent=t(offlineStatus);});
  }
}
