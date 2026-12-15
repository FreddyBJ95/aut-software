import { t, dateFormatter } from './i18n.js?v=12';
import { loadSurvey, projectIdentity } from './storage.js?v=12';
import { WifiLink, inspectOffer } from './wifi-link.js';
import { sendProject, receiveProject } from './wifi-transfer.js';
import { paintCode, qrScanner, readQrPicture } from './qr-tools.js';

const $ = id => document.getElementById('wifi-' + id);
const date = dateFormatter({dateStyle:'short', timeStyle:'short'});

function reason(code) {
  switch (code) {
    case 'unsupported': return t('Telefonen understøtter ikke direkte overførsel. Brug en krypteret fil.');
    case 'no-network': return t('Ingen lokal forbindelse. Tjek Wi-Fi og adgang til lokalnetværket.');
    case 'wrong-session': return t('Svarkoden hører til en anden session. Scan den aktuelle deltagers kode.');
    case 'invalid-code': return t('Vælg Wi-Fi på begge telefoner, og scan koden fra den aktuelle session.');
    case 'backup-size': return t('Rundgangen indeholder for meget tekst til én sikkerhedskopi.');
    case 'too-large': return t('Den krypterede fil er over 256 MiB. Brug filoverførsel i stedet.');
    case 'expired': return t('QR-koden er udløbet. Start forfra på begge telefoner.');
    case 'missing-survey': case 'stale-survey': return t('Rundgangen er ændret eller slettet. Åbn den igen.');
    case 'invalid-photo': case 'invalid-transfer': return t('Kopien kunne ikke kontrolleres. Intet er gemt. Prøv igen.');
    case 'timeout': case 'disconnected': return t('Forbindelsen blev afbrudt. Tjek begge telefoner, og start forfra.');
    default: return t('Telefonerne fik ikke forbindelse. Brug samme Wi-Fi, tillad lokalnetværk, og tjek, at nettet tillader kontakt mellem enheder.');
  }
}

