// A simplified cell for showing cell division.
// It has four chromosomes: a long pair and a short pair, with the copy from each parent in its own colour.
// Everything is laid out with the two poles of the spindle to the left and right (the x axis).
import * as THREE from 'three';
import { ease, seg, mix, arm, outline, createKit, DIVISION_COLORS } from './divkit.js';

export { DIVISION_COLORS };
const V3 = THREE.Vector3;

// How long each stage of mitosis lasts, in seconds.
export const MITOSIS_SECONDS = [8, 8, 9, 7, 8, 8, 9];

export function createDivision() {
  const C = DIVISION_COLORS;
  const group = new THREE.Group();
  group.visible = false;
  const { solid, add, cellSurface, envMat, N, tangle, thread, skin, beamMat, beamPool, marker, keepOut, mark } = createKit(group);

  // ---------- Sizes ----------
  const R0 = 4.6, RF = 3.65;         // radius of the parent cell, and of each daughter cell (same total volume)
  const APART = 3.9;                 // how far each daughter's centre ends up from the middle
  const NUC = 2.0, NUC_D = 1.45;     // radius of the nucleus, and of each daughter nucleus
  const POLE = 3.2;                  // how far each spindle pole is from the middle

  // ---------- Plasma membrane: one smooth surface, which narrows at the middle and pinches into two ----------
  const shapeCell = cellSurface().shape;
  // the ring of filaments that tightens round the middle to pinch the cell in two
  const ring = add(new THREE.TorusGeometry(1, 0.02, 12, 72).rotateY(Math.PI / 2), solid(C.ring));

  // ---------- Nuclear envelope: whole, then in pieces, then re-formed round each new set ----------
  const envelope = add(new THREE.SphereGeometry(NUC, 48, 32), envMat());
  const daughters = [-1, 1].map(() => add(new THREE.SphereGeometry(NUC_D, 40, 28), envMat()));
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
  // Each chromatid is one thread of DNA. In interphase it wanders loosely through its own part of the nucleus;
  // for division it gathers into a short thick rod, narrowed at the centromere. Before the DNA is copied only the first is there.
  const SPEC = [
    { len: 1.35, waist: 0.47, color: C.maternal }, { len: 1.35, waist: 0.47, color: C.paternal },
    { len: 0.9, waist: 0.35, color: C.maternal }, { len: 0.9, waist: 0.35, color: C.paternal },
  ];
  const LOOSE = [new V3(-0.75, 0.6, 0.25), new V3(0.65, 0.75, -0.3), new V3(-0.55, -0.75, -0.2), new V3(0.75, -0.5, 0.3)]; // where each sits in the nucleus
  const TURN = [0.6, -0.9, 1.2, -1.3];
  const PLATE = [new V3(0, 1.75, 0.1), new V3(0, -0.8, 0.1), new V3(0, 0.39, -0.1), new V3(0, -2.16, -0.1)];            // lined up across the middle
  const SISTER = new V3(0.075, 0.055, 0.03);   // a newly copied thread sits this far from the one it was copied from
  const chromosomes = SPEC.map((spec, k) => ({
    spec,
    loose: tangle(LOOSE[k]),
    threads: [-1, 1].map(() => thread(solid(spec.color, { roughness: 0.35 }))),
    kinetochores: [-1, 1].map(() => add(new THREE.SphereGeometry(0.09, 12, 8), solid(C.kinetochore))),
  }));
  const MID = SPEC.map((sp) => Math.round(sp.waist * (N - 1)));

  // ---------- Centrosomes and spindle ----------
  const centrosomes = [-1, 1].map(() => add(new THREE.SphereGeometry(0.17, 16, 12), solid(C.centrosome)));
  const fibres = Array.from({ length: 8 }, () => thread(beamMat.clone()));   // the curved fibres that run from pole to pole
  const pool = beamPool(44), beam = pool.beam;

  // ---------- Markers for name tags: tiny, at the place each tag should point to ----------
  const markers = {
    chromosome: marker(), sisters: marker(), envelope: marker(), centrosome: marker(), fibre: marker(),
    kinetochore: marker(), ring: marker(), daughter: marker(), maternal: marker(), paternal: marker(),
  };

  // ---------- The state of the cell at stage `i`, progress `t` ----------
  const pole = [new V3(), new V3()], p1 = new V3(), p2 = new V3(), kin = new V3();
  function update(i, t, time) {
    // how far each change has gone
    let copied = 0, dup = 0, tight = 0, apart = 0, asters = 0, whole = 1, attach = 0, lined = 0, pulled = 0, reform = 0, shift = 0, spindle = 1;
    if (i === 0) {
      copied = ease(seg(t, 0.15, 0.7)); dup = ease(seg(t, 0.55, 0.95));
    } else if (i === 1) {
      copied = dup = 1; tight = ease(seg(t, 0, 0.7)); apart = ease(seg(t, 0.2, 1)); asters = seg(t, 0.3, 0.8);
    } else if (i === 2) {
      copied = dup = tight = apart = asters = 1;
      whole = 1 - ease(seg(t, 0, 0.4)); attach = seg(t, 0.35, 0.9); lined = 0.35 * ease(seg(t, 0.5, 1));
    } else if (i === 3) {
      copied = dup = tight = apart = asters = attach = 1; whole = 0;
      lined = 0.35 + 0.65 * ease(seg(t, 0, 0.7));
    } else if (i === 4) {
      copied = dup = tight = apart = asters = attach = lined = 1; whole = 0;
      pulled = ease(seg(t, 0.1, 0.85)); shift = 0.5 * ease(seg(t, 0.3, 1));
    } else if (i === 5) {
      copied = dup = apart = asters = attach = lined = pulled = 1; whole = 0;
      reform = ease(seg(t, 0.1, 0.7)); tight = 1 - 0.6 * ease(seg(t, 0.3, 1));
      shift = 0.5 + 0.5 * ease(t); spindle = 1 - 0.8 * ease(seg(t, 0.2, 0.9));
    } else {
      copied = dup = apart = asters = attach = lined = pulled = reform = 1; whole = 0;
      shift = 1 + (APART - 1) * ease(seg(t, 0, 0.85)); tight = 0.4 - 0.4 * ease(seg(t, 0.2, 0.9));
      spindle = 0.2 * (1 - seg(t, 0, 0.5));
    }
    const split = Math.min(shift / APART, 1);               // 0 one cell, 1 two cells
    const R = mix(R0, RF, ease(split));
    // where each new set of chromosomes, and each pole, sits along the x axis
    const setX = mix(POLE - 1.0, APART, split), poleX = setX + 1.0;

    // plasma membrane and the ring that pinches it
    const soft = 1.5 * Math.min(split * 5, 1) * Math.min((1 - split) * 14, 1);   // how rounded the furrow is
    shapeCell(R, shift, soft);
    const waist = outline(0, R, shift, soft);
    ring.visible = i >= 5 && waist > 0.1 && shift > 0.7;
    ring.scale.set(6, waist + 0.02, waist + 0.02);   // a band lying just under the membrane

    // nuclear envelope
    envelope.visible = whole > 0.5;
    envelope.material.opacity = 0.34 * Math.max(2 * whole - 1, 0);
    pieces.forEach((m) => {
      m.visible = whole > 0.02 && whole < 0.98;
      m.position.copy(m.userData.dir).multiplyScalar(NUC + (1 - whole) * 1.3);
      m.material.opacity = 0.7 * 4 * whole * (1 - whole);
    });
    daughters.forEach((m, k) => {
      m.visible = reform > 0.02;
      m.position.x = (k ? 1 : -1) * setX;
      m.material.opacity = 0.34 * reform;
    });

    // centrosomes: one, then two side by side above the nucleus, then one at each pole
    centrosomes.forEach((m, k) => {
      const s = k ? 1 : -1, around = (1 - apart) * (Math.PI / 2) * 0.94, out = mix(NUC + 0.35, i >= 4 ? poleX : POLE, apart);
      m.visible = k === 0 || dup > 0.02;
      pole[k].set(s * (Math.cos(around) * out + (1 - apart) * 0.02 * dup), Math.sin(around) * out, 0);
      if (apart === 0) pole[k].x = s * 0.22 * dup;
      m.position.copy(pole[k]);
      m.scale.setScalar(k === 0 ? 1 : dup);
    });

    // chromosomes
    pool.start();
    const turned = i === 2 ? ease(seg(attach, 0, 0.6)) : i >= 3 ? 1 : 0;   // caught by fibres from both poles, a chromosome is turned to face them
    const relax = i >= 5 ? ease(seg(1 - tight, 0.1, 1)) : 0;               // loosening again inside the new nuclei
    // arms of the two sisters lean apart, like an X; pulled to a pole, they trail behind the centromere, like a V
    const lean = mix(0.26, -0.62, ease(seg(pulled, 0.03, 0.4)));
    const sinL = Math.sin(lean), cosL = Math.cos(lean);
    const thick = mix(0.04, 0.15, tight), gap = thick * 0.6;
    chromosomes.forEach((c, k) => {
      const jig = i === 2 ? 0.05 * Math.sin(time * 5 + k * 2) * (1 - lined) : 0;
      const len = c.spec.len, fc = c.spec.waist;
      c.threads.forEach((th, j) => {
        const s = j ? 1 : -1;
        th.mesh.visible = j === 0 || copied > 0.02;
        // the centromere: from its place in the nucleus, to the middle, to its pole, to its place in the new nucleus
        p1.copy(LOOSE[k]).lerp(PLATE[k], lined);
        p1.x += jig;
        let rot = mix(TURN[k], 0, Math.max(lined, turned));
        if (pulled > 0) {
          p1.x = s * setX * pulled;
          p1.y *= 1 - 0.12 * pulled;
          if (i >= 5) { p2.copy(LOOSE[k]).multiplyScalar(0.68); p2.x += s * setX; p1.lerp(p2, relax); rot = TURN[k] * relax; }
        }
        const cr = Math.cos(rot), sr = Math.sin(rot);
        for (let n = 0; n < N; n++) {
          const u = n / (N - 1), a = (u - fc) * len;
          // as a compact rod
          const lx = s * (gap + arm(a) * sinL), ly = a * cosL;
          const cx = p1.x + lx * cr - ly * sr, cy = p1.y + lx * sr + ly * cr, cz = p1.z;
          // as a loose thread; copying starts at several places along it and spreads
          const q = c.loose[n];
          const grown = j === 0 ? 1 : seg(copied * 1.2 - Math.abs(((u * 3) % 1) - 0.5) * 2, 0, 0.2);
          let tx = q.x, ty = q.y, tz = q.z;
          if (j === 1) { tx += SISTER.x * grown; ty += SISTER.y * grown; tz += SISTER.z * grown; }
          if (i >= 5) { tx = tx * 0.68 + s * setX; ty *= 0.68; tz *= 0.68; }
          th.pts[n * 3] = mix(tx, cx, tight); th.pts[n * 3 + 1] = mix(ty, cy, tight); th.pts[n * 3 + 2] = mix(tz, cz, tight);
          const end = Math.min(Math.max((Math.abs(2 * u - 1) - 0.94) / 0.06, 0), 1);
          th.rad[n] = thick * Math.sqrt(1 - end * end) * (1 - (pulled > 0 ? 0.25 : 0.45) * tight * Math.exp(-(a / 0.13) * (a / 0.13))) * Math.min(grown * 2, 1);
        }
        skin(th);
        th.mid.set(th.pts[MID[k] * 3], th.pts[MID[k] * 3 + 1], th.pts[MID[k] * 3 + 2]);
        // kinetochore: where the spindle fibre takes hold, on the outer face of the centromere
        const kc = c.kinetochores[j];
        kc.visible = attach > 0.02 && spindle > 0.3 && th.mesh.visible;
        kin.copy(th.mid); kin.x += s * thick * 0.55 * cr; kin.y += s * thick * 0.55 * sr;
        kc.position.copy(kin);
        // a fibre grows from the pole on this side to the kinetochore
        if (attach > 0) beam(pole[j], p2.copy(pole[j]).lerp(kin, ease(seg(attach, 0.1 * k, 0.6 + 0.1 * k))), spindle);
      });
    });
    // fibres from pole to pole, bowed outwards, and short rays round each pole
    if (!(asters > 0)) fibres.forEach((th) => { th.mesh.visible = false; });
    if (asters > 0) {
      // Fibres that do not attach to chromosomes bow outwards from each pole and reach past the middle.
      // They do not join: each lies alongside the one from the other pole, and the overlap shrinks as they slide apart.
      const past = mix(0.85, 0.3, pulled) * (i >= 5 ? 1 - 0.7 * reform : 1), grow = asters * apart * apart;
      let f = 0;
      for (const [y, z] of [[2.8, 0.8], [-2.8, 0.8], [2.8, -0.8], [-2.8, -0.8]]) for (let k = 0; k < 2; k++) {
        const th = fibres[f++], s = k ? 1 : -1, top = y + s * 0.07 * Math.sign(y);
        th.mesh.visible = grow > 0.02 && spindle > 0.02;
        if (!th.mesh.visible) continue;
        th.mesh.material.opacity = 0.5 * spindle;
        const ax = pole[k].x, ay = pole[k].y, bx = pole[k].x * 0.3, ex = -s * past;
        for (let n = 0; n < N; n++) {
          const u = grow * n / (N - 1), v = 1 - u;
          th.pts[n * 3] = v * v * ax + 2 * u * v * bx + u * u * ex;
          th.pts[n * 3 + 1] = v * v * ay + 2 * u * v * top + u * u * top;
          th.pts[n * 3 + 2] = (2 * u * v * 0.9 + u * u) * z;
          th.rad[n] = 0.03 * Math.min((N - 1 - n) / 3, 1);
        }
        skin(th);
      }
      for (let k = 0; k < 2; k++) for (let a = 0; a < 5; a++) {
        const th = (k ? 0 : Math.PI) + (a - 2) * 0.5;
        beam(pole[k], p2.set(pole[k].x + Math.cos(th) * 0.7, pole[k].y + Math.sin(th) * 0.7, (a % 2 ? 0.25 : -0.25)), spindle * asters * 0.6);
      }
    }
    pool.finish();

    // where the name tags point
    const first = chromosomes[0].threads[0].mid;
    mark(markers.chromosome, copied < 0.5 || i >= 5, first.x, first.y, first.z);
    mark(markers.sisters, copied >= 0.5 && i <= 3, first.x, first.y, first.z);
    mark(markers.maternal, i === 0 && copied < 0.5, chromosomes[2].threads[0].mid.x, chromosomes[2].threads[0].mid.y, chromosomes[2].threads[0].mid.z);
    mark(markers.paternal, i === 0 && copied < 0.5, chromosomes[1].threads[0].mid.x, chromosomes[1].threads[0].mid.y, chromosomes[1].threads[0].mid.z);
    mark(markers.envelope, whole > 0.5 || reform > 0.6, reform > 0.6 ? -setX : 0, reform > 0.6 ? NUC_D : NUC);
    mark(markers.centrosome, true, pole[0].x, pole[0].y);
    mark(markers.fibre, asters > 0.6 && spindle > 0.5, 0, 2.8, 0.8);
    mark(markers.kinetochore, attach > 0.6 && i <= 4, chromosomes[0].kinetochores[0].position.x, chromosomes[0].kinetochores[0].position.y);
    mark(markers.ring, ring.visible, 0, waist);
    // tags keep out of the nucleus, or off the chromosome they point at, so the wording does not cover what it names
    const nucX = i >= 5 ? -setX : 0, nucR = (i >= 5 ? NUC_D : NUC) + 0.12, kc0 = chromosomes[0].kinetochores[0].position;
    keepOut(markers.chromosome, nucX, 0, nucR);
    keepOut(markers.maternal, 0, 0, nucR);
    keepOut(markers.paternal, 0, 0, nucR);
    keepOut(markers.envelope, nucX, 0, nucR);
    if (whole > 0.5) keepOut(markers.sisters, 0, 0, nucR); else keepOut(markers.sisters, first.x, first.y, 0.9);
    keepOut(markers.kinetochore, kc0.x, kc0.y, 0.9);
    mark(markers.daughter, i === 6 && t > 0.85, setX, -RF + 0.4);
  }

  return { group, update, markers };
}
