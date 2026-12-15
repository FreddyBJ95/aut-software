import { t, dateFormatter } from './i18n.js?v=12';
import { combinedProject, compareProjects, describeProject } from './combine.js?v=12';
import { checkPictures, displayPhoto } from './photos.js?v=12';
import { markedImage } from './drawing.js?v=12';
import { createSurvey, hasLocation, listSurveys, loadSurvey, projectIdentity, saveCombined } from './storage.js?v=12';

const $ = id => document.getElementById(id);
const when = dateFormatter({dateStyle:'short', timeStyle:'short'});
const date = value => when.format(new Date(value));
const label = tag => tag.tag + (tag.kind === 'input' ? t(' · Indgang') : t(' · Udgang'));
const tagCount = n => n === 1 ? t('1 tag') : n + t(' tags');
const tally = project => {
  const photos = project.records.reduce((n,r) => n + r.photos.length,0);
  return tagCount(project.tags.length) + ' · ' + project.records.filter(hasLocation).length + t(' registreret · ') +
    photos + (photos === 1 ? t(' billede') : t(' billeder'));
};

export function initTeam({element, message, errorText, drawing, sharing, wifi, getProject, activate}) {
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
    message('team-message',errorText(reason,t('Kunne ikke åbne eller gemme projektet. Tjek pladsen på telefonen.')),true);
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
  function receiveFile() {
    dialog.close();
    sharing.receive(getProject());
  }
  function share() {
    dialog.close();
    sharing.send();
  }
  function shareOptions(next) {
    function connect(send) {
      dialog.close();
      wifi.startMaster(send);
    }
    body.append(
      p(t('Denne telefon er master. Vælg Wi-Fi → Deltager på den anden telefon.')),
      action(next ? t('Wi-Fi · Næste deltager') : t('Modtag via Wi-Fi'),() => connect(false),'primary'),
      action(t('Send via Wi-Fi'),() => connect(true)),
      p(t('Via krypteret fil'),'help'),
      action(next ? t('Åbn næste fil') : t('Åbn kollegaens fil'),receiveFile),
      action(t('Del fælles version'),share));
  }
  function finish(version) {
    page(t('Fælles version'));
    body.append(p(t('Version ') + version,'team-version'),
      p(t('Den tidligere version ligger i Menu → Papirkurv.')));
    shareOptions(true);
    body.append(action(t('Færdig'),() => dialog.close()));
  }
  async function start() {
    const survey = getProject();
    const token = ++job;
    page(t('Saml projekt'));
    body.append(p(survey.name,'team-version'),
      p(t('Hent én rundgang ad gangen, og gennemgå forskellene. Send til sidst den fælles version til hver kollega.'),'help'));
    shareOptions(false);
    try {
      const {active} = await listSurveys();
      if (token !== job || !dialog.open) return;
      const others = active.filter(s => s.id !== survey.id);
      if (!others.length) return;
      const saved = element('details');
      saved.append(element('summary','',t('Saml med en gemt rundgang')));
      const list = element('div','team-choices');
      for (const item of others) {
        list.append(action(item.name + ' · ' + tagCount(item.tags.length) + ' · ' + date(item.createdAt), () => compare(survey, null, item)));
      }
      saved.append(list);
      body.append(saved);
    } catch (reason) { if (token === job && dialog.open) error(reason); }
  }
  function review(backup, matches) {
    if (matches.length === 1) return compare(matches[0],backup);
    page(t('Vælg lokal rundgang'));
    body.append(p(t('Flere rundgange matcher “') + backup.name + t('”. Hvilken vil du sammenligne med?')));
    for (const item of matches) {
      body.append(action(item.name + ' · ' + tagCount(item.tags.length) + ' · ' + (item.version || date(item.createdAt)),
        () => compare(item,backup)));
    }
    body.append(action(t('Gem som separat kopi'),() => keepCopy(backup)));
  }
  async function read(id) {
    const data = await loadSurvey(id);
    return {...data.survey, records:data.records};
  }
  async function compare(local, backup, other) {
    const token = ++job;
    const valid = () => token === job && dialog.open;
    page('Sammenligner');
    message('team-message',t('Tjekker tags, registreringer, billeder og tegninger…'));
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
      p(t('Version ') + snapshot.version + ' · ' + tally(snapshot.project),'row-meta'));
    return box;
  }
  function summary() {
    const {counts:c,local,incoming,issues,received} = plan;
    const same = local.hash === incoming.hash;
    page(same ? t('Samme version') : t('Sammenlign projekter'));
    body.append(versionLine('Her',local),versionLine(received ? t('Modtaget') : t('Anden rundgang'), incoming));
    if (same) {
      body.append(p(t('Alle tags, registreringer, billeder og tegninger er ens. Der er ikke oprettet en ekstra kopi.')),
        action(t('Åbn projekt'),async () => { dialog.close(); await activate(local.project); },'primary'));
      if (received && incoming.project.records.some(row => row.photos.length)) {
        body.append(p(t('Mangler du billeder på denne telefon? Gem den kontrollerede kopi igen.'),'help'),
          action(t('Brug modtaget version'),() => confirm(true)));
      }
      return;
    }
    if (local.project.records.some(row => row.photos.some(photo => photo.unreadable))) {
      body.append(p(t('Et lokalt billede kan ikke læses. Vælg en registrering med fungerende billeder eller brug den modtagne version.'),'team-warning'));
    }
    if (projectIdentity(local.project) !== projectIdentity(incoming.project)) {
      body.append(p(t('Forskellige projekt-id’er. Tjek, at begge rundgange dækker det samme anlæg.'),'team-warning'));
    }
    const stats = element('dl','team-stats');
    for (const [text,count] of [[t('Forskellige registreringer eller tags'),c.conflict],[t('Kun her'),c.local],[t('Kun i den anden version'),c.incoming],
      [t('Fælles tags med én registrering'),c.automatic],[t('Ens tags'),c.same]]) {
      stats.append(element('dt','',text),element('dd','',String(count)));
    }
    body.append(stats);
    if (c.automatic) body.append(p(t('Hvis kun én har registreret et fælles tag, kommer registreringen automatisk med i sammenlægningen.'),'help'));
    if (issues.length) {
      body.append(action(t('Gennemgå valg · ') + selected.size + t(' af ') + issues.length,() =>
        issue(Math.max(0,issues.findIndex(row => !selected.has(row.key)))),selected.size < issues.length ? 'primary' : ''));
    }
    if (selected.size === issues.length) body.append(action(t('Saml registreringer'),() => confirm(false),'primary'));
    if (received) {
      body.append(p(t('Har kollegaen allerede samlet jeres arbejde? Vælg hele den modtagne version for at få samme indhold.'),'help'),
        action(t('Brug modtaget version'),() => confirm(true)),
        action(t('Gem som separat kopi'),() => keepCopy(incoming.project)));
    }
  }
  function card(entry,side,row,index) {
    const box = element('section','team-card');
    const {tag,record} = entry;
    const title = side === 'local' ? 'Her' : plan.received ? t('Modtaget') : t('Anden rundgang');
    box.append(element('h3','',title + (record ? ' · ' + date(record.updatedAt) : '')));
    if (row.kind === 'conflict' && row.left.tag.tag !== row.right.tag.tag) box.append(element('strong','',tag.tag));
    if (tag.description) box.append(p(tag.description,'row-meta'));
    if (!hasLocation(record)) box.append(p(record ? t('Registrering ryddet') : t('Ikke registreret'),'row-meta'));
    else {
      const fields = element('dl','team-fields');
      for (const [field,text] of [['floor',t('Etage')],['column',t('Søjle')],['nearby',t('Tæt på')],['location',t('Placering')]]) {
        if (record[field]) fields.append(element('dt','',text),element('dd','',record[field]));
      }
      if (fields.childElementCount) box.append(fields);
      const gallery = element('div','team-photos');
      record.photos.forEach((photo,i) => {
        const img = element('img');
        img.alt = photo.caption || t('Billede ') + (i+1);
        const thumb = action('',() => drawing.open(img.src,i+1,photo.marks),'team-photo');
        thumb.setAttribute('aria-label',title + t(' · Vis billede ') + (i+1));
        displayPhoto(img,photo,urls);
        thumb.append(markedImage(img,photo.marks));
        if (photo.caption) thumb.append(element('span','row-meta',photo.caption));
        gallery.append(thumb);
      });
      if (gallery.childElementCount) box.append(gallery);
    }
    const text = row.kind !== 'conflict' ? t('Behold tag') : side === 'local' ? 'Behold herfra' : plan.received ? t('Brug modtaget') : t('Brug anden rundgang');
    const use = action(text,() => choose(index,side),selected.get(row.key) === side ? 'primary' : '');
    use.setAttribute('aria-pressed', String(selected.get(row.key) === side));
    box.append(use);
    return box;
  }
  function issue(index) {
    const row = plan.issues[index];
    page('Valg ' + (index+1) + t(' af ') + plan.issues.length);
    body.append(p(label((row.left ?? row.right).tag),'team-version'));
    if (row.kind === 'conflict') body.append(p(t('Vælg tag og registrering med tilhørende billeder.'),'help'));
    else body.append(p(row.left ? t('Tagget findes kun her.') : t('Tagget findes kun i den anden version.'),'help'));
    if (row.left) body.append(card(row.left,'local',row,index));
    if (row.right) body.append(card(row.right,'incoming',row,index));
    if (row.kind !== 'conflict') {
      const omit = action(t('Udelad tag'),() => choose(index,'omit'), selected.get(row.key) === 'omit' ? 'primary' : '');
      omit.setAttribute('aria-pressed',String(selected.get(row.key) === 'omit'));
      body.append(omit);
      const extras = plan.issues.filter(x => x.kind !== 'conflict' && !selected.has(x.key));
      if (extras.length > 1) body.append(action(t('Behold alle resterende ekstra tags (') + extras.length + ')',() => {
        for (const x of extras) selected.set(x.key,x.kind);
        summary();
      }));
    }
    const nav = group(action(t('Oversigt'),summary));
    if (index) nav.prepend(action('Forrige',() => issue(index-1)));
    if (index+1 < plan.issues.length) nav.append(action(t('Næste'),() => issue(index+1)));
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
      page(adopt ? t('Brug modtaget version?') : t('Gem samlet projekt?'));
      body.append(p(next.name,'team-version'),p(tally(next)));
      if (adopt) {
        body.append(p(t('Du overtager hele version ') + plan.incoming.version + t('. Lokale ændringer og tags, der mangler i den, vil kun være i den tidligere version.'),'team-warning'));
      } else {
        const omitted = [...selected.values()].filter(x => x === 'omit').length;
        body.append(p('Valgt herfra ' + [...selected.values()].filter(x => x === 'local').length +
          t(' · Fra den anden ') + [...selected.values()].filter(x => x === 'incoming').length + t(' · Udeladt ') + omitted,'row-meta'));
      }
      body.append(p(t('Din nuværende version af “') + plan.local.project.name + t('” gemmes i Menu → Papirkurv og kan gendannes.')),
        group(action(t('Tilbage'),summary),action(adopt ? t('Brug version ') + plan.incoming.version : t('Gem samlet projekt'),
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
    message('team-message',t('Kontrollerer billeder og gemmer…'));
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