// A connection belongs to just one round and one pair of phones. A fresh
// attempt invalidates every pending scan, timeout and transfer callback.
export function initWifi({getRounds, getCurrent, receive, canStart, tagTotal, errorText}) {
  const dialog = $('dialog');
  const project = $('project');
  const camera = qrScanner($('video'));
  let session;
  const active = s => session === s && dialog.open && !s.abort.signal.aborted;
  function status(text = '', error = false) {
    $('status').hidden = !text;
    $('status').textContent = text;
    $('status').classList.toggle('error',error);
  }
  function stopCamera() {
    camera.stop();
    $('camera').textContent = t('Start kamera');
  }
  function page(name, task = '') {
    stopCamera();
    status();
    for (const panel of ['roles','setup','code','scanner','progress','finish']) {
      $(panel).hidden = panel !== name;
    }
    $('step').hidden = !task;
    $('task').textContent = task;
    $('backup').hidden = !['roles','error'].includes(name);
    $('reset').hidden = !['setup','scanner','code','error'].includes(name);
    dialog.scrollTop = 0;
  }
  function disconnect() {
    if (!session) return;
    clearTimeout(session.timer);
    session.abort.abort();
    session.link?.close();
    session.link = session.matrix = session.offer = session.outgoing = null;
    $('qr').width = 0;
    stopCamera();
  }
  function cleanup() {
    disconnect();
    session = null;
    project.replaceChildren();
    for (const id of ['summary','name','info','progress-name']) $(id).textContent = '';
  }
  function fail(s, code) {
    if (!active(s)) return;
    disconnect();
    page('error');
    status(reason(code),true);
  }
  function deadline(s, ms, code) {
    clearTimeout(s.timer);
    s.timer = setTimeout(() => fail(s,code),ms);
  }
  function open(preferred = '') {
    if (!dialog.open && !canStart()) return;
    cleanup();
    session = {preferred, abort:new AbortController()};
    $('close').textContent = t('Luk');
    if (!dialog.open) dialog.showModal();
    page('roles');
    if (!globalThis.RTCPeerConnection) fail(session,'unsupported');
  }
  $('home').onclick = () => open();
  $('round').onclick = () => open(getCurrent()?.id);
  $('reset').onclick = () => open(session.preferred);
  $('close').onclick = () => dialog.close();
  dialog.addEventListener('cancel', e => { if ($('close').disabled) e.preventDefault(); });
  dialog.addEventListener('close',() => { if (!dialog.open) cleanup(); });

  function updateChoice() {
    const item = getRounds().find(r => r.id === project.value);
    const send = session.send;
    $('start').disabled = send && !item;
    $('summary').textContent = send
      ? item ? tagTotal(item.tags.length) + t(' · Alle registreringer og billeder sendes.') : t('Vælg den rundgang, du vil sende.')
      : item ? t('Du gennemgår forskellene, før du samler rundgangene.') : t('Et match kan sammenlignes. Ellers kan du gemme en ny rundgang.');
  }
  function configure(send) {
    const s = session;
    s.send = send;
    page('setup', send ? t('Du sender') : t('Du modtager'));
    $('direction').hidden = !s.master;
    $('send').setAttribute('aria-pressed',String(send));
    $('receive').setAttribute('aria-pressed',String(!send));
    $('send').disabled = !getRounds().length;
    $('project-label').textContent = send ? t('Send rundgang') : t('Sammenlign med');
    project.replaceChildren(new Option(send ? t('Vælg rundgang') : t('Find automatisk'), ''));
    for (const item of getRounds()) {
      project.add(new Option(item.name + ' · ' + date.format(new Date(item.createdAt)),item.id));
    }
    project.value = getRounds().some(r => r.id === s.preferred) ? s.preferred : '';
    $('start').textContent = s.master ? t('Vis QR-kode') : send ? t('Godkend og vis svarkode') : t('Vis svarkode');
    updateChoice();
    if (send && !getRounds().length) status(t('Masteren vil modtage, men der er ingen rundgange her. Tjek retningen på masteren.'),true);
  }
  project.onchange = updateChoice;
  $('send').onclick = () => configure(true);
  $('receive').onclick = () => configure(false);
  function master(send) {
    session.master = true;
    $('role').textContent = t('Master');
    configure(send);
  }
  $('master').onclick = () => master(!!getRounds().length);
  $('participant').onclick = () => {
    session.master = false;
    $('role').textContent = t('Deltager');
    scan();
  };

  function showCode(s) {
    page('code',s.send ? t('Du sender') : t('Du modtager'));
    paintCode($('qr'),s.matrix);
    $('instructions').textContent = s.master
      ? t('Deltageren vælger Wi-Fi → Deltager og scanner koden her. Scan derefter svarkoden.')
      : t('Lad masteren scanne denne svarkode nu. Overførslen starter automatisk.');
    $('scan-answer').hidden = !s.master;
  }
  $('start').onclick = async () => {
    const s = session;
    if (!active(s) || s.link || $('start').disabled) return;
    s.target = project.value || undefined;
    page('wait',t('Opretter forbindelse'));
    status(t('Klargør QR-kode…'));
    deadline(s,30000,'connection');
    try {
      if (s.send) {
        const item = getRounds().find(round => round.id === s.target);
        const outgoing = await loadSurvey(s.target);
        if (!active(s)) return;
        if (!item || item.name !== outgoing.survey.name || item.revision !== outgoing.survey.revision) {
          return fail(s,'stale-survey');
        }
        s.outgoing = outgoing;
      }
      s.link = new WifiLink({
        onChannel: channel => transfer(s,channel),
        onError: code => fail(s,code)
      });
      const {default:encode} = await import('./vendor/qr.js');
      if (!active(s)) return;
      const code = s.master ? await s.link.offer(s.send ? 'send' : 'receive') : (await s.link.answer(s.offer)).code;
      if (!active(s) || s.started) return;
      s.matrix = encode(code,'raw',{border:4,ecc:'medium'});
      showCode(s);
      deadline(s,180000,'expired');
    } catch (e) { fail(s,e.code); }
  };

  function scan() {
    const s = session;
    page('scanner',s.master ? t('Scan deltagerens svarkode') : t('Scan masterens QR-kode'));
    $('show-again').hidden = !s.master;
    startCamera();
  }
  function startCamera() {
    const s = session;
    $('camera').textContent = t('Stop kamera');
    status(t('Starter kamera…'));
    camera.start({
      ready: () => status(t('Hold hele QR-koden midt i billedet.')),
      fail() {
        stopCamera();
        status(t('Tillad kamera, og prøv igen, eller vælg et billede af koden.'),true);
      },
      read: value => scanResult(s,value)
    });
  }
  async function scanResult(s, code) {
    if (!active(s) || $('scanner').hidden) return;
    stopCamera();
    page('wait',t('Opretter forbindelse'));
    try {
      if (s.master) {
        await s.link.accept(code);
        if (!active(s) || s.started) return;
        deadline(s,30000,'connection');
        status(t('Venter på deltageren. Hold begge skærme åbne.'));
      } else {
        const {direction} = await inspectOffer(code);
        if (!active(s)) return;
        s.offer = code;
        configure(direction === 'receive');
      }
    } catch (e) {
      if (!active(s)) return;
      if (['wrong-session','invalid-code'].includes(e.code)) {
        page('scanner',s.master ? t('Scan deltagerens svarkode') : t('Scan masterens QR-kode'));
        status(reason(e.code),true);
      } else fail(s,e.code);
    }
  }
  $('scan-answer').onclick = scan;
  $('show-again').onclick = () => showCode(session);
  $('camera').onclick = () => {
    if ($('video').hidden) startCamera();
    else { stopCamera(); status(); }
  };
  $('picture').onclick = () => {
    stopCamera();
    status();
    $('file').click();
  };
  $('file').onchange = async event => {
    const file = event.target.files[0], s = session;
    event.target.value = '';
    if (!file || !s || $('scanner').hidden) return;
    stopCamera();
    try { await scanResult(s,await readQrPicture(file)); }
    catch { if (active(s) && !$('scanner').hidden) status(t('Vælg et skarpt billede, hvor hele QR-koden er synlig.'),true); }
  };

  function progress(phase, fraction, bytes) {
    $('progress-name').textContent = phase === 'prepare' ? (session.send ? t('Krypterer') : t('Venter på rundgangen…')) :
      phase === 'verify' ? t('Kontrollerer kopien') : session.send ? t('Sender rundgang') : t('Modtager rundgang');
    $('meter').value = fraction;
    const size = bytes < 1024 * 1024 ? Math.ceil(bytes / 1024) + ' KB' : (bytes / 1048576).toFixed(1).replace('.',',') + ' MB';
    $('count').textContent = !bytes ? '' : Math.floor(fraction * 100) + ' % · ' + size;
  }
  async function transfer(s, channel) {
    if (!active(s)) return channel.close();
    clearTimeout(s.timer);
    s.started = true;
    page('progress',t('Forbundet'));
    $('progress-name').textContent = t('Venter på rundgangen…');
    $('meter').value = 0;
    $('count').textContent = '';
    status(t('Hold begge skærme åbne, indtil kopien er kontrolleret.'));
    const options = {signal:s.abort.signal,progress};
    try {
      const copy = s.send ? s.outgoing : await receiveProject(channel,options);
      if (s.send) await sendProject(channel,copy,options);
      if (!active(s)) return;
      disconnect();
      s.backup = s.send ? null : copy;
      const item = s.send ? copy.survey : copy;
      const pictures = copy.records.reduce((sum, record) => sum + record.photos.length,0);
      page('finish',s.send ? t('Sendt') : t('Modtaget'));
      $('name').textContent = item.name;
      $('info').textContent = tagTotal(item.tags.length) + ' · ' + pictures + (pictures === 1 ? t(' billede') : t(' billeder'));
      $('save').hidden = s.send;
      $('next').hidden = !s.master || !s.send;
      if (s.send) {
        status(t('Modtageren har kontrolleret kopien og kan nu gemme eller sammenligne den.'));
        $('close').textContent = t('Færdig');
      } else {
        const target = getRounds().find(r => s.target ? r.id === s.target : projectIdentity(r) === projectIdentity(copy));
        $('save').textContent = target ? t('Sammenlign rundgange') : t('Gem rundgang');
        status(target ? t('Gennemgå forskellene før sammenlægning. Den lokale rundgang er uændret.') :
          t('Kopien er kontrolleret. Gem den på telefonen, før du lukker.'));
      }
    } catch (e) { fail(s,e.code); }
  }
  $('next').onclick = () => {
    open(session.target);
    master(true);
  };
  $('save').onclick = async () => {
    const s = session;
    if (!s?.backup || $('save').disabled) return;
    dialog.setAttribute('aria-busy','true');
    $('save').disabled = $('close').disabled = true;
    status(t('Åbner den modtagne rundgang…'));
    try {
      const finish = await receive(s.backup,s.target);
      dialog.close();
      await finish();
    } catch (e) {
      status(errorText(e,t('Kunne ikke åbne eller gemme projektet. Tjek pladsen på telefonen.')),true);
    } finally {
      $('save').disabled = $('close').disabled = false;
      dialog.removeAttribute('aria-busy');
    }
  };

  document.addEventListener('visibilitychange', () => {
    if (!dialog.open) return;
    if (document.hidden && !$('video').hidden) {
      stopCamera();
      status(t('Kameraet er stoppet. Tryk på Start kamera for at fortsætte.'));
    } else if (!document.hidden && !$('code').hidden && session.matrix) {
      paintCode($('qr'),session.matrix);
    }
  });
  window.addEventListener('pagehide', () => {
    if (session && active(session)) fail(session,'disconnected');
  });

  return {
    startMaster(send) {
      open(getCurrent()?.id);
      if (session && active(session)) master(send);
    }
  };
}
