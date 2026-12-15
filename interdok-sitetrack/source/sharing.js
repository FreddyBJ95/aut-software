import { t, language } from './i18n.js?v=12';
import { checkPictures } from './photos.js?v=12';
import { describeProject } from './combine.js?v=12';
import {sendQuick, receiveQuick, parseCode} from './quick.js';
import { makeBackup, readBackup } from './storage.js?v=12';
import { sealBackup, inspectTransfer, keyFromQr, unsealBackup } from './transfer.js';

const $ = id => document.getElementById(id);

function status(side, text, error = false) {
  const label = $(side + '-status');
  label.textContent = text;
  label.hidden = !text;
  label.classList.toggle('error', error);
}

function progress(side, action, valid) {
  let percent = -1;
  return value => {
    if (!valid()) throw new Error('cancelled');
    const next = Math.floor(value * 100);
    if (next !== percent) status(side, action + ' ' + next + ' %');
    percent = next;
  };
}

function canShare(file) {
  try { return !!navigator.share && !!navigator.canShare?.({ files: [file] }); }
  catch { return false; }
}

function paintCode(canvas, matrix) {
  const unit = 10;
  canvas.width = canvas.height = matrix.length * unit;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#000';
  matrix.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) context.fillRect(x * unit, y * unit, unit, unit);
  }));
}

