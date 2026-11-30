import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildCell, HOME_DIR } from './cell.js';
import { createTracer } from './pathways.js';
import { STRUCTURES, PATHWAYS } from './content.js';

const $ = (s) => document.querySelector(s);
const stage = $('#stage'), canvas = $('#scene'), infoEl = $('#info'), infoBody = $('#infoBody');
const byId = Object.fromEntries(STRUCTURES.map((s) => [s.id, s]));
const V3 = THREE.Vector3;

// ---------- Scene ----------
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
} catch (e) {
  $('#loadError').hidden = false;
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.localClippingEnabled = true;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 300);
scene.add(camera);
// soft studio lighting for gentle highlights, plus a light that travels with the camera
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.add(new THREE.HemisphereLight(0xffffff, 0x9a8f80, 0.55));
const headlight = new THREE.DirectionalLight(0xffffff, 1.5);
headlight.position.set(-4, 7, 6);
camera.add(headlight);

const cell = buildCell();
scene.add(cell.root);
const parts = cell.parts;

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 2.5;
controls.maxDistance = 70;
controls.enablePan = false;

const pickables = [];
cell.root.traverse((o) => { if ((o.isMesh || o.isInstancedMesh) && o.userData.id) pickables.push(o); });

// ---------- State ----------
const state = {
  mode: 'explore',
  selected: null,
  hovered: null,
  isolate: false,
  labels: true,
  outline: 0.55, // how solid the cell outline is, 0 to 1
  layers: Object.fromEntries(STRUCTURES.filter((s) => s.layer).map((s) => [s.id, false])),
  pathway: PATHWAYS[0].id,
  step: 0,
  playing: false,
  stepTime: 0,
};
const pathwayById = Object.fromEntries(PATHWAYS.map((p) => [p.id, p]));
const pathway = () => pathwayById[state.pathway];
const currentStep = () => pathway().steps[state.step];
const isVisible = (id) => {
  if (!(id in state.layers)) return true;
  return state.layers[id] || (state.mode === 'pathway' && currentStep().highlight.includes(id));
};

// ---------- Camera moves ----------
let tween = null;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const fovRad = () => THREE.MathUtils.degToRad(camera.fov);
function fitDistance(radius) {
  const aspect = camera.aspect < 1 ? camera.aspect : 1; // on tall phone screens the width is the limit
  return (radius / Math.sin(fovRad() / 2) / aspect) * 1.05;
}
function flyTo(center, radius, dir = HOME_DIR, instant = false) {
  const toPos = center.clone().addScaledVector(dir, fitDistance(radius));
  if (instant) {
    camera.position.copy(toPos); controls.target.copy(center); controls.update();
    return;
  }
  // people who ask their device for less motion get a cut instead of a glide
  tween = { t: reduceMotion.matches ? 1 : 0, fromPos: camera.position.clone(), toPos, fromTarget: controls.target.clone(), toTarget: center.clone() };
}
let atHome = true; // true until the user moves the camera or selects something
controls.addEventListener('start', () => { tween = null; atHome = false; });
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// ---------- Appearance: dimming, highlighting, layers ----------
function applyVisuals() {
  const hl = state.mode === 'pathway' ? currentStep().highlight : null;
  for (const id in parts) {
    const g = parts[id].group;
    g.visible = isVisible(id);
    let factor = 1;
    if (hl) factor = hl.includes(id) || id === 'membrane' ? 1 : 0.1;
    else if (state.isolate && state.selected && state.selected !== 'cytosol' && id !== state.selected) factor = id === 'membrane' ? 0.3 : 0.05;
    if (id === 'membrane') factor *= state.outline;
    const glow = id === state.selected ? 0.3 : id === state.hovered ? 0.16 : 0;
    g.traverse((o) => {
      if (!o.material) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) dress(m, factor, glow);
    });
  }
  function dress(m, factor, glow) {
    {
      if (!m.userData.base) return;
      const b = m.userData.base;
      const transparent = b.transparent || factor < 1;
      if (m.transparent !== transparent) { m.transparent = transparent; m.needsUpdate = true; }
      m.opacity = b.opacity * factor;
      m.depthWrite = factor < 1 ? false : b.depthWrite;
      if (m.emissive) m.emissive.copy(m.color).multiplyScalar(glow);
    }
  }
  document.querySelectorAll('#structList .row').forEach((r) => {
    r.classList.toggle('selected', r.dataset.id === state.selected);
    r.classList.toggle('off', !isVisible(r.dataset.id));
  });
  document.querySelectorAll('.layer-toggle').forEach((b) => {
    const on = state.layers[b.dataset.id];
    b.textContent = on ? 'Hide' : 'Show';
    b.setAttribute('aria-pressed', on);
  });
  $('#isolateBtn').setAttribute('aria-pressed', state.isolate);
  $('#isolateBtn').hidden = state.mode !== 'explore';
}

