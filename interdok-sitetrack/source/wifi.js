import { t, dateFormatter } from './i18n.js?v=12';
import { loadSurvey, projectIdentity } from './storage.js?v=12';
import { WifiLink, inspectOffer, privateIPv4 } from './wifi-link.js?v=18';
import { sendProject, receiveProject } from './wifi-transfer.js';
import { paintCode, qrScanner, readQrPicture, prepareCamera } from './qr-tools.js?v=18';

const $ = id => document.getElementById('wifi-' + id);
const date = dateFormatter({dateStyle:'short', timeStyle:'short'});

function reason(code, session) {
  switch (code) {
    case 'unsupported': return t('Telefonen understøtter ikke direkte overførsel. Brug en krypteret fil.');
    case 'no-network': return t('W1 · Ingen lokal adresse. Forbind begge telefoner til samme Wi-Fi, og tillad kameraet i SiteTrack.');
    case 'make-offer': return t('W2 · Masteren kunne ikke oprette en kode. Luk vinduet på begge telefoner, og start igen.');
    case 'make-answer': return t('W3 · Første kode er læst. Deltageren kunne ikke danne svarkoden. Start forfra med en ny kode.');
    case 'accept-answer': return t('W4 · Masteren kunne ikke bruge svarkoden. Start forfra på begge telefoner.');
    case 'connection':
      if (session.masterFailed) return t('W6 · Masteren meldte W5. Forsøget er afsluttet.');
      if (session.master && session.accepted) {
        return t('W5 · Begge koder er læst. Overførslen kunne ikke starte.');
      }
      if (!session.master && session.showedAnswer) {
        return t('W6 · Deltageren fik ingen forbindelse. Tjek, om masteren har læst svarkoden.');
      }
      return session.master ? t('W2 · Masteren kunne ikke oprette en kode. Luk vinduet på begge telefoner, og start igen.')
        : t('W3 · Første kode er læst. Deltageren kunne ikke danne svarkoden. Start forfra med en ny kode.');
    case 'wrong-session': return t('Svarkoden hører til en anden session. Scan den aktuelle deltagers kode.');
    case 'invalid-code': return t('Vælg Wi-Fi på begge telefoner, og scan koden fra den aktuelle session.');
    case 'backup-size': return t('Rundgangen indeholder for meget tekst til én sikkerhedskopi.');
    case 'too-large': return t('Den krypterede fil er over 256 MiB. Brug filoverførsel i stedet.');
    case 'expired': return t('QR-koden er udløbet. Start forfra på begge telefoner.');
    case 'missing-survey': case 'stale-survey': return t('Rundgangen er ændret eller slettet. Åbn den igen.');
    case 'invalid-photo': case 'invalid-transfer': return t('Kopien kunne ikke kontrolleres. Intet er gemt. Prøv igen.');
    case 'timeout': case 'disconnected': return t('Forbindelsen blev afbrudt. Tjek begge telefoner, og start forfra.');
    default: return t('Kunne ikke klargøre rundgangen. Åbn den igen, eller brug filoverførsel.');
  }
}

function routeText(route) {
  if (!route) return '–';
  return [route.ipv4 && 'IPv4', route.ipv6 && 'IPv6', route.mdns && t('lokalt navn')].filter(Boolean).join(' + ') || t('lokalt link');
}

// Only anonymised milestones are displayed. No peer address, QR or key.
function connectionInfo(d) {
  const mark = value => value == null ? '–' : value ? t('ja') : t('nej');
  return [
    t('Her') + ' · ' + routeText(d.local) + (d.manual ? ' (' + t('manuel') + ')' : ''),
    t('Modpart') + ' · ' + routeText(d.remote),
    d.pairs === false && !d.connected ? t('Ingen brugbar forbindelse fundet') :
      t('Kontaktforsøg') + ' · ' + t('sendt') + ' ' + mark(d.sent) + ' / ' + t('modtaget') + ' ' + mark(d.received),
    t('Svar') + ' · ' + mark(d.replies) + '   ' + t('Forbundet') + ' · ' + mark(d.connected || d.secure)
  ].join('\n');
}

function connectionHelp(d) {
  if (d.secure) return t('Telefonerne fik en sikker forbindelse, men datakanalen åbnede ikke. Start forfra på begge telefoner.');
  if (d.connected) return t('Telefonerne fik lokal kontakt, men forbindelsen blev ikke klar til overførsel. Start forfra på begge telefoner.');
  if (d.replies || d.received) return t('Der kom kontakt fra den anden telefon. Hold begge skærme åbne, og start forfra med to nye koder.');
  if (d.local?.mdns && !d.manual) return t('Prøv Manuel Wi-Fi-adresse på denne telefon, før du viser en ny kode. Find først adressen i telefonens Wi-Fi-indstillinger.');
  if (d.remote?.mdns && !d.remote.ipv4) return t('Prøv Manuel Wi-Fi-adresse på den anden telefon, før den viser sin nye kode. Brug den telefons egen adresse.');
  if (d.pairs === false) return t('Browseren fandt ingen brugbar vej mellem telefonerne. Tjek, at begge er på samme Wi-Fi, og start forfra.');
  if (d.sent && d.replies === false) return t('Denne telefon sendte kontaktforsøg uden at få svar. Prøv et fælles Wi-Fi, hvor enhederne må tale sammen.');
  return t('Prøv et fælles Wi-Fi, hvor enheder kan tale sammen. Gæstenet og nogle hotspots kan blokere forbindelsen.');
}

