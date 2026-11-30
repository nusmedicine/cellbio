// Procedural model of a generic human cell. 1 unit = 1 micrometre.
// Everything is built from code, so there are no model files to license or download.
import * as THREE from 'three';

const V3 = THREE.Vector3;
const rad = THREE.MathUtils.degToRad;

export const HOME_DIR = new V3(1, 0.72, 1).normalize(); // default viewing direction, looking into the cutaway
const CELL_R = new V3(10.8, 9, 10);                     // ellipsoid radii of the cell
const N = new V3(-1, 0.5, -1);                          // nucleus centre
const NUC_R = 3.2;
const CUT = new V3(-4, -2.5, -4);                       // membrane is removed where x, y and z all exceed these

const COLORS = {
  membrane: 0xe8b9a0, membraneEdge: 0xd9967a, membraneInner: 0xf3dccb,
  nucleus: 0x8e7cc3, nucleusInner: 0x5b4a9e, chromatin: 0x7d6bc4, nucleolus: 0x3f2f7a,
  envelope: 0x4a3a8c, perinuclear: 0xd9d0f2, heterochromatin: 0x44357f,
  rer: 0x4a90d9, rerLumen: 0xcfe4f8, ser: 0x8ec3f0, ribosomes: 0x2b4a7d,
  golgi: 0xe8a33a, vesicles: 0xf2cf63,
  mitochondria: 0xd9623b, mitoRim: 0xb8472a, mitoSpace: 0xf7d2c2,
  mitoInner: 0xe98363, mitoInnerRim: 0xc9583a, mitoMatrix: 0xf6c3ad,
  endosomes: 0x5bb5c9, endosomeLate: 0x3f93a8,
  lysosomes: 0x2fa58a, lysoLumen: 0xbfe6dc, lysoDense: 0x15604f, lysoMid: 0x1f8a70,
  peroxisomes: 0x8bc34a, peroxLumen: 0xdff0c4, peroxGrain: 0x5a8f25,
  centrosome: 0xd4537e, cytoskeleton: 0xc77da3,
};

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Direction from azimuth (around the vertical axis) and elevation, in degrees.
function sph(az, el) {
  const a = rad(az), e = rad(el);
  return new V3(Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a));
}
const fromNucleus = (dir, r) => N.clone().addScaledVector(dir, r);
// Gentle bulges so the outline is not a perfect ellipsoid. `d` is a unit direction.
const bump = (d) => 1
  + 0.035 * Math.sin(d.x * 3.1 + 0.5) * Math.sin(d.y * 2.6 + 1.0)
  + 0.03 * Math.sin(d.z * 3.7 + 2.0) * Math.sin(d.x * 2.2 + 0.3)
  + 0.02 * Math.sin(d.y * 5.1 + d.z * 4.0);
// Less than 1 inside the cell, 1 on the membrane.
const ell = (p) => {
  const q = new V3(p.x / CELL_R.x, p.y / CELL_R.y, p.z / CELL_R.z), len = q.length();
  return len < 1e-6 ? 0 : (len / bump(q.divideScalar(len))) ** 2;
};

// Point where a ray from `origin` along `dir` meets the membrane.
function membraneHit(origin, dir) {
  let lo = 0, hi = 30;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (ell(origin.clone().addScaledVector(dir, mid)) < 1) lo = mid; else hi = mid;
  }
  return origin.clone().addScaledVector(dir, lo);
}

function mat(color, o = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    color, roughness: 0.5, metalness: 0, clearcoat: 0.3, clearcoatRoughness: 0.35, envMapIntensity: 0.75, ...o,
  });
  m.userData.base = { opacity: m.opacity, transparent: m.transparent, depthWrite: m.depthWrite };
  return m;
}

// A curved slab: `fn(u, v, target)` gives the mid-surface, `t` is the thickness.
function thickPatch(fn, nu, nv, t) {
  const W = nv + 1, count = (nu + 1) * W;
  const pos = new Float32Array(count * 2 * 3);
  const p = new V3(), a = new V3(), b = new V3(), n = new V3(), e = 1e-3;
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const u = i / nu, v = j / nv;
    fn(u, v, p); fn(u + e, v, a); fn(u, v + e, b);
    n.crossVectors(a.sub(p), b.sub(p)).normalize();
    const k = (i * W + j) * 3, k2 = k + count * 3;
    pos[k] = p.x + n.x * t / 2; pos[k + 1] = p.y + n.y * t / 2; pos[k + 2] = p.z + n.z * t / 2;
    pos[k2] = p.x - n.x * t / 2; pos[k2 + 1] = p.y - n.y * t / 2; pos[k2 + 2] = p.z - n.z * t / 2;
  }
  const idx = [], id = (i, j, l) => l * count + i * W + j;
  let faceCount = 0;
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    for (const l of [0, 1]) {
      const A = id(i, j, l), B = id(i + 1, j, l), C = id(i + 1, j + 1, l), D = id(i, j + 1, l);
      if (l === 0) idx.push(A, B, C, A, C, D); else idx.push(A, C, B, A, D, C);
    }
  }
  faceCount = idx.length;
  for (let i = 0; i < nu; i++) for (const j of [0, nv]) {
    const A = id(i, j, 0), B = id(i + 1, j, 0), C = id(i + 1, j, 1), D = id(i, j, 1);
    idx.push(A, B, C, A, C, D);
  }
  for (let j = 0; j < nv; j++) for (const i of [0, nu]) {
    const A = id(i, j, 0), B = id(i, j + 1, 0), C = id(i, j + 1, 1), D = id(i, j, 1);
    idx.push(A, B, C, A, C, D);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.addGroup(0, faceCount, 0);                      // the two faces of the sheet
  g.addGroup(faceCount, idx.length - faceCount, 1); // its cut edges
  g.computeVertexNormals();
  return g;
}