// ---------- Info panel ----------
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function renderInfo() {
  let html;
  if (state.mode === 'pathway') {
    const s = currentStep();
    const pw = pathway();
    html = `<h2>${esc(pw.title)}</h2>
      <p class="size">Step ${state.step + 1} of ${pw.steps.length}: ${esc(s.label)}</p>
      <p class="core">${esc(s.caption)}</p>
      <details open><summary>Going deeper</summary><p>${esc(s.detail)}</p></details>
      <details><summary>Key to the colours</summary><ul class="key">${pw.legend.map(([color, label]) => `<li><span class="dot" style="background:${color}"></span>${esc(label)}</li>`).join('')}</ul></details>
      <details><summary>The whole journey</summary><p>${esc(pw.intro)}</p><ol class="steps">${pw.steps.map((x) => `<li>${esc(x.caption)}</li>`).join('')}</ol></details>
      <details><summary>Why it matters clinically</summary><p>${esc(pw.clinical)}</p></details>
      ${pw.next ? `<p class="eyebrow" style="margin-left:0">Continues in</p><button class="btn next-pathway" data-next="${pw.next.id}">${esc(pw.next.label)}</button>` : ''}`;
  } else if (state.selected) {
    const s = byId[state.selected];
    const images = (s.images || []).map((im) =>
      `<figure><img src="${esc(im.src)}" alt="${esc(im.caption)}" loading="lazy"><figcaption>${esc(im.caption)}${im.credit ? ' ' + esc(im.credit) : ''}</figcaption></figure>`).join('');
    html = `<h2><span class="dot" style="background:${s.color}"></span>${esc(s.name)}</h2>
      <p class="size">${esc(s.size)}</p>
      <p class="core">${esc(s.core)}</p>
      <p class="analogy">${esc(s.analogy)}</p>
      <details><summary>Going deeper</summary><ul>${s.deeper.map((d) => `<li>${esc(d)}</li>`).join('')}</ul></details>
      <details><summary>Why it matters clinically</summary><p>${esc(s.clinical)}</p></details>
      ${images ? `<div class="images"><p class="eyebrow" style="margin-left:0">Under the microscope</p>${images}</div>` : ''}`;
  } else {
    html = `<h2>A typical human cell</h2>
      <p class="size">About 20 µm across, roughly a fifth of the width of a hair</p>
      <p class="core">Part of the outer membrane has been cut away so you can see inside. Each coloured structure is an organelle: a compartment with its own job.</p>
      <p class="analogy">Click any structure, or pick one from the list, to see what it does. Then choose a cell process from the menu at the top to watch several organelles work together.</p>
      <details><summary>How to read this model</summary><ul>
        <li>Colours are for clarity only. Real cells are mostly transparent.</li>
        <li>A real cell is far more crowded, with hundreds of mitochondria and millions of ribosomes.</li>
        <li>The smallest structures, such as ribosomes and vesicles, are drawn larger than life.</li>
        <li>In the cell processes, molecules are shown as coloured symbols. Real molecules are thousands of times too small to see at this scale.</li>
        <li>No single cell looks exactly like this. Each cell type has more of the organelles it needs for its job.</li>
      </ul></details>`;
  }
  infoBody.innerHTML = html + '<p class="draft">Draft teaching text, pending review.<br>Created by Kenneth Ban, Dept of Biochemistry, NUS.</p>';
  infoEl.classList.toggle('empty', state.mode === 'explore' && !state.selected);
  infoEl.scrollTop = 0;
}

