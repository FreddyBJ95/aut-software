import { combinedProject, compareProjects, describeProject } from './combine.js?v=11';
import { checkPictures, displayPhoto } from './photos.js?v=11';
import { markedImage } from './drawing.js?v=8';
import { createSurvey, hasLocation, listSurveys, loadSurvey, projectIdentity, saveCombined } from './storage.js?v=11';

const $ = id => document.getElementById(id);
const when = new Intl.DateTimeFormat('da',{dateStyle:'short', timeStyle:'short'});
const date = value => when.format(new Date(value));
const label = tag => tag.tag + (tag.kind === 'input' ? ' · Indgang' : ' · Udgang');
const tally = project => {
  const photos = project.records.reduce((n,r) => n + r.photos.length,0);
  return project.tags.length + ' tags · ' + project.records.filter(hasLocation).length + ' registreret · ' +
    photos + (photos === 1 ? ' billede' : ' billeder');
};

export function initTeam({element, message, errorText, drawing, sharing, getProject, activate}) {
  const dialog = $('team-dialog');
  const body = $('team-body');
  let job = 0, plan, selected, busy = false;
  const urls = [];
  function clearPage() {
    body.replaceChildren();
    for (const url of urls.splice(0)) URL.revokeObjectURL(url);
    message('team-message');
  }
  function page(title) {
    clearPage();
    $('team-title').textContent = title;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    $('team-title').focus({preventScroll:true});
  }
  function error(reason) {
    message('team-message',errorText(reason,'Kunne ikke åbne eller gemme projektet. Tjek pladsen på telefonen.'),true);
    dialog.scrollTop = 0;
  }
  const p = (text, cls = '') => element('p',cls,text);
  function action(text,click,cls = '') {
    const button = element('button','button ' + cls,text);
    button.type = 'button';
    button.addEventListener('click',() => { if (!busy) click(); });
    return button;
  }
  function group(...nodes) {
    const el = element('div','transfer-actions');
    el.append(...nodes);
    return el;
  }
  function lock(value) {
    busy = value;
    dialog.toggleAttribute('aria-busy',value);
    $('team-close').disabled = value;
    body.inert = value;
  }
  function scan() {
    dialog.close();
    sharing.receive(getProject());
  }
  function share() {
    dialog.close();
    sharing.send();
  }
  function finish(version) {
    page('Fælles version');
    body.append(p('Version ' + version,'team-version'),
      p('Den tidligere version ligger i Menu → Papirkurv.'),
      p('Har I en telefon mere, så scan den nu. Når alle har bidraget, skal de andre scanne den fælles version én ad gangen og vælge “Brug modtaget version”.','help'),
      action('Scan næste telefon',scan),
      action('Del fælles version',share,'primary'),
      action('Færdig',() => dialog.close()));
  }
  async function start() {
    const survey = getProject();
    const token = ++job;
    page('Saml projekt');
    body.append(p(survey.name,'team-version'),p('Vælg én telefon til at samle arbejdet. På de andre telefoner åbner I projektet og trykker på Del.'),
      action('Scan kollegaens QR-kode',scan,'primary'),
      p('Gennemgå forskellene efter hver scanning. Del så den færdige version med hver kollega, og sammenlign versionskoden.','help'),
      action('Del fælles version',share));
    try {
      const {active} = await listSurveys();
      if (token !== job || !dialog.open) return;
      const others = active.filter(s => s.id !== survey.id);
      if (!others.length) return;
      const saved = element('details');
      saved.append(element('summary','','Saml med en gemt rundgang'));
      const list = element('div','team-choices');
      for (const item of others) {
        list.append(action(item.name + ' · ' + item.tags.length + ' tags · ' + date(item.createdAt), () => compare(survey, null, item)));
      }
      saved.append(list);
      body.append(saved);
    } catch (reason) { if (token === job && dialog.open) error(reason); }
  }
  function review(backup, matches) {
    if (matches.length === 1) return compare(matches[0],backup);
    page('Vælg lokal rundgang');
    body.append(p('Flere rundgange matcher “' + backup.name + '”. Hvilken vil du sammenligne med?'));
    for (const item of matches) {
      body.append(action(item.name + ' · ' + item.tags.length + ' tags · ' + (item.version || date(item.createdAt)),
        () => compare(item,backup)));
    }
    body.append(action('Gem som separat kopi',() => keepCopy(backup)));
  }
  async function read(id) {
    const data = await loadSurvey(id);
    return {...data.survey, records:data.records};
  }
  async function compare(local, backup, other) {
    const token = ++job;
    const valid = () => token === job && dialog.open;
    page('Sammenligner');
    message('team-message','Tjekker tags, registreringer, billeder og tegninger…');
    try {
      const left = await describeProject(await read(local.id),valid);
      const right = await describeProject(backup ?? await read(other.id),valid);
      if (!valid()) return;
      plan = compareProjects(left,right);
      plan.received = !!backup;
      selected = new Map();
      summary();
    } catch (reason) { if (valid()) error(reason); }
  }
  function versionLine(side, snapshot) {
    const box = element('div','import-file-summary');
    box.append(element('strong','',side + ' · ' + snapshot.project.name),
      p('Version ' + snapshot.version + ' · ' + tally(snapshot.project),'row-meta'));
    return box;
  }
  function summary() {
    const {counts:c,local,incoming,issues,received} = plan;
    const same = local.hash === incoming.hash;
    page(same ? 'Samme version' : 'Sammenlign projekter');
    body.append(versionLine('Her',local),versionLine(received ? 'Modtaget' : 'Anden rundgang', incoming));
    if (same) {
      body.append(p('Alle tags, registreringer, billeder og tegninger er ens. Der er ikke oprettet en ekstra kopi.'),
        action('Åbn projekt',async () => { dialog.close(); await activate(local.project); },'primary'));
      if (received && incoming.project.records.some(row => row.photos.length)) {
        body.append(p('Mangler du billeder på denne telefon? Gem den kontrollerede kopi igen.','help'),
          action('Brug modtaget version',() => confirm(true)));
      }
      return;
    }
    if (local.project.records.some(row => row.photos.some(photo => photo.unreadable))) {
      body.append(p('Et lokalt billede kan ikke læses. Vælg en registrering med fungerende billeder eller brug den modtagne version.','team-warning'));
    }
    if (projectIdentity(local.project) !== projectIdentity(incoming.project)) {
      body.append(p('Forskellige projekt-id’er. Tjek, at begge rundgange dækker det samme anlæg.','team-warning'));
    }
    const stats = element('dl','team-stats');
    for (const [text,count] of [['Forskellige registreringer eller tags',c.conflict],['Kun her',c.local],['Kun i den anden version',c.incoming],
      ['Fælles tags med én registrering',c.automatic],['Ens tags',c.same]]) {
      stats.append(element('dt','',text),element('dd','',String(count)));
    }
    body.append(stats);
    if (c.automatic) body.append(p('Hvis kun én har registreret et fælles tag, kommer registreringen automatisk med i sammenlægningen.','help'));
    if (issues.length) {
      body.append(action('Gennemgå valg · ' + selected.size + ' af ' + issues.length,() =>
        issue(Math.max(0,issues.findIndex(row => !selected.has(row.key)))),selected.size < issues.length ? 'primary' : ''));
    }
    if (selected.size === issues.length) body.append(action('Saml registreringer',() => confirm(false),'primary'));
    if (received) {
      body.append(p('Har kollegaen allerede samlet jeres arbejde? Vælg hele den modtagne version for at få samme indhold.','help'),
        action('Brug modtaget version',() => confirm(true)),
        action('Gem som separat kopi',() => keepCopy(incoming.project)));
    }
  }
  function card(entry,side,row,index) {
    const box = element('section','team-card');
    const {tag,record} = entry;
    const title = side === 'local' ? 'Her' : plan.received ? 'Modtaget' : 'Anden rundgang';
    box.append(element('h3','',title + (record ? ' · ' + date(record.updatedAt) : '')));
    if (row.kind === 'conflict' && row.left.tag.tag !== row.right.tag.tag) box.append(element('strong','',tag.tag));
    if (tag.description) box.append(p(tag.description,'row-meta'));
    if (!hasLocation(record)) box.append(p(record ? 'Registrering ryddet' : 'Ikke registreret','row-meta'));
    else {
      const fields = element('dl','team-fields');
      for (const [field,text] of [['floor','Etage'],['column','Søjle'],['nearby','Tæt på'],['location','Placering']]) {
        if (record[field]) fields.append(element('dt','',text),element('dd','',record[field]));
      }
      if (fields.childElementCount) box.append(fields);
      const gallery = element('div','team-photos');
      record.photos.forEach((photo,i) => {
        const img = element('img');
        img.alt = photo.caption || 'Billede ' + (i+1);
        const thumb = action('',() => drawing.open(img.src,i+1,photo.marks),'team-photo');
        thumb.setAttribute('aria-label',title + ' · Vis billede ' + (i+1));
        displayPhoto(img,photo,urls);
        thumb.append(markedImage(img,photo.marks));
        if (photo.caption) thumb.append(element('span','row-meta',photo.caption));
        gallery.append(thumb);
      });
      if (gallery.childElementCount) box.append(gallery);
    }
    const text = row.kind !== 'conflict' ? 'Behold tag' : side === 'local' ? 'Behold herfra' : plan.received ? 'Brug modtaget' : 'Brug anden rundgang';
    const use = action(text,() => choose(index,side),selected.get(row.key) === side ? 'primary' : '');
    use.setAttribute('aria-pressed', String(selected.get(row.key) === side));
    box.append(use);
    return box;
  }
  function issue(index) {
    const row = plan.issues[index];
    page('Valg ' + (index+1) + ' af ' + plan.issues.length);
    body.append(p(label((row.left ?? row.right).tag),'team-version'));
    if (row.kind === 'conflict') body.append(p('Vælg tag og registrering med tilhørende billeder.','help'));
    else body.append(p(row.left ? 'Tagget findes kun her.' : 'Tagget findes kun i den anden version.','help'));
    if (row.left) body.append(card(row.left,'local',row,index));
    if (row.right) body.append(card(row.right,'incoming',row,index));
    if (row.kind !== 'conflict') {
      const omit = action('Udelad tag',() => choose(index,'omit'), selected.get(row.key) === 'omit' ? 'primary' : '');
      omit.setAttribute('aria-pressed',String(selected.get(row.key) === 'omit'));
      body.append(omit);
      const extras = plan.issues.filter(x => x.kind !== 'conflict' && !selected.has(x.key));
      if (extras.length > 1) body.append(action('Behold alle resterende ekstra tags (' + extras.length + ')',() => {
        for (const x of extras) selected.set(x.key,x.kind);
        summary();
      }));
    }
    const nav = group(action('Oversigt',summary));
    if (index) nav.prepend(action('Forrige',() => issue(index-1)));
    if (index+1 < plan.issues.length) nav.append(action('Næste',() => issue(index+1)));
    body.append(nav);
  }
  function choose(index,side) {
    selected.set(plan.issues[index].key,side);
    if (index+1 < plan.issues.length) issue(index+1);
    else summary();
  }
  function confirm(adopt) {
    try {
      const next = adopt ? plan.incoming.project : combinedProject(plan,selected);
      page(adopt ? 'Brug modtaget version?' : 'Gem samlet projekt?');
      body.append(p(next.name,'team-version'),p(tally(next)));
      if (adopt) {
        body.append(p('Du overtager hele version ' + plan.incoming.version + '. Lokale ændringer og tags, der mangler i den, vil kun være i den tidligere version.','team-warning'));
      } else {
        const omitted = [...selected.values()].filter(x => x === 'omit').length;
        body.append(p('Valgt herfra ' + [...selected.values()].filter(x => x === 'local').length +
          ' · Fra den anden ' + [...selected.values()].filter(x => x === 'incoming').length + ' · Udeladt ' + omitted,'row-meta'));
      }
      body.append(p('Din nuværende version af “' + plan.local.project.name + '” gemmes i Menu → Papirkurv og kan gendannes.'),
        group(action('Tilbage',summary),action(adopt ? 'Brug version ' + plan.incoming.version : 'Gem samlet projekt',
          () => save(next),'primary')));
    } catch (reason) { error(reason); }
  }
  async function keepCopy(project) {
    lock(true);
    try {
      const copy = await createSurvey(project.name.slice(0,113) + ' (kopi)',project.tags,project);
      dialog.close();
      await activate(copy);
    } catch (reason) { error(reason); }
    finally { lock(false); }
  }
  async function save(next) {
    lock(true);
    message('team-message','Kontrollerer billeder og gemmer…');
    try {
      await checkPictures(next.records);
      const {version} = await describeProject(next);
      const result = await saveCombined(plan.local.project,next,version);
      await activate(result);
      finish(version);
    } catch (reason) { error(reason); }
    finally { lock(false); }
  }
  $('team-round').addEventListener('click',start);
  $('team-close').addEventListener('click',() => dialog.close());
  dialog.addEventListener('cancel', e => { if (busy) e.preventDefault(); });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    job++;
    clearPage();
    plan = selected = undefined;
  });
  return {review};
}
