function showIntro(replay = false) {
  if (document.querySelector('.sitetrack-startup')) return;
  const key = 'sitetrack-intro-shown';
  const version = 'field-v1';
  const preview = replay || new URLSearchParams(location.search).get('intro') === '1';
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  try {
    if (!preview && sessionStorage.getItem(key) === version) return;
  } catch { /* The app can run without session storage. */ }

  const screen = document.createElement('div');
  screen.className = 'sitetrack-startup';
  screen.setAttribute('aria-hidden', 'true');
  screen.innerHTML = `
    <img class="startup-photo" src="./startup-sitetrack.webp" alt="" width="941" height="1672">
    <div class="startup-brand">
      <div class="startup-logo">
        <div class="startup-logo-part startup-symbol"></div>
        <div class="startup-logo-part startup-bech"></div>
        <div class="startup-gate-mask"><div class="startup-logo-part startup-gate"></div></div>
        <div class="startup-logo-part startup-descriptor"></div>
      </div>
      <div class="startup-track">
        <div class="startup-track-trace"></div>
        <div class="startup-reticle"></div>
      </div>
      <p class="startup-name">Inter<span>Dok</span> <strong>SiteTrack</strong></p>
    </div>
  `;

  const interaction = new AbortController();
  const listener = { once: true, signal: interaction.signal };
  let deadline;
  function dismiss() {
    clearTimeout(deadline);
    interaction.abort();
    screen.remove();
  }

  // The overlay receives the tap so it cannot click a control underneath.
  screen.addEventListener('pointerdown', event => {
    event.preventDefault();
    dismiss();
  }, listener);
  document.addEventListener('keydown', dismiss, listener);
  screen.addEventListener('animationend', event => {
    if (event.target === screen && event.animationName === 'startup-exit') dismiss();
  }, {signal: interaction.signal});

  document.body.prepend(screen);
  try { sessionStorage.setItem(key, version); } catch { /* Private browsing. */ }

  // Give the local artwork a chance to decode, without holding up a slow first visit.
  function start() {
    if (interaction.signal.aborted || screen.classList.contains('is-ready')) return;
    clearTimeout(deadline);
    screen.classList.add('is-ready');
    deadline = setTimeout(dismiss, 4200);
  }
  deadline = setTimeout(start, 850);
  const logo = new Image();
  logo.src = './icons/bechgate-mark.png';
  Promise.allSettled([logo.decode(), screen.querySelector('.startup-photo').decode()]).then(start);
}

const replay = document.getElementById('replay');
replay.hidden = matchMedia('(prefers-reduced-motion: reduce)').matches;
replay.addEventListener('click', () => {
  document.getElementById('menu').open = false;
  showIntro(true);
});
showIntro();