// A rounded, sausage-like body that follows a curve.
function sausage(curve, r, radial = 16, body = 22, capN = 6) {
  const L = curve.getLength();
  const rings = [];
  for (let k = 0; k <= capN; k++) { const a = (k / capN) * Math.PI / 2; rings.push([r * (1 - Math.cos(a)), r * Math.sin(a)]); }
  for (let k = 1; k < body; k++) rings.push([r + ((L - 2 * r) * k) / body, r]);
  for (let k = capN; k >= 0; k--) { const a = (k / capN) * Math.PI / 2; rings.push([L - r * (1 - Math.cos(a)), r * Math.sin(a)]); }
  const pos = [], P = new V3(), T = new V3(), B = new V3();
  let nrm = null;
  for (const [d, rad] of rings) {
    const u = Math.min(Math.max(d / L, 0), 1);
    curve.getPointAt(u, P); curve.getTangentAt(u, T);
    if (!nrm) nrm = Math.abs(T.x) > 0.9 ? new V3(0, 1, 0) : new V3(1, 0, 0);
    nrm.addScaledVector(T, -nrm.dot(T)).normalize();
    B.crossVectors(T, nrm);
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2, c = Math.cos(a) * rad, s = Math.sin(a) * rad;
      pos.push(P.x + nrm.x * c + B.x * s, P.y + nrm.y * c + B.y * s, P.z + nrm.z * c + B.z * s);
    }
  }
  const idx = [];
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < radial; j++) {
    const a = i * radial + j, b = i * radial + ((j + 1) % radial), c = a + radial, d = b + radial;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function buildCell() {
  const R = mulberry32(20261129);
  const root = new THREE.Group();
  const parts = {};
  const part = (id) => {
    const group = new THREE.Group();
    group.name = id;
    root.add(group);
    parts[id] = { group };
    return group;
  };
  const mesh = (group, geo, material, clipTest) => {
    const m = new THREE.Mesh(geo, material);
    m.userData.id = group.name;
    if (clipTest) m.userData.clipped = clipTest;
    group.add(m);
    return m;
  };
  const randDir = () => new V3(R() * 2 - 1, R() * 2 - 1, R() * 2 - 1).normalize();
  const randQuat = () => new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), randDir());

  // ---------- Plasma membrane (cutaway) ----------
  const gMembrane = part('membrane');
  const cellPlanes = [
    new THREE.Plane(new V3(-1, 0, 0), CUT.x),
    new THREE.Plane(new V3(0, -1, 0), CUT.y),
    new THREE.Plane(new V3(0, 0, -1), CUT.z),
  ];
  // Ways of opening the cell. `test(p)` is true where the membrane has been removed.
  // "follow" always removes the half of the membrane nearest the viewer; main.js keeps viewDir up to date.
  const viewDir = HOME_DIR.clone();
  const followPlane = new THREE.Plane(HOME_DIR.clone().negate(), -1);
  const setViewDir = (d) => { viewDir.copy(d); followPlane.normal.copy(d).negate(); };
  const cuts = {
    follow: { planes: [followPlane], intersect: false, test: (p) => p.dot(viewDir) > -1 },
    corner: { planes: cellPlanes, intersect: true, test: (p) => p.x > CUT.x && p.y > CUT.y && p.z > CUT.z },
    top: { planes: [new THREE.Plane(new V3(0, -1, 0), -1)], intersect: false, test: (p) => p.y > -1 },
    front: { planes: [new THREE.Plane(HOME_DIR.clone().negate(), -1)], intersect: false, test: (p) => p.dot(HOME_DIR) > -1 },
  };
  let cut = cuts.corner;
  const cellClipped = (p) => cut.test(p);
  const shell = new THREE.SphereGeometry(1, 96, 64);
  {
    const pos = shell.attributes.position, v = new V3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).normalize();
      v.multiplyScalar(bump(v));
      pos.setXYZ(i, v.x, v.y, v.z);
    }
  }
  const outerMat = mat(COLORS.membraneEdge, {
    transparent: true, opacity: 0.6, depthWrite: false, clippingPlanes: cellPlanes, clipIntersection: true,
  });
  // glassy bubble: nearly clear face-on, more solid towards the silhouette
  outerMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>
      float rimFade = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 1.7);
      gl_FragColor.a *= mix(0.1, 1.0, rimFade);`);
  };
  const outer = mesh(gMembrane, shell, outerMat, cellClipped);
  outer.scale.copy(CELL_R);
  outer.renderOrder = 10;
  const inner = mesh(gMembrane, shell, mat(COLORS.membraneInner, {
    side: THREE.BackSide, clippingPlanes: cellPlanes, clipIntersection: true, roughness: 0.95, clearcoat: 0, envMapIntensity: 0.4,
  }), cellClipped);
  inner.scale.copy(CELL_R).multiplyScalar(0.985);
  const cutMats = [outerMat, inner.material];
  const setCut = (name) => {
    cut = cuts[name] || cuts.corner;
    for (const m of cutMats) {
      m.clippingPlanes = cut.planes;
      m.clipIntersection = cut.intersect;
      m.needsUpdate = true;
    }
  };

  part('cytosol'); // no geometry of its own: it is the space around everything else

  // ---------- Nucleus ----------
  const gNucleus = part('nucleus');
  const nucPlanes = [
    new THREE.Plane(new V3(-1, 0, 0), N.x),
    new THREE.Plane(new V3(0, -1, 0), N.y),
    new THREE.Plane(new V3(0, 0, -1), N.z),
  ];
  const nucClipped = (p) => p.x > N.x && p.y > N.y && p.z > N.z;
  const NUC_IN = 2.92; // inner membrane; the gap out to NUC_R is the perinuclear space
  const nucGeo = new THREE.SphereGeometry(1, 64, 48);
  const nucOut = mesh(gNucleus, nucGeo, mat(COLORS.nucleus, { clippingPlanes: nucPlanes, clipIntersection: true }), nucClipped);
  nucOut.position.copy(N);
  nucOut.scale.setScalar(NUC_R);
  const nucIn = mesh(gNucleus, nucGeo, mat(COLORS.nucleusInner, {
    side: THREE.BackSide, clippingPlanes: nucPlanes, clipIntersection: true,
  }), nucClipped);
  nucIn.position.copy(N);
  nucIn.scale.setScalar(NUC_IN);

  // The section used by some pathways: a vertical plane through the nucleus that also passes through the
  // rough ER, the Golgi and the point where proteins leave the cell. SECTION_N points at the viewer.
  const SECTION_N = sph(135, 0);
  const sectionQ = new THREE.Quaternion().setFromUnitVectors(new V3(0, 0, 1), SECTION_N);
  const cornerFaces = new THREE.Group();   // cut faces of the usual corner cut-away
  const axisCaps = new THREE.Group();      // cut faces shown when the cell is sectioned through that plane
  axisCaps.visible = false;
  gNucleus.add(cornerFaces, axisCaps);
  // cut faces of the envelope: two membranes with a pale space between them
  {
    const dark = mat(COLORS.envelope, { side: THREE.DoubleSide });
    const pale = mat(COLORS.perinuclear, { side: THREE.DoubleSide, clearcoat: 0 });
    const bands = [[NUC_IN, NUC_IN + 0.09, dark], [NUC_IN + 0.09, NUC_R - 0.09, pale], [NUC_R - 0.09, NUC_R, dark]];
    const faces = [(g) => g, (g) => g.rotateX(Math.PI / 2), (g) => g.rotateY(-Math.PI / 2)];
    for (const face of faces) for (const [a, b, m] of bands) {
      const f = mesh(gNucleus, face(new THREE.RingGeometry(a, b, 40, 1, 0, Math.PI / 2)), m);
      f.position.copy(N);
      cornerFaces.add(f);
    }
    for (const [a, b, m] of bands) {
      const f = mesh(gNucleus, new THREE.RingGeometry(a, b, 72), m);
      f.position.copy(N);
      f.quaternion.copy(sectionQ);
      axisCaps.add(f);
    }
  }

  // nuclear pores
  {
    const pts = [];
    const count = 120, golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i++) {
      const y = 1 - (i / (count - 1)) * 2, r = Math.sqrt(1 - y * y), th = golden * i;
      const d = new V3(Math.cos(th) * r, y, Math.sin(th) * r);
      if (d.x > -0.05 && d.y > -0.05 && d.z > -0.05) continue; // not in the cut-away part, nor on its edge
      pts.push(d);
    }
    const pores = new THREE.InstancedMesh(new THREE.TorusGeometry(0.13, 0.05, 8, 16), mat(COLORS.nucleusInner), pts.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new V3(1, 1, 1), z = new V3(0, 0, 1);
    pts.forEach((d, i) => {
      q.setFromUnitVectors(z, d);
      m4.compose(fromNucleus(d, NUC_R + 0.01), q, one);
      pores.setMatrixAt(i, m4);
    });
    pores.userData.id = 'nucleus';
    gNucleus.add(pores);
  }
  // heterochromatin: dense clumps lying against the inside of the envelope
  {
    const hm = mat(COLORS.heterochromatin, { roughness: 0.85, clearcoat: 0 });
    const blob = new THREE.IcosahedronGeometry(1, 2);
    const up = new V3(0, 1, 0);
    for (let i = 0; i < 52; i++) {
      const d = randDir();
      if (d.x > -0.22 && d.y > -0.22 && d.z > -0.22) continue;
      const m = mesh(gNucleus, blob, hm);
      const w = 0.4 + R() * 0.35;
      m.scale.set(w, 0.16 + R() * 0.1, w * (0.7 + R() * 0.6));
      m.quaternion.setFromUnitVectors(up, d);
      m.position.copy(fromNucleus(d, NUC_IN - 0.12));
    }
  }
  // euchromatin: looser threads through the interior
  {
    const cm = mat(COLORS.chromatin, { clippingPlanes: nucPlanes, clipIntersection: true });
    for (let c = 0; c < 7; c++) {
      const pts = [];
      let p = randDir().multiplyScalar(R() * 2.0);
      for (let k = 0; k < 7; k++) {
        pts.push(N.clone().add(p));
        p = p.clone().add(randDir().multiplyScalar(1.1));
        if (p.length() > 2.4) p.setLength(2.4);
      }
      mesh(gNucleus, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.08, 8), cm, nucClipped);
    }
  }

  const gNucleolus = part('nucleolus');
  const nucleolusPos = N.clone().add(new V3(0.2, 0.15, 0.2));
  const nucleolusMat = mat(COLORS.nucleolus, { roughness: 0.9, clearcoat: 0 });
  mesh(gNucleolus, new THREE.IcosahedronGeometry(0.95, 4), nucleolusMat).position.copy(nucleolusPos);
  {
    // where the section crosses the nucleolus
    const off = nucleolusPos.clone().sub(N).dot(SECTION_N);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(Math.sqrt(Math.max(0.95 * 0.95 - off * off, 0)), 48), nucleolusMat);
    disc.position.copy(nucleolusPos).addScaledVector(SECTION_N, -off);
    disc.quaternion.copy(sectionQ);
    disc.userData.id = 'nucleolus';
    axisCaps.add(disc);
  }

  // ---------- Rough ER: stacked sheets, the innermost growing out of the nuclear envelope ----------
  const gRer = part('rer');
  const SHEET_T = 0.2;
  const rerRiboMat = mat(COLORS.ribosomes);
  const rerMats = [
    mat(COLORS.rer, { side: THREE.DoubleSide }),                      // membrane on the faces
    mat(COLORS.rerLumen, { side: THREE.DoubleSide, clearcoat: 0 }),   // pale lumen where a sheet is cut
  ];
  // Each sheet is described by its cross-section: a list of [distance from nucleus centre, elevation].
  const section = (draw) => {
    const pts = [];
    const degPer = (r) => THREE.MathUtils.radToDeg(1 / r);
    draw({
      straight(r, a, b) {
        const n = Math.ceil(Math.abs(b - a) / 1.5);
        for (let i = pts.length ? 1 : 0; i <= n; i++) pts.push([r, a + ((b - a) * i) / n]);
      },
      underTurn(r1, r2, el) { // a U-turn joining two layers at their lower edges
        const rc = (r1 + r2) / 2, rad = (r2 - r1) / 2;
        for (let i = 1; i <= 10; i++) {
          const th = (Math.PI * i) / 10;
          pts.push([rc - rad * Math.cos(th), el - rad * Math.sin(th) * degPer(rc)]);
        }
      },
    });
    return pts;
  };
  const sections = [
    section((d) => { d.straight(3.3, -40, -52); d.underTurn(3.3, 3.95, -52); d.straight(3.95, -52, -6); }), // peels off the envelope
    section((d) => { d.straight(4.5, -12, -52); d.underTurn(4.5, 5.05, -52); d.straight(5.05, -52, -18); }),
    section((d) => { d.straight(5.6, -24, -50); }),
  ];
  const ribo = [];
  // where the section crosses the sheets, each is capped with a band of lumen
  const erCaps = new THREE.Group();
  erCaps.visible = false;
  sections.forEach((fold, k) => {
    const fn = (u, v, target) => {
      const f = v * (fold.length - 1), i = Math.min(Math.floor(f), fold.length - 2), w = f - i;
      const r = fold[i][0] + (fold[i + 1][0] - fold[i][0]) * w + 0.06 * Math.sin(u * 15 + k * 1.7) * Math.sin(v * 9 * fold.length / 40 + k);
      const el = fold[i][1] + (fold[i + 1][1] - fold[i][1]) * w;
      return target.copy(sph(-50 + 5 * k + u * (190 - 10 * k), el)).multiplyScalar(r).add(N);
    };
    mesh(gRer, thickPatch(fn, 84, fold.length - 1, SHEET_T), rerMats);
    {
      // the cap: a band between the two faces of this sheet, where the cut crosses it
      const u0 = (45 - (-50 + 5 * k)) / (190 - 10 * k), M = (fold.length - 1) * 2, cp = [], ci = [];
      const q = new V3(), qa = new V3(), qb = new V3(), qn = new V3();
      for (let j = 0; j <= M; j++) {
        const v = j / M;
        fn(u0, v, q); fn(u0 + 1e-3, v, qa); fn(u0, v + 1e-3, qb);
        qn.crossVectors(qa.sub(q), qb.sub(q)).normalize();
        cp.push(q.x + qn.x * SHEET_T / 2, q.y + qn.y * SHEET_T / 2, q.z + qn.z * SHEET_T / 2, q.x - qn.x * SHEET_T / 2, q.y - qn.y * SHEET_T / 2, q.z - qn.z * SHEET_T / 2);
        if (j < M) ci.push(j * 2, j * 2 + 1, j * 2 + 2, j * 2 + 1, j * 2 + 3, j * 2 + 2);
      }
      const capGeo = new THREE.BufferGeometry();
      capGeo.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
      capGeo.setIndex(ci);
      capGeo.computeVertexNormals();
      erCaps.add(new THREE.Mesh(capGeo, rerMats[1]));
    }
    // ribosomes studding both faces
    const p = new V3(), a = new V3(), b = new V3(), n = new V3();
    for (let s = 0; s < fold.length * 16; s++) {
      const u = 0.02 + R() * 0.96, v = 0.02 + R() * 0.96;
      fn(u, v, p); fn(u + 1e-3, v, a); fn(u, v + 1e-3, b);
      n.crossVectors(a.sub(p), b.sub(p)).normalize();
      ribo.push(p.clone().addScaledVector(n, (s % 2 ? 1 : -1) * (SHEET_T / 2 + 0.035)));
    }
  });
  {
    const im = new THREE.InstancedMesh(new THREE.SphereGeometry(0.06, 6, 5), rerRiboMat, ribo.length);
    const m4 = new THREE.Matrix4();
    ribo.forEach((p, i) => im.setMatrixAt(i, m4.makeTranslation(p.x, p.y, p.z)));
    im.userData.id = 'rer';
    gRer.add(im);
    gRer.add(erCaps);
  }

  // ---------- Golgi ----------
  const gGolgi = part('golgi');
  const golgiDir = sph(45, -20);
  const G = fromNucleus(golgiDir, 7.6);
  const golgiCaps = new THREE.Group();   // pale lumen where the section crosses each sac
  golgiCaps.visible = false;
  {
    const stack = new THREE.Group();
    stack.quaternion.setFromUnitVectors(new V3(0, 1, 0), golgiDir); // trans face towards the membrane
    stack.add(golgiCaps);
    // the section plane contains the axis of the stack; `across` is the direction along it, at right angles to the axis
    const nLocal = SECTION_N.clone().applyQuaternion(stack.quaternion.clone().invert());
    const across = new V3(-nLocal.z, 0, nLocal.x).normalize();
    const capMat = mat(0xfbeec2, { side: THREE.DoubleSide, clearcoat: 0 });
    const gm = mat(COLORS.golgi, { side: THREE.DoubleSide });
    const Rc = 3, t = 0.13, rb = 0.14, STRETCH = 1.25;
    const budGeo = new THREE.SphereGeometry(1, 14, 10);
    // sacs get smaller from the cis face (towards the nucleus) to the trans face (towards the membrane)
    [0.56, 0.54, 0.5, 0.46, 0.41, 0.35].forEach((tmax, i) => {
      const at = (th, dy) => new THREE.Vector2(Rc * Math.sin(th), Rc * (1 - Math.cos(th)) + dy);
      const prof = [];
      for (let k = 0; k <= 12; k++) prof.push(at((tmax * k) / 12, 0));
      const c = at(tmax, t / 2);
      for (let k = 0; k <= 8; k++) { // swollen rim
        const a = -Math.PI / 2 + (Math.PI * k) / 8;
        prof.push(new THREE.Vector2(c.x + rb * Math.cos(a), c.y + rb * Math.sin(a)));
      }
      for (let k = 12; k >= 0; k--) prof.push(at((tmax * k) / 12, t));
      const y = i * 0.34 - 0.95;
      const sac = new THREE.Mesh(new THREE.LatheGeometry(prof, 56), gm);
      sac.position.y = y;
      sac.scale.x = STRETCH;
      sac.userData.id = 'golgi';
      stack.add(sac);
      {
        // the sacs are stretched sideways, so their width where the section crosses them depends on its direction
        const f = 1 / Math.hypot(across.x / STRETCH, across.z);
        const capGeo = new THREE.ShapeGeometry(new THREE.Shape(prof.map((p) => new THREE.Vector2(p.x * f, p.y))));
        for (const side of [1, -1]) {
          const e = across.clone().multiplyScalar(side), up = new V3(0, 1, 0);
          const cap = new THREE.Mesh(capGeo, capMat);
          cap.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(e, up, new V3().crossVectors(e, up)));
          cap.position.y = y;
          cap.userData.id = 'golgi';
          golgiCaps.add(cap);
        }
      }
      // vesicles budding from the rim
      const buds = 3 + Math.floor(R() * 3);
      for (let b = 0; b < buds; b++) {
        const a = R() * Math.PI * 2, br = 0.13 + R() * 0.06, rr = c.x + rb + br * 0.6;
        const m = new THREE.Mesh(budGeo, gm);
        m.scale.setScalar(br);
        m.position.set(Math.cos(a) * rr * STRETCH, y + c.y, Math.sin(a) * rr);
        m.userData.id = 'golgi';
        stack.add(m);
      }
    });
    stack.position.copy(G);
    gGolgi.add(stack);
  }
  const cisFace = G.clone().addScaledVector(golgiDir, -1.0);
  const transFace = G.clone().addScaledVector(golgiDir, 1.15);
  const exitPoint = membraneHit(G, golgiDir);

  // ---------- Landmarks used by the pathways ----------
  const ORIGIN = new V3();
  const EE = new V3(8.9, -1.2, 1.0);    // early endosome, just inside the membrane
  const LE = new V3(8.0, -2.1, 0.8);    // late endosome
  const LYS = new V3(7.0, -3.2, 0.2);   // the cut-open lysosome that receives cargo
  const GLY = new V3(8.26, 0.4, -2.92); // where glycolysis is shown: open cytosol, well to one side of the cut-open mitochondrion
  const entryPoint = membraneHit(ORIGIN, EE.clone().normalize());                    // where LDL is taken in
  const glucoseEntry = membraneHit(ORIGIN, GLY.clone().normalize());                 // where glucose enters

  // A piece of membrane around a point, shown during a pathway when the cut has removed the membrane there.
  const makePatch = (point) => {
    const e0 = point.clone().normalize();
    const t1 = new V3().crossVectors(e0, new V3(0, 1, 0)).normalize(), t2 = new V3().crossVectors(e0, t1);
    const fn = (u, v, target) => {
      const a = u * 2 - 1, b = v * 2 - 1; // a square grid, squeezed into a disc so there is no seam
      const x = a * Math.sqrt(1 - (b * b) / 2) * 0.3, y = b * Math.sqrt(1 - (a * a) / 2) * 0.3;
      const d = e0.clone().addScaledVector(t1, x).addScaledVector(t2, y).normalize();
      return target.copy(membraneHit(ORIGIN, d));
    };
    const geo = thickPatch(fn, 24, 24, 0.16);
    // the piece fades out towards its rim, so it reads as part of a larger membrane and not as a disc
    const pos = geo.attributes.position, fade = new Float32Array(pos.count * 4), v = new V3();
    for (let i = 0; i < pos.count; i++) {
      const far = Math.acos(Math.min(v.fromBufferAttribute(pos, i).normalize().dot(e0), 1)) / 0.3;
      const a = 1 - THREE.MathUtils.smoothstep(far, 0.45, 0.98);
      fade.set([1, 1, 1, a], i * 4);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(fade, 4));
    const m = new THREE.Mesh(geo, mat(COLORS.membrane, { side: THREE.DoubleSide, transparent: true, opacity: 0.8, depthWrite: false, vertexColors: true }));
    m.visible = false;
    m.userData.point = point;
    root.add(m);
    return m;
  };
  // Signalling follows a straight line from a point on the plasma membrane to a gene in the nucleus.
  // The line lies in the plane of the section through the nucleus, clear of the rough ER and the Golgi.
  const sigDir = sph(45, 15);
  const sigPoint = membraneHit(N, sigDir);
  const sigL = sigPoint.distanceTo(N);
  // Membrane transport is shown at the top of the cell, where the membrane runs across the screen with the outside above it.
  const topPoint = membraneHit(N, new V3(0, 1, 0));
  const patches = { exit: makePatch(exitPoint), entry: makePatch(entryPoint), glucose: makePatch(glucoseEntry), signal: makePatch(sigPoint), top: makePatch(topPoint) };

  // ---------- Smooth ER: branching tubules ----------
  const gSer = part('ser');
  const S = fromNucleus(sph(-75, -20), 5.7);
  {
    const sm = mat(COLORS.ser);
    for (let c = 0; c < 16; c++) {
      const pts = [];
      let p = randDir().multiplyScalar(R() * 1.6);
      for (let k = 0; k < 6; k++) {
        pts.push(S.clone().add(p));
        p = p.clone().add(randDir().multiplyScalar(0.95));
        if (p.length() > 2.1) p.setLength(2.1);
      }
      mesh(gSer, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.14, 8), sm);
    }
  }

  // ---------- Centrosome ----------
  const gCentro = part('centrosome');
  const Cn = fromNucleus(sph(100, 30), 4.5);
  {
    const cm = mat(COLORS.centrosome);
    const rod = new THREE.CylinderGeometry(0.075, 0.075, 0.8, 8);
    const centriole = () => {
      const g = new THREE.Group();
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const m = new THREE.Mesh(rod, cm);
        m.position.set(Math.cos(a) * 0.24, 0, Math.sin(a) * 0.24);
        m.userData.id = 'centrosome';
        g.add(m);
      }
      return g;
    };
    const c1 = centriole(), c2 = centriole();
    c1.position.copy(Cn).add(new V3(-0.3, 0, 0));
    c2.position.copy(Cn).add(new V3(0.45, 0.1, 0));
    c2.rotation.z = Math.PI / 2;
    gCentro.add(c1, c2);
    const halo = mesh(gCentro, new THREE.SphereGeometry(0.95, 24, 16), mat(COLORS.centrosome, { transparent: true, opacity: 0.16, depthWrite: false }));
    halo.position.copy(Cn);
  }

  // ---------- Mitochondria ----------
  const gMito = part('mitochondria');
  const H = new V3(6.0, 0.2, -1.5); // the cut-open mitochondrion
  {
    const hero = new THREE.Group();
    hero.position.copy(H);
    hero.rotation.y = Math.PI / 4; // long axis runs across the default view
    gMito.add(hero);
    const mPlane = [new THREE.Plane(new V3(0, -1, 0), H.y)]; // top half removed
    const mClipped = (p) => p.y > H.y;
    const HALF = 1.0;
    const add = (geo, material, clip) => {
      const m = new THREE.Mesh(geo, material);
      m.userData.id = 'mitochondria';
      if (clip) m.userData.clipped = mClipped;
      hero.add(m);
      return m;
    };
    const capsule = (r) => new THREE.CapsuleGeometry(r, HALF * 2, 10, 28).rotateZ(Math.PI / 2);
    // outer membrane, intermembrane space, inner membrane, matrix
    add(capsule(0.62), mat(COLORS.mitochondria, { clippingPlanes: mPlane }), true);
    add(capsule(0.56), mat(COLORS.mitoSpace, { side: THREE.BackSide, clippingPlanes: mPlane, clearcoat: 0 }), true);
    add(capsule(0.47), mat(COLORS.mitoInner, { clippingPlanes: mPlane }), true);
    add(capsule(0.41), mat(COLORS.mitoMatrix, { side: THREE.BackSide, clippingPlanes: mPlane, clearcoat: 0 }), true);
    // cut edges of the two membranes
    const stadium = (r) => {
      const s = new THREE.Path();
      s.moveTo(-HALF, -r); s.lineTo(HALF, -r);
      s.absarc(HALF, 0, r, -Math.PI / 2, Math.PI / 2, false);
      s.lineTo(-HALF, r);
      s.absarc(-HALF, 0, r, Math.PI / 2, Math.PI * 1.5, false);
      return s.getPoints(24);
    };
    const rim = (ro, ri, material) => {
      const s = new THREE.Shape(stadium(ro));
      s.holes.push(new THREE.Path(stadium(ri)));
      add(new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2), material);
    };
    rim(0.62, 0.56, mat(COLORS.mitoRim, { side: THREE.DoubleSide }));
    rim(0.47, 0.41, mat(COLORS.mitoInnerRim, { side: THREE.DoubleSide }));
    // cristae: folds of the inner membrane reaching in from alternate sides
    const Rc = 0.43, reach = 0.14;
    const cs = new THREE.Shape();
    cs.moveTo(reach, 0); cs.lineTo(-Rc, 0);
    cs.absarc(0, 0, Rc, Math.PI, 2 * Math.PI - Math.acos(reach / Rc), false);
    cs.lineTo(reach, 0);
    const cGeo = new THREE.ExtrudeGeometry(cs, { depth: 0.09, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2, curveSegments: 20 });
    cGeo.translate(0, 0, -0.045).rotateY(Math.PI / 2);
    const cm = mat(COLORS.mitoInner, { side: THREE.DoubleSide });
    for (let k = 0; k < 9; k++) {
      const c = add(cGeo, cm);
      c.position.x = -1.08 + k * 0.27;
      if (k % 2) c.scale.z = -1;
    }
  }

  // ---------- Scattered organelles ----------
  // Where the magnified view of the inner mitochondrial membrane is drawn: above and in front of the cut-open mitochondrion.
  const SCREEN_UP = new V3(0, 1, 0).addScaledVector(HOME_DIR, -HOME_DIR.y).normalize();
  // Cellular respiration is seen from almost straight above, facing the flat cut through the mitochondrion, so the
  // cut reads as a two-dimensional section. ATP_UP is "up the screen" in that view.
  const homeFlat = new V3(HOME_DIR.x, 0, HOME_DIR.z).normalize();
  const ATP_DIR = new V3(0, Math.cos(rad(20)), 0).addScaledVector(homeFlat, Math.sin(rad(20)));
  const ATP_UP = new V3(0, 1, 0).addScaledVector(ATP_DIR, -ATP_DIR.y).normalize();
  const MAG = H.clone().addScaledVector(ATP_UP, 2.0).addScaledVector(ATP_DIR, 1.0);
  // A late endosome and a lysosome for the trafficking pathway. They lie in the plane of the section through the
  // Golgi, below it, so that on screen the enzyme's destination is clearly apart from the Golgi.
  const onAxis = (along, y) => new V3(N.x + Math.SQRT1_2 * along, y, N.z + Math.SQRT1_2 * along);
  const LE2 = onAxis(7.9, -4.6), LYS2 = onAxis(5.9, -5.5);
  const blockers = [
    { c: N, r: 4.3 }, { c: G, r: 2.7 }, { c: S, r: 2.8 }, { c: Cn, r: 1.4 }, { c: H, r: 2.2 },
    // keep the pathway landmarks and the routes between them clear
    { c: EE, r: 1.7 }, { c: LE, r: 1.5 }, { c: LYS, r: 1.7 }, { c: GLY, r: 1.5 },
    ...[4.6, 6, 7.4, 8.8, 10.2].map((r) => ({ c: fromNucleus(sigDir, r), r: 1.1 })),
    { c: LE2, r: 1.4 }, { c: LYS2, r: 1.5 }, { c: LE2.clone().lerp(LYS2, 0.5), r: 1.2 },
    { c: GLY.clone().lerp(H, 0.5), r: 1.2 }, { c: transFace.clone().lerp(LE, 0.5), r: 1.3 },
    { c: MAG, r: 2.3 },
  ];
  const sightlines = [{ c: N, r: 3.6 }, { c: H, r: 1.8 }, { c: LYS, r: 1.0 }];
  const blocked = (p, pad = 0) => { // pad: extra clearance for long organelles
    if (blockers.some((b) => b.c.distanceTo(p) < b.r + pad)) return true;
    for (const sl of sightlines) {
      const v = p.clone().sub(sl.c), along = v.dot(HOME_DIR);
      if (along > 0 && v.addScaledVector(HOME_DIR, -along).length() < sl.r) return true;
    }
    const v = p.clone().sub(N), r = v.length();
    if (r < 6.9) {
      const el = THREE.MathUtils.radToDeg(Math.asin(v.y / r));
      const az = THREE.MathUtils.radToDeg(Math.atan2(v.z, v.x));
      if (el > -72 && el < 8 && az > -62 && az < 152) return true; // rough ER zone
    }
    return false;
  };
  const taken = [];
  const scatter = (n, minD, margin = 0.84, track = true, pad = 0) => {
    const out = [];
    let guard = 0;
    while (out.length < n && guard++ < 20000) {
      const p = new V3((R() * 2 - 1) * CELL_R.x, (R() * 2 - 1) * CELL_R.y, (R() * 2 - 1) * CELL_R.z);
      if (ell(p) > margin * margin || blocked(p, pad)) continue;
      if (track && taken.some((q) => q.distanceTo(p) < minD)) continue;
      if (track) taken.push(p);
      out.push(p);
    }
    return out;
  };
  // the instance nearest the default camera is the one the camera flies to
  const nearest = (pts) => pts.reduce((best, p) => (p.dot(HOME_DIR) > best.dot(HOME_DIR) ? p : best), pts[0]);

  const mitoPts = scatter(9, 2.9, 0.8, true, 1.1);
  {
    // curved, bean-like bodies of varied length
    // The outer membrane is see-through, so the cristae inside show: folds of the inner membrane reaching in from
    // alternate sides, as in the cut-open one.
    const mm = mat(COLORS.mitochondria, { transparent: true, opacity: 0.42, depthWrite: false, roughness: 0.35 });
    const cm = mat(COLORS.mitoInner);
    const crista = new THREE.CylinderGeometry(1, 1, 0.07, 20);
    const Y = new V3(0, 1, 0), T = new V3(), side = new V3();
    mitoPts.forEach((p) => {
      const d = randDir(), len = 1.7 + R() * 1.9, r = 0.36 + R() * 0.08;
      const bend = new V3().crossVectors(d, randDir()).normalize().multiplyScalar(0.2 + R() * 0.55);
      const pts = [p.clone().addScaledVector(d, -len / 2), p.clone().add(bend), p.clone().addScaledVector(d, len / 2)];
      const curve = new THREE.CatmullRomCurve3(pts);
      const L = curve.getLength(), n = Math.max(3, Math.round((L - 2 * r) / 0.24));
      const across = new V3().crossVectors(d, bend).normalize();
      for (let k = 0; k < n; k++) {
        const u = (r * 0.9 + ((L - 1.8 * r) * (k + 0.5)) / n) / L;
        curve.getTangentAt(u, T);
        side.crossVectors(T, across).normalize();
        const c = mesh(gMito, crista, cm);
        c.position.copy(curve.getPointAt(u)).addScaledVector(side, (k % 2 ? 1 : -1) * r * 0.2);
        c.quaternion.setFromUnitVectors(Y, T);
        c.scale.set(r * 0.68, 1, r * 0.68);
      }
      mesh(gMito, sausage(curve, r), mm).renderOrder = 2;
    });
  }

  // a slightly irregular ball
  const lumpy = (r, amp) => {
    const g = new THREE.SphereGeometry(r, 26, 18);
    const pos = g.attributes.position, v = new V3(), d = new V3();
    const ph = [R() * 6, R() * 6, R() * 6];
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      d.copy(v).normalize();
      v.multiplyScalar(1 + amp * (Math.sin(d.x * 3.1 + ph[0]) * Math.sin(d.y * 2.7 + ph[1]) + 0.6 * Math.sin(d.z * 4.3 + ph[2])));
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return g;
  };
  // An organelle sliced open towards the default view. `fill(place, r)` adds what is seen on the cut face.
  const cutOpen = (group, C, r, shellColor, lumenColor, fill) => {
    const plane = [new THREE.Plane(HOME_DIR.clone().negate(), HOME_DIR.dot(C))];
    const clipped = (p) => p.clone().sub(C).dot(HOME_DIR) > 0;
    const shellGeo = new THREE.SphereGeometry(r, 32, 22);
    mesh(group, shellGeo, mat(shellColor, { clippingPlanes: plane, roughness: 0.3, clearcoat: 0.6 }), clipped).position.copy(C);
    const face = new THREE.Group();
    face.position.copy(C);
    face.quaternion.setFromUnitVectors(new V3(0, 0, 1), HOME_DIR);
    group.add(face);
    const place = (geo, material) => {
      const m = new THREE.Mesh(geo, material);
      m.userData.id = group.name;
      face.add(m);
      return m;
    };
    const flat = { clearcoat: 0, roughness: 0.8 };
    place(new THREE.RingGeometry(r * 0.88, r, 40), mat(new THREE.Color(shellColor).multiplyScalar(0.6), flat)); // cut membrane
    place(new THREE.CircleGeometry(r * 0.88, 40), mat(lumenColor, flat));
    fill(place, r * 0.88);
  };

  const gLyso = part('lysosomes');
  const gEndo = part('endosomes');
  {
    // early endosome: an irregular sac with sorting tubules
    const em = mat(COLORS.endosomes, { roughness: 0.35, clearcoat: 0.5 });
    mesh(gEndo, lumpy(0.42, 0.12), em).position.copy(EE);
    for (let i = 0; i < 3; i++) {
      const d = randDir(), bend = randDir().multiplyScalar(0.25);
      const pts = [EE.clone().addScaledVector(d, 0.3), EE.clone().addScaledVector(d, 0.65).add(bend), EE.clone().addScaledVector(d, 0.95)];
      mesh(gEndo, sausage(new THREE.CatmullRomCurve3(pts), 0.08, 10, 8, 4), em);
    }
    // late endosome: rounder and darker
    const lateMat = mat(COLORS.endosomeLate, { roughness: 0.35, clearcoat: 0.5 });
    mesh(gEndo, lumpy(0.48, 0.06), lateMat).position.copy(LE);
    mesh(gEndo, lumpy(0.5, 0.06), lateMat).position.copy(LE2);
  }

  const lysoPts = scatter(6, 1.8);
  const lysoHero = LYS;
  {
    const lm = mat(COLORS.lysosomes, { roughness: 0.3, clearcoat: 0.6 });
    lysoPts.forEach((p) => { if (p !== lysoHero) mesh(gLyso, lumpy(0.36 + R() * 0.16, 0.07), lm).position.copy(p); });
    mesh(gLyso, lumpy(0.55, 0.07), lm).position.copy(LYS2);
    // cut open: dense, patchy material being digested
    const dense = mat(COLORS.lysoDense, { clearcoat: 0, roughness: 0.8 }), mid = mat(COLORS.lysoMid, { clearcoat: 0, roughness: 0.8 });
    cutOpen(gLyso, lysoHero, 0.52, COLORS.lysosomes, COLORS.lysoLumen, (place, rr) => {
      for (let i = 0; i < 9; i++) {
        const a = R() * Math.PI * 2, d = Math.sqrt(R()) * rr * 0.72, sz = rr * (0.12 + R() * 0.2);
        const m = place(lumpy(1, 0.25), i % 3 ? dense : mid);
        m.position.set(Math.cos(a) * d, Math.sin(a) * d, 0);
        m.scale.set(sz, sz * (0.6 + R() * 0.6), sz * 0.35);
      }
    });
  }

  const gPerox = part('peroxisomes');
  const peroxPts = scatter(6, 1.6);
  const peroxHero = nearest(peroxPts);
  {
    const pm = mat(COLORS.peroxisomes, { roughness: 0.3, clearcoat: 0.6 });
    peroxPts.forEach((p) => { if (p !== peroxHero) mesh(gPerox, lumpy(0.24 + R() * 0.07, 0.03), pm).position.copy(p); });
    // cut open: an even, finely granular matrix of enzymes
    const grain = mat(COLORS.peroxGrain, { clearcoat: 0, roughness: 0.8 });
    const dot = new THREE.SphereGeometry(1, 8, 6);
    cutOpen(gPerox, peroxHero, 0.34, COLORS.peroxisomes, COLORS.peroxLumen, (place, rr) => {
      for (let i = 0; i < 70; i++) {
        const a = R() * Math.PI * 2, d = Math.sqrt(R()) * rr * 0.92;
        const m = place(dot, grain);
        m.position.set(Math.cos(a) * d, Math.sin(a) * d, 0);
        m.scale.setScalar(rr * 0.035);
      }
    });
  }

  // ---------- Vesicles ----------
  const gVes = part('vesicles');
  {
    const vm = mat(COLORS.vesicles, { roughness: 0.25, clearcoat: 0.7 });
    const vg = new THREE.SphereGeometry(0.2, 14, 10);
    const spots = [];
    const jitter = (c, s) => c.clone().add(new V3(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(s));
    for (let i = 0; i < 5; i++) spots.push(jitter(cisFace.clone().addScaledVector(golgiDir, -0.5), 1.6));
    for (let i = 0; i < 8; i++) spots.push(jitter(transFace.clone().addScaledVector(golgiDir, 0.5 + R() * 1.6), 2.0));
    scatter(8, 1.2).forEach((p) => spots.push(p));
    spots.forEach((p) => { if (ell(p) < 0.9) mesh(gVes, vg, vm).position.copy(p); });
  }

  // ---------- Free ribosomes (layer) ----------
  const gRibo = part('ribosomes');
  {
    const pts = scatter(900, 0, 0.92, false);
    const im = new THREE.InstancedMesh(new THREE.SphereGeometry(0.06, 6, 5), mat(COLORS.ribosomes), pts.length);
    const m4 = new THREE.Matrix4();
    pts.forEach((p, i) => im.setMatrixAt(i, m4.makeTranslation(p.x, p.y, p.z)));
    im.userData.id = 'ribosomes';
    gRibo.add(im);
  }

  // ---------- Cytoskeleton (layer) ----------
  const gCyto = part('cytoskeleton');
  {
    const tm = mat(COLORS.cytoskeleton);
    let made = 0, guard = 0;
    while (made < 30 && guard++ < 400) {
      const d = randDir();
      // skip microtubules that would pass through the nucleus
      const toN = N.clone().sub(Cn), along = toN.dot(d);
      if (along > 0 && toN.clone().addScaledVector(d, -along).length() < NUC_R + 0.4) continue;
      const end = Cn.clone().lerp(membraneHit(Cn, d), 0.95);
      const mid = Cn.clone().lerp(end, 0.5).add(randDir().multiplyScalar(0.6));
      mesh(gCyto, new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(Cn.clone(), mid, end), 24, 0.055, 6), tm);
      made++;
    }
    // actin layer just under the membrane
    const seg = [];
    for (let i = 0; i < 420; i++) {
      const d = randDir();
      const p = new V3(d.x * CELL_R.x, d.y * CELL_R.y, d.z * CELL_R.z).multiplyScalar(0.955 * bump(d));
      const tangent = new V3().crossVectors(d, randDir()).normalize().multiplyScalar(0.8);
      seg.push(p.clone().sub(tangent), p.clone().add(tangent));
    }
    const lm = new THREE.LineBasicMaterial({ color: COLORS.cytoskeleton, clippingPlanes: cut.planes, clipIntersection: cut.intersect });
    cutMats.push(lm);
    lm.userData.base = { opacity: 1, transparent: false, depthWrite: true };
    gCyto.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(seg), lm));
  }

  // ---------- Where the camera flies to, and where labels sit ----------
  const whole = { center: new V3(0, -0.5, 0), radius: 11.5 };
  const erDir = sph(45, -14);
  const focus = {
    membrane: { ...whole, anchor: membraneHit(new V3(), new V3(-0.8, 0.5, 0.35).normalize()) },
    cytosol: { ...whole, anchor: new V3(-2, -5, 5.5) },
    nucleus: { center: N.clone(), radius: 4.2, anchor: fromNucleus(new V3(-0.35, 0.9, 0.25).normalize(), NUC_R) },
    nucleolus: { center: nucleolusPos, radius: 1.8 },
    rer: { center: fromNucleus(sph(45, -30), 4.6), radius: 4.2, anchor: fromNucleus(sph(105, -16), 5.7) },
    ser: { center: S, radius: 3 },
    ribosomes: { center: fromNucleus(sph(60, -32), 5.75), radius: 1.3 },
    golgi: { center: G, radius: 2.8 },
    vesicles: { center: transFace.clone().addScaledVector(golgiDir, 1), radius: 2.2 },
    mitochondria: { center: H, radius: 2.3 },
    endosomes: { center: EE.clone().lerp(LE, 0.5), radius: 1.9, anchor: EE },
    lysosomes: { center: LYS, radius: 1.5 },
    peroxisomes: { center: nearest(peroxPts), radius: 1.3 },
    centrosome: { center: Cn, radius: 1.5 },
    cytoskeleton: { ...whole, anchor: Cn.clone().lerp(membraneHit(Cn, new V3(0.2, 1, 0.3).normalize()), 0.6) },
  };
  for (const id in focus) {
    parts[id].focus = focus[id];
    parts[id].anchor = focus[id].anchor || focus[id].center;
    parts[id].anchors = [parts[id].anchor];
  }
  // Extra places a label may move to when its usual spot is hidden behind something.
  parts.mitochondria.anchors.push(...mitoPts);
  parts.lysosomes.anchors.push(...lysoPts);
  parts.endosomes.anchors.push(LE);
  parts.peroxisomes.anchors.push(...peroxPts.filter((p) => p !== peroxHero));
  for (const d of [[-1, 0.2, 0], [0, 0.2, -1], [-0.6, 0.5, -0.6], [0.7, -0.2, -0.7], [-0.7, -0.2, 0.7], [0, -1, 0]]) {
    parts.nucleus.anchors.push(fromNucleus(new V3(...d).normalize(), NUC_R));
  }
  for (const d of [[0.35, 0.5, -0.8], [-0.5, 0.3, -0.8], [-0.6, -0.6, -0.5], [0.5, -0.8, 0.4], [-0.9, -0.2, 0.3]]) {
    parts.membrane.anchors.push(membraneHit(new V3(), new V3(...d).normalize()));
  }

  // ---------- Routes followed in the pathways ----------
  // Each step has the camera's centre and radius, optional paths for the moving parts,
  // and `patch` when a piece of membrane must be shown at that spot.
  const rim = fromNucleus(sph(45, -6), 3.95);
  const mid = (a, b, lift = 0) => a.clone().lerp(b, 0.5).add(new V3(0, lift, 0));
  const out = (pt, d) => pt.clone().addScaledVector(pt.clone().normalize(), d); // d micrometres outside (+) or inside (-) the membrane
  // a point inside the cut-open mitochondrion: along its length, up, and across
  const heroAxis = new V3(Math.SQRT1_2, 0, -Math.SQRT1_2), heroSide = new V3(Math.SQRT1_2, 0, Math.SQRT1_2);
  const mito = (x, y, z) => H.clone().addScaledVector(heroAxis, x).add(new V3(0, y, 0)).addScaledVector(heroSide, z);

  // Viewing direction that shows the membrane at a point side-on, with the inside of the cell in view.
  const profile = (pt) => {
    const o = pt.clone().normalize(), along = new V3().crossVectors(o, new V3(0, 1, 0)).normalize();
    if (along.dot(HOME_DIR) < 0) along.negate();
    return along.add(new V3(0, 0.3, 0)).addScaledVector(o, -0.2).normalize();
  };
  const entryView = profile(entryPoint), glucoseView = profile(glucoseEntry);

  const erMade = [fromNucleus(erDir, 3.8), fromNucleus(erDir, 3.95), fromNucleus(sph(45, -10), 3.95), rim];
  const erToCis = [rim, fromNucleus(sph(45, 5), 4.9), fromNucleus(sph(45, -8), 6.0), cisFace];
  const toSurface = [transFace, transFace.clone().lerp(exitPoint, 0.5), exitPoint.clone().addScaledVector(golgiDir, -0.45)];

  const magView = HOME_DIR.clone().addScaledVector(SCREEN_UP, 0.22).normalize();
  // Flat magnified views are drawn on the screen beside the real spot (`pin`), so the camera never travels to them.
  // Each is turned so that its membrane runs the same way on screen as the real one, seen from direction `z`.
  const PANEL = { W: 1.7, top: 1.2, bottom: -1.95 }; // half-width along the membrane; height above and below it
  // yDir: which way the upper side of the view faces in the cell
  const magPanel = (pin, yDir, z) => {
    const u = new V3(0, 1, 0).addScaledVector(z, -z.y).normalize(), r = new V3().crossVectors(u, z); // up and right on screen
    let rot = Math.atan2(yDir.dot(u), yDir.dot(r)) - Math.PI / 2;
    const quarter = Math.round(rot / (Math.PI / 2)) * (Math.PI / 2);
    rot = quarter;                                            // always a quarter-turn, so the view stays square to the screen
    return { pin: pin.clone(), rot, up: [Math.round(Math.sin(rot)), Math.round(Math.cos(rot))] }; // `up`: screen-up in the view's own axes
  };
  const exitView = profile(exitPoint);
  // The viewing direction that shows a set of movements best: at right angles to the main line of travel, so
  // things move across the screen and not towards or away from the viewer. Among those directions it favours
  // the one that spreads the rest of the travel across the screen, stays near `prefer`, and looks slightly down.
  const bestView = (pts, prefer) => {
    const c = new V3();
    pts.forEach((p) => c.add(p));
    c.divideScalar(pts.length);
    const rel = pts.map((p) => p.clone().sub(c)), total = rel.reduce((s, v) => s + v.lengthSq(), 0) || 1;
    let e1 = new V3(1, 0.3, 0.2).normalize();          // the main line of travel, by repeated multiplication
    for (let k = 0; k < 40; k++) {
      const next = new V3();
      rel.forEach((v) => next.addScaledVector(v, v.dot(e1)));
      if (next.lengthSq() < 1e-12) break;
      e1 = next.normalize();
    }
    const a = new V3().crossVectors(e1, Math.abs(e1.y) < 0.9 ? new V3(0, 1, 0) : new V3(1, 0, 0)).normalize(), b = new V3().crossVectors(e1, a);
    let best = prefer.clone(), top = -Infinity;
    for (let k = 0; k < 360; k += 2) {
      const d = a.clone().multiplyScalar(Math.cos(rad(k))).addScaledVector(b, Math.sin(rad(k)));
      const across = rel.reduce((s, v) => s + v.lengthSq() - v.dot(d) ** 2, 0) / total;
      const score = across + 0.25 * d.dot(prefer) - 0.8 * Math.abs(d.y - 0.35);
      if (score > top) { top = score; best = d; }
    }
    return best;
  };
  // Gene to protein and Protein trafficking face the section through the nucleus, ER and Golgi, so those
  // compartments appear in cross-section as in a textbook figure and the routes lie in the plane of the screen.
  const geneDir = sph(135, 14);
  const endoDir = bestView([out(entryPoint, 1.5), entryPoint, EE, LE, LYS], entryView);
  const traffDir = geneDir;
  const ldlMag = magPanel(entryPoint, entryPoint.clone().normalize(), endoDir);     // plasma membrane: taking in LDL
  const exoMag = magPanel(exitPoint, exitPoint.clone().normalize(), traffDir);      // plasma membrane: secretion
  const sortMag = magPanel(transFace, golgiDir.clone().negate(), traffDir);         // far side of the Golgi
  const riboMag = magPanel(fromNucleus(erDir, 3.95), erDir, geneDir);               // a ribosome on the rough ER
  const rtkMag = magPanel(sigPoint, sigDir, geneDir);                               // plasma membrane: a signal arriving

  // Camera positions ("shots"). Each pathway keeps one viewing direction and uses as few shots as it can,
  // so the camera rarely moves and never turns. Steps that share a shot do not move the camera at all.
  const fit = (pts, pad = 0.8) => {
    const c = new V3();
    pts.forEach((p) => c.add(p));
    c.divideScalar(pts.length);
    return { center: c, radius: Math.max(...pts.map((p) => p.distanceTo(c))) + pad };
  };
  const sigShot = { section: 'axis', shot: 'signal', center: fromNucleus(sigDir, sigL / 2 + 0.6), radius: sigL / 2 + 0.9, dir: geneDir, patch: 'signal' };
  const geneShot = { section: 'axis', shot: 'gene', center: fromNucleus(erDir, 2.5), radius: 3.6, dir: geneDir };
  const endoShot = { section: 'entry', shot: 'endo', ...fit([entryPoint, EE, LE, LYS], 1.0), dir: endoDir, patch: 'entry' };
  const fuelShot = { shot: 'fuel', ...fit([out(glucoseEntry, 1.6), GLY, H], 0.9), patch: 'glucose', dir: ATP_DIR };
  const cycleShot = { shot: 'cycle', center: H.clone(), radius: 1.0, dir: ATP_DIR };
  // one position for the whole of Protein trafficking, so both destinations are in view from the first step
  const traffShot = { section: 'axis', shot: 'traffic', ...fit([fromNucleus(erDir, 3.8), cisFace, exitPoint, LE2, LYS2], 0.7), dir: traffDir, patch: 'exit' };
  // Where the cell meets empty space, the shot is moved so the cell sits to one side and the magnified views
  // open in the space outside it. `pin` is a point on the cell's edge; `mags` are the views that use this shot.
  const makeRoom = (shot, pin, mags) => {
    const z = shot.dir, u = new V3(0, 1, 0).addScaledVector(z, -z.y).normalize(), right = new V3().crossVectors(u, z);
    const across = pin.clone().sub(shot.center).dot(right), side = Math.sign(across) || 1;
    mags.forEach((m) => { m.side = side > 0 ? 'right' : 'left'; });
    // the same shot, with `slide`: how far to move sideways so the cell's edge is just short of the middle of the
    // screen. On a narrow screen the view opens along the top instead, and the slide is not used (see aim in main.js).
    return { ...shot, shot: `${shot.shot}-aside`, panel: side > 0 ? 'right' : 'left', slide: right.clone().multiplyScalar(across + side * shot.radius * 0.2) };
  };
  // cellular respiration: the magnified view of the inner membrane opens beside the mitochondrion
  const atpMag = { pin: mito(0.3, 0, (Math.sign(heroSide.dot(ATP_UP)) || 1) * 0.44), rot: 0, up: [0, 1], box: { W: 2.15, top: 1.2, bottom: -1.5 } };
  // its view is wide, so it runs along the top of the screen and the mitochondrion sits below it
  atpMag.side = 'top';
  const chainShot = { shot: 'chain', center: H.clone(), radius: 1.9, dir: ATP_DIR, panel: 'top', mag: 'atpMag' };
  const traffAside = makeRoom(traffShot, exitPoint, [sortMag, exoMag]);
  const sigAside = makeRoom(sigShot, sigPoint, [rtkMag]);
  const endoAside = makeRoom(endoShot, entryPoint, [ldlMag]);
  // autophagy: a damaged mitochondrion is wrapped and taken to the cut-open lysosome. It is seen from the same side as
  // the opening view of the cell, and happens in open cytosol up and to the left of the lysosome as seen from there.
  const autoAt = (() => {
    const up = new V3(0, 1, 0).addScaledVector(HOME_DIR, -HOME_DIR.y).normalize(), right = new V3().crossVectors(up, HOME_DIR);
    return LYS.clone().addScaledVector(right, -2.0).addScaledVector(up, 0.35).addScaledVector(HOME_DIR, 0.3);
  })();
  const autoShot = { shot: 'auto', ...fit([autoAt, LYS, autoAt.clone().add(new V3(0, 1.5, 0))], 0.75), dir: HOME_DIR };
  // protein quality control: molecules drawn large, in the same stretch of open cytosol, a little higher up
  const qualityAt = autoAt.clone().add(new V3(0, 1.5, 0));
  // everything happens in a wide magnified view, which runs along the top of the screen (as for membrane transport)
  const qualityShot = { shot: 'quality', center: qualityAt.clone(), radius: 1.45, dir: HOME_DIR };   // its magnified view is switched off for now; to bring it back add: panel: 'top', mag: 'qualMag', panelShare: 0.8
  const routes = {
    quality: { steps: Array.from({ length: 5 }, () => ({ ...qualityShot })) },
    autophagy: { steps: Array.from({ length: 5 }, () => ({ ...autoShot })) },
    gene: { steps: [
      { ...geneShot },
      { ...geneShot, path: [fromNucleus(erDir, 0.9), fromNucleus(erDir, 2.3), fromNucleus(erDir, NUC_R), fromNucleus(erDir, 3.8)] },
      { ...geneShot },
    ] },
    endocytosis: { steps: [
      { ...endoAside }, { ...endoAside }, { ...endoAside }, { ...endoAside },
      { ...endoShot, path: [EE, LE, LYS] },
      { ...endoShot },
    ] },
    // cell division has a cell of its own (see division.js), at the middle of the scene, seen from the front
    // one cell fills the view until it starts to pull apart; then the view widens once, to hold both daughter cells
    // meiosis ends as four cells in a block, so the view widens once, at the first division, and is turned a little so both sets of rings show
    // while a pair of chromosomes is shown magnified (prophase I), the cell moves aside to leave room for the view
    meiosis: { steps: Array.from({ length: 10 }, (_, k) => ({
      shot: k === 1 || k === 2 ? 'division-aside' : k < 5 ? 'division' : 'meiosis-wide', scene: 'division', center: new V3(0, 0, 0), radius: k < 5 ? 5.3 : 6.9,
      dir: (k < 5 ? new V3(0, 0.16, 1) : new V3(0.22, 0.26, 1)).normalize(),
      ...(k === 1 || k === 2 ? { panel: 'right', slide: new V3(3.4, 0, 0) } : {}),
    })) },
    // apoptosis also has a simplified cell of its own (see apoptosis.js); the view widens once, when the phagocyte arrives
    // while the pore and the apoptosome are shown magnified (stages 2 and 3), the cell moves aside to leave room for the view
    apoptosis: { steps: Array.from({ length: 6 }, (_, k) => ({
      shot: k === 1 || k === 2 ? 'apoptosis-aside' : k < 5 ? 'apoptosis' : 'apoptosis-wide', scene: 'division',
      center: new V3(k < 5 ? 0 : 3.3, 0, 0), radius: k < 5 ? 5.6 : 8.0, dir: new V3(0, 0.16, 1).normalize(),
      ...(k === 1 || k === 2 ? { panel: 'right', slide: new V3(3.6, 0, 0) } : {}),
    })) },
    mitosis: { steps: Array.from({ length: 7 }, (_, k) => ({ shot: k < 5 ? 'division' : 'division-wide', scene: 'division', center: new V3(0, 0, 0), radius: k < 5 ? 5.3 : 7.7, dir: (k < 5 ? new V3(0, 0.16, 1) : new V3(0.4, 0.22, 1)).normalize() })) },   // turned a little once the ring appears, so it is seen as a ring
    // membrane transport: everything happens in a wide magnified view of the membrane, which runs along the top of the screen
    transport: { steps: Array.from({ length: 6 }, () => ({ section: 'axis', shot: 'transport', center: topPoint.clone().add(new V3(0, 0.15, 0)), radius: 1.7, dir: geneDir, patch: 'top', panel: 'top', mag: 'transMag', panelShare: 0.8 })) },   // the view is the whole story here, so it gets most of the screen
    atp: { steps: [
      { ...fuelShot, path: [out(glucoseEntry, 2.4), out(glucoseEntry, 0.3), out(glucoseEntry, -0.9), GLY] },
      { ...fuelShot },
      { ...fuelShot, path: [GLY, mito(1.3, 0.35, 1.4), mito(0.14, -0.1, 0.9), mito(0.14, -0.1, 0.1)] },
      { ...cycleShot },
      { ...chainShot },
      { ...chainShot },
    ] },
    rtk: { steps: [{ ...sigAside }, { ...sigAside }, { ...sigShot }, { ...sigShot }, { ...sigShot }, { ...sigShot }, { ...sigAside }] },
    steroid: { steps: [{ ...sigShot }, { ...sigShot }, { ...sigShot }, { ...sigShot }, { ...sigShot }] },
    trafficking: { steps: [
      { ...traffShot, path: erMade },
      { ...traffShot, path: erToCis },
      { ...traffShot, path: [cisFace, G.clone(), transFace] },
      { ...traffAside },
      { ...traffAside, path: toSurface },
      { ...traffAside, path: [transFace, transFace.clone().lerp(LE2, 0.5).addScaledVector(golgiDir, 0.5), LE2] },
      { ...traffAside, path: [LE2, LYS2] },
    ] },
  };
  // ---------- Sections: a pathway can show compartments cut through the plane its molecules travel in ----------
  // The half nearer the viewer is removed, so the inside of each compartment is open to view.
  const sectionDefs = {
    axis: { point: N, normal: SECTION_N, caps: [axisCaps, erCaps, golgiCaps] },                                    // every structure
    // through the middle of the early and late endosomes, turned as near to the viewer as that allows
    entry: { point: mid(EE, LE), normal: endoDir.clone().addScaledVector(LE.clone().sub(EE).normalize(), -endoDir.dot(LE.clone().sub(EE).normalize())).normalize(), parts: ['endosomes'] },
  };
  const sectionPlane = new THREE.Plane();
  let sectionMats = null, sectionNow = null;
  const setSection = (name = null) => {
    if (name === sectionNow) return;
    sectionNow = name;
    if (!sectionMats) {
      // every material once, with how it is normally drawn and which structure it belongs to
      sectionMats = new Map();
      root.traverse((o) => {
        if (!o.material) return;
        let owner = o;
        while (owner && !parts[owner.name]) owner = owner.parent;
        for (const m of [].concat(o.material)) {
          if (!sectionMats.has(m)) sectionMats.set(m, { side: m.side, planes: m.clippingPlanes, intersect: m.clipIntersection, part: owner ? owner.name : '' });
        }
      });
    }
    const def = sectionDefs[name];
    if (def) sectionPlane.set(def.normal.clone().negate(), def.normal.dot(def.point) + 0.015);
    sectionMats.forEach((was, m) => {
      // structures with a cut-away of their own keep it, except the nucleus, whose corner cut gives way to the section
      const own = was.planes && was.planes !== nucPlanes;
      const cut = !!def && !own && (!def.parts || def.parts.includes(was.part));
      m.clippingPlanes = cut ? [sectionPlane] : was.planes;
      m.clipIntersection = cut ? false : was.intersect;
      m.side = cut ? THREE.DoubleSide : was.side;
      m.needsUpdate = true;
    });
    cornerFaces.visible = name !== 'axis';
    for (const k in sectionDefs) (sectionDefs[k].caps || []).forEach((g) => { g.visible = k === name; });
  };

  // named points and directions the animations need
  const marks = {
    autoAt, autoDir: HOME_DIR, qualityAt,
    golgiDir, exitPoint, entryPoint, entryOut: entryPoint.clone().normalize(), EE, LE, LYS, GLY, H, heroAxis, heroSide,
    tca: mito(0.135, -0.1, 0),
    mito, glucoseEntry, glucoseOut: glucoseEntry.clone().normalize(),
    atpMag,
    panel: PANEL, LYS2, exitOut: out(exitPoint, 0.7),
    ldlMag,
    rtkMag,
    sig: { origin: N, dir: sigDir, L: sigL, nucR: NUC_R },
    riboMag,
    // apoptosis: the mitochondrion that is followed, and where the apoptosome forms (see HERO and WHEEL in apoptosis.js)
    apoPore: { pin: new V3(2.2, -0.3, 0.8), rot: 0, up: [0, 1], side: 'right', box: { W: 1.5, top: 1.4, bottom: -1.4 } },
    apoWheel: { pin: new V3(1.0, 1.65, 0.9), rot: 0, up: [0, 1], side: 'right', box: { W: 1.5, top: 1.4, bottom: -1.4 } },
    qualMag: { pin: qualityAt.clone(), rot: 0, up: [0, 1], side: 'top', share: 0.76, box: { W: 2.45, top: 1.42, bottom: -1.4 } },
    transMag: { pin: topPoint.clone(), rot: 0, up: [0, 1], side: 'top', share: 0.76, box: { W: 2.45, top: 1.46, bottom: -1.56 } },   // deep enough for the pump, which reaches far into the cytosol
    // meiosis: the long pair of chromosomes, where its chromatids cross (see PAIR in meiosis.js); the view opens part-way through pairing
    crossMag: { pin: new V3(-0.5, 0.85, 0.1), rot: 0, up: [0, 1], side: 'right', box: { W: 1.5, top: 1.5, bottom: -1.45 }, open: 0.4 },
    // Secretion has three magnified views in turn: kinesin walking (until kinEnd), SNAREs zipping up (until exoMag.at),
    // then the vesicle fusing. The first two are plain views to the right of the cell.
    exoMag: { ...exoMag, at: 0.58 },
    kinEnd: 0.38,
    kinMag: { pin: toSurface[1].clone(), rot: 0, up: [0, 1], side: 'right', box: { W: 1.9, top: 1.25, bottom: -1.25 } },
    // the SNARE view is turned like the view of fusion after it; its own axes have the cytosol up, where that one has the outside up
    snareMag: { pin: exitPoint.clone(), rot: exoMag.rot + Math.PI, up: [-exoMag.up[0], -exoMag.up[1]], side: 'right', box: { W: 1.7, top: 1.25, bottom: -1.75 } },
    pore: fromNucleus(erDir, NUC_R), erDir,
    sortMag: { ...sortMag, open: 0.3 },   // when it opens in the stage that starts in the whole cell
    cristae: [-0.81, -0.27, 0, 0.27, 0.54, 0.81].map((x, i) => mito(x, -0.06, i % 2 ? -0.12 : 0.12)),
  };

  setCut('follow');
  return { root, parts, routes, marks, patches, whole, setCut, setViewDir, setSection, isOpenAt: (p) => cut.test(p) };
}