function initSender(getProject) {
  const dialog = $('send-dialog');
  let session = 0;
  let packet, direct;
  function stopDirect() {
    direct?.abort();
    direct = undefined;
    $('quick-qr').width = 0;
    $('quick-qr').hidden = true;
  }
  async function quickSend() {
    stopDirect();
    const job = direct = new AbortController();
    const active = () => direct === job && dialog.open;
    $('quick-next').hidden = $('quick-done').hidden = $('quick-retry').hidden = true;
    $('quick-help').hidden = $('quick-info').hidden = false;
    $('send-by-file').hidden = false;
    status('quick', t('Klargør QR-kode…'));
    try {
      const {default: encode} = await import('./vendor/qr.js');
      if (!active()) return;
      await sendQuick(packet, job.signal, code => {
        if (!active()) return;
        paintCode($('quick-qr'), encode(code, 'raw', {border:4, ecc:'medium'}));
        $('quick-qr').hidden = false;
        status('quick',t('Venter på scanning · gyldig i 3 minutter'));
      }, fraction => {
        if (!active()) return;
        $('quick-qr').hidden = $('quick-help').hidden = $('send-by-file').hidden = true;
        status('quick',fraction === 1 ? t('Modtageren tjekker projektet…') : 'Sender ' + Math.floor(100*fraction) + ' %');
      });
      if (!active()) return;
      $('quick-next').hidden = $('quick-done').hidden = false;
      $('quick-info').hidden = true;
      status('quick',t('Overført. Tjek på den anden telefon, at den ønskede version er gemt.'));
    } catch (error) {
      if (!active()) return;
      const message = error.message === 'expired' ? t('Delingen er udløbet eller afbrudt. Opret en ny kode.')
        : error.message === 'too-large' ? t('Projektet er for stort til direkte overførsel. Del det som fil.')
        : t('Direkte overførsel er utilgængelig. Kontrollér internetforbindelsen, eller del som fil.');
      $('quick-qr').hidden = $('quick-help').hidden = $('quick-info').hidden = true;
      $('quick-retry').hidden = error.message === 'too-large';
      $('send-by-file').hidden = false;
      status('quick',message,true);
    }
  }
  function showCode(visible, saved = false) {
    $('scan-hint').textContent = saved
      ? t('Send den gemte fil fra Filer. Modtageren vælger Rundgange → Modtag i SiteTrack, vælger filen og scanner koden.')
      : t('Modtageren vælger Rundgange → Modtag i SiteTrack, vælger filen og scanner koden.');
    $('send-first').hidden = visible;
    $('send-key').hidden = !visible;
    $('send-manual').open = false;
    if (visible) $('show-code').hidden = false;
    dialog.scrollTop = 0;
  }
  function clear() {
    session++;
    stopDirect();
    packet = undefined;
    const url = $('save-file').getAttribute('href');
    $('save-file').removeAttribute('href');
    if (url) setTimeout(() => URL.revokeObjectURL(url), 60000);
    $('send-secret').textContent = '';
    $('transfer-qr').width = 0;
    $('send-manual').open = false;
  }
  async function begin(next = false) {
    const project = getProject();
    if (!project || (dialog.open && next !== true)) return;
    clear();
    const current = session;
    const valid = () => dialog.open && current === session;
    const {survey, records} = project;
    const pictures = [...records.values()].reduce((n, r) => n + r.photos.length, 0);
    $('send-name').textContent = survey.name;
    $('send-count').textContent = survey.tags.length + (survey.tags.length === 1 ? t(' tag') : t(' tags')) +
      ' · ' + pictures + (pictures === 1 ? t(' billede') : t(' billeder')) + t(' · inkl. tegninger');
    $('send-actions').hidden = $('show-code').hidden = true;
    $('share-file').disabled = false;
    $('quick-name').textContent = survey.name;
    $('quick-count').textContent = $('send-count').textContent;
    $('send-key').hidden = $('send-first').hidden = $('quick-next').hidden = $('quick-done').hidden = $('quick-retry').hidden = true;
    $('send-direct').hidden = $('quick-help').hidden = $('quick-info').hidden = false;
    $('send-by-file').hidden = true;
    status('quick', t('Klargør krypteret kopi…'));
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    try {
      const snapshot = {...survey,records:[...records.values()]};
      const {version} = await describeProject(snapshot, valid);
      if (!valid()) return;
      $('quick-count').textContent += t(' · Version ') + version;
      const {default: encode} = await import('./vendor/qr.js');
      if (!valid()) return;
      const backup = makeBackup(survey, records.values());
      const result = await sealBackup(backup, progress('quick', 'Krypterer', valid));
      if (!valid()) return;
      paintCode($('transfer-qr'), encode(result.qr, 'raw', { border: 4, ecc: 'high' }));
      packet = result;
      $('save-file').href = URL.createObjectURL(packet.file);
      $('save-file').download = packet.file.name;
      const share = canShare(packet.file);
      $('share-file').hidden = !share;
      $('save-file').classList.toggle('primary', !share);
      $('send-instructions').textContent = share
        ? t('Vælg fx Bluetooth, Quick Share eller AirDrop i telefonens delingsmenu, hvis det er muligt.')
        : t('Gem filen, og send den fra telefonens filhåndtering med fx Bluetooth, Quick Share eller AirDrop.');
      $('send-id').textContent = 'Fil ' + packet.id;
      const size = Math.ceil(packet.file.size / 1024);
      status('send', packet.file.name + ' · ' + (size < 1024 ? size + ' KB' : (size / 1024).toLocaleString(language, {maximumFractionDigits:1}) + ' MB'));
      $('send-actions').hidden = false;
      quickSend();
    } catch {
      if (valid()) status('quick', t('Kunne ikke klargøre en krypteret kopi. Prøv igen i en opdateret browser med ledig plads.'), true);
    }
  }
  $('quick-next').addEventListener('click', () => begin(true));
  $('quick-retry').addEventListener('click',quickSend);
  $('quick-done').addEventListener('click',() => dialog.close());
  $('send-by-file').addEventListener('click',() => {
    stopDirect();
    $('send-direct').hidden = true;
    showCode(false);
  });
  window.addEventListener('pagehide', () => { if (dialog.open) dialog.close(); stopDirect(); });
  $('share-file').addEventListener('click', async () => {
    const current = packet;
    if (!current) return;
    $('share-file').disabled = true;
    try {
      await navigator.share({ files: [current.file] });
      if (current === packet && dialog.open) showCode(true);
    } catch (error) {
      if (current === packet && error.name !== 'AbortError') {
        status('send', t('Delingsmenuen kunne ikke sende filen. Gem filen og del den fra Filer.'), true);
      }
    } finally {
      if (current === packet) $('share-file').disabled = false;
    }
  });
  $('save-file').addEventListener('click', () => {
    if (!packet) return;
    const current = packet;
    setTimeout(() => {
      if (current === packet && dialog.open) showCode(true, true);
    }, 0);
  });
  $('send-manual').addEventListener('toggle', () => {
    $('send-secret').textContent = packet && $('send-manual').open ? packet.secret.match(/.{4}/g).join(' ') : '';
  });
  $('show-code').addEventListener('click', () => showCode(true));
  $('send-again').addEventListener('click', () => showCode(false));
  $('send-done').addEventListener('click', () => dialog.close());
  $('close-send').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', clear);
  $('share-round').addEventListener('click', begin);
  $('share-report').addEventListener('click', begin);
  return begin;
}

