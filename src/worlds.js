// Share links + QR codes, opening shared links, installing as an app.
import * as sound from './sound.js';
import { decodeScene, drawQR, shareLink, worldFromHash } from './share.js';
import { $, flash, nav, openScene } from './app.js';

// ---------------------------------------------------------------- sharing
export const anyModalOpen = () => [...document.querySelectorAll('.modal')].some((m) => !m.hidden);

export async function showShare(scene) {
  const link = await shareLink(scene);
  $('share-link').value = link;
  const fits = drawQR($('qr'), link);
  $('qr').hidden = !fits;
  $('qr-note').textContent = fits ? 'Scan with a phone or tablet camera to open it' : 'This world is too big for a QR code – copy the link instead';
  $('share-native').hidden = !navigator.share;
  $('share').hidden = false;
}

export async function copyLink() {
  const link = $('share-link').value;
  try { await navigator.clipboard.writeText(link); }
  catch { $('share-link').select(); document.execCommand?.('copy'); }
  flash('📋 Link copied – send it to a friend!');
  sound.click();
}

// Opening a shared link (…#w=…) opens that world in the editor. It becomes one of your projects
// as soon as you change it.
export async function loadFromHash() {
  const w = worldFromHash();
  if (!w) return false;
  history.replaceState(history.state, '', location.pathname + location.search);
  try {
    const s = await decodeScene(w);
    openScene(s, { name: s.goalText ? "A friend's challenge" : "A friend's world" });
    nav.editor();
    flash(s.goalText ? '🎁 A friend sent you a challenge!' : '🎁 A friend shared a world with you – press ▶ Play!');
    return true;
  } catch {
    nav.home();
    flash('😕 That link is broken or too old');
    return false;
  }
}
window.addEventListener('hashchange', loadFromHash);

// ---------------------------------------------------------------- installable app
export let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  $('btn-install').hidden = false;
});
$('btn-install').onclick = async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => {});
  installPrompt = null;
  $('btn-install').hidden = true;
};
if ('serviceWorker' in navigator && import.meta.env?.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
