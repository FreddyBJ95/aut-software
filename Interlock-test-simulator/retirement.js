const localeKey = 'interlock-test-locale';
const exports = [
  {key: 'interlock-test-catalog-v1', button: 'exportPlan', status: 'planStatus', missing: 'noPlan', name: 'interlock-testplan'},
  {key: 'interlock-test-simulator-v1', button: 'exportStandalone', status: 'standaloneStatus', missing: 'noStandalone', name: 'interlock-enkeltstaaende-test'}
];

const translations = {
  da: {
    language: 'Sprog',
    title: 'InterDok er flyttet',
    invitation: 'InterDok ligger nu hos BechGate. Adgang kræver en invitation.',
    open: 'Åbn InterDok hos BechGate',
    exportHeading: 'Gem dine lokale data',
    exportHelp: 'Hent dine JSON-filer fra denne side, og importér dem i den nye app. Brug den gamle installerede app til eksport, hvis det var dér, du gemte dine tests.',
    exportPlan: 'Eksportér testplan som JSON',
    exportStandalone: 'Eksportér enkeltstående test som JSON',
    noPlan: 'Der er ingen gemt testplan i denne browser eller app.',
    noStandalone: 'Der er ingen gemt enkeltstående test i denne browser eller app.',
    storageUnavailable: 'Det lokale lager kunne ikke læses.'
  },
  no: {
    language: 'Språk',
    title: 'InterDok har flyttet',
    invitation: 'InterDok ligger nå hos BechGate. Tilgang krever en invitasjon.',
    open: 'Åpne InterDok hos BechGate',
    exportHeading: 'Lagre de lokale dataene dine',
    exportHelp: 'Last ned JSON-filene dine her og importer dem i den nye appen. Eksporter fra den gamle installerte appen hvis du lagret testene der.',
    exportPlan: 'Eksporter testplan som JSON',
    exportStandalone: 'Eksporter frittstående test som JSON',
    noPlan: 'Det er ingen lagret testplan i denne nettleseren eller appen.',
    noStandalone: 'Det er ingen lagret frittstående test i denne nettleseren eller appen.',
    storageUnavailable: 'Kunne ikke lese den lokale lagringen.'
  },
  en: {
    language: 'Language',
    title: 'InterDok has moved',
    invitation: 'InterDok is now hosted by BechGate. Access requires an invitation.',
    open: 'Open InterDok at BechGate',
    exportHeading: 'Save your local data',
    exportHelp: 'Download your JSON files here and import them into the new app. If you saved your tests in the old installed app, export them from there.',
    exportPlan: 'Export test plan as JSON',
    exportStandalone: 'Export standalone test as JSON',
    noPlan: 'This browser or app has no saved test plan.',
    noStandalone: 'This browser or app has no saved standalone test.',
    storageUnavailable: 'Local storage could not be read.'
  }
};

const language = document.getElementById('language');
const readLocal = key => {
  try {
    return {data: localStorage.getItem(key), unavailable: false};
  } catch {
    return {data: null, unavailable: true};
  }
};

function updateCopy() {
  const locale = language.value;
  const copy = translations[locale];
  document.documentElement.lang = locale === 'no' ? 'nb' : locale;
  document.title = copy.title;
  document.querySelectorAll('[data-copy]').forEach(element => {
    element.textContent = copy[element.dataset.copy];
  });
  for (const entry of exports) {
    const {data, unavailable} = readLocal(entry.key);
    const status = document.getElementById(entry.status);
    document.getElementById(entry.button).disabled = data === null;
    status.hidden = data !== null;
    status.textContent = unavailable ? copy.storageUnavailable : data === null ? copy[entry.missing] : '';
  }
}

function download(data, name) {
  const file = new Blob([data], {type: 'application/json;charset=utf-8'});
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name + '-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

const savedLocale = readLocal(localeKey).data;
const preferredLocale = savedLocale ?? navigator.language;
const languageCode = preferredLocale?.toLowerCase().split('-')[0];
language.value = languageCode === 'nb' ? 'no' :
  Object.hasOwn(translations, languageCode) ? languageCode : 'da';
language.addEventListener('change', updateCopy);
window.addEventListener('storage', event => {
  if (!event.key || exports.some(entry => entry.key === event.key)) updateCopy();
});
for (const entry of exports) {
  document.getElementById(entry.button).addEventListener('click', () => {
    const {data} = readLocal(entry.key);
    if (data === null) updateCopy();
    else download(data, entry.name);
  });
}
updateCopy();

if ('serviceWorker' in navigator) {
  try {
    const registration = await navigator.serviceWorker.register('./sw.js', {updateViaCache: 'none'});
    if (!registration.installing) await registration.update();
  } catch {
    // Export still works when offline or when service workers are unavailable.
  }
}