// ---------- Selection ----------
function select(id, fly = true) {
  if (state.mode !== 'explore') return;
  state.selected = id;
  if (id && id in state.layers) state.layers[id] = true;
  if (!id) state.isolate = false;
  infoEl.classList.remove('expanded');
  applyVisuals();
  renderInfo();
  if (id && fly) { const f = parts[id].focus; flyTo(f.center, f.radius); atHome = false; }
}
function resetView() {
  if (state.mode === 'explore') select(null);
  flyTo(cell.whole.center, cell.whole.radius);
  atHome = true;
  lastShot = null;
}

// ---------- Sidebar list ----------
const list = $('#structList');
for (const s of STRUCTURES) {
  const li = document.createElement('li');
  li.innerHTML = `<button class="row" data-id="${s.id}"><span class="dot" style="background:${s.color}"></span>${esc(s.name)}</button>` +
    (s.layer ? `<button class="layer-toggle" data-id="${s.id}" aria-label="Show or hide ${esc(s.name)}"></button>` : '');
  list.appendChild(li);
}
list.addEventListener('click', (e) => {
  const toggle = e.target.closest('.layer-toggle');
  if (toggle) {
    state.layers[toggle.dataset.id] = !state.layers[toggle.dataset.id];
    applyVisuals();
    return;
  }
  const row = e.target.closest('.row');
  if (!row) return;
  if (state.mode !== 'explore') setMode('explore');
  select(row.dataset.id);
  closeDrawer();
});

// ---------- Labels ----------
const labelLayer = $('#labels');
const labels = STRUCTURES.map((s) => {
  const el = document.createElement('div');
  el.className = 'label3d';
  el.textContent = s.name;
  el.addEventListener('click', () => select(s.id));
  labelLayer.appendChild(el);
  return { id: s.id, el, anchor: parts[s.id].anchor, holdUntil: 0 };
});
// A label is hidden while another structure stands between the camera and its anchor point.
// If the structure has other visible instances, the label moves to one of those instead.
// One label is tested per frame, which keeps the cost low; the fade covers the short delay.
const occluded = {};
const SEE_THROUGH = new Set(['membrane', 'cytoskeleton', 'ribosomes', 'vesicles']); // too faint or small to hide a label
const sightRay = new THREE.Raycaster(), sightDir = new V3(), sightProj = new V3();
let sightTurn = 0;
function viewBlocked(id, point) {
  if (id === 'membrane' && cell.isOpenAt(point)) return true; // no membrane there to label
  sightDir.copy(point).sub(camera.position);
  const dist = sightDir.length();
  sightRay.set(camera.position, sightDir.divideScalar(dist));
  sightRay.far = dist - 0.25;
  for (const hit of sightRay.intersectObjects(pickables, false)) {
    const o = hit.object, other = o.userData.id;
    if (other === id || SEE_THROUGH.has(other) || !shownInTree(o)) continue;
    if (o.userData.clipped && o.userData.clipped(hit.point)) continue;
    return true;
  }
  return false;
}
function inFrame(point) {
  sightProj.copy(point).project(camera);
  return sightProj.z < 1 && Math.abs(sightProj.x) < 0.92 && Math.abs(sightProj.y) < 0.92;
}
function checkOneLabel() {
  const l = labels[sightTurn++ % labels.length];
  if (inFrame(l.anchor) && !viewBlocked(l.id, l.anchor)) { occluded[l.id] = false; return; }
  const other = parts[l.id].anchors.find((a) => a !== l.anchor && inFrame(a) && !viewBlocked(l.id, a));
  if (other) {
    l.anchor = other;
    l.holdUntil = performance.now() + 280; // fade out at the old spot before appearing at the new one
    occluded[l.id] = false;
  } else {
    occluded[l.id] = viewBlocked(l.id, l.anchor);
  }
}

