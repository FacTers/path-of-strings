import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/manrope';
import '@fontsource-variable/unbounded';
import App from './App';
import { engine } from './audio/engine';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Unlock Web Audio on the very first tap/click/key (important for iOS Safari & standalone PWA):
// creates the AudioContext inside the gesture and plays a tiny silent buffer so later playback,
// trainers and synthesised guitar chords start instantly.
function installAudioUnlock() {
  let done = false;
  const unlock = () => {
    if (done) return;
    done = true;
    engine.preferPlaybackSession();
    try {
      const ctx = engine.ensure();
      const buffer = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      /* noop */
    }
    window.removeEventListener('pointerdown', unlock, true);
    window.removeEventListener('touchstart', unlock, true);
    window.removeEventListener('keydown', unlock, true);
  };
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('touchstart', unlock, true);
  window.addEventListener('keydown', unlock, true);
}
installAudioUnlock();

// PWA service worker (production builds only).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    const swUrl = `${import.meta.env.BASE_URL}sw.js`;
    navigator.serviceWorker.register(swUrl, { scope: import.meta.env.BASE_URL }).catch(() => undefined);
  });
}
