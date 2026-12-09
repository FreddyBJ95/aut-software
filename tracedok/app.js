(() => {
  'use strict';
  const C = window.MeasureCore;
  const samplingCore = window.SamplingCore;
  let samplingEditor;
  const $ = id => document.getElementById(id);
  const prefix = 'maaledok.v1.record.';
  const activeKey = 'maaledok.v1.active';
  const a = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
  const symbols = {
    plus:'<path d="M12 5v14M5 12h14"/>', edit:'<path d="m14 5 5 5M4 20l5-1 12-12-4-4L5 15z"/>',
    archive:'<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v12h14V8m-10 4h6"/>',
    device:'<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>',
    clipboard:'<path d="M8 5H5v16h14V5h-3"/><rect x="8" y="3" width="8" height="4" rx="1.5"/><path d="M8 12h8m-8 4h5"/>',
    activity:'<path d="M2 13h4l3-8 5 15 3-10 2 3h3"/>', file:'<path d="M5 3h9l5 5v13H5z"/><path d="M14 3v6h5M8 13h8m-8 4h6"/>',
    notes:'<path d="M4 4h16v13l-4 4H4zM15 21v-5h5M8 8h8m-8 4h6"/>',
    chevron:'<path d="m8 10 4 4 4-4"/>',lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
    search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
    download:'<path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/>',upload:'<path d="M12 16V4m-5 5 5-5 5 5M4 15v5h16v-5"/>',
    print:'<path d="M7 8V3h10v5M7 17H3V9h18v8h-4"/><path d="M7 14h10v7H7zM17 11h1"/>',
    close:'<path d="m6 6 12 12M18 6 6 18"/>', trash:'<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
    more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    check:'<path d="m4 12 5 5L20 6"/>', alert:'<path d="m12 3 10 18H2zM12 9v5m0 3h.01"/>'
  };
  const icon = name => '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + (symbols[name] || '') + '</svg>';
  document.querySelectorAll('[data-icon]').forEach(node => node.outerHTML = icon(node.dataset.icon));
  function unique() {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
  }
  const isoToday = () => {const d = new Date(); return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');};
  const pointFields = ['label','reference','before','reading','temp','lot','expiry'];
  const docFields = ['customer','site','tag','instrument','serial','technician','date','type','quantity','unit','tolerance','work','customerNote','internalNote','slope','zero','reportLang'];
  function newPoint() { return Object.assign({id:unique()}, Object.fromEntries(pointFields.map(k=>[k,'']))); }
  function newDoc(type = 'sampling') {
    const id = unique(), date = isoToday();
    return {...Object.fromEntries(docFields.map(k=>[k,''])), id, number:'TD-' + date.slice(2,4) + '-' + id.slice(0,8).toUpperCase(), date, type, customerOrderNumber:'', reportLang:'da', includeTemperature:true, ...(type === 'sampling' ? {sampling: samplingCore.create(unique)} : {}), points:Array.from({length:type==='calibration'?2:1},newPoint), updated:''};
  }
  const idPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
  function validDoc(d) {
    return d && idPattern.test(d.id) && typeof d.number === 'string' && typeof d.updated === 'string'
      && docFields.every(k=>typeof d[k] === 'string') && ['sampling','calibration','check','general'].includes(d.type)
      && (d.type !== 'sampling' || (samplingCore.validate(d.sampling) && d.sampling.samples.length > 0 && d.sampling.transmitters.length > 0))
      && (d.includeTemperature === undefined || typeof d.includeTemperature === 'boolean')
      && (d.customerOrderNumber === undefined || typeof d.customerOrderNumber === 'string')
      && ['da','nb'].includes(d.reportLang) && Array.isArray(d.points) && d.points.length
      && d.points.every(p=>p && idPattern.test(p.id) && pointFields.every(k=>typeof p[k]==='string'))
      && new Set(d.points.map(p=>p.id)).size===d.points.length;
  }
  const records = new Map();
  let storageOK = true;
  function storeError() { storageOK=false; $('storage-error').hidden=false; $('save-status').innerHTML=icon('alert')+' Kun i hukommelsen'; }
  try {
    for (let i=0; i<localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      const item = JSON.parse(localStorage.getItem(key));
      if (validDoc(item)) records.set(item.id,item);
    }
  } catch { storeError(); }
  let current;
  try {current=records.get(sessionStorage.getItem(activeKey) || localStorage.getItem(activeKey));} catch {storeError();}
  current ||= newDoc();
  let view='editor', staged=null, toastTimer, printTitle;
  const expanded = new Set();
  function toast(message) { clearTimeout(toastTimer); $('toast').textContent=message; $('toast').hidden=false; toastTimer=setTimeout(()=>$('toast').hidden=true,3900); }
  function setActive() {try {sessionStorage.setItem(activeKey,current.id); localStorage.setItem(activeKey,current.id);} catch {storeError();} }
  function persist(d) {
    d.updated=new Date().toISOString(); records.set(d.id,d);
    try {localStorage.setItem(prefix+d.id,JSON.stringify(d)); storageOK=true; $('storage-error').hidden=true;} catch {storeError();}
  }
  function change(operation) {
    let next=current;
    if (storageOK) {
      try {const raw=localStorage.getItem(prefix+current.id); if(raw){const latest=JSON.parse(raw); if(validDoc(latest)) next=latest;}} catch {storeError();}
    }
    operation(next); current=next; persist(current); setActive(); summary();
  }
  function formTouched(d) {
    if (d.type === 'sampling') {
      const sampling = d.sampling;
      const changedSetup = sampling.offset !== '2.00'
        || ['methodNote','labInstrument','labCalibrationDate','labCalibrationRef'].some(key => sampling[key].trim())
        || sampling.transmitters.some((tx, i) => tx.tag !== ['Transmitter X','Transmitter Y'][i] || tx.model.trim() || tx.serial.trim());
      const enteredSamples = sampling.samples.length > 1 || sampling.samples.some((sample, i) =>
        sample.label !== 'Prøve ' + (i + 1)
        || ['tankAt','labAt','labReading','tankTemp','labTemp','note'].some(key => sample[key].trim())
        || Object.values(sample.readings).some(value => value.trim()));
      const enteredDecisions = Object.values(sampling.adjustments).some(adj =>
        adj.decision !== 'pending' || ['sampleId','referenceTransmitterId','before','after','at','reason'].some(key => (adj[key] || '').trim()));
      if (changedSetup || enteredSamples || enteredDecisions) return true;
    }
    return ['tolerance','slope','zero','unit','quantity','work','customerNote','internalNote'].some(key => d[key].trim())
      || d.points.some(point => pointFields.some(key => point[key].trim()));
  }
  function infoDialog(title, message, button, action) {
    staged=action; $('prompt-title').textContent=title; $('prompt-message').textContent=message;
    $('prompt-confirm').textContent=button; $('prompt').showModal();
  }
  function valClass(status) { return {pass:'success',fail:'danger',unrated:'neutral',missing:'neutral'}[status]; }
  function numInvalid(value, positive=false) {
    if (!value.trim()) return false;
    const n=C.parseNumber(value);return n===null || (positive && n<0);
  }
  function pointInput(p,i,key,label,{type='text',numeric=false}={}) {
    const htmlId='p-'+p.id+'-'+key;
    return '<div class="field point-field"><label for="'+htmlId+'">'+a(label)+'</label><input id="'+htmlId+'" aria-label="'+a(label)+', punkt '+(i+1)+'" type="'+type+'" '+(numeric?'inputmode="decimal" ':'')+'data-pid="'+p.id+'" data-point="'+key+'" value="'+a(p[key])+'" '+(numeric?'placeholder="—"':'')+'></div>';
  }
  function renderPoints() {
    const cal=current.type==='calibration', general=current.type==='general';
    $('point-help').textContent=cal?'Indtast reference og aflæsning før og efter justering.':general?'Registrér en aflæsning. Tilføj en reference ved sammenligningsmåling.':'Registrér bufferens reference og instrumentets aflæsning uden justering.';
    $('points').innerHTML=current.points.map((p,i)=>{
      const isOpen=expanded.has(p.id), number=i+1;
      return '<section class="point-block" data-block="'+p.id+'"><div class="point-head"><span class="point-name"><span class="point-bullet"></span>Punkt '+number+'</span><div class="point-actions"><button type="button" class="icon-btn" data-action="point-options" data-id="'+p.id+'" aria-label="Punktdetaljer for punkt '+number+'" title="Punktdetaljer" aria-expanded="'+isOpen+'">'+icon('more')+'</button>'+
        (current.points.length>1?'<button type="button" class="icon-btn delete-icon" data-action="point-remove" data-id="'+p.id+'" aria-label="Fjern punkt '+number+'" title="Fjern punkt">'+icon('trash')+'</button>':'')+'</div></div><div class="point-values'+(cal?' with-before':'')+'">'+
        pointInput(p,i,'reference',general?'Reference (valgfri)':'Reference-pH',{numeric:true})+
        (cal?pointInput(p,i,'before','Før justering',{numeric:true}):'')+
        pointInput(p,i,'reading',cal?'Efter justering':'Aflæst værdi',{numeric:true})+
        '<div class="point-difference"><span>Afvigelse</span><output data-delta="'+p.id+'">—</output></div></div>'+
        '<div class="point-foot"><button type="button" class="detail-link" data-action="point-options" data-id="'+p.id+'" aria-expanded="'+isOpen+'">'+icon('chevron')+(general?'Punktdetaljer':'Buffer og temperatur')+'</button><span class="point-status" data-rating="'+p.id+'"></span></div>'+
        '<div class="point-extras field-grid" '+(isOpen?'':'hidden')+'>'+
        (general?'':'<p class="buffer-help">Brug bufferens reference-pH ved den målte temperatur.</p>')+pointInput(p,i,'label','Navn på målepunkt')+pointInput(p,i,'temp',general?'Temperatur (°C)':'Buffertemperatur (°C)',{numeric:true})+
        pointInput(p,i,'lot',general?'Reference-ID / lot':'Bufferlot / batch')+pointInput(p,i,'expiry','Udløbsdato',{type:'date'})+'</div></section>';
    }).join('');
  }
  function summary() {
    const unit=C.unit(current);
    $('record-count').textContent=String(records.size);
    if(!storageOK){$('save-status').innerHTML=icon('alert')+' Kun i hukommelsen';}
    else {$('save-status').innerHTML=icon(records.has(current.id)?'check':'device')+(records.has(current.id)?' Gemt lokalt':' Lokal lagring');}
    $('report-number').textContent=current.number;
    $('unit-tag').textContent=unit || 'Måling'; document.querySelector('.unit-suffix').textContent=unit;
    const isSampling = current.type === 'sampling';
    const total = isSampling ? current.sampling.samples.length : current.points.length;
    const count = isSampling
      ? current.sampling.samples.filter(sample => current.sampling.transmitters.every(tx => samplingCore.comparison(sample, tx.id, current).status !== 'missing')).length
      : current.points.filter(p => C.pointStatus(p, current) !== 'missing').length;
    $('progress-label').textContent = isSampling ? 'Fuldførte prøvepar' : 'Registrerede punkter';
    $('point-total').textContent = count + ' / ' + total;
    $('point-progress').style.width = (total ? count * 100 / total : 0) + '%';
    const state=C.overall(current); $('result-status').textContent=C.statusLabel(state); $('result-status').className='pill '+valClass(state);
    $('assessment-link').hidden = !isSampling;
    $('assessment-hint').hidden = !isSampling;
    $('assessment-link').textContent = current.tolerance.trim() ? 'Se eller ændr vurdering' : 'Angiv tilladt afvigelse';
    $('assessment-hint').textContent = !current.tolerance.trim()
      ? 'Angiv den tilladte afvigelse for at få en automatisk vurdering.'
      : state === 'missing' ? 'Vurderingen opdateres, når prøvegrundlag, handling og nødvendige aflæsninger er udfyldt.'
      : 'Slutaflæsningerne vurderes mod det valgte grundlag.';
    current.points.forEach(p=>{
      const block=document.querySelector('[data-block="'+p.id+'"]'); if(!block)return;
      const delta=C.delta(p), rating=C.pointStatus(p,current);
      block.querySelector('output').textContent=delta===null?'—':(delta>0?'+':'')+C.formatNumber(delta);
      const item=block.querySelector('.point-status');
      item.textContent=rating==='missing'?'':C.statusLabel(rating); item.className='point-status '+valClass(rating);
      block.querySelectorAll('[inputmode="decimal"]').forEach(el=>el.setAttribute('aria-invalid',String(numInvalid(el.value))));
    });
    samplingEditor?.update();
    ['slope','zero','tolerance'].forEach(key=>{
      const invalid=numInvalid(current[key],key==='tolerance');
      $(key).setAttribute('aria-invalid',String(invalid));
      document.querySelector('[data-error-for="'+key+'"]').textContent=invalid?(key==='tolerance'?'Brug et tal på 0 eller større.':'Indtast et tal.'):'';
    });
  }
  function renderForm() {
    const isSampling = current.type === 'sampling';
    $('sampling-editor').hidden = !isSampling;
    $('standard-measurements').hidden = isSampling;
    $('instrument-details').hidden = isSampling;
    $('customer-details').open = !isSampling;
    $('tag-label').textContent = isSampling ? 'Tank / udtag' : 'Instrument-TAG';
    $('tag').placeholder = isSampling ? 'F.eks. tank T-201' : 'F.eks. AIT-201';
    $('page-title').textContent = isSampling ? 'pH-prøver og justering' : 'Målejournal';
    $('page-subtitle').textContent = isSampling ? 'Følg prøven fra tanken til prøverummet, og dokumentér justeringen.' : 'Registrér målinger, og saml resultaterne i en rapport til kunden.';
    document.querySelectorAll('[data-field]').forEach(el => {
      if (el.type === 'checkbox') el.checked = current[el.dataset.field] !== false;
      else el.value = current[el.dataset.field] ?? '';
    });
    document.querySelectorAll('.general-only').forEach(el=>el.hidden=current.type!=='general');
    document.querySelectorAll('.cal-only').forEach(el=>el.hidden=current.type!=='calibration');
    $('probe-art').hidden=current.type==='general'; $('generic-art').hidden=current.type!=='general';
    if (isSampling) samplingEditor.render();
    else renderPoints();
    summary();
  }
  function openDoc(doc, scroll=true) {
    current=doc; expanded.clear(); $('instrument-details').open=false; $('electrode-details').open=false;
    setActive(); renderForm(); showView('editor'); if(scroll)window.scrollTo({top:0});
  }
  function showView(next) {
    view=next;
    $('editor').hidden=next!=='editor'; $('archive').hidden=next!=='archive';
    for(const key of ['editor','archive']){const nav=$(key+'-nav');nav.classList.toggle('active',next===key);
      if(next===key)nav.setAttribute('aria-current','page');else nav.removeAttribute('aria-current');}
    if(next==='archive')renderArchive();
  }
  function transmitterTags(doc) {
    return doc.type === 'sampling' ? doc.sampling.transmitters.map(tx => tx.tag).join(' / ') : '';
  }
  function renderArchive(){
    const term=$('search').value.trim().toLocaleLowerCase('da-DK');
    const list=[...records.values()].filter(d=>[d.customer,d.customerOrderNumber,d.site,d.tag,d.number,d.technician,C.typeLabel(d),d.date,d.quantity,transmitterTags(d)].join(' ').toLocaleLowerCase('da-DK').includes(term)).sort((a,b)=>b.updated.localeCompare(a.updated));
    $('archive-list').innerHTML=list.length?list.map(d=>'<div class="record-row"><div class="archive-symbol">'+icon('file')+'</div><div class="record-details"><strong>'+a(d.customer || 'Måling uden kundenavn')+'</strong><span>'+a([d.tag,transmitterTags(d),C.typeLabel(d),C.dateLabel(d.date)].filter(Boolean).join(' · '))+'</span><small>'+a(d.number+(d.customerOrderNumber?.trim()?' · Ordre '+d.customerOrderNumber:''))+'</small></div><span class="pill '+valClass(C.overall(d))+'">'+a(C.statusLabel(C.overall(d)))+'</span><button class="btn secondary small" type="button" data-action="open" data-id="'+d.id+'">Åbn måling</button><button type="button" class="icon-btn delete-icon" data-action="delete-record" data-id="'+d.id+'" aria-label="Slet måling '+a(d.number)+'" title="Slet måling">'+icon('trash')+'</button></div>').join(''):'<div class="empty-state">'+icon(term?'search':'archive')+'<strong>'+(term?'Ingen match':'Ingen gemte målinger')+'</strong><p>'+(term?'Prøv et andet TAG, kundenavn, ordrenummer eller rapportnummer.':'Din første måling vises her, når du begynder at udfylde den.')+'</p></div>';
  }
  function renderReport(){
    const html = current.type === 'sampling' ? window.SamplingReport.render(current) : window.MeasureReport.render(current);
    $('print-root').innerHTML=html;
    return html;
  }
  function resetType(value){
    if(value===current.type)return;
    if(formTouched(current)){
      $('type').value=current.type;
      infoDialog('Skift måletype?', 'Den aktuelle måling bevares i arkivet. Der oprettes en ny måling med samme kunde, instrument og tekniker.', 'Opret ny måling',()=>{
        const next=newDoc(value);
        for(const k of ['customer','site','tag','technician','instrument','serial','date','reportLang']) next[k]=current[k];
        next.customerOrderNumber=current.customerOrderNumber ?? '';
        next.includeTemperature=current.includeTemperature !== false;
        persist(next); openDoc(next); toast('Ny måling oprettet.');
      });
    } else {
      change(d => {
        d.type = value;
        d.points = Array.from({length: value === 'calibration' ? 2 : 1}, newPoint);
        if (value === 'sampling') d.sampling = samplingCore.create(unique);
      });
      renderForm();
    }
  }
  document.addEventListener('input',event=>{
    const el=event.target;
    if(el.id==='search'){renderArchive();return;}
    const key=el.dataset.field, pk=el.dataset.point;
    if(key && key!=='type')change(d=>d[key]=el.type === 'checkbox' ? el.checked : el.value);
    if(pk)change(d=>{const p=d.points.find(x=>x.id===el.dataset.pid); if(p)p[pk]=el.value;});
  });
  $('type').addEventListener('change',e=>resetType(e.target.value));
  document.addEventListener('click',event=>{
    const btn=event.target.closest('[data-action]'); if(!btn)return;
    const id=btn.dataset.id;
    switch(btn.dataset.action){
      case 'assessment': showView('editor'); samplingEditor.showAssessment(); break;
      case 'new': if(!storageOK && records.size){toast('Gem en sikkerhedskopi fra arkivet.');} openDoc(newDoc()); break;
      case 'archive': showView('archive'); break;
      case 'editor': showView('editor'); break;
      case 'open': if(records.has(id))openDoc(records.get(id));break;
      case 'delete-record': {
        const record=records.get(id); if(!record)break;
        infoDialog('Slet måling?', record.number+' og de tilhørende noter slettes fra denne browser. Du kan gemme en sikkerhedskopi fra arkivet først.', 'Slet måling',()=>{
          try {localStorage.removeItem(prefix+id);} catch {storeError();toast('Målingen kunne ikke slettes fra denne browser.');return;}
          records.delete(id);
          if(current.id===id){current=newDoc();expanded.clear();setActive();renderForm();}
          summary();renderArchive();toast('Målingen er slettet.');
        });break;}
      case 'point-add': {const p=newPoint();change(d=>d.points.push(p));renderPoints();summary();document.getElementById('p-'+p.id+'-reference').focus();break;}
      case 'point-remove': {
        const p=current.points.find(x=>x.id===id); if(!p || current.points.length<2)break;
        const remove=()=>{change(d=>{if(d.points.length>1)d.points=d.points.filter(x=>x.id!==id);});renderPoints();summary();};
        if(pointFields.some(k=>p[k].trim()))infoDialog('Fjern målepunkt?', 'Punktets aflæsninger og bufferoplysninger slettes fra denne måling.', 'Fjern punkt',remove);else remove();break;}
      case 'point-options': {
        const block=btn.closest('.point-block'), panel=block.querySelector('.point-extras'), open=panel.hidden;
        if(open)expanded.add(id);else expanded.delete(id);panel.hidden=!open;
        block.querySelectorAll('[aria-expanded]').forEach(b=>b.setAttribute('aria-expanded',String(open)));break;}
      case 'preview': $('report-preview').innerHTML=renderReport();$('report-dialog').showModal();break;
      case 'print': renderReport();window.print();break;
      case 'close': $('report-dialog').close();break;
      case 'cancel': $('prompt').close();staged=null;break;
      case 'confirm': {const fn=staged;staged=null;$('prompt').close();if(fn)fn();break;}
      case 'backup': if(!records.size){toast('Der er ingen gemte målinger endnu.');break;}
        infoDialog('Gem sikkerhedskopi','JSON-filen indeholder alle målinger og interne noter i denne browser. Kundens PDF kan gemmes fra kunderapporten.','Hent sikkerhedskopi',downloadBackup);break;
      case 'import': $('backup-file').value='';$('backup-file').click();break;
    }
  });
  function downloadBackup(){
    const blob=new Blob([JSON.stringify({format:'maaledok',version:3,records:[...records.values()]},null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob), link=document.createElement('a');link.href=url;link.download='TraceDok'+'-intern-'+isoToday()+'.json';
    document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  $('backup-file').addEventListener('change',async event=>{
    const file=event.target.files[0];if(!file)return;
    try {
      const backup=JSON.parse(await file.text());
      if(backup.format!=='maaledok'||![1,2,3].includes(backup.version)||!Array.isArray(backup.records)||!backup.records.every(validDoc))throw Error('format');
      const incoming=backup.records;
      infoDialog('Indlæs sikkerhedskopi?',incoming.length+' måling(er) i filen. Eksisterende målinger bevares. Ved forskellige versioner gemmes den indlæste som en kopi.','Indlæs',()=>{
        let added=0;
        for(const d of incoming){
          let entry=d;
          const match=records.get(d.id);
          if(match){
            if(JSON.stringify(match)===JSON.stringify(d))continue;
            if([...records.values()].some(existing=>existing.importSource===d.id && existing.importVersion===d.updated))continue;
            const fresh=newDoc(d.type);entry={...d,id:fresh.id,number:fresh.number,importSource:d.id,importVersion:d.updated};
          }
          records.set(entry.id,entry);
          try {localStorage.setItem(prefix+entry.id,JSON.stringify(entry));}catch{storeError();}
          added++;
        }
        summary();renderArchive();toast(added+' måling(er) indlæst.');
      });
    } catch {toast('Filen kunne ikke indlæses. Vælg en sikkerhedskopi fra TraceDok eller den tidligere MåleDok.');}
  });
  $('prompt').addEventListener('close',()=>{staged=null;});
  window.addEventListener('beforeprint',()=>{renderReport();printTitle=document.title;document.title=current.number+' - '+(current.tag||C.typeLabel(current));});
  window.addEventListener('afterprint',()=>{if(printTitle)document.title=printTitle;printTitle=null;});
  window.addEventListener('storage',ev=>{
    if(!ev.key?.startsWith(prefix))return;
    if(!ev.newValue){
      const id=ev.key.slice(prefix.length);records.delete(id);
      if(current.id===id){current=newDoc();expanded.clear();setActive();renderForm();}
      summary();if(view==='archive')renderArchive();return;
    }
    try {const d=JSON.parse(ev.newValue);if(!validDoc(d))return;records.set(d.id,d);
      if(current.id===d.id){current=d;renderForm();if($('report-dialog').open)$('report-preview').innerHTML=renderReport();}else summary();
      if(view==='archive')renderArchive();
    } catch { /* Ignore unrelated or malformed records from outside this editor. */ }
  });
  samplingEditor = window.SamplingEditor.createController($('sampling-editor'), {
    getDoc: () => current, change, unique, toast, confirm: infoDialog
  });
  renderForm(); renderReport();
})();
