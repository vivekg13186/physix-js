// Page 1, the start page: my projects, challenges, examples and guides – and going between it and the editor.
import * as sound from './sound.js';
import { $, nav, openScene, state, stop, updateUI, flash } from './app.js';
import { createProject, deleteProject, duplicateProject, lastProjectId, listProjects, loadProject, migrateOldWorlds, nextProjectName, projectName, renameProject, cleanName } from './projects.js';
import { TEMPLATES, emptyScene } from './scene.js';
import './hillclimb.js'; // adds the hill-climb examples
import { LEVELS } from './levels.js';
import { challengeProgress, loadBest, loadLevel } from './challenges.js';
import { GUIDES, endGuide, startGuide } from './guides.js';
import { endTutorial, startTutorial, tutorialSeen } from './tutorial.js';
import { drawScene } from './thumbs.js';
import { sanitizeScene } from './share.js';
import { showShare } from './worlds.js';
import { closeFlyout, closeViewMenu } from './ui.js';
import { icon } from './icons.js';

const EXAMPLES = [
  ['hillclimb', 'How far can you drive?'], ['dirtbike', 'Ride the hills – don’t flip!'],
  ['drive', 'Drive it with the arrow keys'], ['pinball', 'Flip the flippers with ← and →'],
  ['car', 'A car with two motors'], ['dominoes', 'Knock them all down'], ['pool', 'Things that float and sink'],
  ['lab', 'Every kind of stuff to try'], ['cradle', 'Balls that pass on a swing'],
];

// ---------------------------------------------------------------- going between the pages
export function showEditor() {
  closeCardMenu();
  const wasHome = state.screen !== 'editor';
  state.screen = 'editor';
  document.body.classList.replace('screen-home', 'screen-editor');
  if (wasHome) history.pushState({ physix: 'editor' }, '');
  updateUI();
}

