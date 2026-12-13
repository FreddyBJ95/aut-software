(async () => {
  const key = 'sitetrack-intro-shown';
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  try {
    if (sessionStorage.getItem(key)) return;
  } catch {
    return;
  }

  const interaction = new AbortController();
  let screen;
  function dismiss() {
    interaction.abort();
    screen?.remove();
  }
  const listener = { once: true, signal: interaction.signal };
  document.addEventListener('pointerdown', dismiss, listener);
  document.addEventListener('keydown', dismiss, listener);

  const artwork = new Image();
  artwork.src = './icons/bechgate-mark.png';
  let deadline;
  try {
    const ready = await Promise.race([
      artwork.decode().then(() => true, () => false),
      new Promise(resolve => { deadline = setTimeout(resolve, 240, false); })
    ]);
    if (!ready || interaction.signal.aborted) return;

    screen = document.createElement('div');
    screen.className = 'sitetrack-startup';
    screen.setAttribute('aria-hidden', 'true');
    screen.lang = 'en';
    screen.innerHTML = `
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
        <p>A BechGate Software</p>
      </div>
    `;
    sessionStorage.setItem(key, 'true');
    document.body.prepend(screen);
    setTimeout(dismiss, 1520);
  } finally {
    clearTimeout(deadline);
    if (!screen?.isConnected) dismiss();
  }
})();
