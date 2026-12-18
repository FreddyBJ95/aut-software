import { readQrPicture, qrScanner } from './qr-tools.js?v=19';
import { t } from './i18n.js?v=12';
import { TagQr } from './tag-qr.js';
import { inspectTransfer, unsealBackup } from './transfer.js?v=19';

const $ = id => document.getElementById(id);

// Only older encrypted text files need the original key. The plaintext
// backup goes through exactly the same checks as a regular .sitetrack file.
export async function openLegacyFile(file) {
  const {id} = await inspectTransfer(file);
  const dialog = $('legacy-dialog');
  const key = $('legacy-key');
  const button = $('unlock');
  const label = $('legacy-status');
  $('legacy-file').textContent = 'Fil ' + id + ' · ' + file.name;
  label.hidden = true;
  button.disabled = false;
  key.value = '';
  dialog.showModal();
  key.focus();
  return new Promise(resolve => {
    let result;
    const current = () => dialog.open && $('key-form').onsubmit === unlock;
    async function unlock(event) {
      event.preventDefault();
      if (button.disabled) return;
      button.disabled = true;
      label.hidden = false;
      label.classList.remove('error');
      try {
        const copy = await unsealBackup(file,key.value, fraction => {
          if (!current()) throw new Error('cancelled');
          label.textContent = t('Låser op') + ' ' + Math.floor(fraction * 100) + ' %';
        });
        if (!current()) return;
        result = copy;
        dialog.close();
      } catch (error) {
        if (!current()) return;
        button.disabled = false;
        label.classList.add('error');
        label.textContent = error.message === 'invalid-key' ? t('Indtast alle 32 tegn fra afsenderens nøgle.')
          : t('Koden passer ikke, eller filen er beskadiget. Kontrollér filnummeret og prøv igen.');
      }
    }
    $('key-form').onsubmit = unlock;
    $('legacy-cancel').onclick = () => dialog.close();
    dialog.addEventListener('close', () => {
      key.value = '';
      $('legacy-file').textContent = '';
      $('key-form').onsubmit = null;
      resolve(result);
    },{once:true});
  });
}

// InterDok on PC can still supply a tag list via JSON or camera.
export function initTagImport(previewTags) {
  const dialog = $('receive-dialog');
  const video = $('qr-camera');
  const scan = $('scan-code');
  const scanTags = $('scan-tags');
  const resetTags = $('tag-qr-reset');
  const picture = $('tag-qr-picture');
  const scanner = qrScanner(video);
  let frames, session = 0;
  function status(text, error = false) {
    const label = $('receive-status');
    label.textContent = text;
    label.hidden = !text;
    label.classList.toggle('error',error);
  }
  function stopCamera() {
    scanner.stop();
    scan.textContent = t('Scan QR-kode');
  }
  function busy(value) {
    resetTags.disabled = picture.disabled = scan.disabled = value;
  }
  function clear() {
    session++;
    stopCamera();
    frames = undefined;
    $('tag-qr').hidden = resetTags.hidden = $('tag-scanner').hidden = true;
    $('tag-qr-progress').value = 0;
    scanTags.hidden = $('tag-json').hidden = false;
    busy(false);
    status('');
  }
  function beginTags() {
    clear();
    frames = new TagQr();
    scanTags.hidden = $('tag-json').hidden = true;
    $('tag-scanner').hidden = picture.hidden = false;
    startCamera();
  }
  async function previewTagList() {
    const current = session;
    stopCamera();
    busy(true);
    status(t('Kontrollerer taglisten…'));
    try {
      const tags = await frames.tags();
      if (current !== session || !dialog.open) return;
      dialog.close();
      previewTags(tags);
    } catch (error) {
      if (current !== session || !dialog.open) return;
      resetTags.disabled = false;
      status(error.message === 'no-gzip'
        ? t('Denne browser kan ikke åbne en tagliste fra QR-koder. Brug Importér tagliste med en JSON-fil.')
        : t('Taglisten kunne ikke læses. Start forfra, eller importér JSON-filen.'), true);
    }
  }
  function readTagFrame(value) {
    try {
      frames.add(value);
    } catch {
      status(frames.count ? t('Scan videre på samme tagliste, eller vælg Start forfra.')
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
    status('');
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
        status(t('Vælg et billede af næste kode, eller fortsæt med kameraet.'));
      }
    } catch {
      if (current !== session || !dialog.open) return;
      busy(false);
      status(t('Vælg et skarpt billede, hvor hele QR-koden er synlig.'),true);
    }
  }
  function startCamera() {
    if (!frames || scan.disabled || !dialog.open) return;
    if (!video.hidden) {
      stopCamera();
      status('');
      return;
    }
    scan.textContent = t('Stop kamera');
    status(t('Starter kamera…'));
    scanner.start({
      detailed:true,
      fail() {
        stopCamera();
        status(t('Tillad kamera i browseren og tryk på Scan QR-kode igen, eller vælg et billede af koden.'),true);
      },
      ready: () => status(t('Hold hele QR-koden midt i billedet.')),
      read:readTagFrame
    });
  }
  $('import').addEventListener('click',() => { clear(); dialog.showModal(); });
  $('tag-json').addEventListener('click',() => {
    dialog.close();
    $('tag-file').click();
  });
  scanTags.addEventListener('click',beginTags);
  resetTags.addEventListener('click',beginTags);
  scan.addEventListener('click',startCamera);
  picture.addEventListener('click', () => {
    stopCamera();
    status('');
    $('tag-qr-file').click();
  });
  $('tag-qr-file').addEventListener('change', event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (file && frames && dialog.open) readPicture(file);
  });
  $('close-receive').addEventListener('click',() => dialog.close());
  dialog.addEventListener('close',() => { if (!dialog.open) clear(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !video.hidden) {
      stopCamera();
      status(t('Kameraet er stoppet. Tryk på Scan QR-kode for at fortsætte.'));
    }
  });
  window.addEventListener('pagehide', stopCamera);
}