function initReceiver(received) {
  let targetId;
  const dialog = $('receive-dialog');
  const video = $('qr-camera');
  const scan = $('scan-code');
  const pick = $('pick-transfer');
  const input = $('receive-secret');
  let selected, direct;
  let storing = false;
  let session = 0;
  let camera = 0;
  let timer;
  function stopCamera() {
    camera++;
    clearTimeout(timer);
    video.srcObject?.getTracks().forEach(track => track.stop());
    video.srcObject = null;
    video.hidden = true;
    scan.textContent = t('Scan QR-kode');
  }
  function busy(value) {
    pick.disabled = scan.disabled = input.disabled = $('unlock').disabled = $('receive-by-qr').disabled = value;
  }
  function clear() {
    session++;
    stopCamera();
    direct?.abort();
    selected = direct = undefined;
    input.value = '';
    $('receive-manual').open = false;
    $('receive-file-label').hidden = $('receive-manual').hidden = $('receive-file-info').hidden = $('receive-by-qr').hidden = true;
    $('receive-direct').hidden = $('receive-key').hidden = pick.hidden = false;
    pick.textContent = t('Åbn en delt fil i stedet');
    busy(false);
    status('receive', '');
  }
  async function choose(file) {
    clear();
    const current = session;
    busy(true);
    try {
      const {id} = await inspectTransfer(file);
      if (current !== session || !dialog.open) return;
      selected = {file, id};
      $('receive-file-label').textContent = 'Fil ' + id + ' · ' + file.name;
      pick.textContent = t('Skift fil');
      $('receive-direct').hidden = true;
      $('receive-file-label').hidden = $('receive-manual').hidden = $('receive-file-info').hidden = $('receive-by-qr').hidden = false;
      status('receive', t('Fil valgt. Tryk på Scan QR-kode for at låse den op.'));
    } catch (error) {
      if (current !== session) return;
      const message = error.message === 'damaged' ? t('Filen er ufuldstændig. Bed om en ny kopi.')
        : t('Vælg den krypterede SiteTrack-fil (.txt). Almindelige sikkerhedskopier åbnes under Menu.');
      status('receive', message, true);
    } finally {
      if (current === session) busy(false);
    }
  }
  async function checkIncoming(copy, valid) {
    const backup = await readBackup(copy);
    await checkPictures(backup.records, valid, (i,total) => status('receive',t('Tjekker billede ') + i + t(' af ') + total + '…'));
    if (!valid()) throw new Error('cancelled');
    return backup;
  }
  function lockSave(value) {
    storing = value;
    $('close-receive').disabled = value;
    dialog.toggleAttribute('aria-busy',value);
  }
  async function unlock(key) {
    if (!selected || scan.disabled) return;
    stopCamera();
    const current = session;
    const valid = () => current === session && dialog.open;
    const {file} = selected;
    busy(true);
    try {
      const copy = await unsealBackup(file, key, progress('receive', t('Låser op'), valid));
      if (!valid()) return;
      const backup = await checkIncoming(copy,valid);
      lockSave(true);
      const complete = await received(backup,targetId,file.name);
      if (!valid()) return;
      input.value = '';
      dialog.close();
      complete();
    } catch (error) {
      if (!valid()) return;
      const message = error.code === 'invalid-photo' ? t('Et billede kan ikke åbnes. Bed om en ny kopi fra originalen.')
        : error.message === 'invalid-key' ? t('Indtast alle 32 tegn fra afsenderens nøgle.')
        : t('Koden passer ikke, eller filen er beskadiget. Kontrollér filnummeret og prøv igen.');
      status('receive', message, true);
    } finally {
      lockSave(false);
      if (valid()) busy(false);
    }
  }
  async function download(qr) {
    stopCamera();
    busy(true);
    const job = direct = new AbortController();
    const active = () => direct === job && dialog.open;
    const count = progress('receive',t('Modtager'),active);
    $('receive-key').hidden = pick.hidden = true;
    status('receive',t('Forbinder til afsenderen…'));
    try {
      const complete = await receiveQuick(qr,job.signal,count,async (file, secret) => {
        const plain = await unsealBackup(file,secret,progress('receive',t('Låser op'),active));
        const backup = await checkIncoming(plain,active);
        lockSave(true);
        status('receive',t('Tjekker version…'));
        return received(backup,targetId);
      });
      if (active()) {
        dialog.close();
        complete();
      }
    } catch (error) {
      if (!active()) return;
      const message = error.code === 'invalid-photo' ? t('Et billede kan ikke åbnes. Behold originalen og scan igen.')
        : error.message === 'expired' ? t('Koden er brugt, udløbet eller afbrudt. Bed afsenderen vise en ny kode.')
        : error.name === 'QuotaExceededError' ? t('Der er ikke plads til kopien på denne telefon.')
        : t('Projektet kunne ikke modtages. Tjek nettet og scan en ny kode, eller brug fildeling.');
      status('receive',message,true);
      $('receive-key').hidden = pick.hidden = false;
      busy(false);
    } finally {
      lockSave(false);
    }
  }
  function cameraFailed() {
    stopCamera();
    status('receive',selected ? t('Kameraet er ikke tilgængeligt. Indtast nøglen fra afsenderen.')
      : t('Tillad kamera i browseren og prøv igen, eller brug fildeling.'),true);
    $('receive-manual').open = !!selected;
  }
  async function startCamera() {
    if (scan.disabled || !dialog.open) return;
    if (!video.hidden) {
      stopCamera();
      status('receive', '');
      return;
    }
    const token = ++camera;
    const active = () => token === camera && dialog.open && !document.hidden;
    video.hidden = false;
    scan.textContent = t('Stop kamera');
    $('receive-manual').open = false;
    status('receive', t('Starter kamera…'));
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: { ideal: 'environment' }, width: {ideal: 1280} }
      });
      if (!active()) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      video.srcObject = stream;
      stream.getVideoTracks()[0].addEventListener('ended', () => { if (active()) cameraFailed(); });
      await video.play();
      const { default: decode } = await import('./vendor/qr-decode.js');
      if (!active()) return;
      const frame = document.createElement('canvas');
      frame.width = frame.height = 640;
      const ctx = frame.getContext('2d', { willReadFrequently: true });
      status('receive', t('Hold hele QR-koden midt i billedet.'));
      video.scrollIntoView({block:'center'});
      function read() {
        if (!active()) return;
        const w = video.videoWidth, h = video.videoHeight;
        const size = Math.min(w, h);
        if (video.readyState >= 2 && size) {
          let value;
          try {
            ctx.drawImage(video, (w - size) / 2, (h - size) / 2, size, size, 0, 0, 640, 640);
            value = decode(ctx.getImageData(0, 0, 640, 640));
          } catch { /* Wait for a readable frame. */ }
          if (value) {
            try {
              if (selected) unlock(keyFromQr(value,selected.id));
              else {
                parseCode(value);
                download(value);
              }
              return;
            } catch {
              status('receive',selected ? t('Scan koden til fil ') + selected.id + '.'
                : t('Scan koden under Del i SiteTrack. Ved fildeling skal du først åbne filen.'),true);
            }
          }
        }
        timer = setTimeout(read, 220);
      }
      read();
    } catch { if (active()) cameraFailed(); }
  }
  function begin(project) {
    clear();
    targetId = project?.id;
    $('receive-heading').textContent = project ? t('Saml projekt') : t('Modtag projekt');
    $('receive-direct').textContent = project
      ? t('Scan kollegaens QR-kode for at sammenligne med “') + project.name + t('”. Du vælger, hvad der gemmes.')
      : t('Scan koden på afsenderens skærm. Nye projekter gemmes på telefonen. Har du allerede projektet, kan du sammenligne versionerne.');
    dialog.showModal();
    startCamera();
  }
  $('receive').addEventListener('click', () => begin());
  $('receive-by-qr').addEventListener('click', () => { clear(); startCamera(); });
  dialog.addEventListener('cancel',event => { if (storing) event.preventDefault(); });
  $('close-receive').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', clear);
  pick.addEventListener('click', () => {
    stopCamera();
    status('receive', '');
    $('receive-file').click();
  });
  $('receive-file').addEventListener('change', event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (file && dialog.open) choose(file);
  });
  scan.addEventListener('click', startCamera);
  $('receive-manual').addEventListener('toggle', event => {
    if (event.target.open && !video.hidden) {
      stopCamera();
      status('receive', '');
    }
  });
  $('key-form').addEventListener('submit', event => {
    event.preventDefault();
    unlock(input.value);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !video.hidden) {
      stopCamera();
      status('receive', t('Kameraet er stoppet. Tryk på Scan QR-kode for at fortsætte.'));
    }
  });
  window.addEventListener('pagehide', () => { stopCamera(); if (!storing) direct?.abort(); });
  return begin;
}

export function initSharing(getProject, received) {
  return {send:initSender(getProject), receive:initReceiver(received)};
}
