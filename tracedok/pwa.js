(() => {
  'use strict';

  if (!['http:', 'https:'].includes(window.location.protocol) || !('serviceWorker' in navigator)) return;

  navigator.serviceWorker.register('./sw.js', {
    scope: './',
    updateViaCache: 'none'
  }).catch(error => {
    console.warn('TraceDok offline support could not be enabled.', error);
  });
})();
