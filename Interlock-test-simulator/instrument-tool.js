import { addTranslations, getLocale, t, translateDom } from './i18n.js';

const messagePrefix = 'interlock-instrument-tool:';
const origin = location.origin;
const localeCodes = { da: 'da', no: 'nb', en: 'en' };
const message = (type, payload = {}) => ({ ...payload, type: messagePrefix + type });
const validLocale = locale => ['da', 'nb', 'en'].includes(locale);
const validTheme = theme => theme === 'light' || theme === 'dark';
const systemTheme = () => matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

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
  const desktopButton = document.getElementById('openInstrumentTool');
  const menuButton = document.getElementById('menuInstrumentTool');
  const menu = document.getElementById('appMenu');
  const menuToggle = menu?.querySelector('summary');
  const dialog = document.getElementById('instrumentToolDialog');
  const frame = document.getElementById('instrumentToolFrame');
  const status = document.getElementById('instrumentToolStatus');
  const launchButtons = [desktopButton, menuButton].filter(Boolean);
  launchButtons.forEach(button => translateDom(button));
  translateDom(dialog);

  let frameStarted = false;
  let previousLocale;
  let previousTheme;
  let returnFocus;

  function touchLocale() {
    const locale = localeCodes[getLocale()];
    frame.title = t('Instrumentværktøj');
    if (locale === previousLocale) return;
    previousLocale = locale;
    frame.dataset.locale = locale;
    if (frameStarted) frame.contentWindow?.postMessage(message('locale', { locale }), origin);
  }

  function touchTheme() {
    const resolvedTheme = document.documentElement.dataset.theme;
    const theme = validTheme(resolvedTheme) ? resolvedTheme : systemTheme();
    if (theme === previousTheme) return;
    previousTheme = theme;
    frame.dataset.theme = theme;
    if (frameStarted) frame.contentWindow?.postMessage(message('theme', { theme }), origin);
  }

  function open(event) {
    if (dialog.open) return;
    returnFocus = event.currentTarget === menuButton ? menuToggle : desktopButton;
    if (event.currentTarget === menuButton && menu) menu.open = false;
    touchLocale();
    touchTheme();
    dialog.showModal();
    if (frameStarted) return;
    status.textContent = t('Indlæser instrumentværktøj …');
    status.hidden = false;
    frameStarted = true;
    frame.src = './instrument-tool-frame.html';
  }
  launchButtons.forEach(button => button.addEventListener('click', open));
  dialog.addEventListener('close', () => {
    const visible = [returnFocus, desktopButton, menuToggle].find(element => element?.getClientRects().length);
    visible?.focus({ preventScroll: true });
  });
  window.addEventListener('interlock-theme-change', touchTheme);
  touchTheme();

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
  const settings = window.frameElement?.dataset;
  const locale = settings?.locale;
  const applyTheme = theme => {
    document.documentElement.dataset.theme = validTheme(theme) ? theme : systemTheme();
  };
  document.body.dataset.instrumentLocale = validLocale(locale) ? locale : 'da';
  applyTheme(settings?.theme);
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
    await import('../instrumentvaerktoj/app.mjs?interlock=23');

    const picker = document.getElementById('locale');
    function applyLocale(next) {
      if (!validLocale(next) || picker.value === next) return;
      picker.value = next;
      picker.dispatchEvent(new Event('change'));
    }
    window.addEventListener('message', event => {
      if (event.origin !== origin || event.source !== window.parent) return;
      const { type, locale: next, theme } = event.data ?? {};
      if (type === messagePrefix + 'locale') applyLocale(next);
      if (type === messagePrefix + 'theme' && validTheme(theme)) applyTheme(theme);
    });
    applyLocale(settings?.locale);
    applyTheme(settings?.theme);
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