const proj = new V3(), symProj = new V3();
function updateLabels() {
  if (state.labels) checkOneLabel();
  const w = stage.clientWidth, h = stage.clientHeight;
  const hl = state.mode === 'pathway' ? currentStep().highlight : null;
  const placed = [];
  const order = labels.slice().sort((a, b) => (b.id === state.selected) - (a.id === state.selected));
  for (const l of order) {
    const { id, el } = l;
    let show = state.labels && isVisible(id);
    if (hl) show = show && hl.includes(id);
    else if (state.isolate && state.selected) show = show && id === state.selected;
    if (show) {
      proj.copy(l.anchor).project(camera);
      show = proj.z < 1 && Math.abs(proj.x) < 1 && Math.abs(proj.y) < 1;
    }
    if (show && id !== state.selected && (occluded[id] || performance.now() < l.holdUntil)) show = false;
    if (state.mode === 'pathway' && tracer.panelOpen) show = false;
    if (show && hl && l.w) {
      // in a pathway, a label gives way to any moving symbol that passes under it
      const lx = (proj.x * 0.5 + 0.5) * w, ly = (-proj.y * 0.5 + 0.5) * h + (l.off || 0);
      for (const m of tracer.symbols) {
        if (!m.visible) continue;
        symProj.copy(m.position).project(camera);
        if (Math.abs((symProj.x * 0.5 + 0.5) * w - lx) < l.w / 2 + 14 && Math.abs((-symProj.y * 0.5 + 0.5) * h - ly) < l.h / 2 + 14) { show = false; break; }
      }
    }
    el.classList.toggle('hide', !show); // fades rather than popping
    if (!show) { l.off = undefined; continue; }
    el.classList.toggle('selected', id === state.selected);
    const x = (proj.x * 0.5 + 0.5) * w;
    const y0 = (-proj.y * 0.5 + 0.5) * h;
    let y = y0;
    if (!l.w) { l.w = el.offsetWidth; l.h = el.offsetHeight; }
    // nudge down if it would sit on top of a label already placed
    for (let tries = 0; tries < 8 && placed.some((r) => Math.abs(r.x - x) < (r.w + l.w) / 2 + 4 && Math.abs(r.y - y) < l.h + 2); tries++) y += l.h + 3;
    placed.push({ x, y, w: l.w });
    // glide to the nudged position instead of jumping
    l.off = l.off === undefined ? y - y0 : l.off + (y - y0 - l.off) * 0.12;
    y = y0 + l.off;
    el.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }
}

// ---------- Picking ----------
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function shownInTree(o) {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}
function pick(ev) {
  if (!cell.root.visible) return null;   // the detailed cell is put away during cell division
  const r = canvas.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  let fallback = null;
  for (const hit of raycaster.intersectObjects(pickables, false)) {
    const o = hit.object;
    if (!shownInTree(o)) continue;
    if (o.userData.clipped && o.userData.clipped(hit.point)) continue;
    if (o.userData.id === 'membrane') { fallback = fallback || 'membrane'; continue; } // look through the membrane first
    return o.userData.id;
  }
  return fallback;
}
const tooltip = $('#tooltip');
let downAt = null;
canvas.addEventListener('pointerdown', (e) => { downAt = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener('pointerup', (e) => {
  if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6) return;
  if (state.mode === 'explore') select(pick(e));
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch' || e.buttons) { setHover(null); return; }
  const id = pick(e);
  setHover(id);
  if (id) {
    const r = stage.getBoundingClientRect();
    tooltip.style.transform = `translate(${e.clientX - r.left + 14}px, ${e.clientY - r.top + 14}px)`;
  }
});
canvas.addEventListener('pointerleave', () => setHover(null));
function setHover(id) {
  if (id === state.hovered) return;
  state.hovered = id;
  tooltip.hidden = !id;
  if (id) tooltip.textContent = byId[id].name;
  canvas.style.cursor = id && state.mode === 'explore' ? 'pointer' : '';
  applyVisuals();
}

// ---------- Scale bar ----------
const NICE = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20];
let lastScale = '';
function updateScale() {
  const d = camera.position.distanceTo(controls.target);
  const umPerPx = (2 * d * Math.tan(fovRad() / 2)) / stage.clientHeight;
  let um = NICE[0];
  for (const n of NICE) if (n / umPerPx <= 130) um = n;
  const px = Math.round(um / umPerPx);
  const key = um + ':' + px;
  if (key === lastScale) return;
  lastScale = key;
  $('#scalebar .bar').style.width = px + 'px';
  $('#scalebar .val').textContent = (um < 1 ? um * 1000 + ' nm' : um + ' µm');
}

// ---------- Pathways ----------
const tracer = createTracer(scene, camera, cell);
const SCREEN_UP = new V3(0, 1, 0).addScaledVector(HOME_DIR, -HOME_DIR.y).normalize();
const HOLD = 1.1; // pause at the end of each pass, in seconds

