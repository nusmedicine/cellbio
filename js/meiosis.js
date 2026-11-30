// Meiosis, on the same simplified cell as mitosis (see division.js): four chromosomes, a long pair and a short pair.
// The first division is left-right, and separates the two members of each pair.
// The second is up-down in each of the two cells, and separates sister chromatids. Four cells result, in a block of 2 x 2.
import * as THREE from 'three';
import { ease, seg, mix, arm, outline, createKit, DIVISION_COLORS } from './divkit.js';

const V3 = THREE.Vector3;

// How long each stage lasts, in seconds.
export const MEIOSIS_SECONDS = [7, 9, 10, 7, 8, 9, 9, 7, 8, 10];

export function createMeiosis() {
  const C = DIVISION_COLORS;
  const group = new THREE.Group();
  group.visible = false;
  const { solid, add, cellSurface, envMat, N, tangle, thread, paint, skin, curve, beamMat, beamPool, marker, keepOut, mark } = createKit(group, 4711);

  // ---------- Sizes ----------
  const R0 = 4.6, R1 = 3.65, R2 = 2.9;          // radius of the parent cell, of each cell after the first division, and after the second
  const A1 = 3.9, A2 = 3.05;                    // how far the cells' centres end up from the middle, left-right and up-down
  const NUC = 2.0, NUC1 = 1.7, NUC2 = 1.4;    // radius of the nucleus at each of those times
  const POLE = 3.2, POLE2 = 2.3;                // how far the spindle poles are from the middle of their cell
  const HALF = 0.38, HELD = 0.46;               // half the distance between the two members of a pair: lying together, and held apart on the spindle

  // ---------- Plasma membranes, and the rings that pinch them ----------
  const first = cellSurface();
  const second = [-1, 1].map((h) => { const c = cellSurface(); c.mesh.rotation.z = Math.PI / 2; c.mesh.position.x = h * A1; return c; });
  const ring1 = add(new THREE.TorusGeometry(1, 0.02, 12, 72).rotateY(Math.PI / 2), solid(C.ring));
  const ring2 = [-1, 1].map((h) => { const m = add(new THREE.TorusGeometry(1, 0.02, 12, 72).rotateX(Math.PI / 2), solid(C.ring)); m.position.x = h * A1; return m; });

  // ---------- Nuclear envelopes ----------
  const env0 = add(new THREE.SphereGeometry(NUC, 48, 32), envMat());
  const env1 = [-1, 1].map(() => add(new THREE.SphereGeometry(NUC1, 40, 28), envMat()));
  const env2 = [0, 1, 2, 3].map(() => add(new THREE.SphereGeometry(NUC2, 36, 24), envMat()));
  const pieceGeo = new THREE.SphereGeometry(1, 12, 8);
  const pieces = Array.from({ length: 16 }, (_, k) => {
    const y = 1 - (k / 15) * 2, r = Math.sqrt(1 - y * y), th = k * 2.4;
    const m = add(pieceGeo, envMat());
    m.userData.dir = new V3(Math.cos(th) * r, y, Math.sin(th) * r);
    m.scale.set(0.34, 0.34, 0.07);
    m.lookAt(m.userData.dir);
    return m;
  });

  // ---------- Chromosomes ----------
  // side: which way a chromosome goes at the first division. The long pair and the short pair are set opposite ways round,
  //       so each cell gets one chromosome from each parent (independent assortment).
  // flip: which way its two sister chromatids go at the second division.
  const MUM = new THREE.Color(C.maternal), DAD = new THREE.Color(C.paternal);
  const SPEC = [
    { len: 1.35, waist: 0.47, own: MUM, other: DAD, pair: 0, hom: 1, side: -1, flip: 1, chiasma: 0.68 },
    { len: 1.35, waist: 0.47, own: DAD, other: MUM, pair: 0, hom: 0, side: 1, flip: 1, chiasma: 0.68 },
    { len: 0.9, waist: 0.35, own: MUM, other: DAD, pair: 1, hom: 3, side: 1, flip: -1, chiasma: 0.68 },
    { len: 0.9, waist: 0.35, own: DAD, other: MUM, pair: 1, hom: 2, side: -1, flip: -1, chiasma: 0.68 },
  ];
  const LOOSE = [new V3(-0.75, 0.6, 0.25), new V3(0.65, 0.75, -0.3), new V3(0.55, -0.75, -0.2), new V3(-0.75, -0.5, 0.3)]; // where each sits in the nucleus
  const TURN = [0.6, -0.9, 1.2, -1.3];
  const PAIR = [new V3(-0.5, 0.6, 0.1), new V3(0.6, -0.7, -0.1)];     // where each pair comes together
  const PLATE = [new V3(0, 1.15, 0.1), new V3(0, -1.2, -0.1)];        // and where it lines up across the middle
  const OX = [-1.0, 1.0];                                           // long and short chromosome, side by side in a cell after the first division
  const SISTER = new V3(0.075, 0.055, 0.03);
  const chromosomes = SPEC.map((spec, k) => ({
    spec, ctr: new V3(), rot: 0,
    loose: tangle(LOOSE[k]),
    mid: Math.round(spec.waist * (N - 1)),
    threads: [-1, 1].map(() => thread(solid(0xffffff, { roughness: 0.35, vertexColors: true }), true)),
    kinetochores: [-1, 1].map(() => add(new THREE.SphereGeometry(0.09, 12, 8), solid(C.kinetochore))),
  }));

  // ---------- Centrosomes and spindles ----------
  const centrosomes = [0, 1].map(() => [0, 1].map(() => add(new THREE.SphereGeometry(0.17, 16, 12), solid(C.centrosome))));
  const fibres = Array.from({ length: 8 }, () => thread(beamMat.clone()));   // the curved fibres that run from pole to pole
  const pool = beamPool(34), beam = pool.beam;
  const spark = add(new THREE.SphereGeometry(0.2, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff2a8, transparent: true, opacity: 0, depthWrite: false }));

  const markers = {
    chromosome: marker(), sisters: marker(), envelope: marker(), centrosome: marker(), fibre: marker(), kinetochore: marker(),
    ring: marker(), maternal: marker(), paternal: marker(), pair: marker(), chiasma: marker(), mixed: marker(), haploid: marker(),
  };

  // ---------- The state of the cell at stage `i`, progress `t` ----------
  const pole1 = [new V3(), new V3()], pole2 = [[new V3(), new V3()], [new V3(), new V3()]];
  const p1 = new V3(), p2 = new V3(), p3 = new V3(), kin = new V3();
  const softness = (split) => 1.5 * Math.min(split * 5, 1) * Math.min((1 - split) * 14, 1);
  function update(i, t) {
    // how far each change has gone. First division:
    let copied = 0, dup = 0, tight = 0, paired = 0, cross = 0, swapped = 0, apart = 0, asters = 0, whole = 1, attach = 0, lined = 0,
      pulled = 0, reform = 0, settle = 0, shift = 0, spindle = 1;
    // second division:
    let gone = 0, dup2 = 0, asters2 = 0, turn2 = 0, attach2 = 0, pulled2 = 0, reform2 = 0, shift2 = 0, spindle2 = 0;
    if (i >= 1) copied = dup = 1;
    if (i >= 2) tight = paired = apart = asters = 1;
    if (i >= 3) { whole = 0; attach = swapped = 1; }
    if (i >= 4) lined = 1;
    if (i >= 5) pulled = 1;
    if (i >= 6) { reform = settle = 1; shift = A1; spindle = 0; spindle2 = 1; }
    if (i >= 7) gone = dup2 = asters2 = attach2 = 1;
    if (i >= 8) turn2 = 1;
    if (i >= 9) pulled2 = 1;
    if (i === 0) { copied = ease(seg(t, 0.15, 0.7)); dup = ease(seg(t, 0.55, 0.95)); }
    else if (i === 1) { tight = ease(seg(t, 0, 0.5)); paired = ease(seg(t, 0.4, 0.95)); apart = ease(seg(t, 0.3, 1)); asters = seg(t, 0.5, 0.95); }
    else if (i === 2) { cross = swapped = ease(seg(t, 0.24, 0.6)); whole = 1 - ease(seg(t, 0.6, 0.85)); attach = seg(t, 0.75, 1); }   // in step with the magnified view
    else if (i === 3) { cross = 1; lined = ease(seg(t, 0, 0.7)); }
    else if (i === 4) { pulled = ease(seg(t, 0.1, 0.85)); cross = 1 - ease(seg(pulled, 0, 0.3)); shift = 0.5 * ease(seg(t, 0.3, 1)); }
    else if (i === 5) { reform = ease(seg(t, 0.15, 0.55)); settle = ease(seg(t, 0.1, 0.7)); shift = 0.5 + (A1 - 0.5) * ease(seg(t, 0.15, 0.9)); spindle = 1 - ease(seg(t, 0.05, 0.5)); }
    else if (i === 6) { gone = ease(seg(t, 0, 0.4)); dup2 = ease(seg(t, 0.1, 0.8)); asters2 = seg(t, 0.45, 0.9); turn2 = 0.4 * ease(seg(t, 0.4, 1)); attach2 = seg(t, 0.6, 1); }
    else if (i === 7) { turn2 = 0.4 + 0.6 * ease(seg(t, 0, 0.7)); }
    else if (i === 8) { pulled2 = ease(seg(t, 0.1, 0.85)); shift2 = 0.4 * ease(seg(t, 0.3, 1)); }
    else if (i === 9) { reform2 = ease(seg(t, 0.15, 0.55)); shift2 = 0.4 + (A2 - 0.4) * ease(seg(t, 0.15, 0.9)); spindle2 = 1 - ease(seg(t, 0.05, 0.5)); }

    const split = Math.min(shift / A1, 1), split2 = Math.min(shift2 / A2, 1);   // 0 one cell, 1 two cells
    const Ra = mix(R0, R1, ease(split)), Rb = mix(R1, R2, ease(split2));
    // where each set of chromosomes, and each pole, sits: along x at the first division, along y at the second
    const setX = mix(POLE - 1.0, A1, split), poleX = setX + mix(1.0, 2.0, reform);     // the centrosome ends outside the new nucleus
    const setY = mix(POLE2 - 0.9, A2, split2), poleY = setY + mix(0.9, 1.7, reform2);
    const two = i >= 6;                                                          // already two cells

    // plasma membranes and the rings that pinch them
    const soft = softness(split), soft2 = softness(split2);
    first.mesh.visible = !two;
    if (!two) first.shape(Ra, shift, soft);
    second.forEach((c) => { c.mesh.visible = two; if (two) c.shape(Rb, shift2, soft2); });
    const waist = outline(0, Ra, shift, soft), waist2 = outline(0, Rb, shift2, soft2);
    ring1.visible = i === 5 && waist > 0.1 && shift > 0.7;
    ring1.scale.set(6, waist + 0.02, waist + 0.02);
    ring2.forEach((m) => { m.visible = i === 9 && waist2 > 0.1 && shift2 > 0.6; m.scale.set(waist2 + 0.02, 6, waist2 + 0.02); });

    // nuclear envelopes
    env0.visible = whole > 0.5;
    env0.material.opacity = 0.34 * Math.max(2 * whole - 1, 0);
    pieces.forEach((m) => {
      m.visible = whole > 0.02 && whole < 0.98;
      m.position.copy(m.userData.dir).multiplyScalar(NUC + (1 - whole) * 1.3);
      m.material.opacity = 0.7 * 4 * whole * (1 - whole);
    });
    env1.forEach((m, k) => {
      m.visible = reform * (1 - gone) > 0.02;
      m.position.x = (k ? 1 : -1) * setX;
      m.material.opacity = 0.34 * reform * (1 - gone);
    });
    env2.forEach((m, k) => {
      m.visible = reform2 > 0.02;
      m.position.set((k & 1 ? 1 : -1) * A1, (k & 2 ? 1 : -1) * setY, 0);
      m.material.opacity = 0.34 * reform2;
    });

    // centrosomes: one, then two that move to opposite sides; each is copied again before the second division
    for (let k = 0; k < 2; k++) {
      const s = k ? 1 : -1, around = (1 - apart) * (Math.PI / 2) * 0.94, out = mix(NUC + 0.35, i >= 4 ? poleX : POLE, apart);
      pole1[k].set(s * (Math.cos(around) * out + (1 - apart) * 0.02 * dup), Math.sin(around) * out, 0);
      if (apart === 0) pole1[k].x = s * 0.22 * dup;
      for (let v = 0; v < 2; v++) {
        const m = centrosomes[k][v];
        pole2[k][v].set(s * A1, (v ? 1 : -1) * poleY, 0);
        if (two) pole2[k][v].lerpVectors(pole1[k], pole2[k][v], dup2);
        m.visible = two ? (v === 0 || dup2 > 0.02) : (v === 0 && (k === 0 || dup > 0.02));
        m.position.copy(two ? pole2[k][v] : pole1[k]);
        m.scale.setScalar(two ? 1 : (k === 0 ? 1 : dup));
      }
    }

    // chromosomes: first where each one is and which way it is turned
    chromosomes.forEach((c, k) => {
      const sp = c.spec, h = sp.side;
      c.ctr.copy(LOOSE[k]);
      p1.copy(PAIR[sp.pair]); p1.x += h * HALF; c.ctr.lerp(p1, paired);
      p1.copy(PLATE[sp.pair]); p1.x += h * HELD; c.ctr.lerp(p1, lined);
      c.rot = TURN[k] * (1 - paired);
      if (pulled > 0) {
        c.ctr.x = h * mix(HELD, setX, pulled);
        p1.set(h * setX + OX[sp.pair] * 0.5, sp.pair ? -0.2 : 0.2, 0); c.ctr.lerp(p1, settle);
      }
      if (turn2 > 0) { p1.set(h * A1 + OX[sp.pair], 0, 0); c.ctr.lerp(p1, turn2); c.rot = sp.flip * (Math.PI / 2) * turn2; }
      // in its new nucleus each chromosome swings upright, so the two fit side by side
      if (reform2 > 0) { c.ctr.x = h * A1 + OX[sp.pair] * mix(1, 0.45, reform2); c.rot = sp.flip * (Math.PI / 2) * (1 - 0.8 * reform2); }
    });
    // then each chromatid
    pool.start();
    const big = 1 + 0.35 * settle;   // not to scale: from the first division on, the chromosomes are drawn larger, as the cells are smaller
    const thick = mix(0.04, 0.15, tight) * big, gap = thick * 0.6;
    const open = two ? mix(0.1, 0.26, Math.min(turn2 * 2.5, 1)) : mix(0.26, 0.1, paired);   // how far the arms of two sisters lean apart
    const lean = mix(open, -0.62 * (1 - 0.85 * reform2), ease(seg(pulled2, 0.03, 0.4)));           // a sister pulled away alone trails its arms
    const trail = 0.5 * ease(seg(pulled, 0.03, 0.4)) * (1 - settle);                        // both sisters trail together at the first division
    const sinL = Math.sin(lean), cosL = Math.cos(lean), sinT = Math.sin(trail);
    chromosomes.forEach((c, k) => {
      const sp = c.spec, h = sp.side, len = sp.len * big, fc = sp.waist;
      const D = chromosomes[sp.hom].ctr.x - c.ctr.x;         // across to the other member of the pair
      const cr = Math.cos(c.rot), sr = Math.sin(c.rot), ca = (sp.chiasma - fc) * len;
      c.threads.forEach((th, j) => {
        const s = j ? 1 : -1, inner = s === -h;               // the inner chromatid lies next to the other member of the pair
        const up = s * sp.flip;                               // which way this chromatid goes at the second division
        th.mesh.visible = j === 0 || copied > 0.02;
        for (let n = 0; n < N; n++) {
          const u = n / (N - 1), a = (u - fc) * len;
          const far = seg(u, sp.chiasma - 0.03, sp.chiasma + 0.03);   // beyond the point of crossing over
          // as a compact rod
          let lx = s * (gap + arm(a) * sinL) - h * arm(a) * sinT;
          const ly = a * cosL;
          // after crossing over, the end of an inner chromatid is joined to the other chromosome, and lies on its side
          if (inner && cross > 0) lx = mix(lx, D - lx, cross * ease(seg(a, ca - 0.2, ca + 0.2)));   // the two cross gently, as an X
          const cx = c.ctr.x + lx * cr - ly * sr, cy = c.ctr.y + lx * sr + ly * cr + up * setY * pulled2, cz = c.ctr.z;
          // as a loose thread; copying starts at several places along it and spreads
          const q = c.loose[n];
          const grown = j === 0 ? 1 : seg(copied * 1.2 - Math.abs(((u * 3) % 1) - 0.5) * 2, 0, 0.2);
          let tx = q.x, ty = q.y, tz = q.z;
          if (j === 1) { tx += SISTER.x * grown; ty += SISTER.y * grown; tz += SISTER.z * grown; }
          th.pts[n * 3] = mix(tx, cx, tight); th.pts[n * 3 + 1] = mix(ty, cy, tight); th.pts[n * 3 + 2] = mix(tz, cz, tight);
          const end = Math.min(Math.max((Math.abs(2 * u - 1) - 0.94) / 0.06, 0), 1);
          th.rad[n] = thick * Math.sqrt(1 - end * end) * (1 - (pulled2 > 0 ? 0.25 : 0.45) * tight * Math.exp(-(a / 0.13) * (a / 0.13))) * Math.min(grown * 2, 1);
          const f = inner ? swapped * far : 0;                // that end now carries the other parent's DNA
          paint(th, n, mix(sp.own.r, sp.other.r, f), mix(sp.own.g, sp.other.g, f), mix(sp.own.b, sp.other.b, f));
        }
        skin(th);
        th.mid.set(th.pts[c.mid * 3], th.pts[c.mid * 3 + 1], th.pts[c.mid * 3 + 2]);
        // kinetochores and the fibres that take hold of them
        const kc = c.kinetochores[j];
        kc.scale.setScalar(big);
        if (!two) {
          // first division: the two sisters act as one, and face the same pole
          kc.visible = s === h && attach > 0.02 && spindle > 0.3;
          kin.set(c.ctr.x + h * (gap + thick * 0.85), c.ctr.y, c.ctr.z);
          kc.position.copy(kin);
          if (kc.visible) { const from = pole1[h > 0 ? 1 : 0]; beam(from, p2.copy(from).lerp(kin, ease(seg(attach, 0.1 * k, 0.6 + 0.1 * k))), spindle); }
        } else {
          // second division: each sister faces its own pole, as in mitosis
          kc.visible = attach2 > 0.02 && spindle2 > 0.3;
          kin.copy(th.mid); kin.x += s * thick * 0.55 * cr; kin.y += s * thick * 0.55 * sr;
          kc.position.copy(kin);
          if (kc.visible) { const from = pole2[h > 0 ? 1 : 0][up > 0 ? 1 : 0]; beam(from, p2.copy(from).lerp(kin, ease(seg(attach2, 0.1 * k, 0.6 + 0.1 * k))), spindle2); }
        }
      });
    });
    // a flash where the chromatids break and rejoin
    const flash = i === 2 ? Math.sin(Math.PI * seg(t, 0.03, 0.4)) : 0;
    spark.visible = flash > 0.02;
    const c0 = chromosomes[0], crossY = c0.ctr.y + (c0.spec.chiasma - c0.spec.waist) * c0.spec.len;
    spark.position.set(PAIR[0].x, crossY, PAIR[0].z + 0.2);
    spark.material.opacity = 0.75 * flash;
    spark.scale.setScalar(0.7 + 0.8 * flash);

    // fibres from pole to pole, which reach past the middle and overlap, and short rays round each pole
    let f = 0;
    const grow = asters * apart * apart;
    if (!two && grow > 0.02 && spindle > 0.02) {
      const past = mix(0.85, 0.3, pulled) * (1 - 0.7 * reform);
      for (const [y, z] of [[2.8, 0.8], [-2.8, 0.8], [2.8, -0.8], [-2.8, -0.8]]) for (let k = 0; k < 2; k++) {
        const th = fibres[f++], s = k ? 1 : -1, top = y + s * 0.07 * Math.sign(y);
        th.mesh.visible = true;
        th.mesh.material.opacity = 0.5 * spindle;
        curve(th, pole1[k], p1.set(pole1[k].x * 0.3, top, z * 0.9), p3.set(-s * past, top, z), grow);
      }
      for (let k = 0; k < 2; k++) for (let a = 0; a < 5; a++) {
        const th = (k ? 0 : Math.PI) + (a - 2) * 0.5;
        beam(pole1[k], p2.set(pole1[k].x + Math.cos(th) * 0.7, pole1[k].y + Math.sin(th) * 0.7, (a % 2 ? 0.25 : -0.25)), spindle * asters * 0.6);
      }
    }
    if (two && asters2 > 0.02 && spindle2 > 0.02) {
      const past = mix(0.6, 0.2, pulled2) * (1 - 0.7 * reform2), grow2 = asters2 * dup2 * dup2;
      for (let k = 0; k < 2; k++) for (const side of [-1, 1]) for (let v = 0; v < 2; v++) {
        const th = fibres[f++], h = k ? 1 : -1, s = v ? 1 : -1, x = h * A1 + side * (2.05 + s * 0.07);
        th.mesh.visible = true;
        th.mesh.material.opacity = 0.5 * spindle2;
        curve(th, pole2[k][v], p1.set(x, pole2[k][v].y * 0.3, 0.3), p3.set(x, -s * past, 0.35), grow2);
      }
      for (let k = 0; k < 2; k++) for (let v = 0; v < 2; v++) for (let a = 0; a < 3; a++) {
        const th = (v ? 1 : -1) * (Math.PI / 2) + (a - 1) * 0.6, from = pole2[k][v];
        beam(from, p2.set(from.x + Math.cos(th) * 0.55, from.y + Math.sin(th) * 0.55, (a % 2 ? 0.2 : -0.2)), spindle2 * asters2 * 0.6);
      }
    }
    for (; f < fibres.length; f++) fibres[f].mesh.visible = false;
    pool.finish();

    // where the name tags point, and what they keep clear of
    const m0 = c0.threads[0].mid, pairAt = PAIR[0];
    const tetrad = paired > 0.5 && i <= 3;
    mark(markers.chromosome, i === 0 && copied < 0.5, m0.x, m0.y, m0.z);
    mark(markers.maternal, i === 0 && copied < 0.5, chromosomes[2].threads[0].mid.x, chromosomes[2].threads[0].mid.y, chromosomes[2].threads[0].mid.z);
    mark(markers.paternal, i === 0 && copied < 0.5, chromosomes[1].threads[0].mid.x, chromosomes[1].threads[0].mid.y, chromosomes[1].threads[0].mid.z);
    mark(markers.sisters, (copied >= 0.5 && !tetrad && i <= 1) || (i >= 5 && i <= 7), m0.x, m0.y, m0.z);
    mark(markers.pair, tetrad && !(i === 2 && t > 0.08 && t < 0.5), c0.ctr.x + HALF, c0.ctr.y - 0.3);
    mark(markers.chiasma, (i === 2 && t >= 0.08) || i === 3, c0.ctr.x + (i === 2 ? HALF : HELD), crossY);
    mark(markers.envelope, whole > 0.5 || (reform > 0.6 && gone < 0.4) || reform2 > 0.6,
      whole > 0.5 ? 0 : reform2 > 0.6 ? -A1 : -setX, whole > 0.5 ? NUC : reform2 > 0.6 ? setY + NUC2 : NUC1);
    mark(markers.centrosome, true, two ? pole2[0][1].x : pole1[0].x, two ? pole2[0][1].y : pole1[0].y);
    mark(markers.fibre, two ? asters2 > 0.6 && spindle2 > 0.5 : asters > 0.6 && apart > 0.9 && spindle > 0.5, two ? -A1 - 2.05 : 0, two ? 0 : 2.8, two ? 0.35 : 0.8);
    const kc0 = c0.kinetochores[two ? 1 : 0].position;
    mark(markers.kinetochore, two ? attach2 > 0.6 && i <= 8 : attach > 0.6 && i <= 4, kc0.x, kc0.y);
    mark(markers.ring, ring1.visible || ring2[0].visible, ring1.visible ? 0 : -A1 - waist2, ring1.visible ? waist : 0);
    const mixedAt = c0.threads[1].mid;                       // the inner chromatid of the first chromosome: part from each parent
    mark(markers.mixed, (i === 4 && pulled > 0.6) || (i === 9 && t > 0.6), mixedAt.x, mixedAt.y + (i === 9 ? 0 : 0.4));
    mark(markers.haploid, i === 9 && t > 0.85, A1, -setY - NUC2 + 0.05);
    keepOut(markers.haploid, A1, -setY, NUC2 + 0.12);   // its tag sits just under the nucleus, clear of the chromosomes
    const nucX = i >= 5 ? -setX : 0, nucR = (i >= 5 ? NUC1 : NUC) + 0.12;
    keepOut(markers.chromosome, 0, 0, nucR);
    keepOut(markers.maternal, 0, 0, nucR);
    keepOut(markers.paternal, 0, 0, nucR);
    if (whole > 0.5) { keepOut(markers.sisters, 0, 0, nucR); keepOut(markers.pair, 0, 0, nucR); keepOut(markers.chiasma, 0, 0, nucR); }
    else {
      keepOut(markers.sisters, i >= 5 && i <= 6 ? nucX : m0.x, i >= 5 && i <= 6 ? 0 : m0.y, i >= 5 && i <= 6 ? nucR : 0.9);
      keepOut(markers.pair, c0.ctr.x + HELD, c0.ctr.y, 1.05);
      keepOut(markers.chiasma, c0.ctr.x + HELD, c0.ctr.y, 1.05);
    }
    keepOut(markers.envelope, reform2 > 0.6 ? -A1 : nucX, reform2 > 0.6 ? setY : 0, reform2 > 0.6 ? NUC2 + 0.1 : nucR);
    keepOut(markers.kinetochore, kc0.x, kc0.y, 0.9);
    keepOut(markers.mixed, i === 9 ? -A1 : mixedAt.x, i === 9 ? setY : mixedAt.y, i === 9 ? NUC2 + 0.12 : 0.9);
  }

  return { group, update, markers };
}
