// Physix entry point: wires everything up and starts the loop.
import './style.css';
import { cam, firstVisit, physics, rebuild, state, updateUI } from './app.js';
import { setupTutorial, startTutorial, tutorialSeen } from './tutorial.js';
import { setupLearning } from './learn.js';
import { buildUI } from './ui.js';
import { loadFromHash } from './worlds.js';
import { frame, resize } from './loop.js';

buildUI();
resize();
rebuild();
updateUI();
requestAnimationFrame(frame);
loadFromHash();
setupTutorial();
setupLearning();
if (firstVisit && !tutorialSeen() && !location.hash) startTutorial();
// test hook: open the app with ?debug to let automated tests look inside
if (new URLSearchParams(location.search).has('debug')) window.__physix = { state, physics, cam };