function updateTracer(dt) {
  if (state.mode !== 'pathway') return;
  const i = state.step, dur = stageSeconds();
  if (state.playing) {
    state.stepTime += dt * state.speed;
    // a stage plays once and then waits on its last frame: the learner chooses when to go on
    if (state.stepTime >= dur) { state.stepTime = dur; setPlaying(false); }
  }
  const t = Math.min(state.stepTime / dur, 1);
  timelineSegs.forEach((seg, k) => { seg.firstChild.style.width = `${k < i ? 100 : k === i ? t * 100 : 0}%`; });
  // some steps change view part-way through, for example pulling back from a magnified view
  const r = cell.routes[state.pathway].steps[i];
  if (r.then) {
    const past = t >= r.then.at;
    if (past !== state.viewChanged) { state.viewChanged = past; aim(past ? r.then : r); }
  }
  tracer.holdCells = !!intro;        // the simplified cell waits until the detailed one has dissolved
  tracer.update(state.pathway, i, t);
}
// aim a little below the action so it sits above the step bar
let lastShot = null;
// The size of the stage and of the step bar: when either changes, the room left for the cell changes too.
const layoutNow = () => `${stage.clientWidth}x${stage.clientHeight}:${$('#pathbar').offsetHeight}`;
let lastLayout = '';
function aim(view) {
  // steps that share a camera position do not move the camera at all
  const shot = `${state.pathway}:${view.shot || state.step}`;
  if (shot === lastShot) return;
  lastShot = shot;
  lastLayout = layoutNow();
  // A view that runs along the top knows how far down the screen it reaches. The cell is fitted into the strip
  // that is really left between it and the step bar, so the two can never overlap.
  if (tracer.magnified && view.panel === 'top' && view.mag && tracer.panelBottom) {
    const h = stage.clientHeight, top = tracer.panelBottom(cell.marks[view.mag]), bottom = h - $('#pathbar').offsetHeight - 22;
    const strip = Math.max(bottom - top, 70), tan = Math.tan(fovRad() / 2);
    const distance = (view.radius * 1.1 * h) / (strip * tan);                  // far enough for the shot to fill the strip
    const below = ((top + bottom) / 2 - h / 2) * (distance * tan) / (h / 2);   // the strip's middle, below the middle of the screen
    const dir = view.dir || HOME_DIR, up = new V3(0, 1, 0).addScaledVector(dir, -dir.y).normalize();
    flyTo(view.center.clone().addScaledVector(up, below), (distance * Math.sin(fovRad() / 2) * Math.min(camera.aspect, 1)) / 1.05, dir);
    atHome = false;
    return;
  }
  const covered = Math.min(Math.max(($('#pathbar').offsetHeight + 50) / stage.clientHeight, 0.15), 0.55); // share of the view under the bar
  // A magnified view takes a share of the screen for itself: the top part if it runs along the top (always, for a
  // wide view; on a narrow screen, for any view), otherwise one side. The cell is fitted into what is left.
  const freeH = stage.clientHeight - $('#pathbar').offsetHeight - 28;
  const onTop = tracer.magnified && (view.panel === 'top' || (!!view.panel && stage.clientWidth < freeH * 0.95));
  const above = onTop ? (view.panelShare || 0.54) * (1 - covered) : 0;         // share of the view kept for a magnified view along the top
  // On a tall phone screen the width is the limit, and there is height to spare for the step bar: fit to the width alone.
  const tall = Math.min(camera.aspect, 1);
  const radius = onTop ? (view.radius * 1.05) / (1 - covered - above) : Math.max(view.radius * (1.1 + covered * 0.9) * tall, view.radius * 1.1);
  const centre = view.center.clone();
  if (tracer.magnified && view.slide && !onTop) centre.add(view.slide);
  // lift the action clear of the step bar, and lower it clear of a view above: "up the screen" depends on which way this shot looks
  const dir = view.dir || HOME_DIR, up = new V3(0, 1, 0).addScaledVector(dir, -dir.y).normalize();
  flyTo(centre.addScaledVector(up, -(onTop ? radius : radius / tall) * (covered - above)), radius, dir);
  atHome = false;
}