// A connection belongs to just one round and one pair of phones. A fresh
// attempt invalidates every pending scan, timeout and transfer callback.
export function initWifi({getRounds, getCurrent, receive, canStart, tagTotal, errorText, sharing}) {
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
    $('connection-help').hidden = true;
    $('diagnostics').hidden = $('use-file').hidden = true;
    $('backup').hidden = !['roles','error'].includes(name);
    $('reset').hidden = !['setup','scanner','code','error'].includes(name);
    dialog.scrollTop = 0;
  }
  function disconnect() {
    if (!session) return;
    clearTimeout(session.timer);
    clearTimeout(session.helpTimer);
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
    $('address').value = '';
    $('manual').open = false;
    $('diagnostics').textContent = '';
    for (const id of ['summary','name','info','progress-name']) $(id).textContent = '';
  }
  function fail(s, code) {
    if (!active(s)) return;
    const d = s.link?.diagnostics;
    const pairing = code === 'connection' || code === 'no-network' || code === 'expired';
    if (pairing && s.send) s.fileCopy = s.outgoing;
    disconnect();
    page('error');
    status(reason(code,s),true);
    if (code === 'connection' && d?.remote) {
      $('connection-help').hidden = false;
      $('connection-help').textContent = connectionHelp(d);
      $('diagnostics').textContent = connectionInfo(d);
      $('diagnostics').hidden = false;
    }
    if (pairing && (s.fileCopy || s.send === false)) {
      $('backup').hidden = true;
      $('use-file').textContent = s.send ? t('Gem krypteret fil') : t('Modtag krypteret fil');
      $('use-file').hidden = false;
    }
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
  $('other-failed').onclick = () => {
    const s = session;
    if (!s || !active(s) || s.master || !s.showedAnswer || s.started) return;
    s.masterFailed = true;
    fail(s,'connection');
  };
  $('use-file').onclick = () => {
    const s = session;
    if (!s || $('use-file').hidden || !dialog.open) return;
    dialog.close();
    if (s.send) sharing.send(s.fileCopy);
    else sharing.receive(getRounds().find(item => item.id === s.target));
  };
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
    $('prepare-note').hidden = !s.master;
    $('send').setAttribute('aria-pressed',String(send));
    $('receive').setAttribute('aria-pressed',String(!send));
    $('send').disabled = !getRounds().length;
    $('project-label').textContent = send ? t('Send rundgang') : t('Sammenlign med');
    project.replaceChildren(new Option(send ? t('Vælg rundgang') : t('Find automatisk'), ''));
    for (const item of getRounds()) {
      project.add(new Option(item.name + ' · ' + date.format(new Date(item.createdAt)),item.id));
    }
    project.value = getRounds().some(r => r.id === s.preferred) ? s.preferred : '';
    if (!s.master) $('task').textContent = t('Første kode læst') + ' · ' + (send ? t('Du sender') : t('Du modtager'));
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
    page('code',s.master ? t('1 af 2 · Vis QR-kode') : t('2 af 2 · Vis svarkode'));
    if (!s.master) s.showedAnswer = true;
    paintCode($('qr'),s.matrix);
    $('instructions').textContent = s.master
      ? t('Lad deltageren scanne koden i SiteTrack. Tryk derefter på Scan svarkode her.')
      : t('Tryk på Scan svarkode på masteren, og scan denne kode. Hold begge skærme åbne.');
    $('scan-answer').hidden = !s.master;
    $('other-failed').hidden = true;
    if (!s.master) s.helpTimer = setTimeout(() => {
      if (active(s) && !s.started) $('other-failed').hidden = false;
    }, 10000);
    if (s.master && !s.cameraReady) status(t('Kameraet kunne ikke startes. Du kan også vælge et billede af svarkoden, når du scanner.'));
    if (s.link.diagnostics.manual === false) status(t('Telefonen oplyste selv sine adresser. Den indtastede adresse kunne ikke tilføjes.'));
  }
  $('start').onclick = async () => {
    const s = session;
    if (!active(s) || s.link || $('start').disabled) return;
    const localIPv4 = $('address').value.trim();
    if (localIPv4 && !privateIPv4(localIPv4)) {
      $('manual').open = true;
      $('address').focus();
      status(t('Indtast telefonens private IPv4-adresse, eller lad feltet stå tomt.'),true);
      return;
    }
    $('address').value = '';
    $('manual').open = false;
    s.target = project.value || undefined;
    page('wait',t('Opretter forbindelse'));
    let releaseCamera;
    try {
      if (s.master) {
        // Get permission from the user gesture before ICE gathering. Otherwise
        // the first QR may contain only mDNS names unreachable on the other phone.
        status(t('Klargør kamera til svarkoden…'));
        releaseCamera = await prepareCamera(s.abort.signal);
        s.cameraReady = Boolean(releaseCamera);
        if (!active(s)) return;
      }
      status(s.master ? t('Klargør QR-kode…') : t('Klargør svarkode…'));
      deadline(s,30000,s.master ? 'make-offer' : 'make-answer');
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
        localIPv4,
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
    finally { releaseCamera?.(); }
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
      detailed:true,
      ready: () => status(t('Hold hele koden i rammen, så den fylder ca. to tredjedele af billedet.')),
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
        s.accepted = true;
        deadline(s,30000,'connection');
        status(t('Svarkoden er læst. Venter på lokal forbindelse…'));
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
  window.addEventListener('pagehide', event => {
    // A system picker can temporarily suspend an installed PWA.
    if (event.persisted && !$('scanner').hidden) { stopCamera(); return; }
    if (session && active(session)) fail(session,'disconnected');
  });

  return {
    startMaster(send) {
      open(getCurrent()?.id);
      if (session && active(session)) master(send);
    }
  };
}
