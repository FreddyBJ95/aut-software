import { paintCode, readQrPicture, qrScanner } from './qr-tools.js?v=18';
import { t, language } from './i18n.js?v=12';
import { checkPictures } from './photos.js?v=12';
import { describeProject } from './combine.js?v=12';
import { makeBackup, readBackup } from './storage.js?v=12';
import { TagQr } from './tag-qr.js';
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

function initSender(getProject) {
  const dialog = $('send-dialog');
  const saveFile = $('save-file');
  const canvas = $('transfer-qr');
  let session = 0;
  let packet;
  let matrix;
  function redraw() {
    if (dialog.open && matrix && !$('send-key').hidden) paintCode(canvas, matrix);
  }
  function showCode(visible) {
    $('send-first').hidden = visible;
    $('send-key').hidden = !visible;
    $('send-manual').open = false;
    redraw();
    dialog.scrollTop = 0;
  }
  function clear() {
    session++;
    packet = matrix = undefined;
    const url = saveFile.getAttribute('href');
    saveFile.removeAttribute('href');
    if (url) setTimeout(() => URL.revokeObjectURL(url), 60000);
    $('send-secret').textContent = '';
    canvas.width = 0;
    $('send-manual').open = false;
  }
  async function begin(project = getProject()) {
    if (!project || dialog.open) return;
    clear();
    const current = session;
    const valid = () => dialog.open && current === session;
    const {survey, records} = project;
    const pictures = [...records.values()].reduce((n, r) => n + r.photos.length, 0);
    $('send-name').textContent = survey.name;
    $('send-count').textContent = survey.tags.length + (survey.tags.length === 1 ? t(' tag') : t(' tags')) +
      ' · ' + pictures + (pictures === 1 ? t(' billede') : t(' billeder')) + t(' · inkl. tegninger');
    $('send-actions').hidden = true;
    showCode(false);
    status('send', t('Klargør krypteret kopi…'));
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    try {
      const snapshot = {...survey,records:[...records.values()]};
      const {version} = await describeProject(snapshot, valid);
      if (!valid()) return;
      $('send-count').textContent += t(' · Version ') + version;
      const {default: encode} = await import('./vendor/qr.js');
      if (!valid()) return;
      const backup = makeBackup(survey, records.values());
      const sealed = await sealBackup(backup, progress('send', t('Krypterer'), valid));
      if (!valid()) return;
      matrix = encode(sealed.qr, 'raw', { border: 4, ecc: 'high' });
      packet = sealed;
      saveFile.href = URL.createObjectURL(packet.file);
      saveFile.download = packet.file.name;
      $('send-id').textContent = 'Fil ' + packet.id;
      const size = Math.ceil(packet.file.size / 1024);
      status('send', packet.file.name + ' · ' + (size < 1024 ? size + ' KB' : (size / 1024).toLocaleString(language, {maximumFractionDigits:1}) + ' MB'));
      $('send-actions').hidden = false;
    } catch {
      if (valid()) status('send', t('Kunne ikke klargøre en krypteret kopi. Prøv igen i en opdateret browser med ledig plads.'), true);
    }
  }
  // A file preview can temporarily hide an installed iOS web app. Keep the
  // original key in this dialog only, and restore the canvas on return.
  window.addEventListener('pageshow', redraw);
  document.addEventListener('visibilitychange', () => {
    if (!dialog.open) return;
    if (document.hidden) $('send-manual').open = false;
    else redraw();
  });
  // Switch before iOS can suspend the page or show the file.
  saveFile.addEventListener('click', () => {
    if (packet) showCode(true);
  });
  $('send-manual').addEventListener('toggle', () => {
    $('send-secret').textContent = packet && $('send-manual').open ? packet.secret.match(/.{4}/g).join(' ') : '';
  });
  $('show-code').addEventListener('click', () => showCode(true));
  $('send-again').addEventListener('click', () => showCode(false));
  $('send-done').addEventListener('click', () => dialog.close());
  $('close-send').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { if (!dialog.open) clear(); });
  $('share-round').addEventListener('click', () => begin());
  $('share-report').addEventListener('click', () => begin());
  return begin;
}