const stageSeconds = () => tracer.seconds[state.pathway][state.step];
// go to a stage; it starts playing unless `play` is false (as when dragging along the timeline)
function setStep(i, play = true) {
  state.step = Math.max(0, Math.min(pathway().steps.length - 1, i));
  state.stepTime = 0;
  tracer.setTrail(state.pathway, state.step);
  state.viewChanged = false;
  cell.setSection(cell.routes[state.pathway].steps[state.step].section); // some steps show compartments in cross-section
  // Some pathways bring a simplified cell of their own. Coming to one from the detailed cell, the view first settles on
  // the whole detailed cell, which then dissolves into the simplified one: the same cell, drawn more simply.
  const simple = cell.routes[state.pathway].steps[state.step].scene === 'division';
  intro = simple && cell.root.visible ? { play } : null;
  if (!intro) cell.root.visible = !simple;
  const pw = pathway();
  $('#tally').hidden = !pw.tallyLabel;
  if (pw.tallyLabel) $('#tally').textContent = `${pw.tallyLabel}: ${currentStep().tally}`;
  // only the current stage shows its name, so the timeline stays on one line
  timelineSegs.forEach((seg, k) => {
    const name = pathway().steps[k].label;
    seg.classList.toggle('current', k === state.step);
    seg.lastChild.textContent = k === state.step ? `${k + 1}. ${name}` : `${k + 1}`;
    seg.title = name;
  });
  $('#stepCaption').textContent = currentStep().caption;
  applyVisuals();
  renderInfo();
  const view = cell.routes[state.pathway].steps[state.step];
  // for the lead-in, the detailed cell is framed so that it looks the size the simplified cell is about to be
  if (intro) { lastShot = null; aim({ shot: 'lead-in', center: DETAILED.center, radius: view.radius * DETAILED.ratio, dir: view.dir }); }
  else aim(view); // last, so it can measure the finished step bar
  setPlaying(intro ? false : play);
}
// The detailed cell: its middle, and how many times wider it is than the simplified cell.
const DETAILED = { center: new V3(0.2, -0.15, 0), ratio: 2.14 };
let intro = null;
// Once the camera has settled on the detailed cell: keep the picture just drawn on top, change to the simplified cell
// underneath at its own framing, and fade the picture away.
function finishIntro() {
  const play = intro.play;
  intro = null;
  const still = document.createElement('canvas');
  still.width = renderer.domElement.width; still.height = renderer.domElement.height;
  still.getContext('2d').drawImage(renderer.domElement, 0, 0);
  still.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;opacity:1;transition:opacity 1.1s ease-in-out;';
  renderer.domElement.after(still);
  cell.root.visible = false;
  lastShot = null;
  aim(cell.routes[state.pathway].steps[state.step]);
  if (tween) { camera.position.copy(tween.toPos); controls.target.copy(tween.toTarget); tween = null; controls.update(); }
  requestAnimationFrame(() => requestAnimationFrame(() => { still.style.opacity = '0'; }));
  setTimeout(() => { still.remove(); if (state.mode === 'pathway' && !intro) setPlaying(play); }, 1150);
}
function setPlaying(on) {
  state.playing = on;
  // one button: Pause while running; otherwise Play, or what pressing it will do once a stage has finished
  const ended = state.stepTime >= stageSeconds(), last = state.step === pathway().steps.length - 1;
  const label = on ? 'Pause' : !ended ? 'Play' : last ? 'Start again' : 'Continue';
  $('#playStep').textContent = label;
  $('#playStep').setAttribute('aria-label', label === 'Continue' ? 'Continue to the next stage' : label);
}
let timelineSegs = [];
function buildPathbar() {
  const bar = $('#timeline');
  bar.innerHTML = '';
  timelineSegs = pathway().steps.map((s, i) => {
    const seg = document.createElement('div');
    seg.className = 'seg';
    seg.style.flexGrow = tracer.seconds[state.pathway][i]; // longer stages get more of the bar
    seg.innerHTML = '<span class="fill"></span><span class="lab"></span>';
    bar.appendChild(seg);
    return seg;
  });
  $('#legend').innerHTML = pathway().legend
    .map(([color, label]) => `<li><span class="dot" style="background:${color}"></span>${esc(label)}</li>`).join('');
}
$('#prevStep').addEventListener('click', () => setStep(state.step - 1));
$('#nextStep').addEventListener('click', () => setStep(state.step + 1));
$('#playStep').addEventListener('click', () => {
  if (state.playing) { setPlaying(false); return; }
  if (state.stepTime < stageSeconds()) { setPlaying(true); return; }
  setStep(state.step === pathway().steps.length - 1 ? 0 : state.step + 1); // finished: go on, or start again after the last stage
});
// Move to a point in time on the timeline, without playing: `x` is a position across the screen.
function scrubTo(x) {
  let i = timelineSegs.findIndex((seg) => x <= seg.getBoundingClientRect().right);
  if (i < 0) i = timelineSegs.length - 1;
  const r = timelineSegs[i].getBoundingClientRect();
  if (i !== state.step) setStep(i, false);
  state.stepTime = Math.min(Math.max((x - r.left) / r.width, 0), 1) * stageSeconds();
  setPlaying(false);
}
// Click another stage to jump to it; click or drag within the bar to move through time by hand.
{
  const bar = $('#timeline');
  let down = null;
  bar.addEventListener('pointerdown', (e) => { down = { x: e.clientX, dragged: false }; bar.setPointerCapture(e.pointerId); });
  bar.addEventListener('pointermove', (e) => {
    if (!down) return;
    if (Math.abs(e.clientX - down.x) > 4) down.dragged = true;
    if (down.dragged) scrubTo(e.clientX);
  });
  bar.addEventListener('pointerup', (e) => {
    if (!down) return;
    if (!down.dragged) {
      const i = timelineSegs.findIndex((seg) => e.clientX <= seg.getBoundingClientRect().right);
      if (i >= 0 && i !== state.step) setStep(i); else scrubTo(e.clientX);
    }
    down = null;
  });
  bar.addEventListener('pointercancel', () => { down = null; });
}
// nudge a little backwards or forwards within a stage
function nudge(seconds) {
  state.stepTime = Math.min(Math.max(state.stepTime + seconds, 0), stageSeconds());
  setPlaying(false);
}
// how fast the pathway animations run; remembered between visits
state.speed = 0.75;
try { state.speed = Number(localStorage.getItem('pathwaySpeed')) || 0.75; } catch (e) { /* storage is not available */ }
$('#speedSel').value = String(state.speed);
$('#speedSel').addEventListener('change', (e) => {
  state.speed = Number(e.target.value) || 1;
  try { localStorage.setItem('pathwaySpeed', String(state.speed)); } catch (err) { /* storage is not available */ }
});

