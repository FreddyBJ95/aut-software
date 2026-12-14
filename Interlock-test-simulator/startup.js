    (() => {
      const screen = document.getElementById('startupScreen');
      screen.hidden = false;
      const appReady = new Promise(resolve => {
        document.addEventListener('DOMContentLoaded', resolve, { once: true });
      });
      async function revealBrand() {
        const artwork = new Image();
        artwork.src = 'icons/bechgate-mark.png';
        let deadline;
        const ready = await Promise.race([
          artwork.decode().then(() => true, () => false),
          new Promise(resolve => { deadline = setTimeout(resolve, 2000, false); })
        ]);
        clearTimeout(deadline);
        if (!ready) return;
        screen.classList.add('startup-logo-ready');
        await screen.querySelector('.startup-gate').getAnimations?.()[0]?.finished;
      }
      Promise.allSettled([appReady, revealBrand()]).then(() => {
        screen.classList.add('startup-ready');
        screen.setAttribute('aria-hidden', 'true');
      });
    })();
