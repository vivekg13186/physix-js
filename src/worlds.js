// "My worlds" gallery, share links + QR codes, opening shared links, installing as an app.
import * as sound from './sound.js';
import { deleteWorld, listWorlds, nextName, saveWorld, snapshot } from './gallery.js';
import { render } from './render.js';
import { clone } from './scene.js';
import { decodeScene, drawQR, sanitizeScene, shareLink, worldFromHash } from './share.js';
import { $, cam, canvas, ctx, flash, physics, setScene, state, stop, updateUI } from './app.js';

// ---------------------------------------------------------------- my worlds + sharing
export const anyModalOpen = () => [...document.querySelectorAll('.modal')].some((m) => !m.hidden);

export function showGallery() {
  if (state.mode === 'run') stop();
  $('world-name').value = nextName();
  renderGallery();
  $('gallery').hidden = false;
}

export function renderGallery() {
  const list = $('world-list');
  list.innerHTML = '';
  const worlds = listWorlds();
  if (!worlds.length) {
    const p = document.createElement('div');
    p.className = 'empty';
    p.textContent = 'Nothing saved yet – build something and press 💾!';
    list.appendChild(p);
  }
  for (const w of worlds) {
    const card = document.createElement('div');
    card.className = 'world-card';
    const img = document.createElement('img');
    img.src = w.thumb; img.alt = w.name; img.title = 'Open';
    img.onclick = () => openWorld(w);
    const name = document.createElement('div');
    name.className = 'name'; name.textContent = w.name;
    const date = document.createElement('div');
    date.className = 'date'; date.textContent = new Date(w.date).toLocaleDateString();
    const acts = document.createElement('div');
    acts.className = 'acts';
    const btn = (label, title, fn) => { const b = document.createElement('button'); b.textContent = label; b.title = title; b.onclick = fn; acts.appendChild(b); };
    btn('▶ Open', 'Open this world', () => openWorld(w));
    btn('🔗', 'Share', () => { $('gallery').hidden = true; showShare(w.scene); });
    btn('🗑', 'Delete', () => {
      if (confirm(`Delete "${w.name}"? This can't be undone.`)) { deleteWorld(w.id); renderGallery(); }
    });
    card.append(img, name, date, acts);
    list.appendChild(card);
  }
}

export function openWorld(w) {
  try {
    const s = sanitizeScene(w.scene);
    state.selectedId = null; state.selectedJointId = null;
    setScene(s);
    cam.reset();
    $('gallery').hidden = true;
    flash(`📸 Opened "${w.name}"`);
  } catch { flash('😕 That world could not be opened'); }
}

export function saveCurrentWorld() {
  state.selectedId = null; state.selectedJointId = null; state.preview = null;
  updateUI();
  render(ctx, canvas, cam, physics, state); // fresh picture without selection marks
  try {
    saveWorld($('world-name').value.trim(), clone(state.scene), snapshot(canvas));
    sound.pop();
    $('world-name').value = nextName();
    renderGallery();
    flash('💾 Saved to My worlds');
  } catch {
    flash('😕 No room left – delete an old world first');
  }
}

export async function showShare(scene) {
  $('gallery').hidden = true;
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

// Opening a shared link (…#w=…) loads that world. Undo brings your own world back.
export async function loadFromHash() {
  const w = worldFromHash();
  if (!w) return;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const s = await decodeScene(w);
    if (state.mode === 'run') stop();
    state.selectedId = null; state.selectedJointId = null;
    setScene(s);
    cam.reset();
    flash(s.goalText ? '🎁 A friend sent you a challenge!' : '🎁 A friend shared a world with you – press ▶ Play!');
  } catch {
    flash('😕 That link is broken or too old');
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