function initReceiver(received, previewTags) {
  let targetId;
  const dialog = $('receive-dialog');
  const video = $('qr-camera');
  const scan = $('scan-code');
  const pick = $('pick-transfer');
  const input = $('receive-secret');
  const scanTags = $('scan-tags');
  const resetTags = $('tag-qr-reset');
  const picture = $('tag-qr-picture');
  let frames;
  let selected;
  let storing = false;
  let session = 0;
  const scanner = qrScanner(video);
  function stopCamera() {
    scanner.stop();
    scan.textContent = t('Scan QR-kode');
  }
  function busy(value) {
    scanTags.disabled = resetTags.disabled = picture.disabled = pick.disabled = scan.disabled = input.disabled = $('unlock').disabled = value;
  }
  function clear() {
    session++;
    stopCamera();
    selected = frames = undefined;
    scanTags.hidden = Boolean(targetId);
    $('tag-qr').hidden = resetTags.hidden = picture.hidden = true;
    $('tag-qr-progress').value = 0;
    $('receive-manual').hidden = pick.hidden = false;
    input.value = '';
    $('receive-manual').open = false;
    $('receive-key').hidden = $('receive-file-label').hidden = true;
    $('receive-help').hidden = false;
    pick.textContent = t('Vælg krypteret fil');
    pick.classList.toggle('primary',Boolean(targetId));
    busy(false);
    status('receive', '');
  }
  function beginTags() {
    if (targetId || !dialog.open) return;
    clear();
    frames = new TagQr();
    $('receive-heading').textContent = t('Tagliste fra InterDok');
    $('receive-help').textContent = t('Hold kameraet mod skærmen, mens koderne skifter.');
    scanTags.hidden = pick.hidden = $('receive-manual').hidden = true;
    $('receive-key').hidden = picture.hidden = false;
    startCamera();
  }
  async function previewTagList() {
    const current = session;
    stopCamera();
    busy(true);
    status('receive', t('Kontrollerer taglisten…'));
    try {
      const tags = await frames.tags();
      if (current !== session || !dialog.open) return;
      dialog.close();
      previewTags(tags);
    } catch (error) {
      if (current !== session || !dialog.open) return;
      resetTags.disabled = false;
      status('receive', error.message === 'no-gzip'
        ? t('Denne browser kan ikke åbne en tagliste fra QR-koder. Brug Importér tagliste med en JSON-fil.')
        : t('Taglisten kunne ikke læses. Start forfra, eller importér JSON-filen.'), true);
    }
  }
  function readTagFrame(value) {
    try {
      frames.add(value);
    } catch {
      status('receive', frames.count ? t('Scan videre på samme tagliste, eller vælg Start forfra.')
        : t('QR-koden kunne ikke læses. Scan taglisten fra InterDok igen.'), true);
      return;
    }
    const progress = $('tag-qr-progress');
    if ($('tag-qr').hidden) {
      $('tag-qr').hidden = resetTags.hidden = false;
      progress.max = frames.total;
    }
    if (progress.value !== frames.count) {
      progress.value = frames.count;
      $('tag-qr-count').textContent = t('Læst ') + frames.count + t(' af ') + frames.total;
    }
    status('receive', '');
    if (frames.count === frames.total) previewTagList();
  }
  // A single still image can also supply one frame when live capture is unavailable.
  async function readPicture(file) {
    const current = session;
    stopCamera();
    busy(true);
    try {
      const code = await readQrPicture(file);
      if (session !== current || !dialog.open) return;
      busy(false);
      readTagFrame(code);
      if (frames.count < frames.total && $('receive-status').hidden) {
        status('receive', t('Vælg et billede af næste kode, eller fortsæt med kameraet.'));
      }
    } catch {
      if (current !== session || !dialog.open) return;
      busy(false);
      status('receive', t('Vælg et skarpt billede, hvor hele QR-koden er synlig.'),true);
    }
  }
  async function choose(file) {
    clear();
    const current = session;
    busy(true);
    try {
      const {id} = await inspectTransfer(file);
      if (current !== session || !dialog.open) return;
      selected = {file, id};
      scanTags.hidden = true;
      $('receive-file-label').textContent = 'Fil ' + id + ' · ' + file.name;
      pick.textContent = t('Skift fil');
      pick.classList.remove('primary');
      $('receive-help').hidden = true;
      $('receive-file-label').hidden = $('receive-key').hidden = false;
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
      const complete = await received(backup,targetId);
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
  function cameraFailed() {
    stopCamera();
    if (frames) {
      status('receive', t('Tillad kamera i browseren og tryk på Scan QR-kode igen, eller vælg et billede af koden.'),true);
      return;
    }
    status('receive', t('Kameraet er ikke tilgængeligt. Indtast nøglen fra afsenderen.'),true);
    $('receive-manual').open = true;
  }
  async function startCamera() {
    if ((!selected && !frames) || scan.disabled || !dialog.open) return;
    if (!video.hidden) {
      stopCamera();
      status('receive', '');
      return;
    }
    scan.textContent = t('Stop kamera');
    $('receive-manual').open = false;
    status('receive', t('Starter kamera…'));
    scanner.start({
      fail: cameraFailed,
      ready: () => status('receive', t('Hold hele QR-koden midt i billedet.')),
      read(value) {
        if (frames) return readTagFrame(value);
        try { unlock(keyFromQr(value,selected.id)); }
        catch { status('receive', t('Scan koden til fil ') + selected.id + '.',true); }
      }
    });
  }
  function begin(project) {
    targetId = project?.id;
    clear();
    $('receive-heading').textContent = project ? t('Saml projekt') : t('Modtag');
    $('receive-help').textContent = project
      ? t('Vælg kollegaens fil for at sammenligne med “') + project.name + t('”. Du vælger, hvad der gemmes.')
      : t('Fra en anden telefon kan du åbne en krypteret projektfil og låse den op med afsenderens QR-kode.');
    dialog.showModal();
  }
  $('receive').addEventListener('click', () => begin());
  scanTags.addEventListener('click', beginTags);
  resetTags.addEventListener('click', beginTags);
  picture.addEventListener('click', () => {
    stopCamera();
    status('receive','');
    $('tag-qr-file').click();
  });
  $('tag-qr-file').addEventListener('change', event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (file && frames && dialog.open) readPicture(file);
  });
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
  window.addEventListener('pagehide', stopCamera);
  return begin;
}

export function initSharing(getProject, received, previewTags) {
  return {send:initSender(getProject), receive:initReceiver(received, previewTags)};
}
