import { addTranslations, t } from './i18n.js';
import { normalizeReportImage } from './report-branding.js';

const translations = {
  'Projektrapport': ['Prosjektrapport', 'Project report'],
  'Rapportopsætning': ['Rapportoppsett', 'Report settings'],
  'Projektnavn': ['Prosjektnavn', 'Project name'],
  'Firmalogo': ['Firmalogo', 'Company logo'],
  'Upload logo': ['Last opp logo', 'Upload logo'],
  'Fjern logo': ['Fjern logo', 'Remove logo'],
  'Underskrift': ['Signatur', 'Signature'],
  'Manuel underskrift': ['Manuell signatur', 'Handwritten signature'],
  'Billede af underskrift': ['Bilde av signaturen', 'Signature image'],
  'Upload underskrift': ['Last opp signatur', 'Upload signature'],
  'Fjern underskrift': ['Fjern signatur', 'Remove signature'],
  'Logo og underskrift gemmes i testplanen og følger med ved JSON-eksport.': [
    'Logo og signatur lagres i testplanen og følger med ved JSON-eksport.',
    'The logo and signature are stored in the test plan and included in JSON exports.'
  ],
  'Rapportopsætningen er gemt.': ['Rapportoppsettet er lagret.', 'Report settings saved.'],
  'Rapportopsætningen kunne ikke gemmes.': ['Rapportoppsettet kunne ikke lagres.', 'Could not save the report settings.'],
  'Behandler billedet …': ['Behandler bildet …', 'Processing the image …'],
  'Billedet kunne ikke bruges. Vælg et gyldigt PNG-, JPEG- eller WebP-billede.': [
    'Bildet kunne ikke brukes. Velg et gyldig PNG-, JPEG- eller WebP-bilde.',
    'The image could not be used. Select a valid PNG, JPEG or WebP image.'
  ]
};

export function bindProjectReportSettings({ root, readSettings, saveSettings, isActive }) {
  addTranslations(translations);
  const field = id => root.querySelector('#' + id);
  const title = field('projectReportName');
  const modes = root.querySelectorAll('[name="projectReportSignatureMode"]');
  const signatureOptions = field('projectReportSignatureOptions');
  const status = field('projectReportSettingsStatus');
  const imageFields = [
    { kind: 'logo', key: 'logo', label: 'Firmalogo', id: 'projectReportLogo' },
    { kind: 'signature', key: 'signatureImage', label: 'Underskrift', id: 'projectReportSignature' }
  ].map(item => ({
    ...item,
    image: field(item.id + 'Preview'),
    input: field(item.id + 'File'),
    upload: field(item.id + 'Upload'),
    remove: field(item.id + 'Remove')
  }));
  const pending = new Set();
  let active = false;
  let generation = 0;
  let notice;

  function render() {
    const visible = Boolean(isActive());
    if (visible !== active) {
      active = visible;
      generation++;
      pending.clear();
      notice = undefined;
    }
    root.hidden = !active;
    if (!active) return;

    const settings = readSettings();
    if (document.activeElement !== title) title.value = settings.title;
    for (const mode of modes) mode.checked = mode.value === settings.signatureMode;
    signatureOptions.hidden = settings.signatureMode !== 'upload';
    for (const { kind, key, label, image, upload, remove } of imageFields) {
      const imageUrl = settings[key];
      image.hidden = !imageUrl;
      image.alt = t(label);
      if (imageUrl && image.getAttribute('src') !== imageUrl) image.src = imageUrl;
      if (!imageUrl) image.removeAttribute('src');
      upload.disabled = pending.has(kind);
      remove.hidden = !imageUrl;
      remove.disabled = pending.has(kind);
    }
    status.textContent = notice ? t(notice.key) : '';
    status.hidden = !notice;
    status.dataset.error = String(Boolean(notice?.error));
  }

  function persist(patch) {
    try {
      saveSettings(patch);
      notice = { key: 'Rapportopsætningen er gemt.' };
    } catch {
      notice = { key: 'Rapportopsætningen kunne ikke gemmes.', error: true };
    }
    render();
  }

  async function uploadImage(file, kind, key) {
    const started = generation;
    pending.add(kind);
    notice = { key: 'Behandler billedet …' };
    render();
    let normalized;
    try {
      normalized = await normalizeReportImage(file, kind);
    } catch {
      if (started === generation && isActive()) {
        notice = { key: 'Billedet kunne ikke bruges. Vælg et gyldigt PNG-, JPEG- eller WebP-billede.', error: true };
        pending.delete(kind);
        render();
      }
      return;
    }
    if (started !== generation || !isActive()) return;
    pending.delete(kind);
    persist({ [key]: normalized });
  }

  title.addEventListener('change', () => persist({ title: title.value }));
  title.addEventListener('keydown', event => {
    if (event.key === 'Enter') title.blur();
  });
  for (const mode of modes) mode.addEventListener('change', () => {
    if (mode.checked) persist({ signatureMode: mode.value });
  });
  for (const { kind, key, input, upload, remove } of imageFields) {
    upload.addEventListener('click', () => input.click());
    remove.addEventListener('click', () => persist({ [key]: null }));
    input.addEventListener('change', () => {
      const file = input.files[0];
      input.value = '';
      if (file && isActive()) uploadImage(file, kind, key);
    });
  }

  return { render };
}
