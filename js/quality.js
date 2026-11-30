// Protein quality control, shown inside the detailed cell, in open cytosol: solid shapes drawn large (not to scale).
//   0 a ribosome makes a chain, which folds wrongly      1 chaperones clamp its sticky stretches, then let go so that
//   it can try again; it fails                            2 a ubiquitin chain is added
//   3 the proteasome's cap takes the ubiquitin off, unfolds the chain and draws it in
//   4 peptides leave the far end and are cut to amino acids
// Everything is laid out in a flat frame facing the viewer (x to the right, y up). Nothing slides in from off screen or
// shrinks away: the large things are in their places from the start, as faint ghosts until they are in play (and again
// afterwards); the small ones drift a short way in or out as they fade.
import * as THREE from 'three';
import { ease, seg, mix, createKit } from './divkit.js';
import { moleculeGeometry } from './molecules.js';

const V3 = THREE.Vector3;

// How long each stage lasts, in seconds.
export const QUALITY_SECONDS = [10, 11, 9, 12, 8];

// at: the middle of the scene; dir: from the scene towards the viewer
export function createQuality(at, dir) {
  const group = new THREE.Group();
  group.visible = false;
  const { solid, add, thread, paint, skin, curve, N, marker, mark, keepOut: keepOutAt } = createKit(group, 4242);
  // a tag keeps out of a circle round the thing it names (given here in this scene's own frame)
  const keepOut = (m, x, y, r) => { keepOutAt(m, x, y, r); group.localToWorld(m.userData.keepOut.at); };
  const fz = dir.clone().normalize();
  const fy = new V3(0, 1, 0).addScaledVector(fz, -fz.y).normalize(), fx = new V3().crossVectors(fy, fz);
  group.position.copy(at);
  group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(fx, fy, fz));

  const CHAIN = new THREE.Color(0x3fb0c9), STICKY = new THREE.Color(0xff8a2a);
  const ball = new THREE.SphereGeometry(1, 28, 20);
  const clamp01 = (x) => Math.min(Math.max(x, 0), 1);
  const smooth = (x) => { const c = clamp01(x); return c * c * (3 - 2 * c); };
  const GHOST = 0.2;                          // how strongly something shows while it is not in play
  // everything under `root` can be made fainter together
  const fader = (root) => {
    const list = new Set();
    root.traverse((o) => { if (o.material) list.add(o.material); });
    for (const m of list) m.transparent = true;
    return (a) => { root.visible = a > 0.01; for (const m of list) { m.opacity = a; m.depthWrite = a > 0.9; } };
  };

  // ---------- The protein chain ----------
  // The same chain can lie two ways. Three stretches of it avoid water (orange). Folded correctly, they are wound into
  // the middle; folded wrongly, they are left as loops round the outside.
  const STRETCH = [[0.1, 0.24], [0.42, 0.57], [0.75, 0.88]];
  const sticky = (u) => Math.max(...STRETCH.map(([a, b]) => Math.min(smooth((u - a) / 0.035 + 0.5), smooth((b - u) / 0.035 + 0.5))));
  const way = (u, turns, tilt) => {
    const a = Math.PI * 2 * turns * u + 0.8, b = Math.sin(Math.PI * 2 * tilt * u + 0.3) * 1.0;
    return [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b) * 0.6];
  };
  const U = Array.from({ length: N }, (_, n) => n / (N - 1));
  const MIS = U.map((u) => { const d = way(u, 3.4, 2.3), r = 0.13 + 0.22 * sticky(u) + 0.03 * Math.sin(u * 40); return [d[0] * r * 1.1, d[1] * r * 0.92, d[2] * r]; });
  const FOLDED = U.map((u) => { const d = way(u, 4.5, 1.7), r = 0.29 - 0.2 * sticky(u); return [d[0] * r, d[1] * r, d[2] * r]; });
  const RAD = 0.036;
  const chainMat = () => solid(0xffffff, { vertexColors: true, roughness: 0.5 });
  const paintChain = (th) => U.forEach((u, n) => { const s = sticky(u); paint(th, n, mix(CHAIN.r, STICKY.r, s), mix(CHAIN.g, STICKY.g, s), mix(CHAIN.b, STICKY.b, s)); });
  const taper = (n) => RAD * Math.min(n / 2 + 0.5, (N - 1 - n) / 2 + 0.5, 1);
  const hero = thread(chainMat(), true);
  paintChain(hero);

  // ---------- The ribosome on its mRNA, and a neighbour that has folded correctly ----------
  const RIBO = [-1.12, 0.66], EXIT = [-1.12, 0.4], NEST = [-0.8, 0.02], HOME = [-0.66, 0], GOOD = [-1.22, -0.68];
  const early = new THREE.Group();          // what is in play only at the start
  group.add(early);
  // the ribosome has its real shape (see molecules.js): the large subunit below, the small one above, the mRNA between
  const RIBO_SIZE = 0.0022, real = () => solid(0xffffff, { vertexColors: true, roughness: 0.6 });
  for (const name of ['riboLarge', 'riboSmall']) add(moleculeGeometry(name, RIBO_SIZE), real(), early).position.set(RIBO[0], RIBO[1] + 0.1, 0);
  const mrna = thread(solid(0xc2384a));
  early.add(mrna.mesh);
  const good = thread(chainMat(), true);
  early.add(good.mesh);
  paintChain(good);
  FOLDED.forEach((p, n) => { good.pts[n * 3] = GOOD[0] + p[0]; good.pts[n * 3 + 1] = GOOD[1] + p[1]; good.pts[n * 3 + 2] = p[2]; good.rad[n] = taper(n); });
  skin(good);
  const fadeEarly = fader(early);

  // ---------- Chaperones: clamps (of the Hsp70 kind) that close on a sticky stretch ----------
  // Each has a body, where ATP is used, and a clamp: a cradle the chain lies in and a lid that shuts over it.
  // Its own axes: the chain it holds is at its origin, and +y points away from the protein.
  const BODY = 0x8794ab, CRADLE = 0x6c7b94, LID = 0x4d5b73;
  const lidGeo = new THREE.CapsuleGeometry(0.05, 0.17, 6, 14).translate(0, 0.085, 0);
  const LID_OPEN = -0.5, LID_SHUT = 2.0;
  const makeClamp = (grip) => {
    const g = new THREE.Group();
    group.add(g);
    const part = (color, x, y, z, sx, sy, sz) => { const m = add(ball, solid(color), g); m.position.set(x, y, z); m.scale.set(sx, sy, sz); return m; };
    part(CRADLE, 0, 0.1, -0.03, 0.13, 0.075, 0.11);                           // the cradle
    const neck = add(new THREE.CapsuleGeometry(0.035, 0.1, 4, 10), solid(CRADLE), g);
    neck.position.set(0, 0.22, -0.02);
    part(BODY, -0.075, 0.42, 0, 0.125, 0.17, 0.13); part(BODY, 0.075, 0.42, 0, 0.125, 0.17, 0.13);   // the body: two lobes, with ATP between them
    const hinge = new THREE.Group();
    hinge.position.set(0.12, 0.12, 0.07);
    g.add(hinge);
    add(lidGeo, solid(LID), hinge);
    // where it grips: a point on the misfolded chain, and the way out from the middle of the protein
    const p = MIS[grip], len = Math.hypot(p[0], p[1]) || 1;
    return { g, hinge, at: [p[0], p[1]], out: [p[0] / len, p[1] / len], fade: fader(g) };
  };
  // two of them, on sticky stretches at the left and at the foot of the misfolded protein (points 9 and 14 of the chain)
  const clamps = [9, 14].map(makeClamp);
  const atps = Array.from({ length: 2 }, () => add(ball, solid(0xffd21f, { emissive: 0x6b5200 })));
  const flashes = Array.from({ length: 2 }, () => { const m = add(ball, new THREE.MeshBasicMaterial({ color: 0xfff06a, transparent: true, depthWrite: false })); m.renderOrder = 6; return m; });

  // ---------- Tagging: the enzyme and the ubiquitins ----------
  const ligase = new THREE.Group();
  group.add(ligase);
  [[0, 0, 0.2, 0.17], [0.17, 0.1, 0.15, 0.14], [-0.16, 0.1, 0.13, 0.12]].forEach(([x, y, w, h]) => { const m = add(ball, solid(0x7a4dff), ligase); m.position.set(x, y, 0); m.scale.set(w, h, 0.15); });
  const fadeLigase = fader(ligase);
  const LIGASE_AT = [0.0, 0.56];             // where it docks, measured from the middle of the protein
  const UB_N = 4, UB_R = 0.085;
  const ubGeo = moleculeGeometry('ubiquitin', 1 / 14);        // real ubiquitin, sized so that a scale of 1 makes it about 1 across, like the ball it replaces
  const ubs = Array.from({ length: UB_N }, (_, k) => { const m = add(ubGeo, solid(0xffffff, { vertexColors: true })); m.rotation.set(k * 1.1, k * 2.3, k * 0.6); return m; });
  const UB_FREE = ubs.map((_, k) => [-0.4 + 0.2 * k, 0.9 + (k % 2 ? 0.07 : 0)]);

  // ---------- The proteasome: four rings, and a cap at each end. A quarter of it (top, front) is cut away along its length ----------
  const TILT = 0.3, SIZE = 0.86;
  const BARREL = 0.52, REACH = 0.79 * SIZE;  // its middle, and how far each end is from it
  const ENTRY = BARREL - REACH, LEAVE = BARREL + REACH;
  const prot = new THREE.Group();
  prot.position.set(BARREL, 0, 0);
  prot.rotation.x = TILT;                   // tipped towards the viewer a little, so it is seen to be round
  prot.scale.setScalar(SIZE);
  group.add(prot);
  // where a shape is cut it is drawn in a strong flat colour; the rest is paler
  const cutFace = (shape, color, parent) => add(new THREE.ShapeGeometry(shape, 16), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }), parent);
  const ring = (x, ri, ro, half, color, cut) => {
    const c = 0.05, profile = [[ri, -half], [ro - c, -half], [ro, -half + c], [ro, half - c], [ro - c, half], [ri, half], [ri, -half]];
    const m = add(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 36, 0, Math.PI * 1.5), solid(color, { side: THREE.DoubleSide }), prot);
    m.rotation.z = -Math.PI / 2;            // its axis lies along the barrel
    m.position.x = x;
    for (const s of [0, 1]) {               // the two faces of the cut: one upright, one lying flat
      const sh = new THREE.Shape(), w = half * 2, h = ro - ri, r = 0.045, x0 = -half, y0 = -h / 2;
      sh.moveTo(x0 + r, y0); sh.lineTo(x0 + w - r, y0); sh.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + r); sh.lineTo(x0 + w, y0 + h - r); sh.quadraticCurveTo(x0 + w, y0 + h, x0 + w - r, y0 + h);
      sh.lineTo(x0 + r, y0 + h); sh.quadraticCurveTo(x0, y0 + h, x0, y0 + h - r); sh.lineTo(x0, y0 + r); sh.quadraticCurveTo(x0, y0, x0 + r, y0);
      const f = cutFace(sh, cut, prot);
      if (s) f.position.set(x, (ri + ro) / 2, 0); else { f.rotation.x = Math.PI / 2; f.position.set(x, 0, (ri + ro) / 2); }
    }
  };
  // The proteasome itself has its real shape (see molecules.js): the barrel, and a cap at each end, with the quarter
  // nearest the viewer cut away so the chamber shows. The drawn rings above are no longer used.
  const PROT_SIZE = 1.56 / 452;              // it is 452 angstroms long
  for (const name of ['protCore', 'protCap']) add(moleculeGeometry(name, PROT_SIZE), solid(0xffffff, { vertexColors: true, roughness: 0.6, side: THREE.DoubleSide }), prot);
  const fadeProt = fader(prot);

  // ---------- What comes out: peptides, and then single amino acids ----------
  const PEP_N = 6;
  const pepGeo = new THREE.CapsuleGeometry(0.036, 0.17, 6, 14).rotateZ(Math.PI / 2);
  const peptides = Array.from({ length: PEP_N }, (_, k) => add(pepGeo, solid(k % 3 === 1 ? 0xff8a2a : 0x3fb0c9)));
  const PEP_TO = peptides.map((_, k) => [LEAVE + 0.2 + 0.15 * ((k * 2) % 3), 0.7 - 0.28 * k]);
  const aminos = Array.from({ length: PEP_N * 3 }, (_, k) => add(ball, solid(Math.floor(k / 3) % 3 === 1 ? 0xff8a2a : 0x3fb0c9)));

  const markers = {};
  for (const k of ['ribo', 'mrna', 'chain', 'sticky', 'good', 'bad', 'chap', 'atp', 'still', 'ligase', 'ub', 'barrel', 'cap', 'free', 'unfold', 'pep', 'amino']) markers[k] = marker();

  const mid = [0, 0], a3 = new V3(), b3 = new V3(), c3 = new V3();
  function update(i, t, time) {
    // ---- the protein
    hero.mesh.visible = i < 4;
    let pulled = 0;
    if (i === 0) {
      // each part of the chain, as it leaves the ribosome, moves to its place in the growing tangle: it folds as it is made
      const made = seg(t, 0.05, 0.64) * 1.5, freed = ease(seg(t, 0.7, 0.92));
      mid[0] = mix(NEST[0], HOME[0], freed); mid[1] = mix(NEST[1], HOME[1], freed);
      for (let n = 0; n < N; n++) {
        const age = made - U[n], f = ease(clamp01(age * 2.4));
        hero.pts[n * 3] = mix(EXIT[0], mid[0] + MIS[n][0], f); hero.pts[n * 3 + 1] = mix(EXIT[1], mid[1] + MIS[n][1], f) - 0.07 * Math.sin(Math.PI * f); hero.pts[n * 3 + 2] = MIS[n][2] * f;
        hero.rad[n] = age > 0 ? taper(n) : 0;
      }
      // while the chain is still settling it is kept a smooth curve, with no sharp bends
      const soft = 1 - seg(t, 0.62, 0.78);
      if (soft > 0) for (let pass = 0; pass < 16; pass++) for (let n = 1; n < N - 1; n++) for (let k = 0; k < 3; k++) {
        const o = n * 3 + k;
        hero.pts[o] += soft * ((hero.pts[o - 3] + hero.pts[o + 3]) / 2 - hero.pts[o]) * 0.5;
      }
    } else if (i <= 2) {
      // let go by the chaperones, the chain moves part of the way towards the right shape, but it slips back
      const tried = i === 1 ? 0.75 * Math.sin(Math.PI * seg(t, 0.6, 0.86)) : 0;
      mid[0] = HOME[0]; mid[1] = HOME[1];
      for (let n = 0; n < N; n++) {
        for (let k = 0; k < 3; k++) hero.pts[n * 3 + k] = (k < 2 ? mid[k] : 0) + mix(MIS[n][k], FOLDED[n][k], tried) + 0.005 * Math.sin(time * 4 + n * 0.7 + k * 2);
        hero.rad[n] = taper(n);
      }
    } else if (i === 3) {
      // the protein meets the cap; then it is pulled out of its tangle, one end first, and drawn into the barrel as a straight chain
      const near = ease(seg(t, 0, 0.18));
      pulled = seg(t, 0.48, 1);
      mid[0] = mix(HOME[0], ENTRY - 0.5, near); mid[1] = 0;
      const from = mid[0] + 0.3;
      for (let n = 0; n < N; n++) {
        const q = pulled * 1.75 - (1 - U[n]), f = ease(clamp01(q / 0.22));
        const x = from + Math.max(q, 0) * 1.35;
        hero.pts[n * 3] = mix(mid[0] + MIS[n][0], x, f); hero.pts[n * 3 + 1] = mix(MIS[n][1], 0, f); hero.pts[n * 3 + 2] = mix(MIS[n][2], 0.02, f);
        hero.rad[n] = x > BARREL - 0.04 && f >= 1 ? 0 : taper(n);         // it is cut up in the chamber at the middle
      }
    }
    if (hero.mesh.visible) skin(hero);

    // ---- the ribosome and the correctly folded neighbour: in play at the start, and faint from then on
    fadeEarly(i === 0 ? 1 : i === 1 ? mix(1, GHOST, ease(seg(t, 0, 0.14))) : GHOST);
    const slide = i === 0 ? 0.35 * seg(t, 0.05, 0.64) : 0.35;          // the ribosome reads along the mRNA as the chain grows
    curve(mrna, a3.set(RIBO[0] - 0.75 + slide, RIBO[1] + 0.3, 0), b3.set(RIBO[0], RIBO[1] + 0.12, 0), c3.set(RIBO[0] + 0.45 + slide, RIBO[1] + 0.3, 0), 1, 0.024);

    // ---- the chaperones: each drifts up to a sticky stretch and takes hold; ATP is used and the lid shuts over the
    // stretch; then the lid opens, the chaperone lets go, and the chain has its chance
    const come = i === 1 ? ease(seg(t, 0.04, 0.2)) : 0, away = i === 1 ? ease(seg(t, 0.88, 1)) : 0;
    const fuel = i === 1 ? seg(t, 0.2, 0.3) : 0, shut = i === 1 ? ease(seg(t, 0.3, 0.38)) * (1 - ease(seg(t, 0.5, 0.58))) : 0;
    const back = i === 1 ? ease(seg(t, 0.52, 0.62)) : 0, spent = i === 1 ? Math.sin(Math.PI * seg(t, 0.3, 0.42)) : 0;
    clamps.forEach((c, k) => {
      const off = 0.4 * (1 - come) + 0.2 * back + 0.3 * away;          // how far it stands off from the stretch
      c.fade(come * (1 - away));
      c.g.position.set(mid[0] + c.at[0] + c.out[0] * off, mid[1] + c.at[1] + c.out[1] * off, 0.03);
      c.g.rotation.z = Math.atan2(-c.out[0], c.out[1]);
      c.hinge.rotation.z = mix(LID_OPEN, LID_SHUT, shut);
      // ATP comes to the body, between its two lobes
      const bx = c.g.position.x + c.out[0] * 0.5, by = c.g.position.y + c.out[1] * 0.5, f = ease(fuel);
      atps[k].visible = fuel > 0 && fuel < 1;
      atps[k].position.set(bx + (c.out[0] - c.out[1] * 0.6) * 0.3 * (1 - f), by + (c.out[1] + c.out[0] * 0.6) * 0.3 * (1 - f), 0.14);
      atps[k].scale.setScalar(0.065 * Math.min(fuel * 5, 1));
      flashes[k].visible = spent > 0.02;
      flashes[k].position.set(bx, by, 0.16); flashes[k].scale.setScalar(0.05 + 0.08 * spent); flashes[k].material.opacity = 0.8 * spent;
    });
    // at the proteasome, ATP is used by the cap as it unfolds the chain
    if (i === 3) {
      const f3 = seg(t, 0.36, 0.48), s3 = Math.sin(Math.PI * seg(t, 0.48, 0.6)), ax = ENTRY + 0.1, ay = -0.36 * SIZE;
      atps[0].visible = f3 > 0 && f3 < 1;
      atps[0].position.set(ax + 0.3 * (1 - ease(f3)), ay - 0.25 * (1 - ease(f3)), 0.1);
      atps[0].scale.setScalar(0.065 * Math.min(f3 * 5, 1));
      flashes[0].visible = s3 > 0.02;
      flashes[0].position.set(ax, ay, 0.12); flashes[0].scale.setScalar(0.05 + 0.08 * s3); flashes[0].material.opacity = 0.8 * s3;
    }

    // ---- the tags: an enzyme takes hold of the protein and adds ubiquitin, one to the next, to make a chain
    const docked = i === 2 ? ease(seg(t, 0.03, 0.2)) : 0, undock = i === 2 ? ease(seg(t, 0.88, 1)) : 0;
    fadeLigase(docked * (1 - undock));
    const lx = mid[0] + LIGASE_AT[0] - 0.12 * (1 - docked) - 0.12 * undock, ly = mid[1] + LIGASE_AT[1] + 0.3 * (1 - docked) + 0.3 * undock;
    ligase.position.set(lx, ly, 0.02);
    const swing = i === 3 ? ease(seg(t, 0, 0.18)) : i > 3 ? 1 : 0;       // the chain comes to lie along the cap
    const ang = mix(0.9, 0.5, swing), ux = Math.cos(ang), uy = Math.sin(ang);
    ubs.forEach((m, k) => {
      const on = i === 2 ? ease(seg(t, 0.22 + 0.15 * k, 0.36 + 0.15 * k)) : i > 2 ? 1 : 0;
      const off = i === 3 ? ease(seg(t, 0.26 + 0.035 * (UB_N - 1 - k), 0.44 + 0.035 * (UB_N - 1 - k))) : i > 3 ? 1 : 0;
      m.visible = on > 0.01;
      const d = 0.36 + 0.168 * k, ax = mid[0] + ux * d, ay = mid[1] + uy * d;
      // each new ubiquitin is handed over by the enzyme
      m.position.set(mix(mix(lx + 0.1, ax, on), UB_FREE[k][0], off), mix(mix(ly, ay, on), UB_FREE[k][1], off), 0.04);
      m.scale.setScalar(UB_R * Math.min(on * 3, 1));
    });

    // ---- the proteasome is there all along, faint until it is needed
    const here = i < 3 ? 0 : i === 3 ? ease(seg(t, 0, 0.16)) : 1;
    fadeProt(mix(GHOST, 1, here));

    // ---- what leaves the far end: short peptides, which other enzymes cut down to single amino acids
    // The chain does not stop in the chamber: as each length of it reaches the middle it is cut off as a peptide, and the
    // peptide keeps moving, along the second half of the barrel and out of the far end. One clock runs through both stages.
    const g = i === 3 ? pulled : i === 4 ? 1 + 1.55 * t : 0;
    const cutAt = (k) => 0.5 + 0.04 * k;                               // when, in the last stage, peptide k is cut up
    peptides.forEach((m, k) => {
      const w = g - (0.622 + (k + 1) / PEP_N) / 1.75;                  // since this length of chain reached the middle
      const inside = clamp01(w / 0.4), out = ease(clamp01((w - 0.4) / 0.35));
      m.visible = w > 0 && !(i === 4 && t >= cutAt(k));
      const x0 = mix(BARREL + 0.1, LEAVE + 0.06, inside), y0 = (k % 2 ? 0.03 : -0.03) * Math.sin(Math.PI * inside);
      m.position.set(mix(x0, PEP_TO[k][0], out), mix(y0, PEP_TO[k][1], out), 0.03);
      m.rotation.z = (k * 1.1 + 0.4) * out;
      m.scale.setScalar(1);
    });
    // each peptide is cut into amino acids, which drift apart in all directions
    aminos.forEach((m, k) => {
      const p = Math.floor(k / 3), along = (k % 3) - 1, a = p * 1.1 + 0.4;
      const loose = i === 4 ? ease(seg(t, cutAt(p) + 0.02, cutAt(p) + 0.36)) : 0;
      const h = k * 2.399 + 0.7, r = 0.1 + 0.11 * ((k * 0.618) % 1);
      const tx = Math.max(LEAVE + 0.1, PEP_TO[p][0] + Math.cos(h) * r), ty = PEP_TO[p][1] + Math.sin(h) * r;
      m.visible = i === 4 && t >= cutAt(p);
      m.position.set(mix(PEP_TO[p][0] + along * Math.cos(a) * 0.08, tx, loose) + 0.012 * loose * Math.sin(time * 1.3 + k * 1.7),
        mix(PEP_TO[p][1] + along * Math.sin(a) * 0.08, ty, loose) + 0.012 * loose * Math.cos(time * 1.1 + k * 2.3), 0.03);
      m.scale.setScalar(0.042);
    });

    // ---- where the name tags point
    const tip = N - 1, c0 = clamps[0];
    mark(markers.ribo, i === 0, RIBO[0] - 0.22, RIBO[1] + 0.12, 0.2);
    mark(markers.mrna, i === 0, RIBO[0] + 0.5, RIBO[1] + 0.3, 0);
    mark(markers.chain, i === 0 && t > 0.12 && t < 0.66, mix(EXIT[0], hero.pts[0], 0.5), mix(EXIT[1], hero.pts[1], 0.5) - 0.05, 0);
    mark(markers.good, i === 0, GOOD[0] + 0.24, GOOD[1] - 0.16, 0.1);
    mark(markers.bad, (i === 0 && t > 0.93) || (i === 2 && t < 0.2), mid[0] - 0.2, mid[1] - 0.3, 0.1);
    mark(markers.sticky, i === 0 && t > 0.93, mid[0] + MIS[Math.round(0.5 * tip)][0], mid[1] + MIS[Math.round(0.5 * tip)][1], 0.1);
    mark(markers.chap, i === 1 && come > 0.6 && away < 0.4, c0.g.position.x + c0.out[0] * 0.55, c0.g.position.y + c0.out[1] * 0.55, 0.1);
    mark(markers.atp, atps[0].visible, atps[0].position.x, atps[0].position.y, atps[0].position.z);
    mark(markers.still, i === 1 && t > 0.9, mid[0] - 0.2, mid[1] - 0.3, 0.1);
    mark(markers.ligase, i === 2 && docked > 0.6 && undock < 0.4, lx - 0.1, ly + 0.2, 0.1);
    mark(markers.ub, i === 2 && t > 0.5, ubs[UB_N - 1].position.x, ubs[UB_N - 1].position.y + UB_R, 0.05);
    mark(markers.barrel, here > 0.7, BARREL, 0.44 * SIZE, 0);
    mark(markers.cap, i === 3 && t > 0.18 && t < 0.5, ENTRY + 0.14, -0.28 * SIZE, 0);
    mark(markers.free, (i === 3 && t > 0.46) || i === 4, UB_FREE[1][0], UB_FREE[1][1] + UB_R, 0.05);
    mark(markers.unfold, i === 3 && pulled > 0.28 && pulled < 0.9, mid[0] + 0.12, -0.34, 0.05);
    mark(markers.pep, i === 4 && t > 0.04 && t < 0.5, peptides[0].position.x, peptides[0].position.y, 0.05);
    mark(markers.amino, i === 4 && t > 0.8, PEP_TO[4][0], PEP_TO[4][1] - 0.06, 0.05);
    // each tag keeps clear of the thing it names
    keepOut(markers.ribo, RIBO[0], RIBO[1] + 0.1, 0.42);
    keepOut(markers.good, GOOD[0], GOOD[1], 0.36);
    for (const k of ['bad', 'sticky', 'still']) keepOut(markers[k], mid[0], mid[1], 0.42);
    keepOut(markers.chap, c0.g.position.x + c0.out[0] * 0.3, c0.g.position.y + c0.out[1] * 0.3, 0.38);
    keepOut(markers.ligase, lx, ly, 0.3);
    keepOut(markers.barrel, BARREL, 0, 0.5 * SIZE);
    keepOut(markers.cap, ENTRY + 0.14, 0, 0.4);
    keepOut(markers.unfold, mid[0] + 0.3, 0.1, 0.5);
    keepOut(markers.amino, PEP_TO[4][0], PEP_TO[4][1], 0.2);
    keepOut(markers.pep, peptides[0].position.x, peptides[0].position.y, 0.16);
  }

  return { group, update, markers };
}
