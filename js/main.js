// main.js — bootstrap, input, state machine, HUD, render loop.
import * as THREE from 'three';
import { Game } from './game.js';
import { AudioEngine } from './audio.js';
import { PostFX, Starfield, Nebula, Particles, Shockwaves, makeGlowTexture } from './effects.js';

const $ = (id) => document.getElementById(id);

function fatal(msg) {
  const el = $('fatal');
  el.textContent = `SYSTEM FAILURE: ${msg}`;
  el.classList.remove('hidden');
}
window.addEventListener('error', (e) => {
  if (!window.__booted) fatal(e.message || 'unknown error');
});

// ---------------------------------------------------------------- renderer
const canvas = $('gl');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
} catch (err) {
  fatal('WebGL unavailable — ' + err.message);
  throw err;
}
const DPR = Math.min(window.devicePixelRatio || 1, 2);
renderer.setPixelRatio(DPR);
renderer.setClearColor(0x040009, 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, 1, 1, 2400);
camera.position.set(0, -58, 168);
camera.lookAt(0, 6, -14);

const glowTex = makeGlowTexture();
const starfield = new Starfield(scene, glowTex);
const nebula = new Nebula(scene);
const particles = new Particles(scene, glowTex);
const shockwaves = new Shockwaves(scene);
const audio = new AudioEngine();
const postfx = new PostFX(renderer, scene, camera);

// ------------------------------------------------------------------- input
const input = { rot: 0, fire: false, zap: false };
const keys = { left: false, right: false };
let appState = 'title'; // title | play | over | paused
let pausedFrom = 'play';

function pressStart() {
  audio.start();
  if (appState === 'title') {
    appState = 'play';
    $('title-screen').classList.add('hidden');
    $('hud').classList.remove('hidden');
    if (isTouch) $('touch-controls').classList.remove('hidden');
    game.startGame();
  } else if (appState === 'over') {
    appState = 'title';
    $('gameover-screen').classList.add('hidden');
    $('title-screen').classList.remove('hidden');
    $('hud').classList.add('hidden');
    $('touch-controls').classList.add('hidden');
    game.startAttract();
  }
}

window.addEventListener('keydown', (e) => {
  if (e.repeat) {
    if (e.code === 'Space') e.preventDefault();
    return;
  }
  switch (e.code) {
    case 'ArrowLeft': case 'KeyA': keys.left = true; e.preventDefault(); break;
    case 'ArrowRight': case 'KeyD': keys.right = true; e.preventDefault(); break;
    case 'Space': case 'KeyZ':
      e.preventDefault();
      audio.start();
      if (appState === 'title' || appState === 'over') pressStart();
      else input.fire = true;
      break;
    case 'Enter':
      audio.start();
      if (appState === 'title' || appState === 'over') pressStart();
      break;
    case 'KeyS': case 'ShiftLeft': case 'ShiftRight':
      input.zap = true;
      break;
    case 'KeyP': case 'Escape':
      togglePause();
      break;
    case 'KeyM':
      audio.setMuted(!audio.muted);
      break;
  }
});
window.addEventListener('keyup', (e) => {
  switch (e.code) {
    case 'ArrowLeft': case 'KeyA': keys.left = false; break;
    case 'ArrowRight': case 'KeyD': keys.right = false; break;
    case 'Space': case 'KeyZ': input.fire = false; break;
  }
});

// Touch controls appear on any touch-capable or coarse-pointer device
// (phones, tablets, touch-screen laptops) — not just phones.
const isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0 ||
  (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);

// --- kill mobile page zoom: pinch, double-tap, iOS gesture events ---
// (iOS Safari ignores user-scalable=no, so the gesture* events are the real fix)
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
}
let lastTapEnd = 0;
document.addEventListener('touchend', (e) => {
  const now = Date.now();
  if (now - lastTapEnd < 350) e.preventDefault(); // double-tap zoom
  lastTapEnd = now;
}, { passive: false });
document.addEventListener('touchmove', (e) => {
  if (e.touches.length > 1) e.preventDefault(); // pinch
}, { passive: false });
window.addEventListener('wheel', (e) => {
  if (e.ctrlKey) e.preventDefault(); // trackpad pinch-zoom
}, { passive: false });

function bindHold(el, on, off) {
  if (!el) return;
  const down = (e) => { e.preventDefault(); e.stopPropagation(); audio.start(); el.classList.add('pressed'); on(); };
  const up = (e) => { e.preventDefault(); el.classList.remove('pressed'); if (off) off(); };
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('pointerleave', up);
}
bindHold($('tc-left'), () => { keys.left = true; }, () => { keys.left = false; });
bindHold($('tc-right'), () => { keys.right = true; }, () => { keys.right = false; });
bindHold($('tc-fire'), () => {
  if (appState === 'title' || appState === 'over') pressStart();
  else input.fire = true;
}, () => { input.fire = false; });
bindHold($('tc-zap'), () => { input.zap = true; });

// Tap anywhere on overlays to start.
for (const id of ['title-screen', 'gameover-screen']) {
  $(id).addEventListener('pointerdown', (e) => {
    if (e.target.closest('.tc-btn')) return;
    pressStart();
  });
}

function togglePause() {
  if (appState === 'play' || appState === 'dying') {
    pausedFrom = appState;
    appState = 'paused';
    $('pause-screen').classList.remove('hidden');
    if (audio.ctx) audio.ctx.suspend();
  } else if (appState === 'paused') {
    appState = pausedFrom;
    $('pause-screen').classList.add('hidden');
    if (audio.ctx) audio.ctx.resume();
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden && appState === 'play') togglePause();
});

