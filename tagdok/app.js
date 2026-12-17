(()=>{
'use strict';
const $=sel=>document.querySelector(sel), main=$('#main'), modal=$('#modal'), picker=$('#file');
const labels=['Skapnr.','Tag-nr.','Nippeltilstand','Mangler tagskilt','Andre feil','Plassering','Kommentarer'];
const text=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const icon=name=>`<svg viewBox="0 0 24 24" class="ico" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TDIcons[name]||TDIcons.file}</svg>`;
const b=(act,label,ic='',css='',attrs='')=>`<button type="button" data-do="${act}" class="b ${css}" ${attrs}>${ic?icon(ic):''}${label}</button>`;
const ib=(act,name,ic,off=false)=>b(act,'',ic,'icon flat',`title="${text(name)}" aria-label="${text(name)}" ${off?'disabled':''}`);
const uid=()=>crypto.randomUUID();
const clean=s=>(s||'').trim().toLocaleLowerCase('nb').replace(/[\s\u2010-\u2014_-]+/g,'');
const identifier=s=>s.trim().toUpperCase();
const pairKey=r=>JSON.stringify(r.fields.slice(0,2).map(identifier));
const lastRow=rows=>rows.reduce((max,r)=>Math.max(max,r.row),2);
const sortCollator=new Intl.Collator('nb',{numeric:true,sensitivity:'base'});
const printable=s=>text(s||'–');
const cabLabel=d=>d.fields[0]||'Uten skapnr.';
const tagLabel=d=>d.fields[1]||'Rad '+d.row;
const display=a=>a.num||a.caption||a.name;
const disabled=x=>x?'disabled':'';
const ok=['ok','iorden','god','bra','intakt','hel','tett','godkjent','utenfeil','ingenfeil','nei','no','0','false','usann','ingenavvik','ingen','ia','n/a','ikkeaktuelt'];
const isOK=str=>ok.includes(clean(str).replace(/[.!]$/,''));
const isUnclear=str=>['','?','ukjent','ikkekontrollert','ikkevurdert','ikkesjekket','ikketestet'].includes(clean(str));
const isBad=str=>!isUnclear(str)&&!isOK(str);
const flagged=r=>r.fields.slice(2,5).some(isBad);
const pageSize=100;
const excelExt='.xlsx,.xlsm,.csv,.tsv';
const photoExt='.jpg,.jpeg,.png,.webp';
let project=null,all=[],filtered=[],assets=[],byId=new Map(),projects=[],networkInstall=null,offlineReady=false;
let loading=false,noticeTimer,lastPick,book,sourceFile,preview,readSeq=0,assetRow=null,editAsset=null,removeChoice=null,applyChange=null,activePdf=null,renderSeq=0;
const initial=()=>({view:'list',focus:null,cab:'',tag:'',word:'',column:'-1',only:false,sort:-1,dir:1,page:0,tab:'cab',doc:'',pdfPage:1,zoom:1,pin:false});
let state=initial();
function feedback(s){$('#notice').textContent=s;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('#notice').textContent='',4200)}
function showError(e){
 const msg=e.code==='STALE'?e.message+' Åpne prosjektet på nytt under Prosjekter.':e.message||String(e);
 if(modal.open&&$('#err')){$('#err').textContent=msg;$('#err').scrollIntoView({block:'nearest'})}
 else dialog('Kunne ikke fullføre',`<p class="break">${text(msg)}</p><div class="mod-actions">${b('close','Lukk')}</div>`)
}
function dialog(title,html,wide=false){
 modal.className=wide?'wide':'';
 modal.innerHTML=`<div class="mod-head"><h2 id="modTitle">${text(title)}</h2>${ib('close','Lukk','x')}</div><div class="mod-body">${html}<div id="err" class="feedback" role="alert"></div></div>`;
 if(!modal.open)modal.showModal();
 modal.scrollTop=0;
}
function close(){modal.close();modal.innerHTML='';++readSeq;book=null;preview=null;sourceFile=null;assetRow=null;editAsset=null;applyChange=null}
modal.addEventListener('cancel',e=>{e.preventDefault();if(!loading)close()});
function actions(action,name,ic='check',before=''){
 return `<div class="mod-actions">${before}${b('close','Avbryt')}${b(action,name,ic,'primary')}</div>`
}
async function work(msg,fn){
 if(loading)return;
 loading=true;$('#busyText').textContent=msg;$('#busy').hidden=false;
 modal.setAttribute('data-busy','');modal.inert=true;
 try{await fn()}catch(e){showError(e)}
 finally{loading=false;$('#busy').hidden=true;modal.inert=false;modal.removeAttribute('data-busy')}
}
function confirmAction(title,message,caption,fn){
 applyChange=fn;
 dialog(title,`<p>${text(message)}</p>${actions('confirm',caption,'check')}`)
}
function grab(blob,name){
 const a=document.createElement('a'),url=URL.createObjectURL(blob);
 a.href=url;a.download=name.replace(/[<>:"/\\|?*\x00-\x1F]/g,'-');document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),60000)
}
function exportRows(format,rows,settings={}){
 const pdf=format==='pdf',label=pdf?'PDF':'Excel';
 return work('Oppretter '+label+'-fil …',async()=>{
  if(!rows.length)throw Error('Velg minst én tag for å eksportere.');
  const blob=pdf?await TagPDF.write({project,rows,compact:true,pictures:false,drawings:true,...settings}):await TagExcel.write(rows);
  const name=project.name+'-'+(pdf&&settings.compact===false?'Fotorapport':'Tagregister')+'-'+new Date().toISOString().slice(0,10);
  grab(blob,name+(pdf?'.pdf':'.xlsx'));
  if(modal.open)close();
  feedback(label+' · '+rows.length+(rows.length===1?' rad':' rader')+' eksportert');
 })
}
function choose(accept,fn,many=false){
 picker.value='';picker.accept=accept;picker.multiple=many;lastPick=fn;picker.click()
}
picker.onchange=()=>{if(picker.files.length)lastPick?.([...picker.files])};
function remember(s){try{if(s)localStorage.setItem('td-last',s);else localStorage.removeItem('td-last')}catch{}}
function cleanAssets(){
 ++renderSeq;activePdf?.destroy().catch(()=>{});activePdf=null;
 assets.forEach(a=>{if(a.url)URL.revokeObjectURL(a.url)});assets=[];
}
function rebuild(){
 cleanAssets();
 if(!project){all=[];filtered=[];return}
 let groups=new Map();
 assets=project.assets.map(a=>({...a,url:a.blob?URL.createObjectURL(a.blob):''}));
 for(const a of assets){const k=a.kind+':'+a.owner;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(a)}
 all=project.rows.map(r=>({...r,bad:flagged(r),unknown:isUnclear(r.fields[2])||isUnclear(r.fields[3]),norm:r.fields.map(clean),cabDocs:groups.get('cab:'+r.fields[0])||[],tagDocs:groups.get('tag:'+r.id)||[],photos:groups.get('photo:'+r.id)||[]}));
 byId=new Map(all.map(d=>[d.id,d]));
}
async function activate(p,focus=null){
 TagReports.clear?.();project=p;state=initial();state.focus=focus;remember(p?.id);
 projects=await TagStore.list();rebuild();
 document.title=(project?project.name+' · ':'')+'TagDok';draw();
}
async function commit(next,message){
 await TagStore.save(next);project=next;projects=await TagStore.list();
 close();rebuild();draw();feedback(message||'Lagret på denne enheten')
}
const current=()=>byId.get(state.focus);
const rowStatus=d=>d.bad?`<span class="flag bad">${icon('triangle-alert')}Avvik</span>`:isUnclear(d.fields[2])||isUnclear(d.fields[3])?'':'<span class="ok flag">'+icon('circle-check')+'Ingen registrerte avvik</span>';
function header(){
 const open=!!project;
 $('#mast').innerHTML=`<div class="inner"><div class="logo"><span class="bglogo" aria-label="BechGate">BG</span>TagDok</div>
 ${open?b('projects','<span>'+text(project.name)+'</span>'+icon('chevron-down'),'folder','flat project','aria-label="Åpne prosjekter" title="Prosjekter"'):''}
 <div class="line end tools">${open?b('new-tag','Ny tag','plus','primary')+b('import','Importer Excel','file-spreadsheet','','aria-label="Importer Excel" title="Importer Excel"')+b('backup','Sikkerhetskopi','download','','aria-label="Last ned sikkerhetskopi" title="Last ned sikkerhetskopi"')+ib('projects','Prosjekter og eksport','ellipsis'):location.protocol==='file:'?'<span class="line">'+icon('hard-drive')+'Lokal utgave</span>':b('install','Installer','monitor-down','flat')}
 ${ib('help','Hjelp og installasjon','circle-help')}</div></div>`;
 $('#nav').innerHTML=!open?'':`<nav class="inner" aria-label="Arbeidsområde">${[['list','Tagregister','table-2'],['plans','Skap og tegning','panels-top-left'],['reports','Rapport','file-text']].map(([v,t,i])=>`<button type="button" data-do="view:${v}" class="tab ${state.view===v?'active':''}" ${state.view===v?'aria-current="page"':''}>${icon(i)} ${t}</button>`).join('')}<span class="end line weak">${icon('hard-drive')}Lokalt på denne enheten</span></nav>`;
}
function foot(){
 $('#foot').innerHTML=`<div class="inner">${project?`<span>${icon('file-spreadsheet')} ${text(project.filename)} · ${text(project.sheet)}</span><span>${all.length.toLocaleString('nb')} rader</span>`:'<span>BechGate · TagDok 1.1</span>'}
 <span class="end">${icon(offlineReady?'circle-check':'hard-drive')} ${offlineReady?'Klar for frakoblet bruk':'Lokal lagring'}</span>
 ${location.protocol==='file:'?'':b('install','Installer på PC','monitor-down','flat')}</div>`;
}
function home(){
 main.innerHTML=`<div class="welcome"><div class="start-title"><h1>Tagregister</h1>${projects.length?b('projects','Åpne prosjekt','folder-open'):''}</div>
 <div class="landing" id="drop">
 <div class="intro"><div class="cap">${icon('file-spreadsheet')} Nytt prosjekt</div>
 <h2>Start et tagregister</h2>
 <p>Dra en Excel-fil hit eller legg inn den første taggen selv. Knytt bilder og tegninger til registeret og eksporter til PDF og Excel.</p>
 <div class="launch-buttons">${b('import','Velg Excel-fil','upload','primary big')}${b('new-tag','Ny tag','plus','big')}</div>
 <div class="line wrap weak">Excel (.xlsx, .xlsm) · CSV · TSV ${b('template','Last ned mal','download','flat')}</div></div>
 <div class="plate">${plate()}</div></div>
 <div class="structure"><div><h3>Kolonner i rad 2</h3><div class="weak">Data fra rad 3</div></div><ul>${labels.map((t,i)=>`<li><span>${'ABCDEFG'[i]}2</span>${t}</li>`).join('')}</ul></div>
 <div class="line wrap" style="margin-top:16px">${b('restore','Åpne sikkerhetskopi','archive-restore')}<span class="weak">Prosjektene lagres i denne nettleseren. Ta sikkerhetskopi før du bytter PC.</span></div>
 </div>`;
 const zone=$('#drop');zone.ondragover=e=>{e.preventDefault();zone.classList.add('drag')};zone.ondragleave=()=>zone.classList.remove('drag');
 zone.ondrop=e=>{e.preventDefault();zone.classList.remove('drag');const f=e.dataTransfer.files[0];if(f)fileAction(f)}
}
function fileAction(f){if(/\.zip$/i.test(f.name))return restore(f);return work('Leser filen …',async()=>{
 sourceFile=f;book=await TagExcel.open(f);
 dialog('Importer fra Excel',`<div class="weak line">${icon('file-spreadsheet')} ${text(f.name)}</div>
 <div class="double"><label class="fld">Prosjektnavn<input id="pname" maxlength="150" value="${text(f.name.replace(/\.[^.]+$/,''))}"></label>
 <label class="fld">Ark<select id="sheet">${book.sheets.map((n,i)=>`<option value="${i}">${text(n)}</option>`).join('')}</select></label></div>
 <div id="sample"></div>
 ${project?`<label class="tick"><input id="update" type="checkbox"> Oppdater «${text(project.name)}» og behold vedlegg</label><div class="callout warning" id="replaceInfo" hidden>Excel erstatter tidligere importerte rader og lokale feltendringer. Manuelt opprettede tagger som mangler i filen, beholdes. Vedlegg beholdes ved entydig treff på skapnr. og tag-nr. Ta en sikkerhetskopi først.</div>`:''}
 <div class="mod-actions">${b('close','Avbryt')}${b('start','Opprett prosjekt','check','primary','disabled')}</div>`,true);
 $('#sheet').onchange=readSheet;
 if($('#update'))$('#update').onchange=()=>{const on=$('#update').checked;$('#pname').disabled=on;$('#replaceInfo').hidden=!on;$('[data-do="start"]').textContent=on?'Oppdater prosjekt':'Opprett prosjekt'};
 await readSheet()
})}
async function readSheet(){
 const n=++readSeq,ix=Number($('#sheet').value);preview=null;
 $('#sample').textContent='Leser rader …';$('#err').textContent='';$('[data-do="start"]').disabled=true;
 try{
 const v=await book.read(ix);if(n!==readSeq)return;
 preview=v;const row=v.headerRow||2;
 let warnings=[...(v.warnings||[])];
 
 const seen=new Set();let doubles=0;
 for(const r of v.rows){let k=JSON.stringify(r.fields.slice(0,2));if(seen.has(k))doubles++;seen.add(k)}
 if(doubles)warnings.push(`${doubles} gjentatte kombinasjoner av skap og tag. Radene beholdes separat.`);
 $('#sample').innerHTML=`<div class="line wrap" style="margin-bottom:10px"><b>${v.rows.length.toLocaleString('nb')} datarader</b><span class="weak">Overskrifter i rad ${row} · Data fra rad ${row+1}</span></div>
 <div class="scroller"><table class="grid"><thead><tr><th>Felt i TagDok</th><th>Overskrift i filen</th><th>Første datarad</th></tr></thead><tbody>${labels.map((t,i)=>`<tr><td>${t}</td><td><b>${'ABCDEFG'[i]}${row}</b> &nbsp;${printable(v.headers[i])}</td><td>${printable(v.rows[0]?.fields[i]?.slice(0,120))}</td></tr>`).join('')}</tbody></table></div>
 ${warnings.length?'<div class="callout warning">'+warnings.map(text).join('<br>')+'</div>':''}${v.rows.length?'':'<div class="feedback">Ingen datarader i arket. Velg et annet ark.</div>'}`;
 $('[data-do="start"]').disabled=!v.rows.length
 }catch(e){if(n===readSeq){$('#sample').innerHTML='';showError(e)}}
}
async function startProject(){
 if(!preview?.rows.length)return;
 let updating=$('#update')?.checked;
 const name=updating?project.name:$('#pname').value.trim();if(!name)throw Error('Fyll inn prosjektnavn.');
 let next={id:uid(),name,filename:sourceFile.name,sheet:book.sheets[Number($('#sheet').value)],rows:preview.rows.map(r=>({id:uid(),row:r.row,fields:r.fields.map(x=>x.trim())})),assets:[],marks:{},updated:0};
 if(updating){
  function index(rows){let m=new Map();for(const d of rows){const k=pairKey(d);m.set(k,m.has(k)?null:d)}return m}
  const old=index(project.rows),newMap=index(next.rows);
  let number=lastRow(next.rows);
  // Keep cabinet spelling stable for shared drawings when an import changes only the case.
  const owners=new Map(project.assets.filter(a=>a.kind==='cab').map(a=>[identifier(a.owner),a.owner]));
  const exactNames=new Set(project.rows.map(r=>r.fields[0]));
  for(const n of next.rows){
   const name=owners.get(identifier(n.fields[0]));
   if(name&&!exactNames.has(n.fields[0]))n.fields[0]=name;
  }
  for(const r of project.rows){
   if(r.manual&&!newMap.has(pairKey(r))){
    const retained={...r,row:++number};
    next.rows.push(retained);newMap.set(pairKey(r),retained);
   }
  }
  const cabs=new Set(next.rows.map(r=>r.fields[0]));
  const used=new Set(project.assets.filter(a=>a.kind!=='cab').map(a=>a.owner));
  Object.values(project.marks||{}).forEach(obj=>Object.keys(obj).forEach(id=>used.add(id)));
  if(project.assets.some(a=>a.kind==='cab'&&!cabs.has(a.owner)))throw Error('Et skap med tegning mangler i den nye filen. Opprett et nytt prosjekt for å beholde originalen.');
  for(const r of project.rows){
   const n=newMap.get(pairKey(r));
   if(old.get(pairKey(r))&&n&&r.fields[1]){n.id=r.id;if(r.manual)n.manual=true}
   else if(used.has(r.id))throw Error('Vedlegg til '+tagLabel(r)+' kan ikke kobles entydig. Kontroller skap og tag-nr. eller opprett et nytt prosjekt.')
  }
  Object.assign(next,{id:project.id,updated:project.updated,assets:project.assets,marks:project.marks})
 }
 await TagStore.save(next);close();await activate(next);feedback(`${all.length} rader i prosjektet`);
}
function restore(f){return work('Åpner sikkerhetskopi …',async()=>{const p=await TagStore.unpack(f);if(projects.some(v=>v.name===p.name))p.name=p.name.slice(0,990)+' (kopi)';await TagStore.save(p);close();await activate(p);feedback('Sikkerhetskopien er åpnet som et nytt prosjekt.')})}
function projectsDialog(){
 dialog('Prosjekter på denne enheten',`<div class="line wrap">${b('import','Importer Excel','file-spreadsheet','primary')}${b('new-manual','Nytt prosjekt','plus')}${b('restore','Åpne sikkerhetskopi','archive-restore')}</div>
 <div class="project-list">${projects.map(p=>`<div class="line"><button data-do="project:${p.id}" class="item ${p.id===project?.id?'current':''}"><span><b>${text(p.name)}</b></span><span class="weak">${p.count} rader · ${new Date(p.updated).toLocaleString('nb-NO')}</span></button>${ib('delete:'+p.id,'Slett prosjekt','trash-2')}</div>`).join('')}</div>
 ${project?`<h3>${text(project.name)}</h3><div class="line wrap">${b('backup','Sikkerhetskopi med vedlegg','archive')}${b('all-pdf','Alle rader · PDF','file-text')}${b('excel','Alle rader · Excel','file-spreadsheet')}</div>
 <p class="weak">Sikkerhetskopien er en ZIP-fil med prosjektdata og vedlegg. Excel-eksporten er et nytt ark med verdiene i A–G.</p>`:''}
 <div class="line wrap">${b('template','Last ned tom Excel-mal','download','flat')}${project?b('home','Lukk prosjekt','folder','end'):''}</div>`)
}
function filterUI(){
 $('#filters').innerHTML=`<div class="inner">${['cab','tag','word'].map((key,i)=>`<div class="fld">${i<2?`<label for="q-${key}">${labels[i]}</label>`:`<select class="col" aria-label="Velg kolonne for tekstsøk" id="column">${['Alle kolonner',...labels].map((t,j)=>`<option value="${j-1}" ${Number(state.column)===j-1?'selected':''}>${t}</option>`).join('')}</select>`}
 <div class="search">${icon('search')}<input type="search" id="q-${key}" data-key="${key}" autocomplete="off" value="${text(state[key])}" placeholder="${['Søk i skapnr.','Søk i tag-nr.',state.column==='-1'?'Feil, plassering, kommentarer …':'Søk i valgt kolonne'][i]}" aria-label="${labels[i]&&i<2?labels[i]:'Tekstsøk'}"></div></div>`).join('')}
 <label class="tick"><input id="only" type="checkbox" ${state.only?'checked':''}>Kun avvik</label>${b('clear','Nullstill','rotate-ccw','','aria-label="Nullstill søk" title="Nullstill søk"')}</div>`
}
function runFilter(reset=false){
 const [a,t,w]=[state.cab,state.tag,state.word].map(clean),c=Number(state.column);
 filtered=all.filter(r=>(!state.only||r.bad)&&(!a||r.norm[0].includes(a))&&(!t||r.norm[1].includes(t))&&(!w||(c===-1?r.norm.some(f=>f.includes(w)):r.norm[c].includes(w))));
 if(state.sort>=0)filtered.sort((a,b)=>sortCollator.compare(a.fields[state.sort],b.fields[state.sort])*state.dir);
 if(reset){state.page=0;state.focus=null;resetDoc()}
 const index=filtered.findIndex(d=>d.id===state.focus);
 if(index===-1){state.page=0;state.focus=filtered[0]?.id||null;resetDoc()}
 else state.page=Math.floor(index/pageSize);
 body()
}
let debounce;
$('#filters').addEventListener('input',e=>{
 if(e.target.dataset.key)state[e.target.dataset.key]=e.target.value;
 if(e.target.id==='column'){state.column=e.target.value;$('#q-word').placeholder=state.column==='-1'?'Feil, plassering, kommentarer …':'Søk i valgt kolonne'}
 if(e.target.id==='only')state.only=e.target.checked;
 clearTimeout(debounce);debounce=setTimeout(()=>runFilter(true),all.length>9000?140:40)
});
function draw(){
 clearTimeout(debounce);document.body.dataset.view=project?state.view:'home';header();foot();
 if(!project){$('#filters').innerHTML='';home();return}
 filterUI();runFilter()
}
function body(){
 ++renderSeq;
 activePdf?.destroy().catch(()=>{});activePdf=null;
 if(state.view==='reports'){
  TagReports.render(main,{rows:filtered,project,icon,exportRows,openAsset:a=>assetDialog(a),editMedia:(d,k)=>mediaDialog(d,k),returnToRegister:()=>goView('list'),selectedId:state.focus});return
 }
 if(!filtered.length){main.innerHTML=`<div class="pane empty">${icon('search')}<h2>Ingen treff</h2><p>Prøv et kortere søkeord, eller fjern et av filtrene.</p>${b('clear','Nullstill søk','rotate-ccw')}</div>`;return}
 if(state.view==='list')register();
 else plans()
}
function goView(view){state.view=view;draw()}
function regDetail(d){
 const f=d.fields;
 return `<div class="detail-title"><h2 class="mono">${text(tagLabel(d))}</h2><span class="mono">${text(cabLabel(d))}</span>${rowStatus(d)}<span class="weak">Rad ${d.row}</span>
 <div class="line end wrap">${b('edit','Rediger','pencil','flat')}${b('view:plans','Vis tegninger','panels-top-left')}</div></div>
 <div class="detail-body"><div><h3 class="line">${icon('map-pin')}${printable(f[5])}</h3>
 <p>${printable(f[6])}</p>${[2,3,4].filter(i=>isBad(f[i])||f[i].length>22).map(i=>`<p class="${isBad(f[i])?'bad':''}">${labels[i]} · ${text(f[i])}</p>`).join('')}</div>
 <div><div class="line wrap"><h3>Bilder (${d.photos.length})</h3>${b('add:photo','Legg til','camera','flat end')}</div>
 ${d.photos.length?`<div class="thumbs">${d.photos.slice(0,5).map(a=>`<button class="thumb" data-do="asset:${a.id}"><img src="${a.url}" alt="${text(a.caption||a.name)}"></button>`).join('')}${d.photos.length>5?b('tab:photo','Vis alle bilder','','flat'):''}</div>`:'<div class="mutedbox">Ingen bilder på denne taggen.</div>'}</div>
 <div><div class="line wrap"><h3>Tegninger</h3>${b('add:cab','Legg til','plus','flat end')}</div>
 ${['cab','tag'].map(t=>{const arr=t==='cab'?d.cabDocs:d.tagDocs;return `<button class="doclink" data-do="tab:${t}">${icon('file-text')} ${t==='cab'?'Skaptegning':'Tagtegning'}<span class="mono">${arr.length?text(display(arr[0]))+(arr.length>1?' +'+(arr.length-1):''):'–'}</span>${icon('chevron-right')}</button>`}).join('')}</div></div>`
}
function register(){
 const d=current(),i0=state.page*pageSize,rows=filtered.slice(i0,i0+pageSize);
 main.innerHTML=`<div class="titlebar"><div class="line wrap"><h1>Tagregister</h1><span class="weak" role="status">${filtered.length.toLocaleString('nb')} av ${all.length.toLocaleString('nb')} rader · ${filtered.filter(d=>d.bad).length.toLocaleString('nb')} med avvik</span>${ib('rules','Hvordan tolkes avvik?','info')}</div>
 <div class="line wrap exports"><span class="weak">Eksporter treff</span>${b('pdf-filtered','PDF','file-text','','title="Last ned treff som PDF-tabell"')}${b('exportFiltered','Excel','file-spreadsheet','','title="Last ned treff som Excel-fil"')}${b('view:reports','Lag rapport','printer','primary')}</div></div>
 <section class="pane"><div class="scroller" id="regscroll"><table class="grid records" aria-label="Tagliste"><thead><tr>${labels.map((l,i)=>`<th scope="col" ${state.sort===i?'aria-sort="'+(state.dir===1?'ascending':'descending')+'"':''}><button data-do="sort:${i}">${l}${icon(state.sort===i?(state.dir===1?'arrow-up':'arrow-down'):'chevrons-up-down')}</button></th>`).join('')}<th scope="col" aria-label="Bilder">${icon('camera')}</th></tr></thead>
 <tbody>${rows.map(r=>`<tr data-select="${r.id}" class="${r.id===d.id?'chosen':''}">
 ${r.fields.map((v,i)=>`<td class="${i===0?'mono':i>1&&i<5?(isBad(v)?'bad':i===2&&isOK(v)?'ok':''):''}" ${i>1?'data-label="'+labels[i]+'"':''}>${i===1?`<button class="ref" data-do="row:${r.id}">${text(tagLabel(r))}</button>`:`<span class="limit" title="${text(v)}">${i===2&&!isUnclear(v)?icon(isBad(v)?'triangle-alert':'circle-check')+' ':''}${printable(v)}</span>`}</td>`).join('')}<td data-label="Bilder">${r.photos.length||'–'}</td></tr>`).join('')}</tbody></table></div>
 ${filtered.length>pageSize?`<div class="paging">${i0+1}–${i0+rows.length} av ${filtered.length}<span class="end"></span>${ib('page:first','Første side','chevrons-left',!i0)}${b('page:prev','Forrige','','',disabled(!i0))}${b('page:next','Neste','','',disabled(i0+pageSize>=filtered.length))}${ib('page:last','Siste side','chevrons-right',i0+pageSize>=filtered.length)}</div>`:''}</section>
 <section id="detail" class="pane detail" aria-label="Valgt tag">${regDetail(d)}</section>`;
 const el=$('#regscroll .chosen');if(el&&el.offsetTop>$('#regscroll').clientHeight)$('#regscroll').scrollTop=Math.max(0,el.getBoundingClientRect().top-$('#regscroll').getBoundingClientRect().top-60)
}
function resetDoc(){state.doc='';state.pdfPage=1;state.zoom=1;state.pin=false}
function selectRow(id){
 state.focus=id;resetDoc();
 if(state.view==='list'){
  document.querySelectorAll('[data-select]').forEach(el=>el.classList.toggle('chosen',el.dataset.select===id));
  $('#detail').innerHTML=regDetail(current())
 }else{document.querySelectorAll('[data-branch]').forEach(el=>el.classList.toggle('active',el.dataset.branch===id));drawStage()}
}
function cabinetNames(rows){
 return [...new Set(rows.map(r=>r.fields[0]).filter(Boolean))].sort(sortCollator.compare);
}
function identityInputs(cab,tag,rows){
 const names=cabinetNames(rows);
 return `<div class="double">
 <label class="fld">Skapnr.<input id="field0" name="field0" list="cabinetNames" autocomplete="off" value="${text(cab)}" placeholder="${names.length?'Velg eller skriv inn skapnr.':'Skriv inn skapnr.'}" maxlength="4096"></label>
 <datalist id="cabinetNames">${names.map(n=>`<option value="${text(n)}"></option>`).join('')}</datalist>
 <label class="fld">Tag-nr. *<input name="field1" id="field1" required autocomplete="off" value="${text(tag)}" maxlength="4096"></label></div>`;
}
function controlInputs(fields=[]){
 return `<div class="double">${[2,3,4,5].map(i=>`<label class="fld">${labels[i]}<input id="field${i}" name="field${i}" value="${text(fields[i])}" maxlength="4096"${i===2?' list="conditions"':i===3?' list="missing"':''}></label>`).join('')}</div>
 <datalist id="conditions"><option value="OK"></option><option value="Løs"></option><option value="Skadet"></option><option value="Mangler"></option></datalist>
 <datalist id="missing"><option value="Ja"></option><option value="Nei"></option></datalist>
 <label class="fld">Kommentarer<textarea id="field6" name="field6" maxlength="32000">${text(fields[6])}</textarea></label>`;
}
function readIdentity(rows,id){
 let cabinet=$('#field0').value.trim(),tag=$('#field1').value.trim();
 if(!tag)throw Error('Fyll inn tag-nr.');
 if(cabinet&&!rows.some(r=>r.fields[0]===cabinet)){
  const existing=rows.find(r=>identifier(r.fields[0])===identifier(cabinet));
  if(existing)cabinet=existing.fields[0];
 }
 const key=pairKey({fields:[cabinet,tag]});
 if(rows.some(r=>r.id!==id&&pairKey(r)===key))throw Error('Taggen finnes allerede '+(cabinet?'i skap '+cabinet:'uten skapnr.')+'. Kontroller tag-nr. og skapnr.');
 return [cabinet,tag];
}
const readControls=()=>[2,3,4,5,6].map(i=>$('#field'+i).value.trim());
function newTag(base=project,repeatCab){
 const cab=repeatCab??(base?current()?.fields[0]||'':'');
 dialog(base?'Ny tag':'Nytt prosjekt og første tag',`<form id="newTagForm">
 ${base?`<div class="weak">Prosjekt · <b>${text(base.name)}</b></div>`:'<label class="fld">Prosjektnavn *<input name="projectName" required maxlength="150"></label>'}
 ${identityInputs(cab,'',base?.rows||[])}
 ${controlInputs()}
 <div class="weak">* Obligatorisk felt. La kontrollfeltene stå tomme hvis taggen ikke er kontrollert.</div>
 <div class="mod-actions">${b('close','Avbryt')}<button type="submit" class="b primary">${icon('save')}Lagre tag</button><button type="submit" class="b" value="more">${icon('plus')}Lagre og legg til ny</button></div>
 </form>`);
 const form=$('#newTagForm');
 (base?$(cab?'#field1':'#field0'):form.querySelector('[name=projectName]')).focus();
 form.addEventListener('submit',e=>{
  e.preventDefault();
  const more=e.submitter?.value==='more';
  work('Lagrer tag …',async()=>{
   const name=base?base.name:form.querySelector('[name=projectName]').value.trim();
   if(!name)throw Error('Fyll inn prosjektnavn.');
   const next=base?{...base}:{id:uid(),name,filename:'Manuelt register',sheet:'Tagregister',rows:[],assets:[],marks:{},updated:0};
   const fields=[...readIdentity(next.rows),...readControls()];
   const entry={id:uid(),manual:true,row:lastRow(next.rows)+1,fields};
   next.rows=[...next.rows,entry];
   await TagStore.save(next);
   close();await activate(next,entry.id);
   feedback('Tag '+fields[1]+' er lagret.');
   if(more){
    newTag(next,fields[0]);
    setTimeout(()=>$('#newTagForm #field1')?.focus(),0);
   }
  });
 });
}
function editRow(){
 const d=current();
 dialog('Rediger '+tagLabel(d),`
 ${d.manual?identityInputs(d.fields[0],d.fields[1],project.rows):`<div class="line wrap"><b>${text(cabLabel(d))}</b> · Rad ${d.row}</div>`}
 ${controlInputs(d.fields)}
 <p class="weak">Endringene lagres i TagDok. Excel-filen på PC-en forblir uendret.</p>${actions('saveRow','Lagre','save')}`)
}
function saveRow(){
 const d=current(),identity=d.manual?readIdentity(project.rows,d.id):d.fields.slice(0,2);
 if(identity[0]!==d.fields[0]&&d.cabDocs.length){
  if(!project.rows.some(r=>r.id!==d.id&&r.fields[0]===d.fields[0]))throw Error('Dette er den eneste taggen i skapet. Registrer en annen tag i skapet først, slik at skaptegningen beholdes.');
  if(d.cabDocs.some(a=>project.marks?.[a.id]?.[d.id]))throw Error('Fjern markeringen på skaptegningen før du flytter taggen til et annet skap.');
 }
 const fields=[...identity,...readControls()];
 return commit({...project,rows:project.rows.map(r=>r.id===d.id?{...r,fields}:r)})
}

function plans(){
 const n=state.page*pageSize,segment=filtered.slice(n,n+pageSize),groups=new Map();
 for(const r of segment){const id=r.fields[0];if(!groups.has(id))groups.set(id,[]);groups.get(id).push(r)}
 main.innerHTML=`<section class="board pane"><aside class="tree"><div class="cap">${filtered.length>pageSize?`${n+1}–${n+segment.length} av ${filtered.length}`:`Skap og tagger · ${filtered.length}`}</div>
 ${filtered.length>pageSize?`<div class="paging">${b('page:prev','Forrige','','',disabled(!n))}${b('page:next','Neste','','',disabled(n+pageSize>=filtered.length))}</div>`:''}
 ${[...groups.values()].map(rows=>`<details open><summary class="mono">${text(cabLabel(rows[0]))}<span class="weak">${rows.length}</span></summary>
 ${rows.map(d=>`<button class="branch mono ${d.id===state.focus?'active':''}" data-branch="${d.id}" data-do="row:${d.id}">${text(tagLabel(d))}<span aria-label="${d.bad?'Avvik':'Detaljer'}" class="${d.bad?'bad':'weak'}">${icon(d.bad?'triangle-alert':'tag')}</span></button>`).join('')}</details>`).join('')}</aside>
 <div class="stage"></div></section>`;
 drawStage();
 const node=$('.tree .active');
 if(node) $('.tree').scrollTop=Math.max(0,node.getBoundingClientRect().top-$('.tree').getBoundingClientRect().top-90)
}
function drawStage(){
 ++renderSeq;
 const d=current(),f=d.fields,files=state.tab==='cab'?d.cabDocs:state.tab==='tag'?d.tagDocs:d.photos;
 const doc=files.find(a=>a.id===state.doc)||files[0];
 if(state.doc!==doc?.id){resetDoc();state.doc=doc?.id||'';state.pdfPage=project.marks?.[doc?.id]?.[d.id]?.page||1}
 $('.stage').innerHTML=`<div class="titlebar"><div class="line wrap break"><h1 class="mono">${text(tagLabel(d))}</h1><span class="mono">${text(cabLabel(d))}</span>${rowStatus(d)}</div><span class="weak line break">${icon('map-pin')} ${printable(f[5])}</span></div>
 <div class="stage-tabs">${[['cab','Skaptegning','panels-top-left'],['tag','Tagtegning','file-text'],['photo','Bilder','camera']].map(([k,l,ic],i)=>b('tab:'+k,l+' ('+[d.cabDocs,d.tagDocs,d.photos][i].length+')',ic,state.tab===k?'sel-tab':'',`aria-pressed="${state.tab===k}"`)).join('')}
 ${b('add:'+state.tab,state.tab==='photo'?'Legg til bilder':'Legg til tegning','plus','flat end')}</div>
 <div id="drawing"></div>
 <div class="meta">${[2,3,4,6].map(i=>`<div><span class="weak">${labels[i]}</span><span class="${i<5&&isBad(f[i])?'bad':''}">${printable(f[i])}</span></div>`).join('')}</div>
 <div style="margin-top:12px">${b('edit','Rediger registrering','pencil','flat')}</div>`;
 const target=$('#drawing');
 if(!doc){
 const photo=state.tab==='photo';
 target.innerHTML=`<div class="empty">${icon(photo?'camera':'file-plus')}<h2>${photo?'Ingen bilder ennå':state.tab==='cab'?'Ingen tegning for dette skapet':'Ingen tegning for denne taggen'}</h2>
 <p>${photo?'Legg til ett eller flere bilder av '+text(tagLabel(d))+'.':state.tab==='cab'?'En skaptegning blir tilgjengelig for alle tagger med samme skapnummer.':'Legg til en PDF, et bilde eller bare et tegningsnummer for den valgte taggen.'}</p>
 ${b('add:'+state.tab,photo?'Legg til bilder':'Legg til tegning',photo?'camera':'file-plus','primary')}</div>`;
 return
 }
 if(state.tab==='photo'){
 target.innerHTML=`<div class="gallery">${files.map(a=>`<button data-do="asset:${a.id}"><img src="${a.url}" loading="lazy" alt="${text(a.caption||a.name)}"><span>${text(a.caption||a.name)}</span></button>`).join('')}</div>`;return
 }
 const mark=project.marks?.[doc.id]?.[d.id],pdf=doc.mime==='application/pdf';
 target.innerHTML=`<div class="dtools">
 ${files.length>1?`<select class="sel" id="docselect" aria-label="Velg tegning">${files.map(a=>`<option value="${a.id}" ${a.id===doc.id?'selected':''}>${text(display(a))}</option>`).join('')}</select>`:`<span class="mono">${text(display(doc))}</span>`}
 ${b('asset:'+doc.id,'Detaljer','pencil','flat')}
 ${doc.blob?ib('download:'+doc.id,'Last ned fil','download'):''}
 ${pdf?`<div class="line end">${ib('pdf:prev','Forrige side','chevron-left',state.pdfPage<=1)}<span class="weak">${state.pdfPage} / <span id="npages">…</span></span>${ib('pdf:next','Neste side','chevron-right',true)}</div>`:''}
 ${doc.blob?`<div class="line ${pdf?'':'end'}">${ib('zoom:out','Zoom ut','zoom-out',state.zoom<=.5)}${b('zoom:reset',Math.round(state.zoom*100)+'%','','flat')}${ib('zoom:in','Zoom inn','zoom-in',state.zoom>=5)}${ib('large','Større visning','maximize-2')}</div>`:''}</div>
 ${doc.blob?`<div class="viewport"><p class="empty">Åpner tegning …</p></div>
 <div class="dtools">${b('mark',state.pin?'Avbryt markering':mark?'Flytt markering':'Marker tag på tegning','crosshair',state.pin?'primary':'')}
 ${mark?ib('unmark','Fjern markering','trash-2'):''}${mark&&state.pdfPage!==mark.page?b('find','Vis markering på side '+mark.page,'locate-fixed','flat'):''}
 <span class="weak">${state.pin?'Klikk på tegningen der taggen skal markeres.':doc.caption?text(doc.caption):''}</span></div>`:'<div class="callout">Kun tegningsnummer. Velg Detaljer for å legge til en fil.</div>'}`;
 if($('#docselect'))$('#docselect').onchange=e=>{resetDoc();state.doc=e.target.value;state.pdfPage=project.marks?.[state.doc]?.[d.id]?.page||1;drawStage()};
 if(doc.blob)showDrawing(doc,d,$('.viewport'),state.pdfPage,state.zoom)
}
let pdfApi;
async function pdfLoader(){
 if(!pdfApi){
  pdfApi=await import(window.TDpdf||new URL('./assets/pdf.min.mjs',document.baseURI).href);
  pdfApi.GlobalWorkerOptions.workerSrc=window.TDworker||new URL('./assets/pdf.worker.min.mjs',document.baseURI).href
 }
 return pdfApi
}
async function showDrawing(doc,d,viewport,page,zoom,large=false){
 const seq=++renderSeq,belongs=()=>seq===renderSeq&&viewport.isConnected;
 const mark=project.marks?.[doc.id]?.[d.id];
 let wrap=document.createElement('div'),el,w,h;
 try{
 if(doc.mime==='application/pdf'){
  const pdfjs=await pdfLoader();
  if(!belongs())return;
  if(activePdf?.id!==doc.id){const data=new Uint8Array(await doc.blob.arrayBuffer());if(!belongs())return;activePdf?.destroy().catch(()=>{});const obj=pdfjs.getDocument({data,isEvalSupported:false,useSystemFonts:true,useWasm:false,stopAtErrors:false});activePdf={id:doc.id,ready:obj.promise,destroy:()=>obj.destroy()}}
  const pdf=await activePdf.ready;
  if(!belongs())return;
  if($('#npages')){$('#npages').textContent=pdf.numPages;$('[data-do="pdf:next"]').disabled=page>=pdf.numPages}
  const pdfPage=await pdf.getPage(page);
  if(!belongs())return;
  const v=pdfPage.getViewport({scale:1});
  w=v.width;h=v.height;
  const px=Math.min(4200/Math.max(w,h),Math.max(1,Math.min(2,devicePixelRatio+0.5)*viewport.clientWidth*zoom/w));
  const size=pdfPage.getViewport({scale:px});
  el=document.createElement('canvas');el.width=Math.ceil(size.width);el.height=Math.ceil(size.height);
  await pdfPage.render({canvasContext:el.getContext('2d'),viewport:size}).promise;
 }else{
  el=new Image();el.src=doc.url;await el.decode();w=el.naturalWidth;h=el.naturalHeight
 }
 if(!belongs())return;
 el.setAttribute('aria-label',doc.name);
 wrap.className='sheetbox'+(state.pin&&!large?' active':'');
 const maxH=Math.max(245,window.innerHeight*(large?.73:.5));
 wrap.style.width=Math.round(Math.min(viewport.clientWidth-25,maxH*w/h)*zoom)+'px';
 wrap.append(el);
 if(mark&&mark.page===page){
  const pin=document.createElement('span');pin.className='pin';pin.style.left=mark.x*100+'%';pin.style.top=mark.y*100+'%';
  pin.innerHTML=`<b>${text(tagLabel(d))}</b>`;wrap.append(pin)
 }
 viewport.replaceChildren(wrap);
 if(state.pin&&!large)wrap.onclick=e=>{
   if(!state.pin)return;
   const r=wrap.getBoundingClientRect(),x=Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),y=Math.min(1,Math.max(0,(e.clientY-r.top)/r.height));
   work('Lagrer plassering …',()=>saveMark({x,y,page}))
 };
 if(zoom>1){
  viewport.scrollLeft=wrap.offsetWidth*(mark?.page===page?mark.x:.5)-viewport.clientWidth/2;
  viewport.scrollTop=wrap.offsetHeight*(mark?.page===page?mark.y:.5)-viewport.clientHeight/2
 }
 }catch(e){if(belongs())viewport.innerHTML=`<div class="empty"><h3>Kunne ikke vise tegningen</h3><p>Åpne originalfilen i et lokalt program. Kontroller at filen er lesbar og uten passord.</p>${b('download:'+doc.id,'Last ned fil','download')}</div>`}
}
function saveMark(point){
 const marks={...project.marks},coords={...marks[state.doc]};
 if(point)coords[state.focus]=point;else delete coords[state.focus];
 marks[state.doc]=coords;state.pin=false;
 return commit({...project,marks},point?'Taggen er markert på tegningen.':'Markering fjernet.')
}
function mediaDialog(d,kind){
 assetRow=d;editAsset=null;
 const photo=kind==='photo';
 dialog(photo?'Legg til bilder':'Legg til tegning',`<div class="line wrap"><b class="mono">${text(tagLabel(d))}</b><span class="weak">${text(cabLabel(d))} · Rad ${d.row}</span></div>
 ${photo?'':`<label class="fld">Tilknytning<select id="kind"><option value="cab" ${disabled(!d.fields[0])} ${kind==='cab'&&d.fields[0]?'selected':''}>Skaptegning · ${text(cabLabel(d))} (alle tagger i skapet)</option><option value="tag" ${kind==='tag'||!d.fields[0]?'selected':''}>Tagtegning · ${text(tagLabel(d))} (kun denne raden)</option></select></label>
 <label class="fld">Tegningsnr.<input type="text" id="num" maxlength="150" placeholder="Skriv nummer eller velg en fil"></label>`}
 <label class="fld">${photo?'Bilder · JPG, PNG eller WebP':'Tegning · PDF, JPG, PNG eller WebP'}<input class="bigfile" id="files" type="file" accept="${photo?photoExt:photoExt+',.pdf'}" ${photo?'multiple':''}></label>
 <label class="fld">${photo?'Bildetekst':'Beskrivelse'}<input type="text" id="caption" maxlength="1000" placeholder="Valgfritt"></label>
 <p class="weak">${photo?'Du kan velge flere bilder. Bildeteksten kan endres på hvert bilde.':'Du kan registrere et tegningsnummer uten fil.'}</p>${actions('saveAsset','Lagre','save')}`)
}
function assetDialog(a){
 editAsset=a;assetRow=a.kind==='cab'?all.find(r=>r.fields[0]===a.owner):byId.get(a.owner);
 const photo=a.kind==='photo';
 dialog(photo?'Bilde · '+tagLabel(assetRow):a.kind==='cab'?'Skaptegning · '+a.owner:'Tagtegning · '+tagLabel(assetRow),`
 ${a.url?`<div class="line wrap"><span class="weak break">${text(a.name)}</span>${b('download:'+a.id,'Last ned','download','end')}</div>`:''}
 ${photo?`<img class="largephoto" src="${a.url}" alt="${text(a.caption||a.name)}">`:`
 ${a.blob?'<div class="viewport" id="docpreview" style="max-height:36vh"></div>':''}
 <label class="fld">Tegningsnr.<input id="num" maxlength="150" value="${text(a.num)}"></label>
 ${!a.blob?`<label class="fld">Legg til fil<input id="files" type="file" accept="${photoExt},.pdf"></label>`:''}`}
 <label class="fld">${photo?'Bildetekst':'Beskrivelse'}<input type="text" maxlength="1000" id="caption" value="${text(a.caption)}"></label>
 ${actions('saveAsset','Lagre','save',b('removeAsset','Fjern','trash-2','danger'))}`,true);
 if(!photo&&a.blob){const target=current()&&a.kind==='cab'&&current().fields[0]===a.owner?current():assetRow;showDrawing(a,target,$('#docpreview'),project.marks?.[a.id]?.[target.id]?.page||1,1,true)}
}
async function makeFile(f){
 const mime={jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',png:'image/png',pdf:'application/pdf'}[f.name.split('.').pop().toLowerCase()];
 if(!mime||!f.size)throw Error('Velg en gyldig JPG-, PNG-, WebP- eller PDF-fil.');
 if(f.size>96*1024*1024)throw Error('Filen er større enn 96 MB.');
 const blob=new Blob([await f.arrayBuffer()],{type:mime});
 if(mime!=='application/pdf'){
  let temp=URL.createObjectURL(blob);try{let pic=new Image();pic.src=temp;await pic.decode()}catch{throw Error('Kan ikke lese bildet '+f.name)}finally{URL.revokeObjectURL(temp)}
 }
 return {blob,name:f.name,mime}
}
async function saveAsset(){
 const kind=editAsset?.kind||$('#kind')?.value||'photo',d=assetRow,caption=$('#caption').value.trim(),num=$('#num')?.value.trim()||'',files=[...($('#files')?.files||[])];
 if(!files.length&&!editAsset?.blob){
  if(kind==='photo')throw Error('Velg et bilde først.');
  if(!num)throw Error('Skriv et tegningsnummer eller velg en fil.')
 }
 if(kind==='cab'&&!d.fields[0])throw Error('Denne raden mangler skapnummer.');
 const added=[];
 for(let f of files.length?files:[null]){
  const asset={id:editAsset?.id||uid(),kind,owner:kind==='cab'?d.fields[0]:d.id,num,caption,...(f?await makeFile(f):{name:editAsset?.name||'',mime:editAsset?.mime||'',blob:editAsset?.blob||null})};
  if(kind==='photo'&&asset.mime==='application/pdf')throw Error('Velg et bilde, eller legg PDF-filen til som tegning.');
  added.push(asset)
 }
 const next=editAsset?project.assets.map(a=>a.id===editAsset.id?added[0]:a):project.assets.concat(added);
 const total=next.reduce((n,a)=>n+(a.blob?.size||0),0);
 if(total>460*1024*1024)throw Error('Prosjektet har mer enn 460 MB vedlegg. Bruk mindre filer slik at det fortsatt kan sikkerhetskopieres.');
 if(state.view==='plans'){state.tab=kind;resetDoc();state.doc=added[0].id;state.pdfPage=project.marks?.[state.doc]?.[d.id]?.page||1}
 await commit({...project,assets:next},'Vedlegg lagret.')
}
function helpDialog(install=false){
 if(install&&networkInstall){const prompt=networkInstall;networkInstall=null;prompt.prompt();return}
 dialog(install?'Installer TagDok':'Om TagDok',`
 <div><h3>Bruk på PC</h3><p>${location.protocol==='file:'?'Denne lokale utgaven åpnes direkte i nettleseren. For å installere appen, åpne nettversjonen i Edge eller Chrome.':'Åpne TagDok i et eget vindu i Edge eller Chrome. Bruk installasjonsikonet i adressefeltet eller velg «Installer» under Apper i nettlesermenyen hvis det er tilgjengelig.'}</p></div>
 ${offlineReady?'<div class="callout">Programfilene er tilgjengelige uten nett på denne enheten.</div>':''}
 <div><h3>Registrering og søk</h3><p>Velg «Ny tag» for å starte uten Excel eller legge til en tag i et åpent prosjekt. Skriv inn tag-nr. og velg eller skriv inn skapnr. Du kan også importere Excel med overskrifter i A2–G2 og data fra rad 3. Bruk ett eller flere søkefelt.</p></div>
 <div><h3>Bilder og tegninger</h3><p>Skaptegninger brukes av alle rader med samme skapnr. Tagtegninger og bilder følger den valgte raden. Åpne en tegning og velg «Marker tag på tegning» for å lagre en plassering.</p></div>
 <div><h3>Rapport og lagring</h3><p>Velg PDF eller Excel i tagregisteret for å laste ned alle treff. Under «Rapport» kan du velge enkeltrader, lage en PDF med bilder eller tabell og laste ned samme utvalg i Excel. Excel inneholder feltene A–G. Originalfilene følger med i sikkerhetskopien.</p></div>
 <div class="callout warning">Prosjektene lagres lokalt i denne nettleserprofilen. De kan forsvinne hvis nettleserdata slettes. Lagre en sikkerhetskopi på et egnet sted. ZIP-filen er ukryptert.</div>
 <div class="mod-actions">${b('rules','Om avviksfilteret','info','flat')}${b('close','Lukk')}</div>`)
}
function rules(){dialog('Hvordan tolkes avvik?',`<p>«Kun avvik» bruker innholdet i kolonnene C, D og E. En rad vises hvis minst ett felt er registrert som avvik.</p>
 <p>Eksempler på avvik er «Løs» i nippeltilstand, «Ja» i mangler tagskilt eller en beskrivelse i andre feil.</p>
 <p>Tomme felt, bindestreker og ukjente eller ukontrollerte forhold regnes ikke som avvik. Følgende verdier tolkes også som uten avvik.</p>
 <div class="callout">${ok.map(text).join(' · ')}</div>
 <p class="weak">Kontroller at avviksfilteret passer med måten dere fyller ut arket på.</p>
 <div class="mod-actions">${b('close','Lukk')}</div>`)}
function dispatch(act){
 const [key,k]=act.split(':');
 switch(key){
 case 'close':close();break;
 case 'help':helpDialog();break;
 case 'install':helpDialog(true);break;
 case 'rules':rules();break;
 case 'projects':return work('Åpner prosjekter …',async()=>{projects=await TagStore.list();projectsDialog()});
 case 'home':close();return activate(null);
 case 'project':return work('Åpner prosjekt …',async()=>{let p=await TagStore.load(k);if(!p)throw Error('Prosjektet er slettet i et annet vindu.');close();await activate(p)});
 case 'delete':{
  const p=projects.find(p=>p.id===k);
  confirmAction('Slett prosjekt','Vil du slette «'+p.name+'» og alle lokale vedlegg fra denne enheten? Dette kan ikke angres.','Slett prosjekt',async()=>{await TagStore.remove(p.id,p.updated);close();if(project?.id===p.id)await activate(null);else{projects=await TagStore.list();projectsDialog()}});break}
 case 'import':choose(excelExt,files=>fileAction(files[0]));break;
 case 'start':return work('Lagrer prosjekt …',startProject);
 case 'template':return work('Oppretter mal …',async()=>grab(await TagExcel.write([]),'TagDok-mal.xlsx'));
 case 'restore':choose('.zip',files=>restore(files[0]));break;
 case 'backup':return work('Pakker sikkerhetskopi …',async()=>{const zip=await TagStore.pack(project);grab(zip,project.name+'-TagDok-'+new Date().toISOString().slice(0,10)+'.zip');close()});
 case 'excel':case 'all-pdf':return exportRows(key==='excel'?'excel':'pdf',all);
 case 'pdf-filtered':case 'exportFiltered':
  clearTimeout(debounce);runFilter();
  return exportRows(key==='exportFiltered'?'excel':'pdf',filtered);
 case 'clear':Object.assign(state,{cab:'',tag:'',word:'',column:'-1',only:false,focus:null,page:0});draw();break;
 case 'row':selectRow(k);break;
 case 'sort':state.dir=state.sort===Number(k)?-state.dir:1;state.sort=Number(k);runFilter(true);break;
 case 'view':goView(k);break;
 case 'page':{let last=Math.ceil(filtered.length/pageSize)-1;state.page=({first:0,last,prev:state.page-1,next:state.page+1})[k];state.focus=filtered[state.page*pageSize].id;resetDoc();body();break}
 case 'new-tag':newTag();break;
 case 'new-manual':newTag(null);break;
 case 'edit':editRow();break;
 case 'saveRow':return work('Lagrer …',saveRow);
 case 'asset':assetDialog(assets.find(a=>a.id===k));break;
 case 'add':mediaDialog(current(),k);break;
 case 'saveAsset':return work('Lagrer vedlegg …',saveAsset);
 case 'removeAsset':{
 const a=editAsset;confirmAction('Fjern vedlegg','Fjern «'+display(a)+'»'+(a.kind==='cab'?' fra hele skapet '+a.owner:' fra denne raden')+'?','Fjern',async()=>{const marks={...project.marks};delete marks[a.id];await commit({...project,assets:project.assets.filter(t=>t.id!==a.id),marks},'Vedlegget er fjernet.')});break}
 case 'confirm':return work('Lagrer …',applyChange);
 case 'download':{let a=assets.find(a=>a.id===k);grab(a.blob,a.name||'Tegning');break}
 case 'tab':state.tab=k;resetDoc();if(state.view!=='plans')goView('plans');else drawStage();break;
 case 'pdf':state.pdfPage+=k==='prev'?-1:1;state.pin=false;drawStage();break;
 case 'zoom':state.zoom=k==='reset'?1:state.zoom+(k==='in'?.5:-.5);drawStage();break;
 case 'mark':state.pin=!state.pin;drawStage();break;
 case 'unmark':return work('Fjerner markering …',()=>saveMark(null));
 case 'find':state.pdfPage=project.marks[state.doc][state.focus].page;drawStage();break;
 case 'large':{const doc=assets.find(a=>a.id===state.doc);dialog(display(doc),'<div class="viewport" id="large" style="max-height:75vh"></div>',true);showDrawing(doc,current(),$('#large'),state.pdfPage,state.zoom,true);break}
 }
}
document.addEventListener('click',e=>{
 const btn=e.target.closest('[data-do]'),row=e.target.closest('[data-select]');
 if(loading)return;
 const cmd=btn?.dataset.do||(row?'row:'+row.dataset.select:null);
 if(!cmd)return;
 try{Promise.resolve(dispatch(cmd)).catch(showError)}catch(err){showError(err)}
});
document.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault()});
document.addEventListener('drop',e=>{if(e.dataTransfer.files.length&&e.target.type!=='file')e.preventDefault()});
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();networkInstall=e});
window.addEventListener('appinstalled',()=>feedback('TagDok er installert.'));
if(location.protocol==='file:')offlineReady=true;
else if('serviceWorker' in navigator){
 navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{offlineReady=true;foot()}).catch(()=>{})
}
async function boot(){
 let previous;
 try{previous=localStorage.getItem('td-last')}catch{}
 try{await activate(previous?await TagStore.load(previous):null)}
 catch{project=null;draw();dialog('Lokal lagring er ikke tilgjengelig','<p>Tillat nettstedsdata i Edge eller Chrome, og åpne TagDok igjen. Bruk et vanlig nettleservindu for å beholde prosjekter.</p>')}
}
function plate() {
  const each=(n,fn)=>Array.from({length:n},(_,j)=>fn(j)).join('');
  const place=(x,y,content)=>`<g transform="translate(${x} ${y})">${content}</g>`;
  const box=(x,y,w,h,fill='none',stroke='currentColor',sw=.85)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
  const line=(path,stroke='currentColor',sw=.85)=>`<path d="${path}" stroke="${stroke}" stroke-width="${sw}" fill="none"/>`;
  const dot=(cx,cy,r=1.2,fill='none',stroke='currentColor')=>`<circle cx="${cx}" cy="${cy}" r="${r}" stroke="${stroke}" stroke-width=".8" fill="${fill}"/>`;
  const ink='#233d50',soft='#597484',sheet='#f5f9fa',steel='#dfe9ec',shade='#c2d1d8',gold='#ffc342',warm='#985100';
  const txt=(x,y,value,size=15,weight=500,color=ink,anchor='start')=>`<text x="${x}" y="${y}" text-anchor="${anchor}" fill="${color}" font-size="${size}" font-weight="${weight}" font-family="Consolas, 'Liberation Mono', monospace">${value}</text>`;
  const duct=(x,y,w,h)=>place(x,y,box(0,0,w,h,steel,soft)+box(2,2,w-4,h-4,sheet,soft,.5)+(w>h?each(Math.floor((w-6)/5),i=>line(`M${4+5*i} 0v3m0 ${h-6}v3`,soft,.65)):each(Math.floor((h-6)/5),i=>line(`M0 ${4+5*i}h3m${w-6} 0h3`,soft,.65))));
  const rail=y=>place(65,y,box(0,0,229,13,steel)+line('M0 2H229M0 11H229',soft,.6)+each(15,i=>box(5+i*15,5,8,3,sheet,soft,.6)));
  const holder=j=>place(83+j*32,170,box(0,0,30,38,j===slot?gold:sheet,j===slot?warm:ink,j===slot?1.8:.85)+each(4,i=>place(4+i*7.25,0,dot(0,5,1.9)+dot(0,33,1.9)+line('M-1 6l2 -2M-1 34l2 -2M-1.75 10h3.5M-1.75 28h3.5',ink,.8)+(i?line('M-3.5 0V12M-3.5 26V38',soft,.6):'')))+line('M0 12H30M0 26H30')+txt(15,24,j+1,14,700,ink,'middle'));
  const slot=Math.max(0,Math.min(5,(3||1)-1)),cx=98+32*slot;
  const cable=j=>place(98+j*32,0,each(4,i=>line(`M${-11+i*7.25} 170v-${5+i*2}l${6-i*4} -5V149 M${-11+i*7.25} 208v3l${8-i*5.3} 9v11`,soft,.85))+line('M-3 245v15M3 245v15M-3 276v17M3 276v17',ink,1.1)+box(-8,260,16,5,steel)+box(-7,265,14,8,sheet)+box(-8,273,16,4,shade)+line('M-4 265V273M4 265V273',soft));
  const board=j=>place(166+18*j,61,box(0,0,17,53,sheet)+box(2,3,13,6,shade)+box(2,13,13,34,steel,soft,.65)+each(5,i=>line(`M4 ${16+i*7}h3m3 0h3`,ink,1.5))+line('M3 50h11')+each(3,i=>line(`M${3+i*5} 53v${4+3*i}l${7-i*5} 6v10`,soft,.8)));
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Prinsippskisse av et skap med markert klemmegruppe." viewBox="0 0 520 300" style="display:block;width:100%;height:auto;color:${ink};background:#edf4f6">
    ${box(0,0,520,300,'#edf4f6','none')}
    ${each(52,i=>line(`M${i*10} 0V300`,i%5?'#d9e6ea':'#c9dae1',.55))}
    ${each(30,i=>line(`M0 ${i*10}H520`,i%5?'#d9e6ea':'#c9dae1',.55))}
    ${box(34,13,296,252,steel,ink,1.45)}${box(38,17,288,244,sheet)}${box(44,23,276,232,'none',soft,.7)}
    ${each(2,i=>place(0,i*216,dot(49,31,2.3)+dot(315,31,2.3)+box(29,22,6,18,shade)+box(330,27,3,8,shade)))}
    ${duct(49,40,13,199)}${duct(301,40,13,199)}${duct(68,30,227,14)}
    ${rail(81)}${rail(182)}
    ${box(81,60,42,55,sheet)}${box(84,63,36,12,steel)}
    ${each(7,i=>line(`M${87+5*i} 66v6`,soft,1.1))}${each(5,i=>dot(87+i*7.5,109,1.9))}
    ${box(85,79,34,20,steel,soft,.6)}${each(4,i=>line(`M89 ${83+i*4}H115`,soft,.75))}
    ${box(126,57,37,61,steel)}${box(129,61,31,14,sheet)}
    ${txt(144.5,72,'PLS',14,600,ink,'middle')}${each(3,i=>dot(133+5*i,80,1.2,soft))}
    ${box(130,86,13,14,sheet)}${box(146,86,13,14,sheet)}
    ${line('M133 89h7v6h-7zM149 89h7v6h-7zM130 104h29M130 108h29M130 112h29',soft,.8)}
    ${line('M85 44v8l4 4v4M91 44v6l5 6v4M104 44v16M109 44v16M115 44v16M136 44v13M140 44v13M153 44v13M88 115v5l5 5v12M97 115v22M110 115v6l-6 6v10M136 118v19M140 118v19M152 118v19',soft,.95)}
    ${each(6,board)}
    ${each(6,cable)}${duct(68,134,227,16)}${duct(68,230,227,15)}
    ${each(6,holder)}
    ${line('M351 20H504M351 90H504M351 250H504',ink,1.2)}
    ${txt(352,40,'SKAPTEGNING',15,500,soft)}
    ${txt(351,68,'Skapnr.',21,700)}
    ${txt(352,112,'Front, åpen',15,500)}
    ${txt(352,162,'PLASSERING',15,500,soft)}
    ${line(`M${cx} 209V220H339L353 206`,sheet,5)}
    ${line(`M${cx} 209V220H339L353 206`,warm,2.1)}
    ${dot(cx,209,3,gold,warm)}
    ${box(351,171,153,36,gold,warm,1.25)}
    ${txt(427.5,195,'Tag-nr.',19,700,'#3b2a09','middle')}
    ${txt(352,273,'Prinsippskisse',15,500)}
  </svg>`;
}

boot()
})();