// ---------- Modes ----------
const pathSel = $('#pathSel');
for (const p of PATHWAYS) {
  // pathways are listed under headings, such as "Making proteins"
  let g = [...pathSel.querySelectorAll('optgroup')].find((x) => x.label === p.group);
  if (!g) { g = document.createElement('optgroup'); g.label = p.group; pathSel.append(g); }
  g.append(new Option(p.title, p.id));
}
// a pathway can end with a link to the one that follows on from it
$('#infoBody').addEventListener('click', (e) => {
  const b = e.target.closest('[data-next]');
  if (b) setMode('pathway', b.dataset.next);
});
function setMode(mode, id) {
  state.mode = mode;
  if (mode === 'pathway') {
    if (id && pathwayById[id]) state.pathway = id;
    buildPathbar();
  }
  document.body.classList.toggle('mode-explore', mode === 'explore');
  document.body.classList.toggle('mode-pathway', mode === 'pathway');
  $('#exploreBtn').setAttribute('aria-pressed', mode === 'explore');
  pathSel.value = mode === 'pathway' ? state.pathway : '';
  pathSel.classList.toggle('active', mode === 'pathway');
  $('#pathbar').hidden = mode !== 'pathway';
  tracer.group.visible = tracer.hud.visible = mode === 'pathway';
  if (mode !== 'pathway') { cell.setSection(null); cell.root.visible = true; intro = null; }
  lastShot = null;
  state.selected = null;
  state.isolate = false;
  setPlaying(false);
  setHover(null);
  if (mode === 'pathway') {
    setStep(0);
  } else {
    tracer.setTrail(null);
    applyVisuals();
    renderInfo();
    flyTo(cell.whole.center, cell.whole.radius);
    atHome = true;
  }
}
$('#exploreBtn').addEventListener('click', () => setMode('explore'));
pathSel.addEventListener('change', () => (pathSel.value ? setMode('pathway', pathSel.value) : setMode('explore')));