// -------------------------------------------------------------------- game
const game = new Game({
  scene, camera, audio, particles, shockwaves, glowTex,
  events: {
    onHud: updateHud,
    onWave: (wave, name) => showBanner(`WEB ${wave} — ${name}`),
    onGameOver: (score) => showGameOver(score),
    onExtraLife: () => domFlash(),
    onPowerup: (type) => showBanner(type === 'laser' ? 'PARTICLE LASER' : type === 'shield' ? 'SHIELD ONLINE' : 'A.I. DROID'),
  },
});
window.__game = game; // debug hook
window.__booted = true;

// --------------------------------------------------------------------- HUD
const hiscoreKey = 't2k-neon-web-hiscore';
let hiscore = 0;
try { hiscore = parseInt(localStorage.getItem(hiscoreKey) || '0', 10) || 0; } catch { /* private mode */ }
$('title-hiscore').textContent = hiscore.toLocaleString();

function updateHud() {
  $('hud-score').textContent = game.score.toLocaleString();
  $('hud-hiscore').textContent = Math.max(hiscore, game.score).toLocaleString();
  $('hud-wave').textContent = game.wave;
  const lives = $('hud-lives');
  const want = Math.min(6, game.lives);
  while (lives.children.length < want) {
    const d = document.createElement('div');
    d.className = 'life-icon';
    lives.appendChild(d);
  }
  while (lives.children.length > want) lives.removeChild(lives.lastChild);
  const pct = (game.zapCharge / game.zapMax) * 100;
  $('zap-fill').style.width = pct + '%';
  $('zap-meter').classList.toggle('ready', game.zapCharge >= game.zapMax);
  const m = $('hud-mult');
  if (game.mult > 1) {
    m.textContent = '×' + game.mult;
    m.classList.remove('hidden');
  } else m.classList.add('hidden');
}

function updatePowerHud() {
  const p = game.player;
  const parts = [];
  if (p.laserT > 0) parts.push(`LASER ${p.laserT.toFixed(0)}s`);
  if (p.shieldT > 0) parts.push(`SHIELD ${p.shieldT.toFixed(0)}s`);
  if (p.droidT > 0) parts.push(`DROID ${p.droidT.toFixed(0)}s`);
  $('hud-power').textContent = parts.join('  //  ');
}

let bannerTimer = null;
function showBanner(text) {
  const b = $('banner');
  $('banner-text').textContent = text;
  b.classList.remove('hidden');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => b.classList.add('hidden'), 1900);
}

function domFlash() {
  const f = $('flash');
  f.classList.remove('on');
  void f.offsetWidth; // restart animation
  f.classList.add('on');
}

function showGameOver(score) {
  appState = 'over';
  const isHi = score > hiscore;
  if (isHi) {
    hiscore = score;
    try { localStorage.setItem(hiscoreKey, String(hiscore)); } catch { /* ignore */ }
  }
  $('gameover-score').textContent = `SCORE ${score.toLocaleString()}`;
  $('gameover-newhi').classList.toggle('hidden', !isHi);
  $('title-hiscore').textContent = hiscore.toLocaleString();
  $('hud').classList.add('hidden');
  $('touch-controls').classList.add('hidden');
  $('gameover-screen').classList.remove('hidden');
}

// marquee flavor text
$('marquee-inner').textContent =
  'SYSTEM ONLINE // TMPST 5K — NEON WEB PROTOCOL // DIVE IN, BLASTER PILOT // ' +
  'SUPERZAPPER CHARGED BY DESTRUCTION // PARTICLE LASER // A.I. DROID // SHIELD // ' +
  'BEASTLY MODE APPROACHES AT WEB 16 // TURN IT UP // TURN IT UP // ' +
  'A TRIBUTE TO TEMPEST 2000 (LLAMASOFT 1994) // ';

// ------------------------------------------------------------------- loop
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  postfx.resize(w, h, DPR);
}
window.addEventListener('resize', resize);
resize();

game.startAttract();
updateHud();

const clock = new THREE.Clock();
let elapsed = 0;
let camRoll = 0;
let shakeX = 0, shakeY = 0;

function frame() {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, clock.getDelta());
  const active = appState !== 'paused';
  if (active) elapsed += dt;

  if (active) {
    input.rot = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    game.update(dt, elapsed, input);
    input.zap = false; // edge-triggered
    updatePowerHud();
  }

  const pulse = audio.getPulse();

  // camera rig: base position + flip roll + shake + fov pulse
  if (appState !== 'title' && game.state !== 'attract') {
    const baseY = -58, baseZ = 168;
    camera.position.set(shakeX, baseY + shakeY, baseZ);
    camera.lookAt(0, 6, -14);
    const targetRoll = game.rollTarget;
    camRoll += (targetRoll - camRoll) * Math.min(1, dt * 3.2);
    camera.rotateZ(camRoll + Math.sin(elapsed * 0.13) * 0.05);
    camera.fov = 58 + pulse * 3.5 + game.melt * 16;
    camera.updateProjectionMatrix();
  }
  shakeX *= Math.pow(0.001, dt);
  shakeY *= Math.pow(0.001, dt);
  if (game.shakeReq > 0.01) {
    const s = game.shakeReq * 7;
    shakeX = (Math.random() - 0.5) * s;
    shakeY = (Math.random() - 0.5) * s;
  }

  starfield.update(dt, pulse);
  nebula.update(elapsed, pulse);

  postfx.render(elapsed, dt, {
    pulse,
    melt: game.melt,
    flash: game.flashReq * 0.75,
    hue: Math.sin(elapsed * 0.045) * 0.35 + game.hueReq + game.flashReq * 2.2,
    aberr: 0.0035,
    trail: 0.55 + game.melt * 0.2,
  });
}
frame();

// ------------------------------------------------------------------- PWA
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* offline caching unavailable; game still works online */
    });
  });
}