// Physix entry point: wires everything up and starts the loop.
import './style.css';
import { cam, firstVisit, physics, rebuild, state, updateUI } from './app.js';
import { setupTutorial, startTutorial, tutorialSeen } from './tutorial.js';
import { setupLearning } from './learn.js';
import { buildUI, setupSavePart } from './ui.js';
import { setupTree, checks } from './tree.js';
import { PARTS, buildPart } from './parts.js';
import { LEVELS } from './levels.js';
import { setScene } from './app.js';
import { emptyScene } from './scene.js';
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
setupSavePart();
setupTree();
if (firstVisit && !tutorialSeen() && !location.hash) startTutorial();
// test hook: open the app with ?debug to let automated tests look inside
if (new URLSearchParams(location.search).has('debug')) window.__physix = { state, physics, cam, checks, PARTS, buildPart, LEVELS, setScene, emptyScene };
