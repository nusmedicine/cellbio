// Apoptosis (programmed cell death) by the intrinsic route, on a simplified cell like the one used for cell division:
// a see-through cell with a nucleus and three mitochondria, so that the cell itself can shrink, bleb and break up.
//   0 damage is detected          1 a mitochondrion lets out cytochrome c     2 the apoptosome forms
//   3 caspases switch each other on, and cut   4 the cell is taken apart      5 the pieces are eaten
// (Stages 1 and 2 also have a magnified view each: see pathways.js. Their timings there match the ones here.)
import * as THREE from 'three';
import { ease, seg, mix, createKit, DIVISION_COLORS } from './divkit.js';
import { moleculeGeometry } from './molecules.js';

const V3 = THREE.Vector3;

// How long each stage lasts, in seconds.
export const APOPTOSIS_SECONDS = [9, 10, 11, 12, 12, 15];

export function createApoptosis() {
  const C = DIVISION_COLORS;
  const group = new THREE.Group();
  group.visible = false;
  const { solid, add, envMat, marker, keepOut, mark, N, tangle, thread, skin: wrapThread } = createKit(group, 777);
  const skinMat = (color = C.membrane, opacity = 0.26) => new THREE.MeshPhysicalMaterial({
    color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, roughness: 0.35, clearcoat: 0.6,
  });
  let seed = 4242;
  const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

  // ---------- Sizes and places ----------
  const R0 = 4.6, R1 = 3.7;                         // the cell, and the cell once it has shrunk
  const NUC = new V3(-1.1, 0.35, 0), NUC_R = 1.85;
  const HERO = new V3(2.2, -0.75, 0.5);             // the mitochondrion that is followed
  const WHEEL = new V3(1.0, 1.65, 0.9), WHEEL_R = 0.68;
  const EATER_R = 4.3, EATER_AT = new V3(6.3, 0, 0);     // close enough to touch the nearest pieces

  // ---------- A sphere whose surface can be pushed out in places: used for the cell (blebs) and the phagocyte (its reach) ----------
  const bumpy = (material, order, wide = 72, high = 48) => {
    const geo = new THREE.SphereGeometry(1, wide, high);
    const unit = geo.attributes.position.array.slice();   // the direction of each point
    geo.attributes.position.setUsage(THREE.DynamicDrawUsage);
    const mesh = add(geo, material);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    // bumps: [{ dir, amp, width }]; the surface is pushed out by amp (as a share of R) at dir, falling away over `width`.
    // A bump with `rad` instead wraps a ball: see below.
    const shape = (R, bumps) => {
      const pos = geo.attributes.position.array;
      for (let i = 0; i < unit.length; i += 3) {
        const x = unit[i], y = unit[i + 1], z = unit[i + 2];
        let push = 0;
        for (let k = 0; k < bumps.length; k++) {
          const b = bumps[k];
          const c = x * b.dir.x + y * b.dir.y + z * b.dir.z;
          if (b.amp > 0.001) push = Math.max(push, b.amp * Math.exp(-(1 - c) / b.width));
          else if (b.rad > 0 && c > 0) {
            // wrapping a ball of radius `rad` whose centre is `far` away (both as shares of R): the surface lies over the far
            // side of the ball where the membrane has got that far (`front`), and against its near side where it has not
            const off = b.far * b.far * (1 - c * c);
            if (off < b.rad * b.rad) {
              const root = Math.sqrt(b.rad * b.rad - off), top = b.far * c + root;
              push = Math.max(push, (top <= b.front ? top : b.far * c - root) - 1);
            }
          }
        }
        const r = R * (1 + push);
        pos[i] = x * r; pos[i + 1] = y * r; pos[i + 2] = z * r;
      }
      geo.attributes.position.needsUpdate = true;
      geo.computeVertexNormals();
    };
    return { mesh, shape };
  };

  // ---------- Plasma membrane, and the pieces the cell ends as ----------
  const skin = bumpy(skinMat(), 5);
  // where the blebs push out: round the edge as seen from the front, and a few towards the viewer
  const BLEBS = [20, 62, 105, 150, 198, 242, 290, 335].map((deg, k) => {
    const a = (deg * Math.PI) / 180;
    return { dir: new V3(Math.cos(a), Math.sin(a), k % 3 === 1 ? 0.45 : k % 3 === 2 ? -0.3 : 0.1).normalize(), amp: 0, width: 0.075 };
  });
  const ball = new THREE.SphereGeometry(1, 32, 24);
  // one piece from each bleb; once free, they settle into a clump. CLUMP: where each ends up.
  const CLUMP = [[1.75, 0.55, 0.1], [0.35, 1.95, -0.2], [-1.55, 1.35, 0.25], [-2.3, -0.35, -0.1], [-1.0, -1.9, 0.2], [0.75, -1.85, -0.15], [2.3, -1.3, 0.3], [0.05, 0.05, 0.9]];
  const BODY_COLOR = new THREE.Color(C.membrane), DIGEST = new THREE.Color(0x9fc7a4);
  const bodies = BLEBS.map((b, k) => {
    const m = add(ball, skinMat());
    m.renderOrder = 5;
    return { m, dir: b.dir, r: [1.05, 1.0, 1.1, 0.95, 1.05, 1.0, 0.95, 1.15][k], home: new V3(...CLUMP[k]), at: new V3(), size: 1, inner: 1 };
  });
  // "eat me": a lipid normally kept on the inner face of the membrane appears on the outside
  const flagGeo = new THREE.SphereGeometry(0.1, 10, 8);
  const flags = bodies.map(() => [0, 1, 2, 3].map(() => add(flagGeo, solid(0xff3fa4))));

  // ---------- Nucleus: an envelope, chromatin that condenses, and the fragments it breaks into ----------
  const envelope = add(new THREE.SphereGeometry(1, 40, 28), envMat());
  const chromatin = add(new THREE.SphereGeometry(1, 32, 24), new THREE.MeshStandardMaterial({ color: 0xb9a8ee, transparent: true, opacity: 0.3, roughness: 0.6, depthWrite: false }));
  const LOOSE = new THREE.Color(0xb9a8ee), DENSE = new THREE.Color(0x45288c);
  const fragments = [0, 1, 2, 3].map(() => add(ball, solid(0x45288c, { roughness: 0.6 })));
  // the DNA: loose threads of chromatin wandering through the nucleus, as in interphase. One is broken at the start;
  // all are cut to pieces by the end.
  const strandBox = new THREE.Group();
  group.add(strandBox);
  const strands = [[0.5, 0.3, 0.4], [-0.5, 0.4, -0.2], [0.3, -0.5, 0.2], [-0.4, -0.4, 0.1]].map((c, k) => {
    const th = thread(solid([0x8f6fe0, 0xa37be8, 0x7d62d6, 0x9a80ea][k], { roughness: 0.4 }));
    strandBox.add(th.mesh);
    tangle(new V3(...c)).forEach((v, n) => { th.pts[n * 3] = v.x; th.pts[n * 3 + 1] = v.y; th.pts[n * 3 + 2] = v.z; });
    return th;
  });
  let BREAK = 12;                                    // where the first thread breaks: the point on it nearest the viewer
  for (let n = 12; n < N - 12; n++) if (strands[0].pts[n * 3 + 2] > strands[0].pts[BREAK * 3 + 2]) BREAK = n;
  const breakAt = new V3();
  const spark = add(ball, new THREE.MeshBasicMaterial({ color: 0xfff06a, transparent: true, opacity: 0, depthWrite: false }));
  // what the caspases cut. The lamina: a mesh of protein under the nuclear envelope that holds the nucleus in shape
  const LAM_N = 10;
  const lamina = Array.from({ length: LAM_N }, (_, k) => {
    const m = add(new THREE.TorusGeometry(NUC_R + 0.07, 0.055, 8, 14, (Math.PI * 2 / LAM_N) * 0.82), solid(0x5d7fa8));
    m.userData.a = (k / LAM_N) * Math.PI * 2;
    return m;
  });
  // and the cytoskeleton: filaments that hold the cell in shape
  const beamGeo = new THREE.CylinderGeometry(0.045, 0.045, 1, 8).rotateZ(Math.PI / 2);
  const FIL = [[-3.3, 2.6, 0.9, 3.9], [1.8, 3.6, 4.1, 0.9], [3.9, -1.9, 1.3, -4.0], [-1.2, -4.1, -3.9, -1.6], [-4.2, 0.6, -2.4, 3.3], [2.9, 2.2, 4.3, -0.7]]
    .map(([x0, y0, x1, y1]) => {
      const a = new V3(x0, y0, 0.3), b = new V3(x1, y1, 0.3), mid = a.clone().lerp(b, 0.5), len = a.distanceTo(b), turn = Math.atan2(y1 - y0, x1 - x0);
      const halves = [-1, 1].map(() => { const m = add(beamGeo, solid(0x7f9a6a)); m.rotation.z = turn; return m; });
      return { mid, len, turn, halves };
    });

  // ---------- Mitochondria ----------
  // Each is see-through, so that the folds of its inner membrane (cristae) show inside.
  const mitoShell = new THREE.CapsuleGeometry(0.42, 1.3, 6, 16).rotateZ(Math.PI / 2);
  const cristaGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.07, 20).rotateZ(Math.PI / 2);
  const makeMito = () => {
    const g = new THREE.Group();
    group.add(g);
    [-0.7, -0.42, -0.14, 0.14, 0.42, 0.7].forEach((x, n) => {
      const m = new THREE.Mesh(cristaGeo, solid(0xb9512a, { roughness: 0.6 }));
      m.position.set(x, n % 2 ? 0.1 : -0.1, 0);
      g.add(m);
    });
    const shell = new THREE.Mesh(mitoShell, new THREE.MeshPhysicalMaterial({ color: 0xee8a5e, transparent: true, opacity: 0.45, depthWrite: false, roughness: 0.35, clearcoat: 0.5 }));
    shell.renderOrder = 3;
    g.add(shell);
    return g;
  };
  const MITO_AT = [HERO, new V3(0.6, 2.95, -0.4), new V3(-0.4, -2.9, 0.3)], MITO_TURN = [0.35, -0.5, 0.2];
  const mitos = MITO_AT.map((at, k) => { const m = makeMito(); m.rotation.z = MITO_TURN[k]; return m; });
  const along = (f, lift = 0) => new V3(HERO.x + Math.cos(MITO_TURN[0]) * f - Math.sin(MITO_TURN[0]) * lift, HERO.y + Math.sin(MITO_TURN[0]) * f + Math.cos(MITO_TURN[0]) * lift, HERO.z + 0.3);
  // guard proteins are anchored in the outer membrane, where they hold the pore proteins in check
  const GUARD_AT = [-0.75, -0.25, 0.25, 0.75].map((f) => along(f, 0.5));
  const guards = GUARD_AT.map(() => add(new THREE.SphereGeometry(0.19, 14, 10), solid(0x2fa7a0)));
  const GUARD_ON = new THREE.Color(0x2fa7a0), GUARD_OFF = new THREE.Color(0x8a8f98);
  const PORE_AT = [-0.5, 0, 0.5].map((f) => along(f, 0.45));
  const pores = PORE_AT.map(() => add(new THREE.TorusGeometry(0.19, 0.075, 8, 20).rotateX(Math.PI / 2), solid(0x7a1f2b)));
  // the damage signal: proteins that travel from the nucleus to the mitochondrion
  const signals = [0, 1, 2, 3].map(() => add(new THREE.OctahedronGeometry(0.2), solid(0xff5a3c)));

  // ---------- Cytochrome c, the apoptosome and the caspases ----------
  const CYT_N = 12;
  // Cytochrome c and the caspases have their real shapes (see molecules.js), drawn far larger than life.
  const cytGeo = moleculeGeometry('cytc', 0.0105);
  const cytc = Array.from({ length: CYT_N }, (_, k) => { const m = add(cytGeo, solid(0xffffff, { vertexColors: true })); m.rotation.set(k * 1.3, k * 2.1, k * 0.7); return m; });
  const CYT_OUT = cytc.map(() => new V3(HERO.x - 0.2 + (rand() - 0.5) * 2.6, HERO.y + 1.0 + rand() * 1.6, HERO.z + 0.2 + (rand() - 0.5) * 1.0));
  // seven adaptor proteins each take a cytochrome c, and together make a wheel
  const ARM_N = 7, ARM_LEN = 0.42;
  const arms = Array.from({ length: ARM_N }, () => add(new THREE.CapsuleGeometry(0.14, 0.44, 4, 10), solid(0x3f8fb5)));
  const ARM_FREE = arms.map((_, k) => new V3(WHEEL.x + Math.cos(k * 0.9 + 0.4) * (1.3 + 0.5 * rand()), WHEEL.y - 0.2 + Math.sin(k * 0.9 + 0.4) * (0.95 + 0.4 * rand()), WHEEL.z + (rand() - 0.5) * 0.8));
  const ARM_TURN = arms.map(() => rand() * Math.PI);
  // caspases: enzymes that wait, switched off, until another caspase switches them on
  const OFF = new THREE.Color(0x9aa0a8), ON = new THREE.Color(0xff9a1f);
  // the two that start the cascade are caspase-9; the many they switch on are executioner caspases (caspase-7 is drawn)
  const startGeo = moleculeGeometry('caspase9', 0.0095), caspGeo = moleculeGeometry('caspase7', 0.0095);
  const starters = [0, 1].map(() => add(startGeo, solid(0x9aa0a8, { vertexColors: true })));
  const KILL_N = 12;
  const killers = Array.from({ length: KILL_N }, () => add(caspGeo, solid(0x9aa0a8, { vertexColors: true })));
  const KILL_WAIT = killers.map((_, k) => { const a = k * 2.4, r = 1.7 + 1.8 * rand(); return new V3(0.6 + Math.cos(a) * r, Math.sin(a) * r * 0.95, (rand() - 0.5) * 1.6); });
  // where each goes to cut: every other one to the lamina round the nucleus, the rest to a filament of the cytoskeleton
  const KILL_GO = killers.map((_, k) => {
    if (k % 2 === 0) { const a = lamina[(k + 1) % LAM_N].userData.a + 0.25; return new V3(NUC.x + Math.cos(a) * (NUC_R + 0.25), NUC.y + Math.sin(a) * (NUC_R + 0.25), 0.4); }
    return FIL[(k - 1) / 2].mid.clone().add(new V3(0, 0, 0.25));
  });
  const KILL_ORDER = killers.map((_, k) => KILL_WAIT[k].distanceTo(WHEEL)).map((d, k, all) => all.filter((e) => e < d).length);   // nearest the wheel first

  // ---------- The phagocyte that eats the pieces ----------
  const eater = bumpy(skinMat(0x8fb6d9, 0.3), 6);
  const eaterNucleus = add(ball, solid(0x4a6fa8, { roughness: 0.6 }));
  const lysosomes = bodies.map(() => add(ball, solid(0x3fae7a, { roughness: 0.5 })));
  // where each piece ends up inside the phagocyte
  const INSIDE = [[-1.7, 1.5], [-0.3, 2.5], [-2.6, 0.2], [-1.1, 0.3], [0.5, 1.1], [-1.8, -1.6], [-0.3, -1.3], [0.7, -2.7]];
  const EAT_ORDER = bodies.map((b, k) => k).sort((a, b) => CLUMP[b][0] - CLUMP[a][0]);   // the nearest piece first
  const reach = bodies.map(() => ({ dir: new V3(1, 0, 0), amp: 0, width: 0.05 }));

  const markers = {
    nucleus: marker(), damage: marker(), signal: marker(), guard: marker(), mito: marker(), pore: marker(), cytc: marker(), adaptor: marker(),
    wheel: marker(), off: marker(), on: marker(), lamina: marker(), filament: marker(), cut: marker(), chromatin: marker(), bleb: marker(),
    body: marker(), flag: marker(), eater: marker(), cup: marker(), phagosome: marker(), lysosome: marker(),
  };

  const p = new V3(), q = new V3(), eatAt = new V3();
  function update(i, t, time) {
    // how far each change has gone
    let broken = 0, sent = 0, guarded = 1, opened = 0, spilled = 0, bound = 0, wheel = 0, started = 0, cascade = 0, moved = 0, cut = 0,
      dense = 0, shrunk = 0, bleb = 0, shattered = 0, split = 0, flagged = 0, arrive = 0, cleared = 0;
    if (i >= 1) { broken = sent = 1; guarded = 0; }
    if (i >= 2) opened = spilled = 1;
    if (i >= 3) bound = wheel = started = 1;
    if (i >= 4) { cascade = moved = cut = 1; dense = 0.45; }
    if (i >= 5) { dense = shrunk = bleb = shattered = split = flagged = cleared = 1; }
    if (i === 0) { broken = ease(seg(t, 0.08, 0.3)); sent = ease(seg(t, 0.4, 0.82)); guarded = 1 - seg(t, 0.84, 0.97); }
    else if (i === 1) { opened = ease(seg(t, 0.06, 0.32)); spilled = seg(t, 0.36, 0.95); }
    else if (i === 2) { bound = ease(seg(t, 0.05, 0.34)); wheel = ease(seg(t, 0.42, 0.72)); started = seg(t, 0.78, 0.96); }
    else if (i === 3) { cascade = seg(t, 0.05, 0.42); moved = ease(seg(t, 0.46, 0.68)); cut = ease(seg(t, 0.72, 0.9)); dense = 0.45 * ease(seg(t, 0.86, 1)); }
    else if (i === 4) {
      cleared = ease(seg(t, 0, 0.25)); shrunk = ease(seg(t, 0.03, 0.45)); bleb = ease(seg(t, 0.15, 0.6)); dense = 0.45 + 0.55 * ease(seg(t, 0, 0.35));
      shattered = ease(seg(t, 0.4, 0.66)); split = ease(seg(t, 0.66, 0.92)); flagged = seg(t, 0.84, 0.98);
    } else if (i === 5) arrive = ease(seg(t, 0, 0.2));
    const R = mix(R0, R1, shrunk);

    // the cell, with its blebs
    skin.mesh.visible = split < 0.98;
    if (skin.mesh.visible) {
      BLEBS.forEach((b, k) => { b.amp = bleb * (0.2 + 0.07 * Math.sin(time * 1.8 + k * 2.1)); });   // broad, rounded bulges that swell and sink
      skin.shape(R, BLEBS);
      skin.mesh.material.opacity = 0.26 * (1 - split);
    }

    // the pieces: each leaves from its bleb and settles into the clump. Then the phagocyte takes them one at a time:
    // it reaches a cup of membrane round the piece, draws it in, and a lysosome joins it and digests what is inside.
    eatAt.copy(EATER_AT).lerp(q.set(14.5, 0.4, 0), 1 - arrive);
    let cupOf = -1, heldOf = -1, lysOf = -1;
    bodies.forEach((b, k) => {
      const turn = EAT_ORDER.indexOf(k), start = 0.2 + turn * 0.082;
      const e = i === 5 ? seg(t, start, start + 0.24) : 0;                 // being taken in
      const reachOut = ease(seg(e, 0, 0.42)), pull = ease(seg(e, 0.42, 1));
      const digest = i === 5 ? seg(t, start + 0.27, start + 0.5) : 0;      // a lysosome arrives and the contents are broken down
      b.m.visible = split > 0.02;
      b.at.copy(b.dir).multiplyScalar(R * 0.8).lerp(b.home, ease(seg(split, 0.25, 1)));
      q.set(eatAt.x + INSIDE[turn][0], eatAt.y + INSIDE[turn][1], 0.2 * ((turn % 3) - 1));
      b.at.lerp(q, pull);
      b.size = b.r * mix(0.55, 1, split) * (1 - 0.18 * pull) * (1 - 0.55 * ease(digest));
      b.m.position.copy(b.at);
      b.m.scale.setScalar(b.size);
      b.m.material.opacity = mix(0.34 * split, 0.55, pull) * (1 - 0.35 * digest);
      b.m.material.color.copy(BODY_COLOR).lerp(DIGEST, 0.7 * ease(digest));
      b.inner = 1 - 0.85 * ease(seg(digest, 0.2, 1));                      // what is inside it shrinks away as it is digested
      flags[k].forEach((f, n) => {
        f.visible = flagged > 0.05 && pull < 0.25;
        const a = n * 1.7 + k;
        f.position.copy(b.at).addScaledVector(q.set(Math.cos(a) * 0.7, Math.sin(a) * 0.7, 0.6).normalize(), b.size);
        f.scale.setScalar(flagged * (1 - seg(pull, 0, 0.25)));
      });
      // the cup: the phagocyte's surface is pushed out far enough to wrap the piece, for as long as it is outside
      const away = p.copy(b.at).sub(eatAt), far = away.length();
      reach[k].dir.copy(away).normalize();
      reach[k].amp = i === 5 ? Math.max((far + b.size * 1.12) / EATER_R - 1, 0) * reachOut : 0;
      const half = Math.atan2(b.size * 1.25, far);
      reach[k].width = Math.max((half * half) / 2 / 0.25, 0.01);
      if (reachOut > 0.15 && pull < 0.35) cupOf = k;
      if (pull > 0.9 && digest < 0.05 && heldOf < 0) heldOf = k;
      // its lysosome
      const lys = lysosomes[k];
      lys.visible = i === 5 && digest < 0.55;
      p.set(eatAt.x + 1.5 + 0.7 * Math.cos(turn * 2.2), eatAt.y + 1.4 + 0.8 * Math.sin(turn * 1.7) - (turn % 2) * 2.6, 0.5);
      lys.position.copy(p).lerp(b.at, ease(seg(digest, 0, 0.4)));
      lys.scale.setScalar(0.3 * (1 - seg(digest, 0.35, 0.55)));
      if (digest > 0.05 && digest < 0.4) lysOf = k;
    });

    // nucleus
    const nucR = mix(NUC_R, 1.2, dense), whole = 1 - shattered;
    envelope.visible = chromatin.visible = whole > 0.03;
    envelope.position.copy(NUC); envelope.scale.setScalar(nucR * (0.6 + 0.4 * whole));
    envelope.material.opacity = 0.34 * whole;
    chromatin.position.copy(NUC); chromatin.scale.setScalar(mix(NUC_R * 0.88, 0.95, dense) * (0.5 + 0.5 * whole));
    chromatin.material.color.copy(LOOSE).lerp(DENSE, dense);
    chromatin.material.opacity = mix(0.3, 0.97, dense) * whole;
    fragments.forEach((m, k) => {
      const b = bodies[[2, 3, 4, 7][k]];
      m.visible = shattered > 0.03 && b.inner > 0.2;
      p.copy(NUC).add(q.set(Math.cos(k * 1.6) * 0.45, Math.sin(k * 1.6) * 0.45, 0));
      m.position.copy(p).lerp(b.at, ease(seg(shattered + split, 0.5, 1.8)));
      m.scale.setScalar(0.48 * Math.min(shattered * 2, 1) * (split > 0.5 ? (b.size / b.r) * b.inner : 1));
    });
    // DNA: one break at the start; cut into pieces by the caspases' work at the end
    const chopped = i === 3 ? cut : i > 3 ? 1 : 0, snapped = i === 0 ? broken : 1, drawnIn = mix(0.95, 0.5, dense);
    strandBox.visible = shattered < 0.03;
    strandBox.position.copy(NUC);
    strandBox.scale.setScalar(drawnIn);
    strands.forEach((th, k) => {
      for (let n = 0; n < N; n++) {
        const along = (n + k * 3) % 9, d = Math.min(along, 9 - along);
        let r = Math.min(n, N - 1 - n, 2) / 2;                                        // rounded ends
        r *= Math.min(Math.max(d + 1 - 2.8 * chopped, 0), 1);                         // a gap opens every few points along it
        if (k === 0) r *= Math.min(Math.max(Math.abs(n - BREAK) + 1 - 2.5 * snapped, 0), 1);
        th.rad[n] = 0.055 * r;
      }
      wrapThread(th);
    });
    breakAt.set(strands[0].pts[BREAK * 3], strands[0].pts[BREAK * 3 + 1], strands[0].pts[BREAK * 3 + 2]).multiplyScalar(drawnIn).add(NUC);
    const bang = i === 0 ? Math.sin(Math.PI * seg(t, 0.06, 0.34)) : 0;
    spark.visible = bang > 0.02;
    spark.position.copy(breakAt); spark.scale.setScalar(0.2 + 0.4 * bang); spark.material.opacity = 0.8 * bang;
    // the lamina and the cytoskeleton are shown while they are being cut
    const targets = i === 3 ? seg(t, 0.3, 0.44) : 0, gone = i === 3 ? cut : 1;
    lamina.forEach((m, k) => {
      m.visible = i === 3 && targets > 0.02 && gone < 0.98;
      const a = m.userData.a, out = 0.45 * gone;
      m.position.set(NUC.x + Math.cos(a + 0.26) * out, NUC.y + Math.sin(a + 0.26) * out, 0.05);
      m.rotation.z = a + gone * 0.5 * Math.sin(k * 2.3);
      m.scale.setScalar(targets * (1 - 0.5 * gone));
    });
    FIL.forEach((f) => f.halves.forEach((m, n) => {
      const s = n ? 1 : -1, apart = 0.22 * gone;
      m.visible = i === 3 && targets > 0.02 && gone < 0.98;
      m.position.set(f.mid.x + s * Math.cos(f.turn) * (f.len / 4 + apart), f.mid.y + s * Math.sin(f.turn) * (f.len / 4 + apart) - 0.25 * gone * (n ? 1 : -0.6), f.mid.z);
      m.rotation.z = f.turn + s * 0.25 * gone;
      m.scale.set((f.len / 2) * targets * (1 - 0.35 * gone), 1, 1);
    }));

    // mitochondria: each ends up inside one of the pieces
    mitos.forEach((m, k) => {
      const b = bodies[[0, 1, 5][k]];
      m.visible = split < 0.02 || b.inner > 0.2;
      m.position.copy(MITO_AT[k]).multiplyScalar(mix(1, 0.8, shrunk)).lerp(b.at, split);
      m.scale.setScalar(mix(1, 0.5, split) * (split > 0.5 ? (b.size / b.r) * b.inner : 1));
    });
    const inCell = cleared < 0.97;                                   // the molecules are followed only until the cell starts to come apart
    const fade = 1 - cleared;
    guards.forEach((m, k) => {
      m.visible = inCell && i <= 1;
      m.position.copy(GUARD_AT[k]);                                   // they stay in the membrane, but with a signal bound they no longer hold the pore proteins
      m.material.color.copy(GUARD_OFF).lerp(GUARD_ON, 0.4 + 0.6 * guarded);
      m.scale.setScalar(fade);
    });
    signals.forEach((m, k) => {
      const f = ease(seg(sent, k * 0.08, 0.76 + k * 0.08));
      m.visible = inCell && i <= 1 && broken > 0.6;
      m.position.copy(p.set(NUC.x + 0.9, NUC.y + 0.2, 0.9)).lerp(GUARD_AT[k], f);
      m.position.y += 0.5 * Math.sin(Math.PI * f) + 0.34 * f;
      m.rotation.y = f < 1 ? time * 2 + k : 0;
      m.scale.setScalar(fade);
    });
    pores.forEach((m, k) => { m.visible = inCell && opened > 0.03; m.position.copy(PORE_AT[k]); m.scale.setScalar(opened * fade); });

    // cytochrome c: out through the pores, then seven are taken up by adaptor proteins
    const armTurn = (k) => mix(ARM_TURN[k], (k / ARM_N) * Math.PI * 2 + 0.2 - Math.PI / 2, wheel);
    const armAt = (k, out) => {
      const a = (k / ARM_N) * Math.PI * 2 + 0.2;
      return out.copy(ARM_FREE[k]).lerp(q.set(WHEEL.x + Math.cos(a) * WHEEL_R, WHEEL.y + Math.sin(a) * WHEEL_R, WHEEL.z), wheel);
    };
    arms.forEach((m, k) => { m.visible = inCell && i >= 2; armAt(k, m.position); m.rotation.z = armTurn(k); m.scale.setScalar(fade * (i === 2 ? seg(t, 0, 0.06) : 1)); });
    cytc.forEach((m, k) => {
      const f = ease(seg(spilled, (k / CYT_N) * 0.6, (k / CYT_N) * 0.6 + 0.4));
      m.visible = inCell && f > 0.01;
      m.position.copy(PORE_AT[k % 3]).lerp(CYT_OUT[k], f);
      if (k < ARM_N && bound > 0) {
        armAt(k, p);                                              // on the outer end of its adaptor, whichever way that points
        p.x -= Math.sin(armTurn(k)) * ARM_LEN; p.y += Math.cos(armTurn(k)) * ARM_LEN;
        m.position.lerp(p, bound);
      } else { m.position.x += 0.04 * Math.sin(time * 2.3 + k * 2); m.position.y += 0.04 * Math.cos(time * 1.9 + k * 3); }
      m.scale.setScalar(fade);
    });

    // caspases: two are switched on at the wheel; they switch on others, which switch on more
    starters.forEach((m, k) => {
      m.visible = inCell && i >= 2 && (wheel > 0.9 || i > 2);
      const lit = seg(started, 0.3 + 0.3 * k, 0.6 + 0.3 * k);
      p.set(WHEEL.x + (k ? 1.7 : -1.6), WHEEL.y + 1.3, WHEEL.z);
      m.position.copy(p).lerp(q.set(WHEEL.x + (k ? 0.17 : -0.17), WHEEL.y, WHEEL.z + 0.3), ease(seg(started, 0.3 * k, 0.3 + 0.3 * k)));
      if (i >= 3) m.position.lerp(KILL_WAIT[KILL_ORDER.indexOf(k)], ease(seg(cascade, 0, 0.3)));
      m.material.color.copy(OFF).lerp(ON, lit);
      m.rotation.z = time * (0.4 + 1.6 * lit) + k;
      m.scale.setScalar(fade * (1 + 0.35 * Math.sin(Math.PI * lit)));
    });
    killers.forEach((m, k) => {
      const lit = seg(cascade, 0.2 + 0.062 * KILL_ORDER[k], 0.28 + 0.062 * KILL_ORDER[k]);
      m.visible = inCell && i >= 2;
      m.position.copy(KILL_WAIT[k]).lerp(KILL_GO[k], moved);
      m.position.x += 0.04 * Math.sin(time * 1.7 + k); m.position.y += 0.04 * Math.cos(time * 2.1 + k * 2);
      m.material.color.copy(OFF).lerp(ON, lit);
      m.rotation.z = time * (0.4 + 1.6 * lit) + k;
      m.scale.setScalar(fade * (1 + 0.5 * Math.sin(Math.PI * lit)) * (i === 2 ? seg(t, 0, 0.1) : 1));
    });

    // the phagocyte
    eater.mesh.visible = eaterNucleus.visible = i === 5;
    if (i === 5) { eater.mesh.position.copy(eatAt); eater.shape(EATER_R, reach); }
    eaterNucleus.position.set(eatAt.x + 2.3, eatAt.y - 0.5, eatAt.z - 0.3); eaterNucleus.scale.set(1.15, 1.6, 1.1);

    // where the name tags point
    const b0 = bodies[1], last = KILL_ORDER.indexOf(KILL_N - 1), early = KILL_ORDER.indexOf(2);
    mark(markers.nucleus, i <= 2 || (i === 3 && t < 0.3), NUC.x, NUC.y + nucR, 0);
    mark(markers.damage, i === 0 && t > 0.05 && t < 0.5, breakAt.x, breakAt.y, breakAt.z);
    mark(markers.signal, i === 0 && signals[1].visible && sent > 0.1, signals[1].position.x, signals[1].position.y, signals[1].position.z);
    mark(markers.guard, i === 0, GUARD_AT[3].x, GUARD_AT[3].y, GUARD_AT[3].z);
    mark(markers.mito, i <= 2, along(-0.95).x, along(-0.95).y - 0.3, HERO.z);
    mark(markers.pore, i === 1 && opened > 0.5, PORE_AT[0].x, PORE_AT[0].y, PORE_AT[0].z);
    mark(markers.cytc, (i === 1 && spilled > 0.25) || (i === 2 && wheel < 0.5), cytc[9].position.x, cytc[9].position.y, cytc[9].position.z);
    mark(markers.adaptor, i === 2 && t > 0.06 && wheel < 0.5, arms[5].position.x, arms[5].position.y, arms[5].position.z);
    mark(markers.wheel, (i === 2 && wheel >= 0.5) || (i === 3 && t < 0.45), WHEEL.x, WHEEL.y + WHEEL_R + 0.45, WHEEL.z);
    mark(markers.off, (i === 2 && t > 0.12 && started < 0.5) || (i === 3 && cascade < 0.5), killers[last].position.x, killers[last].position.y, 0);
    mark(markers.on, (i === 2 && started >= 0.5) || (i === 3 && cascade > 0.1 && moved < 0.5), i === 2 ? starters[0].position.x : killers[early].position.x, i === 2 ? starters[0].position.y : killers[early].position.y, 0.3);
    mark(markers.lamina, i === 3 && targets > 0.5 && gone < 0.9, NUC.x - NUC_R * 0.72, NUC.y - NUC_R * 0.72, 0);
    mark(markers.filament, i === 3 && targets > 0.5 && gone < 0.9, FIL[2].mid.x + 0.9, FIL[2].mid.y + 0.75, 0.3);
    mark(markers.cut, i === 3 && cut > 0.3 && dense < 0.3, breakAt.x, breakAt.y, breakAt.z);
    mark(markers.chromatin, (i === 3 && dense > 0.25) || (i === 4 && shattered < 0.3), NUC.x, NUC.y, 0);
    mark(markers.bleb, i === 4 && bleb > 0.6 && split < 0.4, BLEBS[1].dir.x * R * 1.2, BLEBS[1].dir.y * R * 1.2, BLEBS[1].dir.z * R * 1.2);
    mark(markers.body, (i === 4 && split > 0.7) || (i === 5 && t < 0.2), b0.at.x, b0.at.y + b0.size, b0.at.z);
    mark(markers.flag, i === 4 && flagged > 0.6, flags[3][0].position.x, flags[3][0].position.y, flags[3][0].position.z);
    mark(markers.eater, i === 5 && arrive > 0.5, eatAt.x + 1.6, eatAt.y + EATER_R, 0);
    mark(markers.cup, cupOf >= 0, cupOf >= 0 ? bodies[cupOf].at.x : 0, cupOf >= 0 ? bodies[cupOf].at.y - bodies[cupOf].size * 1.15 : 0, 0);
    mark(markers.phagosome, heldOf >= 0 && cupOf < 0, heldOf >= 0 ? bodies[heldOf].at.x : 0, heldOf >= 0 ? bodies[heldOf].at.y + bodies[heldOf].size : 0, 0.3);
    mark(markers.lysosome, lysOf >= 0, lysOf >= 0 ? lysosomes[lysOf].position.x : 0, lysOf >= 0 ? lysosomes[lysOf].position.y : 0, 0.5);
    keepOut(markers.nucleus, NUC.x, NUC.y, nucR + 0.1);
    keepOut(markers.damage, NUC.x, NUC.y, NUC_R + 0.1);
    keepOut(markers.cut, NUC.x, NUC.y, NUC_R + 0.15);
    keepOut(markers.lamina, NUC.x, NUC.y, NUC_R + 0.25);
    keepOut(markers.chromatin, NUC.x, NUC.y, nucR + 0.15);
    keepOut(markers.mito, HERO.x, HERO.y, 1.3);
    keepOut(markers.guard, HERO.x, HERO.y, 1.3);
    keepOut(markers.pore, HERO.x, HERO.y, 1.3);
    keepOut(markers.wheel, WHEEL.x, WHEEL.y, WHEEL_R + 0.6);
    keepOut(markers.body, b0.at.x, b0.at.y, b0.size + 0.1);
    keepOut(markers.eater, eatAt.x, eatAt.y, EATER_R + 0.1);
  }

  return { group, update, markers };
}
