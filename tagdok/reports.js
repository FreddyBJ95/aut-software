/* TagDok · report selection, preview, and local A4 printing */
(() => {
  'use strict';
  const titles = ['Skapnr.', 'Tag-nr.', 'Nippeltilstand', 'Mangler tagskilt', 'Andre feil', 'Plassering', 'Kommentarer'];
  const perList = 50;
  const perTable = 20;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  const field = (d,i) => esc(d.fields[i] || '–');
  const array = value => Array.isArray(value) ? value : [];
  const imageURL = file => String(file.url || '').startsWith('blob:') ? esc(file.url) : '';
  const today = () => new Intl.DateTimeFormat('nb-NO',{year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const range = (current, total) => Math.min(Math.max(0, current), Math.max(0,total-1));
  const statusCount = x => x === 1 ? '1 rad' : x.toLocaleString('nb-NO') + ' rader';
  let memory = null;
  let active = null;
  let job = null;

  function cleanPrint() {
    if (!job) return;
    document.body.classList.remove('tdr-printing');
    job.area.remove();
    document.title = job.oldTitle;
    job = null;
  }

  // Keep a single transient print area. Native Ctrl+P also respects the active selection.
  window.addEventListener('beforeprint', () => {
    if (!job && active?.root.isConnected && active.root.getClientRects().length && !document.querySelector('dialog[open]')) {
      active.prepare();
    }
  });
  window.addEventListener('afterprint', cleanPrint);

  function render(container, opts) {
    const { project, rows, icon, openAsset, editMedia, returnToRegister } = opts;
    const docKey = project.id ?? [project.filename,project.sheet].join('|');
    if (!memory || memory.key !== docKey) {
      memory = {key:docKey, include:null, focusId:opts.selectedId ?? null, compact:false, pictures:true, drawings:true, listPage:0};
    }
    const state = memory;
    const root = document.createElement('div');
    root.className = 'tdr';
    container.replaceChildren(root);
    const selected = d => !state.include || state.include.has(d.id);
    let chosen = rows.filter(selected);
    let pos = Math.max(0, chosen.findIndex(d=>d.id===state.focusId));
    const projectLabel = esc(project.name || project.filename || 'TagDok');
    const origin = [project.filename,project.sheet].filter(Boolean).map(esc).join(' · ');
    const button = (key, label, symbol='', attrs='', extra='') =>
      `<button type="button" data-rp="${key}" class="tdr__btn ${extra}" ${attrs}>${symbol?icon(symbol):''}${label}</button>`;
    const selectedTitle = () => chosen.length && chosen.every(d=>d.bad) ? 'Avviksrapport' : 'Kontrollrapport';
    const indicator = d => d.bad ? `<span class="tdr__warning">${icon('triangle-alert')}Avvik</span>`
      : d.unknown ? '<span class="tdr__meta">Ufullstendig kontroll</span>' : '<span class="tdr__fine">Ingen registrerte avvik</span>';
    const date = today();
    const accessor = selector => root.querySelector(selector);
    const attachments = [];

    function drawing(file,type,printing) {
      const number = file.num || file.name || 'Tegning';
      const note = [file.caption, file.num ? file.name : ''].filter(Boolean).join(' · ');
      const link = !printing && file.url && openAsset;
      const body = `<strong>${esc(number)}</strong>${note?`<span class="tdr__meta">${esc(note)}</span>`:''}`;
      const tag = link ? 'button' : 'div';
      const attributes = link ? `type="button" data-rp="open" data-at="${attachments.push(file)-1}"` : '';
      return `<${tag} class="tdr__drawing" ${attributes}><span class="tdr__drawingtype">${icon('file-text')}${type}</span><span>${body}</span></${tag}>`;
    }

    function photo(d, file, ix, printing) {
      const source = imageURL(file);
      const label = file.caption || file.name || 'Bilde ' + (ix+1);
      const im = source ? `<img class="tdr__image" src="${source}" alt="${esc(label)}" decoding="async">`
        : '<span class="tdr__missing">Bilde mangler</span>';
      const link = !printing && source && openAsset;
      const picture = link ? `<button type="button" class="tdr__picture" data-rp="open" data-at="${attachments.push(file)-1}" aria-label="Åpne bilde ${ix+1}">${im}</button>` : im;
      return `<figure class="tdr__figure">${picture}<figcaption>${printing?`<b>${field(d,1)} · </b>`:''}${esc(label)}</figcaption></figure>`;
    }

    function page(d, index, printing, heading) {
      const refs = state.drawings ?
        array(d.cabDocs).map(a=>drawing(a,'Skaptegning',printing)).concat(array(d.tagDocs).map(a=>drawing(a,'Tagtegning',printing))) : [];
      const pictures = state.pictures ? array(d.photos) : [];
      const photoRows = [];
      for (let n=0; n<pictures.length; n+=2) {
        photoRows.push(`<div class="tdr__pair">${pictures.slice(n,n+2).map((a,i)=>photo(d,a,n+i,printing)).join('')}</div>`);
      }
      return `<article class="tdr__paper">
        <div class="tdr__title">
          <div class="tdr__eyebrow">${heading} &nbsp;/&nbsp; ${projectLabel}</div><time>${date}</time>
        </div>
        <div class="tdr__identity">
          <div><span class="tdr__label">Tag-nr.</span><h2>${field(d,1)}</h2></div>
          <div><span class="tdr__label">Skapnr.</span><strong>${field(d,0)}</strong></div>
          ${indicator(d)}
        </div>
        <div class="tdr__place">${icon('map-pin')}<span><b>Plassering</b> &nbsp;${field(d,5)}</span></div>
        <div class="tdr__facts">${[2,3,4].map(i=>`<div><span class="tdr__label">${titles[i]}</span><strong>${field(d,i)}</strong></div>`).join('')}</div>
        <div class="tdr__comment"><span class="tdr__label">Kommentarer</span><p>${field(d,6)}</p></div>
        ${photoRows.join('')}
        ${!printing && state.pictures && !pictures.length?'<div class="tdr__note">Ingen bilder knyttet til denne taggen.</div>':''}
        ${refs.length?`<div class="tdr__docs">${refs.join('')}</div>`:''}
        <div class="tdr__folio"><span><b>TagDok</b> &nbsp; ${origin} · rad ${esc(d.row)}</span><span>Post ${index+1} av ${chosen.length}</span></div>
      </article>`;
    }

    function table(printing) {
      const start = printing ? 0 : Math.floor(pos/perTable)*perTable;
      const subset = printing ? chosen : chosen.slice(start,start+perTable);
      const hasRefs = state.drawings && chosen.some(d=>array(d.cabDocs).length || array(d.tagDocs).length);
      const widths = hasRefs ? [5,10,11,11,10,10,12,18,13] : [5,11,12,12,11,11,14,24];
      const columns = ['Rad',...titles,...(hasRefs?['Tegningsnr.']:[])];
      const refs = d => [['Skap',d.cabDocs],['Tag',d.tagDocs]].map(([type,docs])=>{
        const numbers = array(docs).map(a=>esc(a.num||a.name)).filter(Boolean).join(', ');
        return numbers ? `<div><b>${type}</b> ${numbers}</div>` : '';
      }).join('');
      return `<article class="tdr__paper tdr__overview">
        <div class="tdr__title"><div class="tdr__eyebrow">Tagregister &nbsp;/&nbsp; ${projectLabel}</div><time>${date}</time></div>
        <div class="tdr__summary">${statusCount(chosen.length)} &nbsp; · &nbsp; ${chosen.filter(d=>d.bad).length} med avvik</div>
        <div class="tdr__scroll"><table class="tdr__table">
          <colgroup>${widths.map(width=>`<col style="width:${width}%">`).join('')}</colgroup>
          <thead><tr>${columns.map(t=>`<th scope="col">${t}</th>`).join('')}</tr></thead>
          <tbody>${subset.map(d=>`<tr><td>${esc(d.row)}</td>${titles.map((label,i)=>`<td>${field(d,i)}${i===1 && d.bad?'<span class="tdr__badrow">Avvik</span>':''}</td>`).join('')}${hasRefs?`<td>${refs(d)}</td>`:''}</tr>`).join('')}</tbody>
        </table></div>
        <div class="tdr__folio"><span><b>TagDok</b> &nbsp; ${origin}</span></div>
      </article>`;
    }

    function prepare() {
      if (job) return job.area;
      if (!chosen.length) return null;
      const area = document.createElement('div');
      area.id = 'tdr-output';
      area.className = state.compact ? 'tdr tdr--landscape' : 'tdr tdr--portrait';
      const heading = selectedTitle();
      area.innerHTML = state.compact ? table(true) : chosen.map((d,i)=>page(d,i,true,heading)).join('');
      job = {area, oldTitle:document.title};
      document.body.append(area);
      document.body.classList.add('tdr-printing');
      document.title = 'TagDok - ' + (project.name || project.filename || 'Rapport') + ' - ' + date;
      return area;
    }

    async function print() {
      if (job || !chosen.length) return;
      const printButton = accessor('[data-rp="print"]');
      const feedback = accessor('[data-rp-state]');
      printButton.disabled = true;
      feedback.textContent = 'Klargjør utskrift …';
      try {
        const area = prepare();
        const images = [...area.querySelectorAll('img')];
        for (let from=0;from<images.length;from+=6) {
          await Promise.all(images.slice(from,from+6).map(img=>{
            if (img.complete) return;
            return new Promise(resolve=>{
              img.addEventListener('load',resolve,{once:true});
              img.addEventListener('error',resolve,{once:true});
            });
          }));
        }
        if (!area.isConnected || !root.isConnected) return;
        if ((area.querySelector('.tdr__missing')||images.some(img=>!img.naturalWidth)) &&
          !window.confirm('Ett eller flere bilder kunne ikke vises. Vil du fortsette med resten av rapporten?')) {
          feedback.textContent = 'Utskrift avbrutt. Kontroller bildene.';
          return;
        }
        feedback.textContent = 'Velg «Lagre som PDF» i utskriftsvinduet.';
        window.print();
      } catch (error) {
        feedback.textContent = 'Kunne ikke åpne utskrift. Prøv et mindre utvalg eller åpne i en egen nettleserfane.';
      } finally {
        cleanPrint();
        printButton.disabled = !chosen.length;
      }
    }

    function pagination(prev, next, n, size, description) {
      const off = value=>value?'disabled':'';
      return `<div class="tdr__pager">
        ${button(prev,'','chevron-left',`aria-label="Forrige ${description}" ${off(n<=0)}`)}
        <span>${n+1} / ${size}</span>
        ${button(next,'','chevron-right',`aria-label="Neste ${description}" ${off(n+1>=size)}`)}
      </div>`;
    }

    function redraw(options={}) {
      chosen = rows.filter(selected);
      pos = range(pos, chosen.length);
      const focused = chosen.findIndex(d=>d.id===state.focusId);
      if (focused>=0) pos = focused;
      const d = chosen[pos];
      if (d) state.focusId = d.id;
      const count = chosen.length;
      const all = count>0 && count===rows.length;
      const pages = Math.ceil(rows.length/perList);
      if (options.follow && d) state.listPage = Math.floor(rows.indexOf(d)/perList);
      state.listPage = range(state.listPage,pages);
      const first = state.listPage*perList;
      const shown = rows.slice(first,first+perList);
      const rowList = shown.map((item,k)=>{
        const included = selected(item);
        const n = first+k;
        return `<div class="tdr__entry ${d===item?'tdr__current':''}">
          <label class="tdr__hit"><input type="checkbox" data-rpck="row" data-at="${n}" aria-label="Ta med rad ${esc(item.row)} · ${field(item,1)}" ${included?'checked':''}></label>
          <button type="button" class="tdr__jump" data-rp="go" data-at="${n}" aria-current="${d===item}" aria-label="${included?'Vis':'Ta med og vis'} rad ${esc(item.row)} · ${field(item,1)}">
            <span class="tdr__code">${field(item,1)}${item.bad?`<span class="tdr__warnmark" aria-label="Avvik">${icon('triangle-alert')}</span>`:''}</span><span class="tdr__meta">${field(item,0)}</span>
          </button></div>`;
      }).join('');
      attachments.length=0;
      const savedScroll = accessor('.tdr__list')?.scrollTop || 0;
      const shownPage = state.compact?Math.floor(pos/perTable):pos;
      const totalPages = state.compact?Math.ceil(count/perTable):count;
      const toggle = (key,label) => `<label class="tdr__check"><input type="checkbox" data-rpck="${key}" ${state[key]?'checked':''}>${label}</label>`;
      root.innerHTML = `<div class="tdr__layout">
        <aside class="tdr__side">
          <h3>Rapportutvalg</h3>
          <div class="tdr__switch">${button('full','Fotorapport','',`aria-pressed="${!state.compact}"`)}${button('table','Tabell','',`aria-pressed="${state.compact}"`)}</div>
          <div class="tdr__select">
            <label class="tdr__check"><input type="checkbox" data-rpck="all" ${all?'checked':''} ${rows.length?'':'disabled'}>Alle treff</label>
            <span class="tdr__meta" aria-live="polite">${count} av ${rows.length} valgt</span>
          </div>
          <div class="tdr__list">${rowList}</div>
          ${pages>1?pagination('listprev','listnext',state.listPage,pages,'liste') : ''}
          <div class="tdr__settings">
            ${state.compact?'':toggle('pictures','Bilder og bildetekst')}
            ${toggle('drawings','Tegningsreferanser')}
          </div>
          <div class="tdr__exports">
            ${button('pdf','Last ned PDF','file-text',count?'':'disabled','tdr__primary')}
            ${button('excel','Last ned Excel','file-spreadsheet',count?'':'disabled')}
          </div>
          <p class="tdr__state" role="status" data-rp-state>Excel inneholder kolonne A–G for de valgte radene.</p>
          ${button('print','Skriv ut','printer',count?'':'disabled')}
        </aside>
        <section class="tdr__stage" aria-label="Forhåndsvisning">
          <div class="tdr__bar">
            <span class="tdr__eyebrow">Forhåndsvisning</span>
            ${count?pagination('prev','next',shownPage,totalPages,state.compact?'tabellside':'post'):''}
          </div>
          ${d ? (state.compact?table(false):page(d,pos,false,selectedTitle())) : `<div class="tdr__empty"><h3>${rows.length?'Ingen rader er valgt':'Søket ga ingen treff'}</h3>
           ${rows.length?button('all','Velg alle treff'):(returnToRegister?button('register','Til tagregisteret'):'')}</div>`}
          ${d && !state.compact && editMedia?`<div class="tdr__actions">
            ${button('photo','Legg til bilde','camera')}${button('cab','Skaptegning','plus')}${button('tag','Tagtegning','plus')}
          </div>`:''}
        </section></div>`;
      accessor('[data-rpck="all"]').indeterminate = count>0 && count<rows.length;
      const list = accessor('.tdr__list');
      if (!options.scrollTop) list.scrollTop = savedScroll;
      if (options.follow) {
        const entry = accessor('.tdr__current');
        if (entry && list.clientHeight) {
          const top = entry.getBoundingClientRect().top - list.getBoundingClientRect().top;
          if (top<0 || top+entry.offsetHeight>list.clientHeight) list.scrollTop += top-list.clientHeight/2+entry.offsetHeight/2;
        }
      }
      if (options.focus) accessor(options.focus)?.focus({preventScroll:true});
    }

    function selectItem(item,on) {
      if (!state.include) state.include = new Set(rows.map(d=>d.id));
      if (on) state.include.add(item.id);
      else state.include.delete(item.id);
    }
    root.addEventListener('change',event=>{
      const t=event.target, key=t.dataset.rpck;
      if (!key) return;
      const index=t.dataset.at;
      if (key==='row') {
        const item=rows[Number(index)];
        selectItem(item,t.checked);
        if (t.checked) state.focusId=item.id;
      } else if (key==='all') {
        state.include=t.checked?null:new Set();
      } else if (key==='pictures'||key==='drawings') state[key]=t.checked;
      redraw({focus:key==='row'?`[data-rpck="row"][data-at="${index}"]`:`[data-rpck="${key}"]`});
    });
    root.addEventListener('click',event=>{
      const t=event.target.closest('button[data-rp]');
      if (!t || t.disabled) return;
      const {rp:key,at}=t.dataset;
      if (key==='pdf' || key==='excel') {
        opts.exportRows(key,chosen,{compact:state.compact,pictures:!state.compact && state.pictures,drawings:state.drawings});
        return;
      }
      if (key==='print') { print(); return; }
      if (key==='register') { returnToRegister?.(); return; }
      if (key==='open') { openAsset?.(attachments[Number(at)]); return; }
      if (['photo','cab','tag'].includes(key)){
        if (key==='photo') state.pictures=true;
        else state.drawings=true;
        editMedia?.(chosen[pos],key);
        return;
      }
      const settings={focus:`[data-rp="${key}"]`};
      if (key==='go') {
        const entry=rows[Number(at)];
        if (!selected(entry)) selectItem(entry,true);
        state.focusId=entry.id;
        settings.focus+=`[data-at="${at}"]`;
      } else if (key==='all') state.include=null;
      else if (key==='full'||key==='table') state.compact=key==='table';
      else if (key==='listprev'||key==='listnext') {
        state.listPage+=key==='listprev'?-1:1;
        settings.scrollTop=true;
      } else if (key==='next'||key==='prev') {
        const step=key==='next'?1:-1;
        const n=state.compact?(Math.floor(pos/perTable)+step)*perTable:pos+step;
        state.focusId=chosen[range(n,chosen.length)]?.id;
        settings.follow=true;
      }
      redraw(settings);
    });
    active = {root,prepare};
    redraw({follow:true});
  }
  window.TagReports = {render, clear(){ active=null; memory=null; cleanPrint(); }};
})();
