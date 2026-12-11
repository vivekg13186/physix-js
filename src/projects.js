// My projects: every world you build is a project that saves itself, kept in this browser.
// The list (names, dates) is small and kept apart from the worlds themselves, so saving after every
// change only rewrites the one world that changed.
const LIST_KEY = 'physix.projects.v1';
const sceneKey = (id) => `physix.project.${id}`;
const LAST_KEY = 'physix.lastProject';
export const MAX_PROJECTS = 60;

let counter = 0;
const newId = () => Date.now().toString(36) + (counter++).toString(36);

function readList() {
  try {
    const l = JSON.parse(localStorage.getItem(LIST_KEY));
    return Array.isArray(l) ? l.filter((p) => p && typeof p.id === 'string') : null;
  } catch { return null; }
}
function writeList(list) { localStorage.setItem(LIST_KEY, JSON.stringify(list)); }

// Newest first.
export function listProjects() {
  return (readList() || []).slice().sort((a, b) => (b.updated || 0) - (a.updated || 0));
}

export function loadProject(id) {
  try {
    const s = JSON.parse(localStorage.getItem(sceneKey(id)));
    return s && Array.isArray(s.bodies) ? s : null;
  } catch { return null; }
}

export const projectName = (id) => (readList() || []).find((p) => p.id === id)?.name;

// These throw when the browser's storage is full, so callers can say so.
export function createProject(name, scene) {
  const list = readList() || [];
  if (list.length >= MAX_PROJECTS) throw new Error('too many projects');
  const id = newId();
  localStorage.setItem(sceneKey(id), JSON.stringify(scene));
  list.push({ id, name: cleanName(name), created: Date.now(), updated: Date.now() });
  writeList(list);
  rememberLast(id);
  return id;
}

export function saveProjectScene(id, scene) {
  localStorage.setItem(sceneKey(id), JSON.stringify(scene));
  const list = readList() || [];
  const p = list.find((x) => x.id === id);
  if (p) { p.updated = Date.now(); writeList(list); }
}

export function renameProject(id, name) {
  const list = readList() || [];
  const p = list.find((x) => x.id === id);
  if (!p) return;
  p.name = cleanName(name);
  writeList(list);
}

export function duplicateProject(id) {
  const p = (readList() || []).find((x) => x.id === id), scene = loadProject(id);
  if (!p || !scene) return null;
  return createProject(copyName(p.name), scene);
}

export function deleteProject(id) {
  writeList((readList() || []).filter((p) => p.id !== id));
  localStorage.removeItem(sceneKey(id));
  if (lastProjectId() === id) localStorage.removeItem(LAST_KEY);
}

export function rememberLast(id) { try { localStorage.setItem(LAST_KEY, id); } catch { /* ignore */ } }
export function lastProjectId() { try { return localStorage.getItem(LAST_KEY); } catch { return null; } }

export function cleanName(name) { return String(name || '').trim().slice(0, 40) || 'My project'; }
function copyName(name) { return cleanName(/ copy( \d+)?$/.test(name) ? name : `${name} copy`); }

// "My project 3" – the next number not used yet
export function nextProjectName(base = 'My project') {
  const used = new Set(listProjects().map((p) => p.name));
  let n = 1;
  while (used.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

// First run of this version: worlds saved in the old "My worlds" gallery, and the world that was
// autosaved last time, become projects – nothing a child made gets lost.
export function migrateOldWorlds() {
  try {
    if (readList()) return;
    const list = [];
    let old = [];
    try { old = JSON.parse(localStorage.getItem('physix.gallery.v1')) || []; } catch { old = []; }
    for (const w of Array.isArray(old) ? old.slice().reverse() : []) {
      if (!w?.scene?.bodies) continue;
      const id = newId();
      localStorage.setItem(sceneKey(id), JSON.stringify(w.scene));
      list.push({ id, name: cleanName(w.name), created: w.date || Date.now(), updated: w.date || Date.now() });
    }
    let last = null;
    try { last = JSON.parse(localStorage.getItem('physix.scene.v1')); } catch { last = null; }
    if (last?.bodies?.length > 1 && !last.level) {
      const id = newId();
      localStorage.setItem(sceneKey(id), JSON.stringify(last));
      list.push({ id, name: 'My last world', created: Date.now(), updated: Date.now() });
      localStorage.setItem(LAST_KEY, id);
    }
    writeList(list);
  } catch { /* storage unavailable: start with no projects */ }
}
