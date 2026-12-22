if (window.isSecureContext && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
    .catch((error) => console.warn('liveOVER: service worker registration failed.', error));
}
