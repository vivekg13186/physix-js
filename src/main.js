// Physix entry point: wires everything up, shows the start page and starts the loop.
import './style.css';
import { sanitizeScene } from './share.js';
import { cam, openScene, physics, rebuild, state, updateUI } from './app.js';
import { setupTutorial } from './tutorial.js';
import { setupGuides } from './guides.js';
import { setupLearning } from './learn.js';
import { buildUI, setupSavePart } from './ui.js';
import { setupTree, checks } from './tree.js';
import { setupProps } from './props.js';
import { renderHome, setupHome, showEditor, showHome } from './home.js';
import { PARTS, buildPart } from './parts.js';
import { LEVELS } from './levels.js';
import { setScene } from './app.js';
import { TEMPLATES, emptyScene } from './scene.js';
import { loadFromHash } from './worlds.js';
import { frame, resize } from './loop.js';
import { inject } from '@vercel/analytics';

// 📊 Vercel Web Analytics: counts visits, no cookies. Off on your own computer and in tests.
// Shared worlds travel in the link's #… part, so it is left out of the page address that is counted.
const testing = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) || new URLSearchParams(location.search).has('debug');
if (!testing) {
  inject({ beforeSend: (event) => ({ ...event, url: event.url.split('#')[0] }) });
}

buildUI();
setupHome();
setupTutorial();
setupGuides();
setupLearning();
setupSavePart();
setupTree();
setupProps();
rebuild();
renderHome();
updateUI();
resize();
requestAnimationFrame(frame);
loadFromHash();
// test hook: open the app with ?debug to let automated tests look inside
if (new URLSearchParams(location.search).has('debug')) {
  window.__physix = { sanitizeScene, state, physics, cam, checks, PARTS, buildPart, LEVELS, setScene, emptyScene, TEMPLATES, openScene, showEditor, showHome };
}
