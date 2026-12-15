import { makeBackup, readBackup } from './storage.js?v=8';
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
  let packet;
  function showCode(visible, saved = false) {
    $('scan-hint').textContent = saved
      ? 'Send den gemte fil fra Filer. Modtageren vælger Rundgange → Modtag i SiteTrack, vælger filen og scanner koden.'
      : 'Modtageren vælger Rundgange → Modtag i SiteTrack, vælger filen og scanner koden.';
    $('send-first').hidden = visible;
    $('send-key').hidden = !visible;
    $('send-manual').open = false;
    if (visible) $('show-code').hidden = false;
    dialog.scrollTop = 0;
  }
  function clear() {
    session++;
    packet = undefined;
    const url = $('save-file').getAttribute('href');
    $('save-file').removeAttribute('href');
    if (url) setTimeout(() => URL.revokeObjectURL(url), 60000);
    $('send-secret').textContent = '';
    $('transfer-qr').width = 0;
    $('send-manual').open = false;
  }
  async function begin() {
    const project = getProject();
    if (!project || dialog.open) return;
    clear();
    const current = session;
    const valid = () => dialog.open && current === session;
    const {survey, records} = project;
    const pictures = [...records.values()].reduce((n, r) => n + r.photos.length, 0);
    $('send-name').textContent = survey.name;
    $('send-count').textContent = survey.tags.length + (survey.tags.length === 1 ? ' tag' : ' tags') +
      ' · ' + pictures + (pictures === 1 ? ' billede' : ' billeder') + ' · inkl. tegninger';
    $('send-actions').hidden = $('show-code').hidden = true;
    $('share-file').disabled = false;
    showCode(false);
    status('send', 'Klargør krypteret kopi…');
    dialog.showModal();
    try {
      const {default: encode} = await import('./vendor/qr.js');
      if (!valid()) return;
      const backup = makeBackup(survey, records.values());
      const result = await sealBackup(backup, progress('send', 'Krypterer', valid));
      if (!valid()) return;
      paintCode($('transfer-qr'), encode(result.qr, 'raw', { border: 4, ecc: 'high' }));
      packet = result;
      $('save-file').href = URL.createObjectURL(packet.file);
      $('save-file').download = packet.file.name;
      const share = canShare(packet.file);
      $('share-file').hidden = !share;
      $('save-file').classList.toggle('primary', !share);
      $('send-instructions').textContent = share
        ? 'Vælg fx Bluetooth, Quick Share eller AirDrop i telefonens delingsmenu, hvis det er muligt.'
        : 'Gem filen, og send den fra telefonens filhåndtering med fx Bluetooth, Quick Share eller AirDrop.';
      $('send-id').textContent = 'Fil ' + packet.id;
      const size = Math.ceil(packet.file.size / 1024);
      status('send', packet.file.name + ' · ' + (size < 1024 ? size + ' KB' : (size / 1024).toLocaleString('da', {maximumFractionDigits:1}) + ' MB'));
      $('send-actions').hidden = false;
    } catch {
      if (valid()) status('send', 'Kunne ikke klargøre en krypteret kopi. Prøv igen i en opdateret browser med ledig plads.', true);
    }
  }
  $('share-file').addEventListener('click', async () => {
    const current = packet;
    if (!current) return;
    $('share-file').disabled = true;
    try {
      await navigator.share({ files: [current.file] });
      if (current === packet && dialog.open) showCode(true);
    } catch (error) {
      if (current === packet && error.name !== 'AbortError') {
        status('send', 'Delingsmenuen kunne ikke sende filen. Gem filen og del den fra Filer.', true);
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
}

function initReceiver(received) {
  const dialog = $('receive-dialog');
  const video = $('qr-camera');
  const scan = $('scan-code');
  const pick = $('pick-transfer');
  const input = $('receive-secret');
  let selected;
  let session = 0;
  let camera = 0;
  let timer;
  function stopCamera() {
    camera++;
    clearTimeout(timer);
    video.srcObject?.getTracks().forEach(track => track.stop());
    video.srcObject = null;
    video.hidden = true;
    scan.textContent = 'Scan QR-kode';
  }
  function busy(value) {
    pick.disabled = scan.disabled = input.disabled = $('unlock').disabled = value;
  }
  function clear() {
    session++;
    stopCamera();
    selected = undefined;
    input.value = '';
    $('receive-manual').open = false;
    $('receive-key').hidden = true;
    $('receive-file-label').textContent = 'Gem først den krypterede SiteTrack-fil (.txt) på telefonen.';
    pick.textContent = 'Vælg fil';
    pick.classList.add('primary');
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
      pick.textContent = 'Skift fil';
      pick.classList.remove('primary');
      $('receive-key').hidden = false;
    } catch (error) {
      if (current !== session) return;
      const message = error.message === 'damaged' ? 'Filen er ufuldstændig. Bed om en ny kopi.'
        : 'Vælg den krypterede SiteTrack-fil (.txt). Almindelige sikkerhedskopier åbnes under Menu.';
      status('receive', message, true);
    } finally {
      if (current === session) busy(false);
    }
  }
  async function unlock(key) {
    if (!selected || scan.disabled) return;
    stopCamera();
    const current = session;
    const valid = () => current === session && dialog.open;
    const {file} = selected;
    busy(true);
    try {
      const copy = await unsealBackup(file, key, progress('receive', 'Låser op', valid));
      if (!valid()) return;
      const backup = await readBackup(copy);
      if (!valid()) return;
      input.value = '';
      dialog.close();
      received(backup, file.name);
    } catch (error) {
      if (!valid()) return;
      const message = error.message === 'invalid-key' ? 'Indtast alle 32 tegn fra afsenderens nøgle.'
        : 'Koden passer ikke, eller filen er beskadiget. Kontrollér filnummeret og prøv igen.';
      status('receive', message, true);
    } finally {
      if (valid()) busy(false);
    }
  }
  function cameraFailed() {
    stopCamera();
    status('receive', 'Kameraet er ikke tilgængeligt. Tillad kamera i browseren, eller indtast nøglen fra afsenderen.', true);
    $('receive-manual').open = true;
  }
  async function startCamera() {
    if (!selected) return;
    if (!video.hidden) {
      stopCamera();
      status('receive', '');
      return;
    }
    const token = ++camera;
    const active = () => token === camera && dialog.open && !document.hidden;
    video.hidden = false;
    scan.textContent = 'Stop kamera';
    $('receive-manual').open = false;
    status('receive', 'Starter kamera…');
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
      status('receive', 'Hold hele QR-koden midt i billedet.');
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
              const secret = keyFromQr(value, selected.id);
              unlock(secret);
              return;
            } catch {
              status('receive', 'Scan SiteTrack-koden til fil ' + selected.id + '.', true);
            }
          }
        }
        timer = setTimeout(read, 220);
      }
      read();
    } catch { if (active()) cameraFailed(); }
  }
  $('receive').addEventListener('click', () => {
    clear();
    dialog.showModal();
  });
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
      status('receive', 'Kameraet er stoppet. Tryk på Scan QR-kode for at fortsætte.');
    }
  });
  window.addEventListener('pagehide', stopCamera);
}

export function initSharing(getProject, received) {
  initSender(getProject);
  initReceiver(received);
}