export function showHome(section = null, { fromHistory = false } = {}) {
  if (state.mode === 'run') stop();
  endTutorial(false);
  endGuide();
  closeFlyout(); closeViewMenu();
  document.querySelectorAll('.modal').forEach((m) => { m.hidden = true; });
  const wasEditor = state.screen === 'editor';
  state.screen = 'home';
  state.selectedId = null; state.selectedJointId = null; state.multi.clear();
  document.body.classList.replace('screen-editor', 'screen-home');
  if (wasEditor && !fromHistory && history.state?.physix === 'editor') history.back(); // keep the Back button honest
  renderHome();
  updateUI();
  if (section) requestAnimationFrame(() => $(`sec-${section}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  else $('home').scrollTop = 0;
}

window.addEventListener('popstate', () => { if (state.screen === 'editor') showHome(null, { fromHistory: true }); });

// ---------------------------------------------------------------- opening things
export function openProject(id) {
  const scene = loadProject(id);
  if (!scene) { flash('😕 That project could not be opened'); renderHome(); return; }
  try { openScene(sanitizeScene(scene), { projectId: id, name: projectName(id) }); }
  catch { flash('😕 That project could not be opened'); return; }
  showEditor();
}

function newProject() {
  openScene(emptyScene(), { name: nextProjectName() });
  showEditor();
  flash('A fresh world – pick a tool on the left and start building');
}

function openExample(id) {
  const t = TEMPLATES[id];
  openScene(t.make(), { name: nextProjectName(t.label) });
  showEditor();
  flash(`${t.icon} ${t.label} – press ▶ Play, then change anything you like`);
}

// ---------------------------------------------------------------- drawing the start page
function card(cls, html, onClick) {
  const c = document.createElement('div');
  c.className = `card ${cls}`;
  c.tabIndex = 0;
  c.setAttribute('role', 'button');
  c.innerHTML = html;
  c.onclick = (e) => { if (!e.target.closest('.more, input')) onClick(); };
  c.onkeydown = (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === c) { e.preventDefault(); onClick(); } };
  return c;
}

const ago = (t) => {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)} days ago`;
  return new Date(t).toLocaleDateString();
};

export function renderHome() {
  const pictures = [];
  // ---- my projects
  const list = $('project-list');
  list.innerHTML = '';
  list.appendChild(card('new', `<span class="plus">${icon('plus')}</span><span class="title">New project</span>`, newProject));
  const last = lastProjectId();
  for (const p of listProjects()) {
    const c = card('project', `<canvas class="thumb"></canvas>
      ${p.id === last ? '<span class="badge">Last opened</span>' : ''}
      <button class="more" title="More">${icon('more')}</button>
      <div class="card-body"><div class="title"></div><div class="meta">Edited ${ago(p.updated)}</div></div>`, () => openProject(p.id));
    c.dataset.project = p.id;
    c.querySelector('.title').textContent = p.name;
    c.querySelector('.more').onclick = (e) => { e.stopPropagation(); openCardMenu(p.id, e.currentTarget); };
    list.appendChild(c);
    pictures.push(() => { const s = loadProject(p.id); if (s) drawScene(s, c.querySelector('canvas')); });
  }
  // ---- challenges
  const best = loadBest(), cl = $('challenge-list');
  cl.innerHTML = '';
  for (const lvl of LEVELS) {
    const got = best[lvl.id];
    const stars = lvl.make().bodies.filter((b) => b.kind === 'star').length;
    const status = got == null ? '<span class="meta">Not tried yet</span>'
      : stars ? `<span class="stars">${'<span class="on">★</span>'.repeat(got)}${'<span class="off">★</span>'.repeat(Math.max(0, stars - got))}</span>`
        : '<span class="done">✓ Done</span>';
    const c = card('challenge', `<canvas class="thumb"></canvas><div class="card-body"><div class="title">${lvl.icon} ${lvl.title}</div>${status}</div>`, () => loadLevel(lvl.id));
    c.dataset.level = lvl.id;
    cl.appendChild(c);
    pictures.push(() => drawScene(lvl.make(), c.querySelector('canvas')));
  }
  const prog = challengeProgress();
  $('challenge-progress').textContent = `${prog.done} of ${prog.total} done`;
  $('challenge-bar').style.width = `${(100 * prog.done) / prog.total}%`;
  // ---- examples
  const el = $('example-list');
  el.innerHTML = '';
  for (const [id, what] of EXAMPLES) {
    const t = TEMPLATES[id];
    if (!t) continue;
    const c = card('example', `<canvas class="thumb"></canvas><div class="card-body"><div class="title">${t.icon} ${t.label}</div><div class="meta">${what}</div></div>`, () => openExample(id));
    c.dataset.example = id;
    el.appendChild(c);
    pictures.push(() => drawScene(t.make(), c.querySelector('canvas')));
  }
  // ---- guides
  const gl = $('learn-list');
  gl.innerHTML = '';
  for (const g of GUIDES) {
    const c = card('guide', `<span class="learn-icon" style="background:${g.color}">${icon(g.icon)}</span>
      <div class="card-body"><div class="title">${g.title}</div><div class="meta">${g.desc}</div><span class="chip">${g.time}</span></div>`,
    () => (g.tour ? startTutorial() : startGuide(g.id)));
    c.dataset.guide = g.id;
    gl.appendChild(c);
  }
  $('welcome').hidden = tutorialSeen() || welcomeClosed();
  // pictures once the cards have their size (a few per frame so the page appears at once)
  requestAnimationFrame(function drawSome() {
    if (state.screen !== 'home') return;
    for (let i = 0; i < 6 && pictures.length; i++) pictures.shift()();
    if (pictures.length) requestAnimationFrame(drawSome);
  });
}

const welcomeClosed = () => { try { return localStorage.getItem('physix.welcome.closed') === '1'; } catch { return false; } };

// ---------------------------------------------------------------- the ⋯ menu on a project
let menuFor = null;
function openCardMenu(id, btn) {
  menuFor = id;
  const m = $('card-menu'), r = btn.getBoundingClientRect();
  m.hidden = false;
  m.style.left = `${Math.max(8, Math.min(r.right - m.offsetWidth, window.innerWidth - m.offsetWidth - 8))}px`;
  m.style.top = `${Math.min(r.bottom + 6, window.innerHeight - m.offsetHeight - 8)}px`;
}
function closeCardMenu() { $('card-menu').hidden = true; menuFor = null; }

function cardCommand(cmd) {
  const id = menuFor;
  closeCardMenu();
  if (!id) return;
  if (cmd === 'open') openProject(id);
  if (cmd === 'rename') startRename(id);
  if (cmd === 'duplicate') {
    try { duplicateProject(id); sound.pop(); renderHome(); } catch { flash('😕 No room left – delete an old project first'); }
  }
  if (cmd === 'share') { const s = loadProject(id); if (s) showShare(s); }
  if (cmd === 'download') downloadFile(loadProject(id), projectName(id));
  if (cmd === 'delete') {
    if (confirm(`Delete "${projectName(id)}"? This can't be undone.`)) { deleteProject(id); renderHome(); }
  }
}

function startRename(id) {
  const c = document.querySelector(`.card[data-project="${id}"]`);
  if (!c) return;
  const title = c.querySelector('.title'), input = document.createElement('input');
  input.className = 'rename';
  input.maxLength = 40;
  input.value = projectName(id);
  title.replaceWith(input);
  input.focus(); input.select();
  let done = false;
  const finish = (keep) => {
    if (done) return;
    done = true;
    if (keep) renameProject(id, cleanName(input.value));
    renderHome();
  };
  input.onkeydown = (e) => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); };
  input.onblur = () => finish(true);
}

// ---------------------------------------------------------------- files
function downloadFile(scene, name) {
  if (!scene) return;
  const blob = new Blob([JSON.stringify(scene, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${(name || 'my-world').replace(/[^\w\- ]+/g, '').trim() || 'my-world'}.physix.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function openFile(e) {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  file.text().then((txt) => {
    const s = sanitizeScene(JSON.parse(txt));
    const name = cleanName(file.name.replace(/\.physix\.json$|\.json$/i, ''));
    const id = createProject(name, s);
    openProject(id);
    flash('📁 Opened – it is in My projects now');
  }).catch(() => flash('😕 That file is not a Physix world'));
}

// ---------------------------------------------------------------- set up
export function setupHome() {
  migrateOldWorlds();
  nav.home = (section) => showHome(section);
  nav.editor = () => showEditor();
  $('btn-home').onclick = () => showHome();
  $('card-menu').onclick = (e) => { const cmd = e.target.closest('[data-cmd]')?.dataset.cmd; if (cmd) cardCommand(cmd); };
  document.addEventListener('pointerdown', (e) => { if (!$('card-menu').hidden && !e.target.closest('#card-menu, .more')) closeCardMenu(); });
  $('home').addEventListener('scroll', closeCardMenu);
  $('home-open-file').onclick = () => $('file-input').click();
  $('file-input').onchange = openFile;
  $('welcome-start').onclick = startTutorial;
  $('welcome-close').onclick = () => { try { localStorage.setItem('physix.welcome.closed', '1'); } catch { /* ignore */ } $('welcome').hidden = true; };
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.screen === 'home') closeCardMenu(); });
}