// ---------- Toolbar ----------
$('#isolateBtn').addEventListener('click', () => {
  if (!state.selected) return;
  state.isolate = !state.isolate;
  applyVisuals();
});
$('#resetBtn').addEventListener('click', resetView);
$('#outline').addEventListener('input', (e) => { state.outline = e.target.value / 100; applyVisuals(); });
state.outline = $('#outline').value / 100;
$('#cutSel').addEventListener('change', (e) => { cell.setCut(e.target.value); applyVisuals(); });
function setLabels(on) { state.labels = on; $('#labelsBtn').setAttribute('aria-pressed', on); }
$('#labelsBtn').addEventListener('click', () => setLabels(!state.labels));
// light or dark: the page opens light (see index.html); this button switches, and the choice is kept between visits
$('#themeBtn').addEventListener('click', () => {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = dark ? 'light' : 'dark';
  try { localStorage.setItem('theme', root.dataset.theme); } catch (e) { /* storage is not available */ }
  window.dispatchEvent(new Event('themechange'));
});
function togglePresenter() {
  const on = document.body.classList.toggle('presenter');
  $('#presenterBtn').setAttribute('aria-pressed', on);
  labels.forEach((l) => { l.w = 0; });
  resize();
}
$('#presenterBtn').addEventListener('click', togglePresenter);

// phone: structures drawer and info sheet
function closeDrawer() { document.body.classList.remove('drawer-open'); $('#scrim').hidden = true; }
$('#menuBtn').addEventListener('click', () => { document.body.classList.add('drawer-open'); $('#scrim').hidden = false; });
$('#scrim').addEventListener('click', closeDrawer);
$('#sheetHandle').addEventListener('click', () => infoEl.classList.toggle('expanded'));

window.addEventListener('keydown', (e) => {
  if ((e.target.closest && e.target.closest('input, textarea, select')) || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'p') togglePresenter();
  else if (k === 'l') setLabels(!state.labels);
  else if (k === 'escape') { closeDrawer(); if (state.mode === 'explore') select(null, false); }
  else if (state.mode === 'pathway' && k === 'arrowright') setStep(state.step + 1);
  else if (state.mode === 'pathway' && k === 'arrowleft') setStep(state.step - 1);
  else if (state.mode === 'pathway' && k === 'r') setStep(state.step);        // replay this stage
  else if (state.mode === 'pathway' && k === ',') nudge(-0.5);
  else if (state.mode === 'pathway' && k === '.') nudge(0.5);
  else if (state.mode === 'pathway' && k === ' ' && !(e.target.closest && e.target.closest('button'))) { e.preventDefault(); $('#playStep').click(); }
});

// ---------- Resize and render loop ----------
// in a pathway, a change of layout puts the cell back in its place for the new layout
function keepPlace() {
  if (state.mode !== 'pathway' || intro || !lastShot || layoutNow() === lastLayout) return;
  lastShot = '';
  aim(cell.routes[state.pathway].steps[state.step]);
}
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  lastScale = '';
  labels.forEach((l) => { l.w = 0; });
  if (atHome) { tween = null; flyTo(cell.whole.center, cell.whole.radius, HOME_DIR, true); }
}
new ResizeObserver(resize).observe(stage);
resize();

const clock = new THREE.Clock();
const viewDir = new V3();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  keepPlace();
  if (tween) {
    tween.t = Math.min(tween.t + dt / 1.8, 1); // unhurried, so a move is easy to follow
    const e = ease(tween.t);
    camera.position.lerpVectors(tween.fromPos, tween.toPos, e);
    controls.target.lerpVectors(tween.fromTarget, tween.toTarget, e);
    if (tween.t >= 1) tween = null;
  }
  controls.update();
  // keep the membrane cut facing the viewer, and patch the exit point if the cut has opened it
  cell.setViewDir(viewDir.copy(camera.position).sub(controls.target).normalize());
  const need = state.mode === 'pathway' ? cell.routes[state.pathway].steps[state.step].patch : null;
  for (const k in cell.patches) {
    const m = cell.patches[k];
    m.visible = k === need && cell.isOpenAt(m.userData.point);
  }
  updateTracer(dt);
  renderer.render(scene, camera);
  if (intro && !tween) finishIntro();
  updateLabels();
  updateScale();
  requestAnimationFrame(frame);
}

flyTo(cell.whole.center, cell.whole.radius, HOME_DIR, true);
applyVisuals();
renderInfo();
frame();

// handy for debugging from the browser console
window.cellApp = { state, select, setMode, setStep, camera, controls, parts, cell };
