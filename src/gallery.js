// "My worlds": saved worlds with a name and a small picture, kept in this browser.
const KEY = 'physix.gallery.v1';

export function listWorlds() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}

function store(list) {
  localStorage.setItem(KEY, JSON.stringify(list)); // throws if the browser storage is full
}

export function saveWorld(name, scene, thumb) {
  const list = listWorlds();
  const world = { id: Date.now().toString(36), name: name.slice(0, 40) || 'My world', date: Date.now(), thumb, scene };
  list.unshift(world);
  store(list);
  return world;
}

export function deleteWorld(id) { store(listWorlds().filter((w) => w.id !== id)); }

export const nextName = () => `My world ${listWorlds().length + 1}`;

// Small JPEG snapshot of the stage canvas (centre-cropped to 16:10).
export function snapshot(canvas, w = 320, h = 200) {
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  const c = out.getContext('2d');
  const sw = canvas.width, sh = canvas.height, target = w / h;
  let cw = sw, ch = sw / target;
  if (ch > sh) { ch = sh; cw = sh * target; }
  c.drawImage(canvas, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, w, h);
  return out.toDataURL('image/jpeg', 0.75);
}
