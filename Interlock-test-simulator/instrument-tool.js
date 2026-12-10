import { addTranslations, getLocale, t, translateDom } from './i18n.js';

const messagePrefix = 'interlock-instrument-tool:';
const origin = location.origin;
const localeCodes = { da: 'da', no: 'nb', en: 'en' };
const message = (type, payload = {}) => ({ ...payload, type: messagePrefix + type });
const validLocale = locale => ['da', 'nb', 'en'].includes(locale);

function mountDialog() {
  addTranslations({
    'Instrumentværktøj': ['Instrumentverktøy', 'Instrument tools'],
    'Luk': ['Lukk', 'Close'],
    'Indlæser instrumentværktøj …': ['Laster inn instrumentverktøy …', 'Loading instrument tools …'],
    'Instrumentværktøjet kunne ikke åbnes. Luk vinduet, og prøv igen.': [
      'Instrumentverktøyet kunne ikke åpnes. Lukk vinduet, og prøv igjen.',
      'Instrument tools could not open. Close the window and try again.'
    ]
  });
  const button = document.getElementById('openInstrumentTool');
  const dialog = document.getElementById('instrumentToolDialog');
  const frame = document.getElementById('instrumentToolFrame');
  const status = document.getElementById('instrumentToolStatus');
  translateDom(button);
  translateDom(dialog);

  let frameStarted = false;
  let previousLocale;

  function touchLocale() {
    const locale = localeCodes[getLocale()];
    frame.title = t('Instrumentværktøj');
    if (locale === previousLocale) return;
    previousLocale = locale;
    frame.dataset.locale = locale;
    if (frameStarted) frame.contentWindow?.postMessage(message('locale', { locale }), origin);
  }

  button.addEventListener('click', () => {
    if (dialog.open) return;
    touchLocale();
    dialog.showModal();
    if (frameStarted) return;
    status.textContent = t('Indlæser instrumentværktøj …');
    status.hidden = false;
    frameStarted = true;
    frame.src = './instrument-tool-frame.html';
  });
  dialog.addEventListener('close', () => button.focus({ preventScroll: true }));

  window.addEventListener('message', event => {
    if (event.origin !== origin || event.source !== frame.contentWindow) return;
    switch (event.data?.type) {
      case messagePrefix + 'ready':
        frame.hidden = false;
        status.hidden = true;
        break;
      case messagePrefix + 'error':
        frameStarted = false;
        frame.hidden = true;
        status.textContent = t('Instrumentværktøjet kunne ikke åbnes. Luk vinduet, og prøv igen.');
        break;
      case messagePrefix + 'close':
        if (dialog.open) dialog.close();
        break;
    }
  });
}

async function mountFrame() {
  const dashboard = new URL('../instrumentvaerktoj/', import.meta.url);
  const locale = window.frameElement?.dataset.locale;
  document.body.dataset.instrumentLocale = validLocale(locale) ? locale : 'da';
  try {
    const response = await fetch(new URL('index.html', dashboard));
    if (!response.ok) throw new Error('Missing instrument tools page');
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    if (!page.getElementById('panel')) throw new Error('Invalid instrument tools page');
    page.body.querySelectorAll('script').forEach(node => node.remove());
    page.body.querySelectorAll('img[src]').forEach(node => {
      node.src = new URL(node.getAttribute('src'), dashboard).href;
    });
    document.body.replaceChildren(...page.body.childNodes);
    await import('../instrumentvaerktoj/app.mjs?interlock=16');

    const picker = document.getElementById('locale');
    window.addEventListener('message', event => {
      const { type, locale: next } = event.data ?? {};
      if (event.origin !== origin || event.source !== window.parent ||
          type !== messagePrefix + 'locale' || !validLocale(next) || picker.value === next) return;
      picker.value = next;
      picker.dispatchEvent(new Event('change'));
    });
    window.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      window.parent.postMessage(message('close'), origin);
    });
    window.parent.postMessage(message('ready'), origin);
  } catch {
    window.parent.postMessage(message('error'), origin);
  }
}

if (document.body.hasAttribute('data-instrument-tool-frame')) mountFrame();
else mountDialog();
