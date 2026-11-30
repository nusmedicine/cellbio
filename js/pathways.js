// The moving symbols for each pathway, and how they move during each step.
// The wording for the pathways lives in content.js; the routes they follow are set in cell.js.
import * as THREE from 'three';
import { createDivision, MITOSIS_SECONDS } from './division.js';
import { createMeiosis, MEIOSIS_SECONDS } from './meiosis.js';
import { createApoptosis, APOPTOSIS_SECONDS } from './apoptosis.js';
import { createAutophagy, AUTOPHAGY_SECONDS } from './autophagy.js';
import { moleculeGeometry, sliceMesh, SLICE_LIFT } from './molecules.js';
import { createQuality, QUALITY_SECONDS } from './quality.js';

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const seg = (t, a, b) => Math.min(Math.max((t - a) / (b - a), 0), 1); // progress of t through the window a..b

// How long each step's animation lasts, in seconds.
const SECONDS = {
  gene: [5.0, 4.5, 10.0],
  endocytosis: [6.0, 6.5, 7.5, 7.0, 5.0, 4.2],
  atp: [4.2, 4.4, 5.0, 9.0, 8.0, 9.0],
  trafficking: [3.2, 4.0, 3.8, 8.0, 24.0, 11.0, 5.0],
  rtk: [8.0, 8.0, 9.0, 8.0, 9.0, 10.0, 8.0],
  steroid: [7.0, 8.0, 7.0, 8.0, 10.0],
  mitosis: MITOSIS_SECONDS,
  transport: [8, 9, 9, 13, 19, 14],
  meiosis: MEIOSIS_SECONDS,
  apoptosis: APOPTOSIS_SECONDS,
  autophagy: AUTOPHAGY_SECONDS,
  quality: QUALITY_SECONDS,
};
const TRAIL_COLOR = { rtk: 0xffc21a, steroid: 0xc6e84a, gene: 0xe0302a, endocytosis: 0xffc21a, atp: 0x2f8bff, trafficking: 0x00d6a0 };
const BLUE = 0x2f8bff;
// One switch for all the flat magnified views (false: every pathway is told in the cell alone).
const MAGNIFIED = true;
// Protein quality control's magnified view is switched off for now: that pathway is to be told in the cell itself.
const QUALITY_PANEL = false;

// Short labels drawn inside the magnified view of the inner mitochondrial membrane.
const MAG_TEXT = {
  title: 'Magnified view (not to scale)',
  above: 'Intermembrane space',
  below: 'Matrix',
  membrane: 'Inner membrane',
  synthase: 'ATP synthase',
  chain: 'Electron transport chain',
};

export function createTracer(scene, camera, cell) {
  const { routes, marks } = cell;
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  // ---------- Symbols. They are drawn on top of the cell so they are never hidden. ----------
  const all = [];
  const many = (n, make) => Array.from({ length: n }, make);
  const ball = new THREE.SphereGeometry(1, 20, 14);
  const rimMat = new THREE.MeshBasicMaterial({ color: 0x0d1b26, depthTest: false, transparent: true, opacity: 0.9 });
  // Solid symbols get a dark outline: a slightly larger copy drawn just before the symbol itself.
  const tok = (geo, color, o = {}, order = 100, parent = group, outline = o.opacity === undefined) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, ...o }));
    m.renderOrder = order;
    m.visible = false;
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    if (outline) {
      const rim = new THREE.Mesh(geo, rimMat);
      rim.scale.setScalar(geo === ball ? 1.24 : 1 + 0.022 / geo.boundingSphere.radius);
      rim.renderOrder = order - 1;
      m.add(rim);
    }
    m.userData.opacity = m.material.opacity;
    parent.add(m);
    all.push(m);
    return m;
  };
  // A symbol that has done its part, or is not yet in play, is faded to a pale ghost so that it does not compete
  // for attention. It loses its outline and its name tag; it is restored at the start of every frame.
  const fade = (m, to = 0.2) => {
    m.material.opacity = to;
    if (m.children[0]) m.children[0].visible = false;
    return m;
  };
  // White text with a dark edge, as a sprite that always faces the viewer.
  const textures = {};
  // `ink`: dark wording with a pale edge, for the light backgrounds inside the magnified views
  const PANEL_TITLE = 'Magnified view (not to scale)';
  // Wording drawn over the stage itself (name tags, the title above a magnified view) follows the page's light or
  // dark setting: on the pale stage of light mode it is dark with a pale edge, like the wording inside the views.
  const lightPage = window.matchMedia('(prefers-color-scheme: light)');
  const onStage = [];
  const textTexture = (label, ink) => {
    const text = label, key = ink ? `ink:${label}` : label;
    if (!textures[key]) {
      const c = document.createElement('canvas'), ctx = c.getContext('2d');
      const font = (ink ? '700' : '600') + ' 56px system-ui, sans-serif';
      ctx.font = font;
      c.width = Math.ceil(ctx.measureText(text).width) + 24;
      c.height = 80;
      ctx.font = font;
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 9;
      ctx.strokeStyle = ink ? 'rgba(255,255,255,0.9)' : 'rgba(20,20,20,0.85)';
      ctx.strokeText(text, 12, 42);
      ctx.fillStyle = ink ? '#14212b' : '#ffffff';
      ctx.fillText(text, 12, 42);
      textures[key] = new THREE.CanvasTexture(c);
      textures[key].colorSpace = THREE.SRGBColorSpace;   // without this, dark wording comes out washed to grey
      textures[key].userData = { aspect: c.width / c.height };
    }
    return textures[key];
  };
  const textSprite = (label, order = 103, ink = false) => {
    const map = textTexture(label, ink || lightPage.matches);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, transparent: true }));
    s.userData.aspect = map.userData.aspect;
    s.renderOrder = order;
    if (!ink) onStage.push({ s, label });
    return s;
  };
  lightPage.addEventListener('change', () => {
    for (const { s, label } of onStage) { s.material.map = textTexture(label, lightPage.matches); s.material.needsUpdate = true; }
  });
  // An arrowhead on a curve, pointing the way things travel along it.
  const head = (c, u, color, size = 0.055, opacity = 0.9) => {
    const m = new THREE.Mesh(new THREE.ConeGeometry(size, size * 2.8, 10), new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity }));
    m.position.copy(c.getPoint(u));
    m.quaternion.setFromUnitVectors(UP, c.getTangent(u).normalize());
    m.renderOrder = 99;
    return m;
  };
  // A thin pipe along a curve with arrowheads: a fixed route.
  const arrow = (pts, color, opacity, heads = [1], r = 0.014) => {
    const c = pts.length === 2 ? new THREE.LineCurve3(pts[0], pts[1]) : new THREE.CatmullRomCurve3(pts);
    const g = new THREE.Group();
    const pipe = new THREE.Mesh(new THREE.TubeGeometry(c, 40, r, 6), new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity }));
    pipe.renderOrder = 99;
    g.add(pipe);
    for (const u of heads) g.add(head(c, u, color, r * 3.4, Math.min(opacity + 0.15, 1)));
    return g;
  };
  const dot = new THREE.IcosahedronGeometry(0.15, 1);
  const poly = (sides, r) => new THREE.CylinderGeometry(r, r, 0.06, sides); // flat shape with one side per carbon atom
  const strand = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3([0, 1, 2, 3, 4, 5, 6].map((i) => new V3((i - 3) * 0.13, Math.sin(i * 1.6) * 0.1, 0))), 24, 0.045, 6);

  const T = {
    mrna: tok(strand, 0xe0302a, {}, 100, group, false),
    protein: tok(dot, 0xff2d9a),
    released: many(7, () => tok(dot, 0xff2d9a)),
    vesicle: tok(ball, 0xf2b21f, { opacity: 0.5 }, 99),
    smallVesicle: tok(ball, 0xe8b9a0, { opacity: 0.55 }, 99),
    ldl: tok(ball, 0xffc21a),
    receptor: tok(new THREE.ConeGeometry(0.09, 0.26, 10), 0x7a4dff),
    endoVesicle: tok(ball, 0xe8b9a0, { opacity: 0.55 }, 99),
    cholesterol: many(8, () => tok(ball, 0xfff0a8)),
    enzyme: tok(dot, 0x00d6a0),
    tag: tok(ball, 0xff3b30),
    // Making ATP
    glucose: tok(poly(6, 0.19), BLUE),
    glucoseSpare: many(6, () => tok(poly(6, 0.19), BLUE, { opacity: 0.5 })),
    transporter: many(2, () => tok(new THREE.CapsuleGeometry(0.1, 0.36, 4, 10), 0x4f9db3, {}, 99)),
    pyruvate: many(2, () => tok(poly(3, 0.13), BLUE)),
    acetyl: many(2, () => tok(new THREE.BoxGeometry(0.2, 0.06, 0.09), BLUE)),      // 2 carbons
    c6: tok(poly(6, 0.13), BLUE), c5: tok(poly(5, 0.125), BLUE), c4: tok(poly(4, 0.12), BLUE),
    atp: many(16, () => tok(new THREE.OctahedronGeometry(0.09), 0xffb300)),
    co2: many(6, () => tok(ball, 0x9aa0a6)),
    nadh: many(10, () => tok(ball, 0x00c2c7)),
    // Protein synthesis and secretion
    gene: tok(new THREE.CapsuleGeometry(0.05, 0.5, 4, 10), 0xffd54a),
    polymerase: tok(ball, 0x43a047),
    pore: tok(new THREE.TorusGeometry(0.2, 0.045, 8, 24), 0xc9b8ff, {}, 99),
    sugar: tok(poly(6, 0.07), 0x8fd3ff, {}, 101),
    foot: many(2, () => tok(ball, 0xff8a3d)),
    trackMark: tok(ball, 0x5fae6b),
    madeProtein: tok(dot, 0xff2d9a),                                             // the finished protein in Gene to protein
    // Cell signalling
    sig: {
      ras: tok(ball, 0x7ed957),
      raf: tok(ball, 0x3f7fd0), mek: many(2, () => tok(ball, 0x8e5bd6)), erk: many(4, () => tok(ball, 0xff7a3d)),
      p: many(9, () => tok(ball, 0xff5a36, {}, 102)),            // phosphate marks on active proteins
      target: many(2, () => tok(new THREE.IcosahedronGeometry(1, 0), 0x00b8d4)),   // proteins in the cytosol that the last kinase acts on
      fast: tok(ball, 0xffffff, {}, 100, group, false), slow: tok(ball, 0xffffff, {}, 100, group, false), // carry the two captions
      pulse: many(4, () => tok(ball, 0xffffff, {}, 103)),        // the signal passing from one kinase to the next
      tf: tok(new THREE.OctahedronGeometry(1), 0x00a6a6),
      hormone: many(2, () => tok(ball, 0xc6e84a, {}, 102)),
      carrier: tok(ball, 0x9fb3c8, {}, 99),
      // the receptor has the real outline of the hormone-binding part of the glucocorticoid receptor (see molecules.js)
      rec: many(2, () => { const m = tok(moleculeGeometry('steroidReceptor', 1 / 22), 0xc45bd6); m.children[0].scale.setScalar(1.16); return m; }),
      chaperone: many(2, () => tok(ball, 0x9aa0a6, {}, 99)),
      ribo: many(2, (_, k) => tok(ball, k ? 0x7f8fd6 : 0x5b6bb5, {}, 99)),   // a ribosome: large and small parts
      effector: many(4, () => tok(dot, 0xff2d9a)),                           // the new protein that carries out the response
    },
    dest: many(2, (_, k) => tok(new THREE.TorusGeometry(0.34, 0.04, 8, 36), k ? 0xff2d9a : 0x00d6a0)), // rings marking where each protein is bound
  };
  // clathrin coat: an open cage around the forming vesicle
  T.cage = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1, 1)),
    new THREE.LineBasicMaterial({ color: 0xb0672a, depthTest: false, transparent: true }));
  // the citric acid cycle, drawn as a ring
  T.ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.03, 6, 72),
    new THREE.MeshBasicMaterial({ color: BLUE, depthTest: false, transparent: true, opacity: 0.75 }));
  for (const f of [1 / 6, 1 / 2, 5 / 6]) {
    // arrowheads between the places where things leave the cycle; it runs clockwise from the top
    const a = Math.PI / 2 - f * Math.PI * 2;
    const tip = new THREE.Mesh(new THREE.CircleGeometry(0.17, 3), new THREE.MeshBasicMaterial({ color: BLUE, depthTest: false, transparent: true }));
    tip.position.set(Math.cos(a), Math.sin(a), 0);
    tip.rotation.z = a - Math.PI / 2;
    tip.renderOrder = 101;
    T.ring.add(tip);
  }
  for (const m of [T.cage, T.ring]) { m.renderOrder = 101; m.visible = false; group.add(m); all.push(m); }

  // Showing a symbol also brings it back to full strength, so fade() must come after show().
  const show = (m, pos, scale = 1) => {
    m.visible = true; m.position.copy(pos); m.scale.setScalar(scale);
    if (m.userData.opacity !== undefined) { m.material.opacity = m.userData.opacity; if (m.children[0]) m.children[0].visible = true; }
    return m;
  };
  const flatQ = new THREE.Quaternion().setFromAxisAngle(new V3(1, 0, 0), Math.PI / 2);
  const face = (m) => m.quaternion.copy(camera.quaternion).multiply(flatQ); // flat symbols face the viewer
  const spread = (i) => new V3(Math.sin(i * 2.4), Math.cos(i * 1.7), Math.sin(i * 4.1 + 1)).normalize();
  const tmp = new V3(), tmp2 = new V3(), camRight = new V3(), camUp = new V3();

  // Bold lines for the magnified views: flat bands, white with a dark edge, so they show on any background.
  const band = (count, color, order, opacity = 1) => {
    const pos = new Float32Array(count * 12), idx = [];
    for (let k = 0; k < count; k++) idx.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 1, k * 4 + 3, k * 4 + 2);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(idx);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity, side: THREE.DoubleSide }));
    m.renderOrder = order;
    m.frustumCulled = false;
    m.raycast = () => {};     // decoration only: never something the pointer can pick
    // segment k runs from (ax, ay, az) to (bx, by, bz) and is w wide; it lies flat, facing along z
    // `cap`: how far it runs past each end, as a share of half its width (little, for the short pieces of a curve)
    m.userData.set = (k, ax, ay, az, bx, by, bz, w, cap = 1) => {
      let nx = -(by - ay), ny = bx - ax;
      const len = Math.hypot(nx, ny) || 1;
      nx *= w / 2 / len; ny *= w / 2 / len;
      const ex = ((bx - ax) / len) * w / 2 * cap, ey = ((by - ay) / len) * w / 2 * cap; // run a little past each end, so corners meet
      pos.set([ax - ex + nx, ay - ey + ny, az, ax - ex - nx, ay - ey - ny, az, bx + ex + nx, by + ey + ny, bz, bx + ex - nx, by + ey - ny, bz], k * 12);
      geo.attributes.position.needsUpdate = true;
    };
    return m;
  };
  // a set of segments drawn as a dark band with a white band on top
  const boldLines = (segs, w) => {
    const g = new THREE.Group(), halo = band(segs.length, 0x0d1b26, 93, 0.85), core = band(segs.length, 0xffffff, 94);
    segs.forEach(([a, b], k) => {
      halo.userData.set(k, a.x, a.y, a.z, b.x, b.y, b.z, w * 2.4);
      core.userData.set(k, a.x, a.y, a.z, b.x, b.y, b.z, w);
    });
    g.add(halo, core);
    return g;
  };

  // ---------- Magnified view of the inner mitochondrial membrane ----------
  // Local axes: x to the right, y up (intermembrane space above, matrix below), z towards the viewer.
  // It is a framed view fixed to the screen, like the other magnified views; its proteins are solid shapes drawn flat.
  const mag = new THREE.Group();
  mag.visible = false;
  const X = { I: -1.2, III: -0.3, IV: 0.37, S: 1.62, C: 0.05, P: 0.13 }; // where each protein sits along the membrane (C: cytochrome c; P: how far from the middle of ATP synthase its proton channel is)
  const magT = {};
  {
    const solid = (geo, color, x, y, sx = 1, sy = 1, sz = 1, parent = mag) => {
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.55, depthTest: false, depthWrite: false, transparent: true }));
      m.renderOrder = 95;
      m.position.set(x, y, 0);
      m.scale.set(sx, sy, sz);
      parent.add(m);
      return m;
    };
    // The proteins have their real shapes (see molecules.js), all to one scale. They are solid bodies, so unlike the
    // flat symbols they are drawn with depth: the depth left by the cell behind is cleared just before them.
    const wipe = new THREE.Mesh(new THREE.PlaneGeometry(0.001, 0.001), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthTest: false, depthWrite: false }));
    wipe.renderOrder = 94.9;
    wipe.frustumCulled = false;
    wipe.onBeforeRender = (renderer) => renderer.clearDepth();
    mag.add(wipe);
    // Drawn like a cartoon: light from a fixed direction falls in three flat tones, and each protein has a dark outline.
    const toon = () => {
      const m = new THREE.ShaderMaterial({
        vertexColors: true, transparent: true,
        uniforms: { opacity: { value: 1 } },
        vertexShader: 'varying vec3 vC; varying vec3 vN; void main() { vC = color; vN = normalMatrix * normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform float opacity; varying vec3 vC; varying vec3 vN;
          void main() {
            float d = dot(normalize(vN), normalize(vec3(-0.35, 0.6, 0.72)));
            float tone = d > 0.45 ? 1.0 : d > 0.0 ? 0.86 : 0.7;
            gl_FragColor = vec4(vC * tone, opacity);
            #include <colorspace_fragment>
          }`,
      });
      return m;
    };
    const ink = new THREE.MeshBasicMaterial({ color: 0x1d2a33, side: THREE.BackSide, transparent: true });
    ink.onBeforeCompile = (sh) => { // the outline: the back of a slightly swollen copy
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed += normalize(normal) * 0.008;');
    };
    const real = (name, x, y, parent = mag) => {
      const geo = moleculeGeometry(name);
      const m = new THREE.Mesh(geo, toon());
      m.onBeforeRender = () => { m.material.uniforms.opacity.value = m.material.opacity; };
      m.renderOrder = 95;
      m.position.set(x, y, 0);
      const edge = new THREE.Mesh(geo, ink);
      edge.renderOrder = 95;
      m.add(edge);
      parent.add(m);
      return m;
    };
    // the membrane: drawn behind the proteins' middles, so the parts of them that cross it can be seen
    // and again, faintly, in front of them, so those parts look embedded in it
    const sheet = (opacity, order) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(4.16, 0.2), new THREE.MeshBasicMaterial({ color: 0xe98363, transparent: true, opacity, depthTest: false, depthWrite: false }));
      m.renderOrder = order;
      mag.add(m);
    };
    sheet(1, 94.5);
    sheet(0.3, 96);
    real('c1', X.I, 0);
    real('c3', X.III, 0);
    real('c4', X.IV, 0);
    real('cytc', X.C, 0.18);
    // ATP synthase: the ring in the membrane and the stalk turn together; the head and its side arm stay still
    magT.rotor = new THREE.Group();
    magT.rotor.position.set(X.S, 0, 0);
    mag.add(magT.rotor);
    real('rotor', 0, 0, magT.rotor);
    real('stator', X.S, 0);

    // text
    const label = (text, x, y, h = 0.15) => {
      const s = textSprite(text, 103, text !== PANEL_TITLE);
      s.scale.set(h * s.userData.aspect, h, 1);
      s.position.set(x, y, 0.45);
      mag.add(s);
      return s;
    };
    label(MAG_TEXT.title, 0, 1.33, 0.17);
    label(MAG_TEXT.above, -1.2, 1.02, 0.16);
    label(MAG_TEXT.below, -1.7, -1.3, 0.16);
    label(MAG_TEXT.membrane, 0.99, 0, 0.12);
    magT.chainLabel = label(MAG_TEXT.chain, -0.2, -0.84, 0.17);
    magT.synthaseLabel = label(MAG_TEXT.synthase, X.S - 0.1, 0.5, 0.15);

    // symbols that move within the magnified view (positions are in its local axes)
    magT.carrier = many(2, () => tok(ball, 0x00c2c7, {}, 100, mag));
    magT.electron = many(2, () => tok(ball, 0xfff200, {}, 101, mag));
    magT.proton = many(32, () => tok(ball, 0xffffff, {}, 100, mag));
    magT.flow = many(4, () => tok(ball, 0xffffff, {}, 100, mag));
    magT.o2 = tok(new THREE.CapsuleGeometry(0.055, 0.1, 4, 10), 0xe53935, {}, 100, mag);
    magT.water = many(2, () => tok(ball, 0x6ec6ff, {}, 100, mag));
    magT.atp = many(6, () => tok(new THREE.OctahedronGeometry(0.09), 0xffb300, {}, 100, mag));
    // the route of an electron pair: complex I, through the membrane to III, over the top via cytochrome c, to IV
    magT.wire = new THREE.CatmullRomCurve3([
      new V3(X.I - 0.55, -0.42, 0), new V3(X.I - 0.3, -0.03, 0), new V3(X.I + 0.5, 0, 0), new V3(X.III, 0, 0),
      new V3(X.C, 0.2, 0), new V3(X.IV, 0.05, 0), new V3(X.IV, -0.2, 0),
    ]);
    // fixed arrows: the electrons' route, where protons are pumped, and the way back through ATP synthase
    magT.chainArrows = new THREE.Group();
    magT.chainArrows.add(arrow(magT.wire.getPoints(40), 0xfff200, 0.55, [0.42, 1], 0.012));
    for (const x of [X.I, X.III, X.IV]) magT.chainArrows.add(arrow([new V3(x, -0.5, 0), new V3(x, 0.4, 0)], 0xffffff, 0.7));
    magT.flowArrow = arrow([new V3(X.S - 0.35, 0.45, 0), new V3(X.S + X.P, 0.2, 0), new V3(X.S + X.P, -0.2, 0), new V3(X.S - 0.45, -0.38, 0)], 0xffffff, 0.7);
    mag.add(magT.chainArrows, magT.flowArrow);
    // where pumped protons come to rest above the membrane
    magT.pool = many(32, (_, i) => new V3(-1.6 + (i % 8) * 0.44 + ((i * 7) % 5) * 0.03, 0.34 + Math.floor(i / 8) * 0.15 + ((i * 3) % 4) * 0.02, ((i * 5) % 7) * 0.05 - 0.15));
  }
  const L = (x, y, z = 0) => tmp.set(x, y, z);      // a point in the magnified view
  const L2 = (x, y, z = 0) => tmp2.set(x, y, z);

  // ---------- Magnified view of a membrane: receptors collect cargo into a coated vesicle ----------
  // Used for the plasma membrane (taking in LDL) and the Golgi membrane (sorting lysosomal enzymes).
  // A flat cross-section. Local axes: x along the membrane, y up (cytosol below).
  const V2 = THREE.Vector2;
  // sizes and places: the cargo vesicle (R), the returning vesicle (Rb), where each meets the membrane, and the endosome
  const LD = { R: 0.34, Rb: 0.2, xA: -0.75, xB: 0.45, E: new V2(0.95, -1.15), RE: 0.5, ...marks.panel };
  // Flat magnified views are fixed to the screen, so the camera never has to travel to them.
  const hud = new THREE.Group();
  camera.add(hud);
  hud.add(mag);
  const HUD_D = 10;                                    // how far in front of the camera they are drawn
  const frameLines = (box = LD) => {
    const { W, top, bottom } = box, c = [new V3(-W, top, 0), new V3(W, top, 0), new V3(W, bottom, 0), new V3(-W, bottom, 0)];
    return boldLines([[c[0], c[1]], [c[1], c[2]], [c[2], c[3]], [c[3], c[0]]], 0.028);
  };
  // Where the title goes: above the view on screen, whichever way the view is turned.
  const titleAt = (where) => (where.up[0]
    ? [where.up[0] * (LD.W + 0.14), (LD.top + LD.bottom) / 2]
    : [0, where.up[1] > 0 ? LD.top + 0.13 : LD.bottom - 0.13]);
  // Cellular respiration's membrane view is dressed like the others: a backdrop for each side of the membrane, and a frame.
  {
    const B = marks.atpMag.box;
    const plate = (height, y, color) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(B.W * 2, height), new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true }));
      m.position.set(0, y, 0);
      m.renderOrder = 90;
      mag.add(m);
    };
    plate(B.top, B.top / 2, 0xfdeee4);        // intermembrane space
    plate(-B.bottom, B.bottom / 2, 0xf7d6c4); // matrix
    mag.add(frameLines(B));
  }
  // A square on the real spot, and two lines joining it to the open view: redrawn every frame.
  const link = new THREE.Group();
  const linkHalo = band(6, 0x0d1b26, 93, 0.85), linkCore = band(6, 0xffffff, 94);
  link.add(linkHalo, linkCore);
  link.visible = false;
  hud.add(link);
  const pinCam = new V3(), slot = new V3(), corners = many(4, () => new V3());
  // Put a view in its place on screen. `s` runs from 0 (closed, at the real spot) to 1 (open).
  const zoom = (view, where, s) => {
    if (!view.group.visible) return;
    const w = canvas.clientWidth, h = canvas.clientHeight, bar = document.getElementById('pathbar');
    if (!(w > 0 && h > 0)) return;     // the page is mid-resize: wait for a real size
    const freeH = Math.max(h - (bar && !bar.hidden ? bar.offsetHeight + 28 : 0), 120);   // the part of the screen above the step bar
    const perPx = (2 * HUD_D * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / h;
    const side = Math.min(w, freeH) * 0.68;
    // where the real spot is on screen; the view sits on the far side of the free area from it
    pinCam.copy(where.pin).project(camera);
    const px = (pinCam.x * 0.5 + 0.5) * w, py = (-pinCam.y * 0.5 + 0.5) * h;
    // within a pathway every view opens in the same place: beside the cell, in the empty space outside it, where there is some
    let sx = where.side === 'right' ? w - side / 2 - 14 : side / 2 + 14, sy = freeH / 2;
    sx = Math.min(Math.max(sx, side / 2), w - side / 2);
    sy = Math.min(Math.max(sy, side / 2), freeH - side / 2);
    const box = where.box || LD;                       // most views share one size; a view may give its own
    let k = (side * perPx) / (Math.max(box.W * 2, box.top - box.bottom) + 0.5);     // room for the view and its title
    if (where.side === 'top' || w < freeH * 0.95) {   // the same rule as in aim (main.js)
      // a wide view runs along the top of the screen, as large as the width allows, with the cell below it
      k = Math.min(((w - 36) * perPx) / (box.W * 2), (freeH * (where.share || 0.52) * perPx) / (box.top - box.bottom + 0.4));
      sx = w / 2;
      sy = (((box.top - box.bottom) / 2 + 0.32) * k) / perPx + 12;
    }
    const mid = (box.top + box.bottom) / 2, c = Math.cos(where.rot), sn = Math.sin(where.rot);
    slot.set((sx - w / 2) * perPx + sn * mid * k, -(sy - h / 2) * perPx - c * mid * k, -HUD_D);
    pinCam.set((px - w / 2) * perPx, -(py - h / 2) * perPx, -HUD_D);
    const g = view.group;
    g.rotation.z = where.rot;
    g.scale.setScalar(Math.max(k * s, 1e-4));
    g.position.copy(pinCam).lerp(slot, s);
    // the square, and lines to the two corners of the view that are nearest to it
    [[-1, 1], [1, 1], [1, -1], [-1, -1]].forEach(([a, b], j) => {
      const x = a * box.W * k * s, y = (b > 0 ? box.top : box.bottom) * k * s;
      corners[j].set(g.position.x + c * x - sn * y, g.position.y + sn * x + c * y, -HUD_D);
    });
    const near = [...corners].sort((p, q) => p.distanceTo(pinCam) - q.distanceTo(pinCam));
    const e = 11 * perPx, sq = [[-1, -1], [1, -1], [1, 1], [-1, 1]], z = -HUD_D;
    const seg = (j, ax, ay, bx, by) => {
      linkHalo.userData.set(j, ax, ay, z, bx, by, z, 6 * perPx);
      linkCore.userData.set(j, ax, ay, z, bx, by, z, 2.5 * perPx);
    };
    for (let j = 0; j < 4; j++) {
      seg(j, pinCam.x + sq[j][0] * e, pinCam.y + sq[j][1] * e, pinCam.x + sq[(j + 1) % 4][0] * e, pinCam.y + sq[(j + 1) % 4][1] * e);
    }
    // each line leaves from the corner of the square nearest the corner of the view it runs to
    for (let j = 0; j < 2; j++) {
      seg(4 + j, pinCam.x + Math.sign(near[j].x - pinCam.x) * e, pinCam.y + Math.sign(near[j].y - pinCam.y) * e, near[j].x, near[j].y);
    }
    link.visible = true;
  };

  // How far down the screen (in pixels) a view along the top reaches: the camera keeps the cell below this (see aim in main.js).
  const panelBottom = (where) => {
    const w = canvas.clientWidth, h = canvas.clientHeight, bar = document.getElementById('pathbar');
    const freeH = Math.max(h - (bar && !bar.hidden ? bar.offsetHeight + 28 : 0), 120);
    const box = where.box || LD, H = box.top - box.bottom;
    const perUnit = Math.min((w - 36) / (box.W * 2), (freeH * (where.share || 0.52)) / (H + 0.4));   // the same sizing as in zoom
    return (H + 0.32) * perUnit + 12;
  };
  // `where` gives the place and axes; `o` the colours, wording and cargo
  const membraneView = (where, o) => {
    const lm = new THREE.Group();
    lm.visible = false;
    hud.add(lm);
    const ldl = { group: lm };
    const OUTSIDE = o.above, CYTOSOL = 0xf4e3cf, MEMBRANE = o.membrane, ACID = 0xf2ecb4, ENDO = 0x3d9cc0;
    const flat = (geo, color, order, x = 0, y = 0, parent = lm) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, side: THREE.DoubleSide }));
      m.position.set(x, y, 0);
      m.renderOrder = order;
      m.frustumCulled = false;
      parent.add(m);
      return m;
    };
    // backdrop, frame, and lines linking the view to the real spot on the cell
    flat(new THREE.PlaneGeometry(LD.W * 2, LD.top), OUTSIDE, 90, 0, LD.top / 2);
    flat(new THREE.PlaneGeometry(LD.W * 2, -LD.bottom), CYTOSOL, 90, 0, LD.bottom / 2);
    const lines = frameLines();
    lm.add(lines);
    const label = (text, x, y, h) => {
      const s = textSprite(text, 103, text !== PANEL_TITLE);
      s.scale.set(h * s.userData.aspect, h, 1);
      s.position.set(x, y, 0);
      lm.add(s);
    };
    // the wording always reads across the screen, so its places depend on which way the membrane runs
    const upright = where.up[0] !== 0;
    label('Magnified view (not to scale)', ...titleAt(where), 0.17);
    label(o.aboveLabel, 0.2, 0.62, 0.15);
    if (upright) {
      label('Cytosol', -1.5, -1.6, 0.15);
      label(o.membraneLabel, 1.5, -0.45, 0.12);
      if (o.endosomeLabel) label(o.endosomeLabel, LD.E.x + LD.RE + 0.14, LD.E.y, 0.13);
    } else {
      label('Cytosol', -1.35, -1.78, 0.15);
      label(o.membraneLabel, 1.3, -0.42, 0.12);
      if (o.endosomeLabel) label(o.endosomeLabel, LD.E.x - 0.1, LD.E.y - LD.RE - 0.15, 0.13);
    }

    // the membrane is a band along a line of points that is redrawn as it bends
    const NA = 37, NP = 2 + NA * 2;
    const pts = many(NP, () => new V2());
    const memPos = new Float32Array(NP * 6);
    const memGeo = new THREE.BufferGeometry();
    memGeo.setAttribute('position', new THREE.BufferAttribute(memPos, 3));
    const memIdx = [];
    for (let k = 0; k < NP - 1; k++) memIdx.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
    memGeo.setIndex(memIdx);
    flat(memGeo, MEMBRANE, 94);
    // the space inside a pit is still the outside of the cell
    const pit = () => {
      const pos = new Float32Array((NA + 1) * 3), geo = new THREE.BufferGeometry(), idx = [0, NA, 1];
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      for (let k = 1; k < NA; k++) idx.push(0, k, k + 1);
      geo.setIndex(idx);
      flat(geo, OUTSIDE, 91);
      return { pos, geo };
    };
    const sites = [{ x0: o.xA ?? LD.xA, R: LD.R, fill: pit() }, { x0: LD.xB, R: LD.Rb, fill: pit() }];
    const bend = (R, d) => Math.acos(Math.min(Math.max((R - d) / R, -1), 1)); // how far round the circle the pit has formed
    const drawMembrane = (dA, dB) => {
      let n = 0;
      pts[n++].set(-LD.W, 0);
      sites.forEach(({ x0, R, fill }, j) => {
        const d = j ? dB : dA, phi = bend(R, d), cy = R - d;
        fill.pos[0] = x0; fill.pos[1] = -d / 2;
        for (let k = 0; k < NA; k++) {
          const a = -phi + (2 * phi * k) / (NA - 1);
          const p = pts[n++].set(x0 + R * Math.sin(a), cy - R * Math.cos(a));
          fill.pos[(k + 1) * 3] = p.x; fill.pos[(k + 1) * 3 + 1] = p.y;
        }
        fill.geo.attributes.position.needsUpdate = true;
      });
      pts[n++].set(LD.W, 0);
      let tx = 1, ty = 0;
      for (let k = 0; k < NP; k++) {
        const a = pts[Math.max(k - 1, 0)], b = pts[Math.min(k + 1, NP - 1)];
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
        if (len > 1e-5) { tx = dx / len; ty = dy / len; }
        memPos[k * 6] = pts[k].x - ty * 0.04; memPos[k * 6 + 1] = pts[k].y + tx * 0.04;
        memPos[k * 6 + 3] = pts[k].x + ty * 0.04; memPos[k * 6 + 4] = pts[k].y - tx * 0.04;
      }
      memGeo.attributes.position.needsUpdate = true;
    };
    // a point on the membrane `s` along it from the middle of a pit, and the direction facing the outside of the cell
    const place = (s, x0, R, d, p, nrm) => {
      const phi = bend(R, d), half = R * phi;
      if (Math.abs(s) <= half) {
        const a = s / R;
        p.set(x0 + R * Math.sin(a), R - d - R * Math.cos(a)); nrm.set(-Math.sin(a), Math.cos(a));
      } else {
        p.set(x0 + Math.sign(s) * (R * Math.sin(phi) + Math.abs(s) - half), 0); nrm.set(0, 1);
      }
    };
    const placeFree = (s, cx, cy, R, p, nrm) => {
      const a = s / R;
      p.set(cx + R * Math.sin(a), cy - R * Math.cos(a)); nrm.set(-Math.sin(a), Math.cos(a));
    };
    const onWall = (theta, p, nrm) => {
      p.set(LD.E.x + LD.RE * Math.cos(theta), LD.E.y + LD.RE * Math.sin(theta)); nrm.set(-Math.cos(theta), -Math.sin(theta));
    };

    // free vesicles and the early endosome
    const vesicle = (R) => {
      const g = new THREE.Group();
      flat(new THREE.CircleGeometry(R, 40), OUTSIDE, 92, 0, 0, g);
      flat(new THREE.RingGeometry(R - 0.04, R + 0.04, 48), MEMBRANE, 94, 0, 0, g);
      g.visible = false;
      lm.add(g);
      return g;
    };
    const ves = vesicle(LD.R), ves2 = vesicle(LD.Rb);
    if (o.endosomeLabel) {
      flat(new THREE.CircleGeometry(LD.RE, 48), ACID, 91, LD.E.x, LD.E.y);
      flat(new THREE.RingGeometry(LD.RE - 0.045, LD.RE + 0.045, 56), ENDO, 93, LD.E.x, LD.E.y);
    }

    // symbols
    const stemGeo = new THREE.CapsuleGeometry(0.022, 0.12, 3, 8), coatGeo = new THREE.BoxGeometry(0.13, 0.05, 0.02);
    ldl.stem = many(4, () => tok(stemGeo, 0x7a4dff, {}, 96, lm));
    ldl.head = many(4, () => tok(ball, 0x7a4dff, {}, 100, lm));
    ldl.particle = many(3, () => tok(ball, o.cargo, {}, 102, lm));
    ldl.tag = many(o.tagged ? 3 : 0, () => tok(ball, 0xff3b30, {}, 103, lm));    // the address label on each cargo molecule
    ldl.others = many(o.others || 0, () => tok(ball, 0xff2d9a, {}, 101, lm));    // molecules the receptors do not pick up
    ldl.coat = many(12, () => tok(coatGeo, 0xb0672a, {}, 98, lm));
    ldl.dynamin = many(2, () => tok(ball, 0x2e7d6b, {}, 98, lm));

    const { R, Rb, xB, E, RE } = LD, xA = o.xA ?? LD.xA;
    const rp = many(4, () => new V2()), rn = many(4, () => new V2()), a2 = new V2(), b2 = new V2(), q = new V2();
    const mix = (x, y, f) => x + (y - x) * f;
    const sR = [-0.5, 0, 0.5], sStart = [-0.85, 0.2, 0.75], sB = [-0.2, 0, 0.2]; // where receptors sit along the membrane
    const sFar = 1.7, sFarAfter = sFar - Math.PI * R;                         // one receptor is left on the surface
    const C1 = new V2(xA + 0.12, -R - 0.4);                                  // where the new vesicle comes to rest
    const dirE = C1.clone().sub(E).normalize(), th0 = Math.atan2(dirE.y, dirE.x), turnE = Math.atan2(dirE.x, -dirE.y);
    const touch = E.clone().addScaledVector(dirE, RE + R), merged = E.clone().addScaledVector(dirE, RE - R * 0.5);
    const siteB = new V2(xB, -Rb);
    const dirB = siteB.clone().sub(E).normalize(), thB = Math.atan2(dirB.y, dirB.x), turnB = Math.atan2(dirB.x, -dirB.y);
    const budFrom = E.clone().addScaledVector(dirB, RE), budTo = E.clone().addScaledVector(dirB, RE + Rb + 0.03);
    const lumen = many(3, (_, k) => new V2(E.x + (k - 1) * 0.2, E.y + (k % 2 ? -0.1 : 0.1)));
    const drift = many(3, (_, k) => (o.waiting ? new V2(-1.35 + k * 0.5, 0.5 + (k % 2) * 0.22) : new V2(-1.4 + k * 0.7, LD.top - 0.1)));
    const scatter = many(12, (_, k) => new V2(xA + (k - 5.5) * 0.15, -0.8 - ((k * 5) % 4) * 0.18));
    const rest = many(12, (_, k) => new V2(xA + (k - 5.5) * 0.16, -0.17));

    // `i` is the step and `t` its progress; step 3 passes only the part spent in this view
    ldl.run = (i, t) => {
      let dA = 0, dB = 0, free = false, cx = 0, cy = 0, far = sFarAfter, turn = 0, fade = 1;
      ves2.visible = false;
      if (i === 0) {
        // loaded receptors gather and the membrane starts to dip
        const g = ease(seg(t, 0.55, 0.9));
        dA = 0.12 * R * ease(seg(t, 0.8, 1));
        for (let k = 0; k < 3; k++) place(mix(sStart[k], sR[k], g), xA, R, dA, rp[k], rn[k]);
        far = mix(1.9, sFar, g);
      } else if (i === 1) {
        if (t < 0.72) {
          // the pit deepens until only a neck joins it to the surface
          dA = mix(0.12 * R, 2 * R, ease(seg(t, 0, 0.72)));
          for (let k = 0; k < 3; k++) place(sR[k], xA, R, dA, rp[k], rn[k]);
          far = sFar;
          if (ldl.others.length) dB = 2 * Rb * ease(seg(t, 0.2, 0.72));   // a second, plain bud for whatever the receptors left behind
        } else {
          // pinched off: a free vesicle
          const f = ease(seg(t, 0.72, 1));
          free = true; cx = mix(xA, C1.x, f); cy = mix(-R, C1.y, f);
          for (let k = 0; k < 3; k++) placeFree(sR[k], cx, cy, R, rp[k], rn[k]);
          if (ldl.others.length) { ves2.visible = true; ves2.scale.setScalar(1); ves2.position.set(mix(xB, xB - 0.12, f), mix(-Rb, -Rb - 0.42, f), 0); }
        }
      } else if (i === 2) {
        // the vesicle travels to the endosome and its membrane becomes part of the endosome's
        const move = ease(seg(t, 0.25, 0.6)), fuse = ease(seg(t, 0.6, 0.78));
        q.copy(C1).lerp(touch, move).lerp(merged, fuse);
        free = fuse < 1; cx = q.x; cy = q.y; turn = turnE * move; fade = 1 - fuse;
        for (let k = 0; k < 3; k++) {
          placeFree(sR[k] + R * turn, cx, cy, R, rp[k], rn[k]);
          if (fuse > 0) { onWall(th0 + (k - 1) * 0.42, a2, b2); rp[k].lerp(a2, fuse); rn[k].lerp(b2, fuse).normalize(); }
        }
      } else {
        // empty receptors gather, bud off in a small vesicle and are returned to the surface
        const slide = ease(seg(t, 0, 0.25)), bud = ease(seg(t, 0.25, 0.42)), travel = ease(seg(t, 0.42, 0.72)), fuseB = ease(seg(t, 0.72, 1));
        if (fuseB > 0) {
          dB = 2 * Rb * (1 - fuseB);
          for (let k = 0; k < 3; k++) place(sB[k], xB, Rb, dB, rp[k], rn[k]);
        } else {
          q.copy(budFrom).lerp(budTo, bud).lerp(siteB, travel);
          for (let k = 0; k < 3; k++) {
            onWall(mix(th0 + (k - 1) * 0.42, thB + (k - 1) * 0.24, slide), rp[k], rn[k]);
            if (bud > 0) {
              placeFree(sB[k] + Rb * turnB * (1 - travel), q.x, q.y, Rb, a2, b2);
              rp[k].lerp(a2, bud); rn[k].lerp(b2, bud).normalize();
            }
          }
          if (bud > 0) { ves2.visible = true; ves2.position.set(q.x, q.y, 0); ves2.scale.setScalar(bud); }
        }
      }
      drawMembrane(dA, dB);
      ves.visible = free;
      ves.position.set(cx, cy, 0);
      ves.children.forEach((m) => { m.material.opacity = fade; });
      place(far, xA, R, dA, rp[3], rn[3]);
      for (let k = 0; k < 4; k++) {
        show(ldl.stem[k], tmp.set(rp[k].x + rn[k].x * 0.03, rp[k].y + rn[k].y * 0.03, 0)).rotation.z = Math.atan2(rn[k].y, rn[k].x) - Math.PI / 2;
        show(ldl.head[k], tmp.set(rp[k].x + rn[k].x * 0.115, rp[k].y + rn[k].y * 0.115, 0), 0.04);
      }
      // cargo: arrives and binds; later let go by the receptors in the acidic endosome
      for (let k = 0; k < 3; k++) {
        let x = rp[k].x + rn[k].x * 0.225, y = rp[k].y + rn[k].y * 0.225;
        if (i === 0) {
          const start = 0.05 + 0.13 * k;
          if (t < start && !o.waiting) continue;
          const f = ease(seg(t, start, start + 0.35));
          x = mix(drift[k].x, x, f); y = mix(drift[k].y, y, f);
        } else if (i >= 2) {
          const f = i === 2 ? ease(seg(t, 0.8, 1)) : 1;
          x = mix(x, lumen[k].x, f); y = mix(y, lumen[k].y, f);
        }
        show(ldl.particle[k], tmp.set(x, y, 0), 0.07);
        if (ldl.tag.length) {
          // the tag faces the receptor while bound
          const f = i === 2 ? ease(seg(t, 0.8, 1)) : i > 2 ? 1 : 0;
          show(ldl.tag[k], tmp.set(x + mix(-rn[k].x * 0.075, 0.05, f), y + mix(-rn[k].y * 0.075, 0.055, f), 0), 0.028);
        }
      }
      if (i < 2) ldl.others.forEach((m, k) => {
        // not picked up by any receptor: they drift into the plain bud and leave in it
        let x = 0.75 + k * 0.5, y = 0.42 + (k % 2) * 0.2 + 0.03 * Math.sin(performance.now() / 600 + k * 2);
        if (i === 1) {
          const into = ease(seg(t, 0.15, 0.6));
          const bx = (ves2.visible ? ves2.position.x : xB) + (k ? 0.075 : -0.075), by = ves2.visible ? ves2.position.y : Rb - dB;
          x = mix(x, bx, into); y = mix(y, Math.min(by, y), into);
        }
        show(m, tmp.set(x, y, 0), 0.07);
      });
      // the coat assembles under the pit, stays on the new vesicle, then comes apart and returns to the membrane
      if (i < 3) for (let k = 0; k < 12; k++) {
        const s = (k - 5.5) * 0.178;
        if (free) placeFree(s + R * turn, cx, cy, R, a2, b2); else place(s, xA, R, dA, a2, b2);
        a2.addScaledVector(b2, -0.085);
        let size = 1;
        if (i === 0) {
          size = ease(seg(t, 0.6 + k * 0.012, 0.86 + k * 0.012));
          a2.set(mix(scatter[k].x, a2.x, size), mix(scatter[k].y, a2.y, size));
        } else if (i === 2) {
          const leave = ease(seg(t, k * 0.01, 0.3 + k * 0.01));
          a2.set(mix(a2.x, rest[k].x, leave), mix(a2.y, rest[k].y, leave));
          size = 1 - seg(leave, 0.6, 1);
        }
        if (size > 0) show(ldl.coat[k], tmp.set(a2.x, a2.y, 0), size).rotation.z = Math.atan2(b2.y, b2.x) - Math.PI / 2;
      }
      // dynamin tightens round the neck just before the vesicle is released
      if (i === 1) {
        const v = Math.min(seg(t, 0.45, 0.55), 1 - seg(t, 0.72, 0.8));
        const w = free ? 0 : R * Math.sin(bend(R, dA));
        if (v > 0) ldl.dynamin.forEach((m, j) => show(m, tmp.set(xA + (j ? 1 : -1) * (w + 0.07), -0.1, 0), 0.05 * v));
      }
    };
    // Exocytosis: a vesicle docks, its membrane joins the surface membrane, and its contents are released.
    ldl.snare = many(o.exo ? 4 : 0, () => tok(stemGeo, 0x2e9d8f, {}, 96, lm));
    const inside = [[-0.12, 0.05], [0.12, 0.06], [0, -0.13]];
    ldl.exo = (t) => {
      ves2.visible = false;
      const rise = ease(seg(t, 0, 0.32)), dock = ease(seg(t, 0.32, 0.45)), open = ease(seg(t, 0.45, 0.8));
      const free = open === 0;
      const cx = mix(xA + 0.45, xA, rise), cy = mix(-1.5, -R - 0.14, rise) + 0.14 * dock;
      const dA = free ? 0 : 2 * R * (1 - open);
      drawMembrane(dA, 0);
      ves.visible = free;
      ves.position.set(cx, cy, 0);
      ves.children.forEach((m) => { m.material.opacity = 1; });
      // SNARE proteins: two on the vesicle and two on the membrane, which meet as the vesicle docks
      ldl.snare.forEach((m, j) => {
        const sgn = j % 2 ? 1 : -1;
        if (j >= 2) place(sgn * (Math.PI * R + 0.13), xA, R, free ? 2 * R : dA, a2, b2);
        else if (free) placeFree(sgn * (Math.PI - 0.5) * R, cx, cy, R, a2, b2);
        else place(sgn * (Math.PI - 0.5) * R, xA, R, dA, a2, b2);
        show(m, tmp.set(a2.x - b2.x * 0.09, a2.y - b2.y * 0.09, 0)).rotation.z = Math.atan2(b2.y, b2.x) - Math.PI / 2;
      });
      // the contents leave as the vesicle opens
      const out = ease(seg(t, 0.6, 1)), by = free ? cy : R - dA;
      ldl.particle.forEach((m, k) => show(m, tmp.set(
        mix((free ? cx : xA) + inside[k][0], xA + (k - 1) * 0.5, out), mix(by + inside[k][1], 0.45 + 0.14 * (k % 2), out), 0), 0.07));
    };
    return ldl;
  };

  // ---------- Magnified view of a ribosome on the rough ER: the protein chain is made and folds ----------
  // Local axes: x along the ER membrane, y up (cytosol above, inside of the ER below).
  const ribosomeView = (where) => {
    const g = new THREE.Group();
    g.visible = false;
    hud.add(g);
    const r = { group: g };
    const { W, top, bottom } = LD;
    const flat = (geo, color, order, x = 0, y = 0) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, side: THREE.DoubleSide }));
      m.position.set(x, y, 0);
      m.renderOrder = order;
      g.add(m);
      return m;
    };
    flat(new THREE.PlaneGeometry(W * 2, top), 0xf4e3cf, 90, 0, top / 2);          // cytosol
    flat(new THREE.PlaneGeometry(W * 2, -bottom), 0xdce9f7, 90, 0, bottom / 2);   // inside the ER
    const lines = frameLines();
    g.add(lines);
    const label = (text, x, y, h) => {
      const s = textSprite(text, 103, text !== PANEL_TITLE);
      s.scale.set(h * s.userData.aspect, h, 1);
      s.position.set(x, y, 0);
      g.add(s);
    };
    const upright = where.up[0] !== 0;   // the membrane runs up the screen
    label('Magnified view (not to scale)', ...titleAt(where), 0.17);
    label('Cytosol', upright ? -1.5 : -1.35, 0.95, 0.15);
    if (upright) {
      label('Inside the rough ER', -1.5, -1.3, 0.15);
      label('ER membrane', 1.5, -0.45, 0.12);
    } else {
      label('Inside the rough ER', -1.0, -1.78, 0.15);
      label('ER membrane', 1.25, -0.16, 0.12);
    }
    label('Ribosome', 1.1, 0.3, 0.14);
    label('Channel', -0.42, -0.2, 0.11);
    // the membrane, with a channel under the ribosome
    flat(new THREE.PlaneGeometry(W - 0.11, 0.16), 0x3f7fd0, 94, -(W + 0.11) / 2, 0);
    flat(new THREE.PlaneGeometry(W - 0.11, 0.16), 0x3f7fd0, 94, (W + 0.11) / 2, 0);
    // The ribosome and the channel are drawn from a real structure of a ribosome at work on the ER membrane, cut down
    // the middle (see molecules.js): the large subunit sits on the channel, the small subunit is above and to one side.
    for (const [name, color, order] of [['ribosomeCut', 0x5b6bb5, 95], ['sec61', 0x7a4dff, 95.5]]) {
      const m = sliceMesh(name, color, 0.004);
      m.position.set(0, m.userData.lift * 0.004, 0);
      m.renderOrder = order;
      g.add(m);
    }
    flat(new THREE.PlaneGeometry(W * 2, 0.035), 0xe0302a, 96, 0, 0.6);     // the mRNA, between the two subunits

    const NB = 14;
    r.codon = many(16, () => tok(ball, 0xe0302a, {}, 97, g));       // marks on the mRNA, to show it sliding
    r.chain = many(NB, () => tok(ball, 0xff2d9a, {}, 100, g));      // amino acids already joined
    r.amino = many(3, () => tok(ball, 0xff2d9a, {}, 100, g));       // amino acids arriving
    r.sugar = tok(poly(6, 0.07), 0x8fd3ff, {}, 101, g);
    r.sugar.rotation.x = Math.PI / 2;
    const home = new V2(0.35, -1.05);                                // where the chain folds up
    const blob = many(NB, (_, j) => new V2(home.x + 0.042 * Math.sqrt(j + 0.5) * Math.cos(j * 2.4), home.y + 0.042 * Math.sqrt(j + 0.5) * Math.sin(j * 2.4)));
    const mix = (x, y, f) => x + (y - x) * f;
    r.run = (t) => {
      const made = seg(t, 0.08, 0.7), n = made * NB, fold = ease(seg(t, 0.74, 0.95));
      r.codon.forEach((m, k) => show(m, tmp.set(W - ((k * 0.2125 + made * 1.9) % (2 * W)), 0.6, 0), 0.03));
      for (let j = 0; j < NB && j < n; j++) {
        // each amino acid moves down the channel as more are added behind it
        const d = (n - j) * 0.085, e = d - 0.6;
        const x = e < 0 ? 0 : 0.22 * Math.sin(e * 4.2), y = e < 0 ? 0.3 - d : -0.3 - e * 0.62;   // (it starts 0.3 above the membrane, well inside the ribosome)
        show(r.chain[j], tmp.set(mix(x, blob[j].x, fold), mix(y, blob[j].y, fold), 0), 0.045);
      }
      if (made > 0 && made < 1) r.amino.forEach((m, k) => {
        const f = (n + k / 3) % 1;
        show(m, tmp.set(mix(0.75 + k * 0.28, 0, f), mix(1.0, 0.5, f), 0), 0.042);
      });
    };
    return r;
  };
  // ---------- Magnified view of one pair of chromosomes in meiosis: pairing, then crossing over ----------
  // Four chromatids, drawn flat. The order of events follows the cell:
  //   the two chromosomes zip closely together; an inner chromatid of each is broken at the same level and each is rejoined
  //   to the other; only when the chromosomes loosen apart again does the join show, as an X (a chiasma).
  // Each exchanged end stays where it was, beside its original sister, so each side keeps its colour and a crossing strand
  // changes colour exactly at the middle of the X.
  const crossView = (where) => {
    const g = new THREE.Group();
    g.visible = false;
    hud.add(g);
    const r = { group: g };
    const B = where.box, MUM = 0xe0457b, DAD = 0x3f7fd0;
    const flat = (geo, color, order, opacity = 1) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity, side: THREE.DoubleSide }));
      m.renderOrder = order;
      g.add(m);
      return m;
    };
    flat(new THREE.PlaneGeometry(B.W * 2, B.top - B.bottom), 0xece7f8, 90).position.set(0, (B.top + B.bottom) / 2, 0);   // inside the nucleus
    g.add(frameLines(B));
    const label = (text, h) => { const s = textSprite(text, 103, text !== PANEL_TITLE); s.scale.set(h * s.userData.aspect, h, 1); g.add(s); return s; };
    label('Magnified view (not to scale)', 0.17).position.set(0, B.top + 0.13, 0);
    const mumLabel = label('From the mother', 0.19), dadLabel = label('From the father', 0.19), sisLabel = label('Sister chromatids', 0.18);
    const chiasmaLabel = label('Chiasma', 0.17), mixLabel = label('Now part from each parent', 0.18);
    // two layers of lines, so that where two chromatids cross, one is seen to pass over the other
    const layer = (order) => {
      const L = { halo: band(210, 0x0d1b26, order), pink: band(110, MUM, order + 1), blue: band(110, DAD, order + 1), n: { halo: 0, pink: 0, blue: 0 } };
      g.add(L.halo, L.pink, L.blue);
      return L;
    };
    const under = layer(94), over = layer(96);
    const disc = new THREE.CircleGeometry(1, 28);
    const centromere = many(2, () => { const m = flat(disc, 0x0d1b26, 98); m.scale.setScalar(0.085); return m; });
    const spark = many(2, () => flat(disc, 0xffd84a, 99, 0));
    const LOW = -1.1, HIGH = 1.1, WAIST = -0.35, AT = 0.4, WIDE = 0.13;   // the ends, the centromere, and where the exchange is
    const mixn = (a, b, f) => a + (b - a) * f;
    const DARK = new THREE.Color(0x0d1b26), LIGHT = new THREE.Color(0xffffff);
    // `stage` 1: the two chromosomes come together. `stage` 2: the exchange, and then the chiasma.
    r.run = (stage, t) => {
      const zipped = stage === 1 ? ease(seg(t, 0.45, 0.95)) : 1;
      const cut = stage === 2 ? ease(seg(t, 0.06, 0.2)) : 0, join = stage === 2 ? ease(seg(t, 0.24, 0.4)) : 0;
      const open = stage === 2 ? ease(seg(t, 0.44, 0.6)) : 0, glow = stage === 2 ? Math.sin(Math.PI * seg(t, 0.64, 0.92)) : 0;
      const sep = stage === 1 ? mixn(1.0, 0.27, zipped) : mixn(0.27, 0.62, open);      // how far each chromosome is from the middle
      const bow = stage === 1 ? mixn(0.2, 0.05, zipped) : mixn(0.05, 0.2, open);       // how far its arms curve away from each other
      const reach = mixn(0.13, 0.34, open), gap = 0.07 * cut * (1 - join);
      // x of a chromatid at height y: a gentle curve, closest to its sister at the centromere.
      // h: mother's chromosome (-1) or father's (+1). o: outer (+1) or inner (-1) sister
      const xOf = (h, o, y) => h * (sep + o * (0.075 + bow * (Math.sqrt((y - WAIST) * (y - WAIST) + 0.09) - 0.3)));
      const cross = (y) => ease(seg(y, AT - reach, AT + reach));
      for (const L of [under, over]) L.n = { halo: 0, pink: 0, blue: 0 };
      // a smooth line from height y0 to y1, made of many short pieces
      const run = (L, name, xf, y0, y1, extra = 0) => {
        if (y1 - y0 < 0.004) return;
        const n = Math.max(Math.ceil((y1 - y0) / 0.05), 1);
        for (let k = 0; k < n; k++) {
          const ya = mixn(y0, y1, k / n), yb = mixn(y0, y1, (k + 1) / n), ax = xf(ya), bx = xf(yb);
          L[name].userData.set(L.n[name]++, ax, ya, 0, bx, yb, 0, WIDE, 0.12);
          L.halo.userData.set(L.n.halo++, ax, ya, 0, bx, yb, 0, WIDE + 0.05 + extra, 0.12);
        }
      };
      for (const h of [-1, 1]) {
        const name = h < 0 ? 'pink' : 'blue', own = (y) => xOf(h, -1, y), other = (y) => xOf(-h, -1, y);
        run(under, name, (y) => xOf(h, 1, y), LOW, HIGH);        // outer chromatid: untouched
        // inner chromatid: once rejoined, the part below the exchange leads across to the other chromosome,
        // and the part above it (still on this side) belongs to the chromatid coming from the other chromosome
        run(h < 0 ? over : under, name, (y) => own(y) + (other(y) - own(y)) * join * cross(y), LOW, AT - gap, h < 0 ? 0.09 * glow : 0);
        run(h > 0 ? over : under, name, (y) => own(y) + (other(y) - own(y)) * join * (1 - cross(y)), AT + gap, HIGH, h > 0 ? 0.09 * glow : 0);
      }
      for (const L of [under, over]) for (const [name, count] of [['halo', 210], ['pink', 110], ['blue', 110]]) for (let k = L.n[name]; k < count; k++) L[name].userData.set(k, 0, 0, 0, 0, 0, 0, 0);
      over.halo.material.color.copy(DARK).lerp(LIGHT, glow);   // one whole chromatid lights up: it runs from one chromosome to the other
      centromere.forEach((m, k) => m.position.set((k ? 1 : -1) * sep, WAIST, 0));
      const flash = stage === 2 ? Math.sin(Math.PI * seg(t, 0.03, 0.32)) : 0;
      spark.forEach((m, k) => { m.position.set(xOf(k ? 1 : -1, -1, AT), AT, 0); m.scale.setScalar(0.09 + 0.07 * flash); m.material.opacity = 0.7 * flash; });
      mumLabel.position.set(-0.78, HIGH + 0.2, 0);
      dadLabel.position.set(0.78, HIGH + 0.2, 0);
      const mixed = stage === 2 && t >= 0.64;
      sisLabel.visible = !mixed;
      sisLabel.position.set(-0.78, LOW - 0.19, 0);
      mixLabel.visible = mixed;
      mixLabel.position.set(0, LOW - 0.19, 0);
      chiasmaLabel.visible = open > 0.9;
      chiasmaLabel.position.set(0, AT - 0.5, 0);
    };
    return r;
  };
  const crossPanel = crossView(marks.crossMag);

  // ---------- Magnified views for apoptosis: the pore that lets cytochrome c out, and the apoptosome ----------
  // Their timings match the same events in the cell (see apoptosis.js).
  const apoptosisViews = () => {
    const bar = (w, h) => {            // a rounded bar, w wide and h tall
      const s = new THREE.Shape(), r = Math.min(w, h) / 2, x = -w / 2, y = -h / 2;
      s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
      s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
      s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
      return new THREE.ShapeGeometry(s, 10);
    };
    const circle = new THREE.CircleGeometry(1, 28), diamond = new THREE.CircleGeometry(1, 4), triangle = new THREE.CircleGeometry(1, 3);
    const mixn = (a, b, f) => a + (b - a) * f;
    const start = (where) => {
      const g = new THREE.Group();
      g.visible = false;
      hud.add(g);
      const B = where.box;
      const mesh = (geo, color, order, parent = g) => {
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, side: THREE.DoubleSide }));
        m.renderOrder = order;
        parent.add(m);
        return m;
      };
      const plate = (h, color, order, y) => { mesh(new THREE.PlaneGeometry(B.W * 2, h), color, order).position.set(0, y, 0); };
      const label = (text, x, y, h) => { const s = textSprite(text, 103, text !== PANEL_TITLE); s.scale.set(h * s.userData.aspect, h, 1); s.position.set(x, y, 0); g.add(s); return s; };
      const leftAt = (s, x) => { s.position.x = x + s.scale.x / 2; return s; };
      // a shape with a dark edge, in a holder that can be moved and turned; sx, sy scale the shape
      const piece = (geo, color, sx = 1, sy = sx, edge = 0.03) => {
        const holder = new THREE.Group();
        g.add(holder);
        const rim = mesh(geo, 0x0d1b26, 95, holder), fill = mesh(geo, color, 96, holder);
        rim.scale.set(sx + edge, sy + edge, 1); fill.scale.set(sx, sy, 1);
        holder.userData = { rim, fill };
        return holder;
      };
      // the title goes above the view on screen, whichever way the view is turned
      if (where.up[0]) label(PANEL_TITLE, where.up[0] * (B.W + 0.14), (B.top + B.bottom) / 2, 0.17); else label(PANEL_TITLE, 0, B.top + 0.13, 0.17);
      return { g, B, mesh, plate, label, leftAt, piece };
    };

    // ---- the pore: a signal binds each guard, which lets go of its pore protein; the pore proteins gather and the
    // membrane opens into a hole; cytochrome c streams out.
    // The hole is drawn as the current model has it (a "toroidal" pore): the two layers of the membrane bend round and
    // join at its rim, so the rim is lined by lipid heads, and the pore proteins sit on the rim and hold the bend. The
    // exact arrangement is not known. The proteins themselves have real shapes (see molecules.js): the guard Bcl-xL, the
    // helix of a signal protein (Bim) in the groove along its top, and BAX as the locked pair it forms once switched on.
    const pore = (() => {
      const { g, B, mesh, plate, label, leftAt, piece } = start(marks.apoPore);
      plate(B.top, 0xf4e3cf, 90, B.top / 2);                 // cytosol
      plate(-B.bottom, 0xfbd3bb, 90, B.bottom / 2);          // the space inside the mitochondrion
      g.add(frameLines(B));
      label('Cytosol', 0, B.top - 0.17, 0.17);
      label('Inside the mitochondrion', 0, B.bottom + 0.17, 0.17);
      leftAt(label('Outer membrane', 0, -0.36, 0.14), -B.W + 0.1);
      // the membrane: 0.36 thick, as 40 angstroms, and made of phospholipids, each a head and two tails
      const H = 0.18, STEP = 0.1, EACH = 16, R1 = 0.38, PER_A = 0.009, TAIL = 0.13;
      const ground = [-1, 1].map(() => mesh(new THREE.PlaneGeometry(1, H * 2), 0xf7d9c8, 91));   // the oily middle, each side of the hole
      const lipids = [];
      for (const side of [-1, 1]) for (const leaf of [-1, 1]) for (let k = 0; k < EACH; k++) {
        const rim = mesh(circle, 0x0d1b26, 93.5), head = mesh(circle, 0xd4583a, 94);
        rim.scale.setScalar(0.05); head.scale.setScalar(0.038);
        lipids.push({ side, leaf, at: (k + 0.5) * STEP, rim, head });
      }
      const tails = band(lipids.length * 2, 0x9c3f2a, 93);
      g.add(tails);
      // open: 0 a whole membrane, 1 a hole of radius R1 whose rim is a half circle of lipids
      const bend = (open) => {
        const R = R1 * open, h = H * open, quarter = (Math.PI / 2) * h;
        ground.forEach((m, k) => { const w = Math.max(B.W - (R + h * 0.55), 0.001); m.scale.x = w; m.position.x = (k ? 1 : -1) * (B.W - w / 2); });
        lipids.forEach((L, i) => {
          // `at` is how far along the layer the lipid is from the edge of the hole: first round the rim, then along the flat
          let x, y, tx, ty, len = TAIL;
          if (L.at < quarter) { const f = L.at / h; x = R + h - h * Math.cos(f); y = H - h + h * Math.sin(f); tx = Math.cos(f); ty = -Math.sin(f); len = Math.min(TAIL, h * 0.8); }
          else { x = R + h + (L.at - quarter); y = H; tx = 0; ty = -1; }
          const seen = x < B.W - 0.05, hx = L.side * x, hy = L.leaf * y, ex = L.side * (x + tx * len), ey = L.leaf * (y + ty * len);
          L.rim.visible = L.head.visible = seen;
          L.rim.position.set(hx, hy, 0); L.head.position.set(hx, hy, 0);
          const px = -ty * 0.016 * L.side, py = tx * 0.016 * L.leaf;       // the two tails lie side by side
          for (const t of [-1, 1]) {
            if (seen) tails.userData.set(i * 2 + (t > 0 ? 1 : 0), hx + t * px, hy + t * py, 0, ex + t * px, ey + t * py, 0, 0.014, 0.3);
            else tails.userData.set(i * 2 + (t > 0 ? 1 : 0), 0, 0, 0, 0, 0, 0, 0, 0);
          }
        });
      };
      const real = (name, color, order) => { const m = sliceMesh(name, color, PER_A); m.renderOrder = order; m.userData.bright(1.45); g.add(m); return m; };
      const ON_MEMBRANE = H + 0.04 + 36 * PER_A, HOLDING = ON_MEMBRANE + 0.22;   // how high a guard stands: on the membrane, or on the pore protein it holds
      const REACH = H + 0.045 + 15 * PER_A, TILT = 0.7;                           // a pore protein's middle above the middle of the membrane; how far it tips over the rim
      const guards = [-1, 1].map(() => real('guard', 0x2fa7a0, 96));
      const bax = [-1, 1].map(() => real('bax', 0x9a2a3a, 95.5));
      const signals = [-1, 1].map(() => real('signal', 0xff5a3c, 97));
      // cytochrome c has its real shape too, each turned a different way (drawn at four fifths of its true size here, so that ten fit)
      const cyt = many(10, (_, k) => { const m = real('cytc', 0xd61f45, 98); m.rotation.z = k * 1.9; m.scale.setScalar(0.8); return m; });
      const HOME = cyt.map((_, k) => [-0.35 + (k % 5) * 0.34, -0.66 - Math.floor(k / 5) * 0.3]);
      const AWAY = cyt.map((_, k) => [-0.6 + (k % 4) * 0.4 + 0.06 * Math.sin(k * 3), 0.72 + Math.floor(k / 4) * 0.3]);
      const signalLabel = label('Damage signal', 0, 1.04, 0.17), guardLabel = label('Guard protein', 0, HOLDING, 0.17), halfLabel = label('Pore protein', 0, REACH + 0.02, 0.17);
      const cytLabel = label('Cytochrome c', -1.0, -0.8, 0.16), poreLabel = label('Pore (a model)', 0.98, -0.36, 0.15);
      const ON = new THREE.Color(0x2fa7a0), OFF = new THREE.Color(0x9aa0a8);
      return { group: g, run: (t) => {
        const now = performance.now() / 1000;
        const hit = ease(seg(t, 0.03, 0.14)), freed = ease(seg(t, 0.14, 0.2)), joined = ease(seg(t, 0.2, 0.32)), open = ease(seg(t, 0.3, 0.4)), out = seg(t, 0.4, 0.95);
        bend(open);
        [-1, 1].forEach((s, k) => {
          // each guard stands on a pore protein and holds it. A signal binds the guard, which loses its grip, and
          // settles on to the membrane once the pore protein has gone
          guards[k].position.set(s * 1.0, mixn(HOLDING + 0.05 * freed, ON_MEMBRANE, joined), 0);
          guards[k].userData.tint.copy(ON).lerp(OFF, 0.55 * hit);
          signals[k].position.set(s * 1.0, guards[k].position.y + 0.35 * (1 - hit), 0);   // down into the groove, where it really binds
          signals[k].visible = t > 0.02;
          // the pore proteins stay on the membrane: they slide along it to the middle, and as the hole opens they tip
          // over its rim, flat face against the bend
          const flatX = mixn(1.0, 0.64, joined), rimX = R1 + H - REACH * Math.sin(TILT), rimY = REACH * Math.cos(TILT);
          bax[k].position.set(s * mixn(flatX, rimX, open), mixn(REACH, rimY, open), 0);
          bax[k].rotation.z = s * TILT * open;
        });
        cyt.forEach((m, k) => {
          const f = k < 7 ? seg(out, k * 0.12, k * 0.12 + 0.28) : 0;      // seven leave; three are still inside at the end
          const jx = 0.025 * Math.sin(now * 2.6 + k * 2.1), jy = 0.025 * Math.cos(now * 3.1 + k * 1.3);
          if (f <= 0) m.position.set(HOME[k][0] + jx, HOME[k][1] + jy, 0);
          else if (f < 0.3) { const u = ease(f / 0.3); m.position.set(mixn(HOME[k][0], 0, u), mixn(HOME[k][1], -0.3, u), 0); }
          else if (f < 0.6) m.position.set(0, mixn(-0.3, 0.42, (f - 0.3) / 0.3), 0);
          else { const u = ease((f - 0.6) / 0.4); m.position.set(mixn(0, AWAY[k][0], u) + jx * u, mixn(0.42, AWAY[k][1], u) + jy * u, 0); }
        });
        // while the three kinds of protein sit in rows at each side, each row is named in the middle
        guardLabel.visible = signalLabel.visible = halfLabel.visible = joined < 0.1;
        poreLabel.visible = open > 0.9;
        cytLabel.visible = true;
      } };
    })();

    // ---- the apoptosome: each adaptor protein takes a cytochrome c; seven join into a wheel; caspases are switched on at its hub
    const wheel = (() => {
      const { g, B, mesh, plate, label, piece } = start(marks.apoWheel);
      plate(B.top - B.bottom, 0xf4e3cf, 90, (B.top + B.bottom) / 2);   // cytosol
      g.add(frameLines(B));
      // The arms have the real shape of the adaptor protein (Apaf-1) as it sits in the wheel, seen along the wheel's axis
      // (see molecules.js). Sizes and places are those of the real apoptosome: each arm's middle is 87 angstroms from the
      // axis, and its cytochrome c sits 30 angstroms further out.
      const PER_A = 0.006, N = 7, RING = 87 * PER_A, AT = [0, 0.02], CYT = [-5 * PER_A, 30 * PER_A];
      const hub = piece(circle, 0x2f6f8f, 0.2);
      hub.visible = false;                                             // the real hub is made by the inner ends of the arms
      const arms = many(N, () => { const m = sliceMesh('apaf', 0x3f8fb5, PER_A); m.renderOrder = 96; m.userData.bright(1.45); g.add(m); return m; });
      const cyt = many(N, (_, k) => { const m = sliceMesh('cytc', 0xd61f45, PER_A); m.renderOrder = 97; m.userData.bright(1.45); m.rotation.z = k * 1.9; g.add(m); return m; });
      // the caspases have the real shape of caspase-9, and meet on the hub as the pair it works as (see molecules.js)
      const casp = ['caspaseA', 'caspaseB'].map((name) => { const m = sliceMesh(name, 0x9aa0a8, PER_A); m.renderOrder = 97; m.userData.bright(1.45); g.add(m); return m; });
      const flash = mesh(circle, 0xfff06a, 94);
      // before they join, the arms stand apart in a loose ring, each turned a little out of line
      const FREE = arms.map((_, k) => { const a = (k / N) * Math.PI * 2 + 0.2 + 0.12 * Math.sin(k * 2.1); return [Math.cos(a) * 1.02, Math.sin(a) * 0.9, a - Math.PI / 2 + 0.5 * Math.sin(k * 1.7 + 1)]; });
      const adaptorLabel = label('Adaptor proteins take up cytochrome c', 0, B.top - 0.18, 0.155), wheelLabel = label('Apoptosome', 0, B.top - 0.2, 0.2);
      const offLabel = label('Caspases: switched off', 0, B.bottom + 0.18, 0.17), onLabel = label('Caspases: switched on', 0, B.bottom + 0.18, 0.17);
      const OFF = new THREE.Color(0x9aa0a8), ON = new THREE.Color(0xff9a1f);
      return { group: g, run: (t) => {
        const bound = ease(seg(t, 0.05, 0.34)), made = ease(seg(t, 0.42, 0.72)), lit = seg(t, 0.78, 0.96);
        arms.forEach((m, k) => {
          const a = (k / N) * Math.PI * 2 + 0.2, turn = mixn(FREE[k][2], a - Math.PI / 2, made);
          m.position.set(mixn(FREE[k][0], AT[0] + Math.cos(a) * RING, made), mixn(FREE[k][1], AT[1] + Math.sin(a) * RING, made), 0);
          m.rotation.z = turn;
          // its cytochrome c arrives from the edge of the view and sits on the outer end
          const ex = m.position.x + Math.cos(turn) * CYT[0] - Math.sin(turn) * CYT[1], ey = m.position.y + Math.sin(turn) * CYT[0] + Math.cos(turn) * CYT[1];
          cyt[k].position.set(mixn(ex * 2.3, ex, bound), mixn(ey * 2.3 + 0.3, ey, bound), 0);
          cyt[k].visible = Math.abs(cyt[k].position.x) < B.W - 0.1 && cyt[k].position.y < B.top - 0.1 && cyt[k].position.y > B.bottom + 0.1;
        });
        casp.forEach((m, k) => {
          const s = k ? 1 : -1, dock = ease(seg(t, 0.72 + 0.04 * k, 0.82 + 0.04 * k)), on = seg(lit, 0.3 * k, 0.5 + 0.3 * k), leave = ease(seg(t, 0.95, 1));
          m.position.set(mixn(s * 1.2, AT[0], dock) + 0.95 * leave, mixn(-0.85, AT[1], dock) - 0.8 * leave, 0);   // they leave together, as a pair
          m.rotation.z = s * 0.9 * (1 - dock);
          m.userData.tint.copy(OFF).lerp(ON, on);
          m.scale.setScalar(1 + 0.3 * Math.sin(Math.PI * on));
        });
        const burst = Math.sin(Math.PI * seg(t, 0.8, 0.97));
        flash.visible = burst > 0.02;
        flash.position.set(AT[0], AT[1], 0); flash.scale.setScalar(0.2 + 0.3 * burst); flash.material.opacity = 0.7 * burst;
        adaptorLabel.visible = made < 0.5;
        wheelLabel.visible = made >= 0.5;
        offLabel.visible = t > 0.6 && lit < 0.5;
        onLabel.visible = lit >= 0.5;
      } };
    })();
    // ---- protein quality control: the whole pathway is drawn in one wide view (see the route in cell.js)
    const quality = (() => {
      const { g, B, mesh, plate, label, leftAt, piece } = start(marks.qualMag);
      plate(B.top - B.bottom, 0xf4e3cf, 90, (B.top + B.bottom) / 2);   // cytosol
      g.add(frameLines(B));
      label('Cytosol', B.W - 0.42, B.top - 0.16, 0.15);
      const alpha = (holder, a) => { holder.userData.rim.material.opacity = holder.userData.fill.material.opacity = a; holder.visible = a > 0.01; };

      // a protein chain: a ribbon through K points, each with its own colour and width (0 hides that part)
      const K = 110;
      const ribbon = (order) => {
        const index = [];
        for (let n = 0; n < K - 1; n++) { const c = n * 2; index.push(c, c + 1, c + 2, c + 1, c + 3, c + 2); }
        const layer = (ord, coloured) => {
          const geo = new THREE.BufferGeometry(), pos = new Float32Array(K * 2 * 3);
          geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
          const col = coloured ? new Float32Array(K * 2 * 3) : null;
          if (col) geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
          geo.setIndex(index);
          const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: coloured ? 0xffffff : 0x0d1b26, vertexColors: coloured, depthTest: false, transparent: true, side: THREE.DoubleSide }));
          m.renderOrder = ord; m.frustumCulled = false;
          g.add(m);
          return { geo, pos, col, m };
        };
        const rim = layer(order, false), body = layer(order + 1, true);
        const X = new Float32Array(K), Y = new Float32Array(K), HW = new Float32Array(K), C = new Float32Array(K * 3);
        const draw = () => {
          for (let n = 0; n < K; n++) {
            const a = Math.max(n - 1, 0), b = Math.min(n + 1, K - 1);
            let tx = X[b] - X[a], ty = Y[b] - Y[a];
            const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
            const w = HW[n], we = w > 0.001 ? w + 0.02 : 0, o = n * 6;
            body.pos[o] = X[n] - ty * w; body.pos[o + 1] = Y[n] + tx * w; body.pos[o + 3] = X[n] + ty * w; body.pos[o + 4] = Y[n] - tx * w;
            rim.pos[o] = X[n] - ty * we; rim.pos[o + 1] = Y[n] + tx * we; rim.pos[o + 3] = X[n] + ty * we; rim.pos[o + 4] = Y[n] - tx * we;
            for (let k = 0; k < 3; k++) body.col[o + k] = body.col[o + 3 + k] = C[n * 3 + k];
          }
          body.geo.attributes.position.needsUpdate = rim.geo.attributes.position.needsUpdate = body.geo.attributes.color.needsUpdate = true;
        };
        const fade = (a) => { rim.m.material.opacity = body.m.material.opacity = a; rim.m.visible = body.m.visible = a > 0.01; };
        return { X, Y, HW, C, draw, fade };
      };
      const WIDE = 0.033;
      // Two ways the same chain can lie. Folded correctly, it is wound with its sticky stretch in the middle; folded
      // wrongly, the sticky stretch is left round the outside.
      const coil = (j) => { const th = Math.sqrt(j / (K - 1)) * 21, r = (0.035 + 0.0128 * th) * 1.22; return [Math.cos(th) * r, Math.sin(th) * r, th]; };
      const FOLDED = Array.from({ length: K }, (_, n) => coil(n));
      const MIS = Array.from({ length: K }, (_, n) => {
        const [x, y, th] = coil(K - 1 - n), w = 1 + 0.2 * Math.sin(2.5 * th + 1);
        return [(x * 1.22 * w) * 0.94 - (y * 0.86 * w) * 0.34, (x * 1.22 * w) * 0.34 + (y * 0.86 * w) * 0.94];
      });
      const stickyAt = (n) => n < K * 0.36;
      const BASE = new THREE.Color(0x3fb0c9), STICKY = new THREE.Color(0xff8a2a);
      const paintAll = (r) => { for (let n = 0; n < K; n++) { const c = stickyAt(n) ? STICKY : BASE; r.C[n * 3] = c.r; r.C[n * 3 + 1] = c.g; r.C[n * 3 + 2] = c.b; } };

      // places
      const RIBO = [-1.62, 0.52], EXIT = [-1.42, 0.3], NEST = [-0.72, -0.05], HOME = [0, 0.0], GOOD = [-1.85, -0.78];
      const GATE = [-1.0, 0], BARREL = 0.78, ENTRY = BARREL - 0.8, LEAVE = BARREL + 0.8;

      // the ribosome and its mRNA; a neighbour that folded correctly
      const mrna = piece(bar(1.0, 0.05), 0xb23a48, 1, 1, 0.02);
      mrna.position.set(RIBO[0], RIBO[1] + 0.2, 0);
      const riboBig = piece(circle, 0xa9865f, 0.3, 0.25), riboSmall = piece(circle, 0xc9a97f, 0.24, 0.13);
      riboBig.position.set(RIBO[0], RIBO[1], 0); riboSmall.position.set(RIBO[0], RIBO[1] + 0.3, 0);
      const good = ribbon(93), hero = ribbon(93);
      paintAll(good); paintAll(hero);
      for (let n = 0; n < K; n++) { good.X[n] = GOOD[0] + FOLDED[n][0]; good.Y[n] = GOOD[1] + FOLDED[n][1]; good.HW[n] = WIDE; }
      good.draw();

      // the chaperone: a chamber the protein sits in, with a lid
      const CUP = 0xa5cf5a;
      const chamber = (() => {
        const s = new THREE.Shape();
        s.moveTo(-0.76, 0.6); s.lineTo(-0.76, -0.46); s.quadraticCurveTo(-0.76, -0.78, -0.44, -0.78); s.lineTo(0.44, -0.78); s.quadraticCurveTo(0.76, -0.78, 0.76, -0.46);
        s.lineTo(0.76, 0.6); s.quadraticCurveTo(0.67, 0.68, 0.58, 0.6); s.lineTo(0.58, -0.42); s.quadraticCurveTo(0.58, -0.6, 0.4, -0.6); s.lineTo(-0.4, -0.6); s.quadraticCurveTo(-0.58, -0.6, -0.58, -0.42);
        s.lineTo(-0.58, 0.6); s.quadraticCurveTo(-0.67, 0.68, -0.76, 0.6);
        return new THREE.ShapeGeometry(s, 10);
      })();
      const dome = (() => {
        const s = new THREE.Shape();
        s.moveTo(-0.84, 0); s.lineTo(0.84, 0); s.absellipse(0, 0, 0.84, 0.36, 0, Math.PI, false, 0);
        return new THREE.ShapeGeometry(s, 20);
      })();
      const cup = piece(chamber, CUP), lid = piece(dome, 0x7fae3a);
      const atp = piece(diamond, 0xffd21f, 0.12), flash = mesh(circle, 0xfff06a, 94);

      // tagging
      const ligase = piece(bar(0.52, 0.34), 0x7a4dff);
      const ubs = many(4, () => piece(circle, 0xe0457b, 0.1, 0.1, 0.025));
      const UB_FREE = ubs.map((_, k) => [-1.95 + 0.27 * k, 0.98]);

      // the proteasome, seen from the side: four rings in a stack, and a cap at each end
      const barrel = [];
      [-0.33, -0.11, 0.11, 0.33].forEach((x, k) => { const m = piece(bar(0.2, 1.0), k === 0 || k === 3 ? 0x7f90e0 : 0x5466c4); m.position.set(BARREL + x, 0, 0); barrel.push(m); });
      [-1, 1].forEach((s) => {
        const a = piece(bar(0.19, 0.74), 0x9a7fd8), b = piece(bar(0.15, 0.48), 0xb29ae6);
        a.position.set(BARREL + s * 0.55, 0, 0); b.position.set(BARREL + s * 0.72, 0, 0);
        barrel.push(a, b);
      });

      // what comes out
      const peptides = many(6, (_, k) => piece(bar(0.26, 0.075), k % 3 === 1 ? 0xff8a2a : 0x3fb0c9, 1, 1, 0.02));
      const PEP_TO = peptides.map((_, k) => [LEAVE + 0.25 + 0.22 * ((k * 2) % 3), 0.75 - 0.3 * k]);
      const aminos = many(12, (_, k) => piece(circle, (k >> 1) % 3 === 1 ? 0xff8a2a : 0x3fb0c9, 0.05, 0.05, 0.02));

      // wording
      const T = {
        ribo: label('Ribosome', RIBO[0], RIBO[1] + 0.62, 0.16),
        good: leftAt(label('Folded correctly:', 0, GOOD[1] + 0.1, 0.15), GOOD[0] + 0.52), good2: leftAt(label('sticky parts inside', 0, GOOD[1] - 0.1, 0.15), GOOD[0] + 0.52),
        fresh: label('New chain, folding as it is made', 0.55, 0.62, 0.16),
        bad: label('Misfolded:', 0, -0.6, 0.16), bad2: label('sticky parts outside', 0, -0.78, 0.16),
        chap: label('Chaperone', 0, -1.02, 0.17), atp: label('ATP', 1.75, 0.45, 0.16), still: label('Still misfolded', 0, -0.72, 0.17),
        ligase: label('Tagging enzyme', -0.75, -0.92, 0.16), chain: label('Ubiquitin chain', 1.25, 0.95, 0.16),
        barrel: label('Proteasome', BARREL, 0.72, 0.17), free: label('Ubiquitin: used again', -1.55, 1.18, 0.15), feed: label('Unfolded and fed in', -1.0, -0.4, 0.16),
        pep: label('Peptides', LEAVE + 0.45, -1.12, 0.16), amino: label('Amino acids:', LEAVE + 0.4, -1.06, 0.15), amino2: label('used again', LEAVE + 0.4, -1.22, 0.15),
      };
      const mid = [0, 0];
      return { group: g, run: (i, t) => {
        const now = performance.now() / 1000;
        for (const k in T) T[k].visible = false;

        // ---- the protein
        let shown = 1;
        if (i === 0) {
          // each part of the chain, as it leaves the ribosome, moves to its place in the growing tangle: it folds as it is made
          const made = seg(t, 0.05, 0.62) * 1.5, freed = ease(seg(t, 0.7, 0.92));
          mid[0] = mixn(NEST[0], HOME[0], freed); mid[1] = mixn(NEST[1], HOME[1], freed);
          for (let n = 0; n < K; n++) {
            const age = made - n / (K - 1), f = ease(Math.min(Math.max(age * 2.4, 0), 1));
            hero.X[n] = mixn(EXIT[0], mid[0] + MIS[n][0], f); hero.Y[n] = mixn(EXIT[1], mid[1] + MIS[n][1], f) - 0.1 * Math.sin(Math.PI * f);
            hero.HW[n] = age > 0 ? WIDE : 0;
          }
          T.fresh.visible = t > 0.1 && t < 0.66;
          T.bad.visible = T.bad2.visible = t > 0.93;
        } else if (i <= 2) {
          // in the chaperone the chain is pulled part of the way towards the right shape, but it slips back
          const tried = i === 1 ? 0.7 * Math.sin(Math.PI * seg(t, 0.44, 0.76)) : 0;
          mid[0] = HOME[0]; mid[1] = HOME[1];
          for (let n = 0; n < K; n++) {
            hero.X[n] = mid[0] + mixn(MIS[n][0], FOLDED[n][0], tried) + 0.006 * Math.sin(now * 5 + n * 0.7);
            hero.Y[n] = mid[1] + mixn(MIS[n][1], FOLDED[n][1], tried) + 0.006 * Math.cos(now * 4 + n * 1.1);
            hero.HW[n] = WIDE;
          }
        } else if (i === 3) {
          const near = ease(seg(t, 0, 0.2)), undone = ease(seg(t, 0.44, 0.62)), fed = seg(t, 0.6, 0.98);
          mid[0] = mixn(HOME[0], GATE[0], near); mid[1] = 0;
          for (let n = 0; n < K; n++) {
            const x = ENTRY - 0.02 - (n / (K - 1)) * 1.5 + fed * 1.62;           // pulled out straight and drawn into the barrel, one end first
            hero.X[n] = mixn(mid[0] + MIS[n][0], x, undone); hero.Y[n] = mixn(mid[1] + MIS[n][1], 0.02 * Math.sin(n * 0.5 + now * 6) * (1 - fed), undone);
            hero.HW[n] = undone > 0.9 && x > ENTRY + 0.03 ? 0 : WIDE;
          }
          T.feed.visible = t > 0.6 && t < 0.97;
        } else shown = 0;
        hero.fade(shown);
        if (shown) hero.draw();

        // ---- the ribosome and the correctly folded neighbour leave the picture when the proteasome comes in
        const early = i < 3 ? 1 : i === 3 ? 1 - seg(t, 0, 0.14) : 0;
        [mrna, riboBig, riboSmall].forEach((m) => alpha(m, early));
        good.fade(early);
        T.ribo.visible = i === 0;
        T.good.visible = T.good2.visible = i === 0;

        // ---- the chaperone: the chamber comes up round the protein, the lid closes, ATP is used, and it opens again
        const up = i === 1 ? ease(seg(t, 0.03, 0.22)) * (1 - ease(seg(t, 0.88, 1))) : 0;
        const shut = i === 1 ? ease(seg(t, 0.24, 0.36)) * (1 - ease(seg(t, 0.78, 0.86))) : 0;
        const work = i === 1 ? Math.sin(Math.PI * seg(t, 0.44, 0.76)) : 0, jig = 0.012 * work * Math.sin(now * 28);
        const cy = mixn(-2.2, 0, up) + jig;
        cup.visible = lid.visible = i === 1 && up > 0.01;
        cup.position.set(0, cy, 0);
        lid.position.set(mixn(1.25, 0, shut), cy + 0.64 + 0.3 * (1 - shut), 0);
        lid.rotation.z = -0.45 * (1 - shut);
        const fuel = i === 1 ? ease(seg(t, 0.32, 0.44)) : 0;
        atp.visible = i === 1 && fuel > 0 && t < 0.47;
        atp.position.set(mixn(1.9, 0.9, fuel), mixn(0.75, 0.1, fuel), 0);
        const spent = i === 1 ? Math.sin(Math.PI * seg(t, 0.44, 0.54)) : 0;
        flash.visible = spent > 0.02;
        flash.position.set(0.9, 0.1, 0); flash.scale.setScalar(0.08 + 0.14 * spent); flash.material.opacity = 0.8 * spent;
        T.chap.visible = i === 1 && up > 0.6;
        T.atp.visible = atp.visible;
        T.atp.position.set(atp.position.x, atp.position.y + 0.26, 0);
        T.still.visible = i === 1 && t > 0.9;

        // ---- the tags: an enzyme adds ubiquitin, one after another, to make a chain
        const docked = i === 2 ? ease(seg(t, 0.03, 0.2)) * (1 - ease(seg(t, 0.88, 1))) : 0;
        ligase.visible = i === 2;
        ligase.position.set(mixn(-1.2, -0.42, docked), mixn(-1.9, -0.5, docked), 0);
        const swing = i === 3 ? ease(seg(t, 0, 0.2)) : i > 3 ? 1 : 0;                // the chain turns to point at the proteasome
        const ux = mixn(0.78, 0.99, swing), uy = mixn(0.62, 0.12, swing);
        ubs.forEach((m, k) => {
          const on = i === 2 ? ease(seg(t, 0.22 + 0.15 * k, 0.36 + 0.15 * k)) : i > 2 ? 1 : 0;
          const off = i === 3 ? ease(seg(t, 0.3 + 0.03 * k, 0.48 + 0.03 * k)) : i > 3 ? 1 : 0;
          m.visible = on > 0.01;
          const d = 0.5 + 0.2 * k, ax = mid[0] + ux * d, ay = mid[1] + uy * d;
          const x = mixn(mixn(2.0, ax, on), UB_FREE[k][0], off), y = mixn(mixn(1.6 - 0.2 * k, ay, on), UB_FREE[k][1], off);
          m.position.set(x, y, 0);
          m.scale.setScalar(1 + 0.4 * Math.sin(Math.PI * on) * (i === 2 ? 1 : 0));
        });
        T.ligase.visible = i === 2 && docked > 0.5;
        T.chain.visible = i === 2 && t > 0.5;
        T.free.visible = (i === 3 && t > 0.5) || i === 4;

        // ---- the proteasome is brought in only when it is needed
        const here = i === 3 ? ease(seg(t, 0.02, 0.2)) : i > 3 ? 1 : 0;
        barrel.forEach((m) => { alpha(m, here); m.scale.setScalar(0.85 + 0.15 * here); });
        T.barrel.visible = here > 0.6;

        // ---- what leaves the far end: short peptides, which other enzymes cut down to single amino acids
        const cut = i === 4 ? ease(seg(t, 0.58, 0.86)) : 0;
        peptides.forEach((m, k) => {
          const out = i === 4 ? ease(seg(t, 0.03 + 0.07 * k, 0.32 + 0.07 * k)) : 0;
          m.visible = i === 4 && out > 0.01 && cut < 0.98;
          m.position.set(mixn(LEAVE, PEP_TO[k][0], out), mixn(0, PEP_TO[k][1], out), 0);
          m.rotation.z = (k * 1.1 + 0.4) * out;
          m.scale.setScalar(Math.min(out * 5, 1) * (1 - cut));
        });
        aminos.forEach((m, k) => {
          const from = PEP_TO[k >> 1], side = k % 2 ? 1 : -1, a = (k >> 1) * 1.1 + 0.4;
          m.visible = cut > 0.02;
          m.position.set(from[0] + side * Math.cos(a) * (0.04 + 0.1 * cut) + 0.01 * Math.sin(now * 3 + k), from[1] + side * Math.sin(a) * (0.04 + 0.1 * cut) + 0.01 * Math.cos(now * 2.6 + k * 2), 0);
          m.scale.setScalar(cut);
        });
        T.pep.visible = i === 4 && t > 0.2 && cut < 0.3;
        T.amino.visible = T.amino2.visible = i === 4 && cut > 0.6;
      } };
    })();
    // ---- secretion, close up (1): a motor protein walks a vesicle along a microtubule.
    // Tubulin and the kinesin heads have real shapes, from a structure of a kinesin head on a tubulin pair (see
    // molecules.js). One row of the microtubule's tubulin pairs is shown, 82 angstroms from one pair to the next.
    const kinesin = (() => {
      const { g, B, mesh, plate, label, leftAt } = start(marks.kinMag);
      plate(B.top - B.bottom, 0xf4e3cf, 90, (B.top + B.bottom) / 2);   // cytosol
      g.add(frameLines(B));
      const PER = 0.005, STEP = 82 * PER, TRACK = -0.62, SITE = [9 * PER, 40 * PER], STEPS = 6;
      const real = (name, color, order) => { const m = sliceMesh(name, color, PER); m.renderOrder = order; m.userData.bright(1.45); g.add(m); return m; };
      for (let k = -4; k <= 4; k++) real('tubulin', 0x5fae6b, 95).position.set(k * STEP, TRACK, 0);
      const heads = [0, 1].map(() => real('kinesinHead', 0xe08a1e, 97));
      const cords = band(3, 0x7a4a12, 96);                             // the two necks and the stalk
      g.add(cords);
      const VES = 0.4, vesicle = new THREE.Group();
      g.add(vesicle);
      for (const [r, color, order] of [[VES + 0.02, 0x0d1b26, 93], [VES, 0xe98363, 93.2], [VES - 0.07, 0xfbe6da, 93.4]]) mesh(circle, color, order, vesicle).scale.setScalar(r);
      [[-0.14, 0.08], [0.13, 0.12], [0.02, -0.15]].forEach(([x, y]) => { const c = mesh(circle, 0xff2d9a, 93.6, vesicle); c.scale.setScalar(0.07); c.position.set(x, y, 0); });
      const vesLabel = label('Vesicle', 0, 0, 0.16);
      const motor = label('Motor protein (kinesin)', 0, 0, 0.15);
      leftAt(label('Microtubule', 0, TRACK - 0.26, 0.15), -B.W + 0.12);
      label('Towards the plasma membrane', B.W - 0.95, TRACK - 0.26, 0.14);
      const way = band(3, 0x1f1e1b, 96);                               // an arrow under those words
      way.userData.set(0, B.W - 1.72, TRACK - 0.4, 0, B.W - 0.2, TRACK - 0.4, 0, 0.016);
      way.userData.set(1, B.W - 0.2, TRACK - 0.4, 0, B.W - 0.3, TRACK - 0.34, 0, 0.016);
      way.userData.set(2, B.W - 0.2, TRACK - 0.4, 0, B.W - 0.3, TRACK - 0.46, 0, 0.016);
      g.add(way);
      label('One ATP is used for every step', 0, B.bottom + 0.14, 0.15);
      return { group: g, run: (t) => {
        // the heads take turns: the one behind lets go, swings past the other and binds two places further on
        const p = Math.min(t * STEPS, STEPS - 0.0001), j = Math.floor(p), f = ease(p - j);
        const at = [-3 + 2 * Math.ceil(j / 2) + (j % 2 === 0 ? 2 * f : 0), -2 + 2 * Math.floor(j / 2) + (j % 2 === 1 ? 2 * f : 0)];
        heads.forEach((m, k) => {
          const moving = (j % 2) === k, lift = moving ? Math.sin(Math.PI * f) : 0;
          m.position.set(at[k] * STEP + SITE[0], TRACK + SITE[1] + 0.2 * lift, 0);
          m.rotation.z = -0.5 * lift;
          m.renderOrder = moving ? 98 : 97;
        });
        const jx = (heads[0].position.x + heads[1].position.x) / 2, jy = TRACK + SITE[1] + 0.42;
        heads.forEach((m, k) => cords.userData.set(k, m.position.x, m.position.y + 0.08, 0, jx, jy, 0, 0.03));
        vesicle.position.set(jx, jy + 0.22 + VES, 0);
        cords.userData.set(2, jx, jy, 0, jx, jy + 0.24, 0, 0.04);
        vesLabel.position.set(jx - VES - 0.36, jy + 0.22 + VES, 0);
        vesLabel.visible = jx - VES - 0.36 - vesLabel.scale.x / 2 > -B.W + 0.05;
        motor.position.set(jx + 0.95, jy - 0.05, 0);
        motor.visible = jx + 0.95 + motor.scale.x / 2 < B.W - 0.05;
      } };
    })();
    // ---- secretion, close up (2): SNARE proteins zip together and pull the vesicle on to the plasma membrane.
    // The strands have their real shapes, from the structure of the finished bundle: one strand comes from the
    // vesicle and three lie ready on the plasma membrane. A pair of bundles is shown, one each side of the meeting point.
    const snare = (() => {
      const { g, B, mesh, plate, label, leftAt } = start(marks.snareMag);
      const PER = 0.0075, HALF = 20 * PER, PM = -0.72, RV = 1.55, LEN = 62 * PER, IN = 0.1;
      plate(B.top - (PM - HALF), 0xf4e3cf, 90, (B.top + PM - HALF) / 2);                 // cytosol
      plate(PM - HALF - B.bottom, 0xdcebf5, 90, (PM - HALF + B.bottom) / 2);             // outside the cell
      plate(HALF * 2, 0xf3c3ad, 91, PM);                                                  // the plasma membrane
      plate(0.05, 0xd4583a, 92, PM + HALF); plate(0.05, 0xd4583a, 92, PM - HALF);
      g.add(frameLines(B));
      // the underside of the vesicle: its membrane, and what it holds
      const ves = new THREE.Group();
      g.add(ves);
      const A0 = -Math.PI / 2 - 1.02, SPAN = 2.04;
      const arc = (r0, r1, color, order) => mesh(new THREE.RingGeometry(r0, r1, 72, 1, A0, SPAN), color, order, ves);
      const inside = new THREE.Shape();
      inside.absarc(0, 0, RV - HALF * 2, A0, A0 + SPAN, false);
      mesh(new THREE.ShapeGeometry(inside, 48), 0xfbe6da, 91, ves);
      arc(RV - HALF * 2, RV, 0xf3c3ad, 91.5); arc(RV - 0.025, RV + 0.025, 0xd4583a, 92); arc(RV - HALF * 2 - 0.025, RV - HALF * 2 + 0.025, 0xd4583a, 92);
      [[-0.3, 0.42], [0.25, 0.5], [0, 0.3]].forEach(([x, y]) => { const c = mesh(circle, 0xff2d9a, 92.5, ves); c.scale.setScalar(0.08); c.position.set(x, -RV + y + HALF * 2, 0); });
      const real = (name, color, order) => { const m = sliceMesh(name, color, PER); m.renderOrder = order; m.userData.bright(1.45); g.add(m); return m; };
      const lower = [-1, 1].map((s) => { const m = real('snareT', 0xd9822b, 96); m.scale.x = -s; return m; });
      const upper = [-1, 1].map((s) => { const m = real('snareV', 0x2e9d8f, 97); m.scale.x = -s; return m; });
      const REST = PM + HALF + 0.03 + 18 * PER;                           // how high the strands on the membrane lie
      // The view is turned to match the view of fusion that follows it (the membrane upright, the cytosol to the left),
      // so its wording is placed by where it falls on screen: `up` is the side of the view that is uppermost there.
      const up = marks.snareMag.up[0], mid = (B.top + B.bottom) / 2;
      label('Vesicle', 0, B.top - 0.42, 0.16);
      if (up) {
        label('Plasma membrane', -up * (B.W - 0.14), PM, 0.13);
        label('Outside the cell', up * (B.W - 0.42), (PM - HALF + B.bottom) / 2, 0.14);
      } else {
        leftAt(label('Plasma membrane', 0, PM, 0.13), -B.W + 0.1);
        leftAt(label('Outside the cell', 0, B.bottom + 0.14, 0.14), -B.W + 0.1);
      }
      const noteAt = up ? [up * (B.W - 0.14), mid] : [0, B.top - 0.14];
      const before = label('SNARE proteins: one strand on the vesicle, three on the membrane', ...noteAt, 0.13);
      const after = label('The strands zip together and pull the membranes close', ...noteAt, 0.14);
      return { group: g, run: (t) => {
        const zip = ease(seg(t, 0.25, 0.85)), tilt = mixn(0.55, 0, zip);
        const pivotY = mixn(REST + 0.5, REST, zip);                      // where each vesicle strand is anchored
        ves.position.set(0, pivotY + 0.1 + RV, 0);
        [-1, 1].forEach((s, k) => {
          lower[k].position.set(s * (IN + LEN), REST, 0);
          upper[k].position.set(s * (IN + LEN * Math.cos(tilt)), pivotY + LEN * Math.sin(tilt), 0);
          upper[k].rotation.z = s * tilt;
        });
        before.visible = zip < 0.5; after.visible = zip >= 0.5;
      } };
    })();
    return { pore, wheel, quality, kinesin, snare };
  };
  const apoViewsMade = apoptosisViews();
  const ldl = membraneView(marks.ldlMag, {
    above: 0xdcebf5, membrane: 0xd4583a, cargo: 0xffc21a,
    aboveLabel: 'Outside the cell', membraneLabel: 'Plasma membrane', endosomeLabel: 'Early endosome (pH 6)',
  });
  const exo = membraneView(marks.exoMag, {
    above: 0xdcebf5, membrane: 0xd4583a, cargo: 0xff2d9a, xA: 0, exo: true,
    aboveLabel: 'Outside the cell', membraneLabel: 'Plasma membrane', endosomeLabel: null,
  });
  const ribo = ribosomeView(marks.riboMag);
  const sort = membraneView(marks.sortMag, {
    above: 0xfbeec2, membrane: 0xd99a1c, cargo: 0x00d6a0, tagged: true, waiting: true, others: 2,
    aboveLabel: 'Inside the Golgi', membraneLabel: 'Golgi membrane', endosomeLabel: 'Endosome (acidic)',
  });

  // ---------- Paths and their dotted trails ----------
  const curve = (pts) => (pts ? new THREE.CatmullRomCurve3(pts) : null);
  const C = {}, trails = {};
  const trail = (c, color, opacity) => {
    const m = new THREE.LineDashedMaterial({ color, dashSize: 0.12, gapSize: 0.1, depthTest: false, transparent: true, opacity });
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(c.getPoints(60)), m);
    line.computeLineDistances();
    line.renderOrder = 98;
    line.visible = false;
    for (const u of [0.25, 0.6, 0.9]) line.add(head(c, u, color, 0.05, opacity));
    scene.add(line);
    return line;
  };
  for (const id in routes) {
    C[id] = routes[id].steps.map((s) => ({ a: curve(s.path), b: curve(s.path2), ghost: curve(s.ghost) }));
    trails[id] = C[id].map((c) => [
      c.a && trail(c.a, TRAIL_COLOR[id], 0.7),
      c.b && trail(c.b, 0x7a4dff, 0.6),
      c.ghost && trail(c.ghost, 0x9aa0a6, 0.8),
    ].filter(Boolean));
  }
  function setTrail(id, step) {
    for (const k in trails) trails[k].forEach((lines, i) => lines.forEach((l) => { l.visible = k === id && i === step; }));
  }

  // At the two ends of a view of the plasma membrane it is drawn as what it is made of: phospholipids, heads out and
  // tails in. W: half the width of the view; HALF: half the thickness of the membrane; share: how much of the width each end takes.
  const lipidEnds = (g, W, HALF, share = 0.16) => {
    const flatPiece = (geo, color, order) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true }));
      m.renderOrder = order;
      g.add(m);
      return m;
    };
    const EDGE = share * W * 2, STEP = 0.115, n = Math.floor(EDGE / STEP);
    const head = new THREE.CircleGeometry(0.046, 20), rimG = new THREE.CircleGeometry(0.06, 20);
    const tail = (x0, y0, y1, lean) => {
      const pts = [];
      for (let k = 0; k <= 6; k++) { const f = k / 6; pts.push(new V3(x0 + lean + 0.012 * Math.sin(f * 7 + x0 * 40), y0 + (y1 - y0) * f, 0)); }
      const seg2 = pts.slice(1).map((p, k) => [pts[k], p]);
      const b = band(seg2.length, 0x9c3f2a, 93);
      seg2.forEach(([p, q], k) => b.userData.set(k, p.x, p.y, 0, q.x, q.y, 0, 0.016, 0.4));
      g.add(b);
    };
    // a pale patch over the plain band, so the lipids stand on their own
    for (const side of [-1, 1]) {
      const wide = n * STEP + 0.02;
      const patch = flatPiece(new THREE.PlaneGeometry(wide, HALF * 2 + 0.09), 0xfbe6da, 92.5);
      patch.position.set(side * (W - wide / 2), 0, 0);
      for (let k = 0; k < n; k++) {
        const x = side * (W - (k + 0.5) * STEP - 0.01);
        for (const leaf of [-1, 1]) {
          tail(x, leaf * (HALF - 0.03), leaf * 0.02, -0.02);
          tail(x, leaf * (HALF - 0.03), leaf * 0.02, 0.02);
          flatPiece(rimG, 0x0d1b26, 93.5).position.set(x, leaf * HALF, 0);
          flatPiece(head, 0xd4583a, 94).position.set(x, leaf * HALF, 0);
        }
      }
    }
  };

  // ---------- Magnified view of the plasma membrane: a signal arriving at a receptor ----------
  // Local axes: x along the membrane, y up (outside the cell above, cytosol below).
  const DULL_PANEL = new THREE.Color(0x8a8f98);
  const signalView = (where) => {
    const g = new THREE.Group();
    g.visible = false;
    hud.add(g);
    const v = { group: g };
    const { W, top, bottom } = LD;
    const flat = (geo, color, order, x = 0, y = 0, parent = g) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, side: THREE.DoubleSide }));
      m.position.set(x, y, 0);
      m.renderOrder = order;
      parent.add(m);
      return m;
    };
    flat(new THREE.PlaneGeometry(W * 2, top), 0xdcebf5, 90, 0, top / 2);          // outside the cell
    flat(new THREE.PlaneGeometry(W * 2, -bottom), 0xf4e3cf, 90, 0, bottom / 2);   // cytosol
    g.add(frameLines());
    const label = (text, x, y, h) => {
      const s = textSprite(text, 103, text !== PANEL_TITLE);
      s.scale.set(h * s.userData.aspect, h, 1);
      s.position.set(x, y, 0);
      g.add(s);
    };
    const upright = where.up[0] !== 0;   // the membrane runs up the screen
    label('Magnified view (not to scale)', ...titleAt(where), 0.17);
    label('Outside the cell', upright ? -1.5 : -1.1, upright ? 0.62 : 1.02, 0.15);
    label('Cytosol', upright ? -1.5 : -1.35, upright ? -1.6 : -1.78, 0.15);
    label('Plasma membrane', upright ? -1.0 : -0.95, upright ? -0.66 : 0, 0.12);
    // the membrane, drawn as in the view of membrane transport, and to the same scale as the proteins (0.5 thick, as 40 angstroms)
    const HALF = 0.25, PER_A = 0.0125;
    flat(new THREE.PlaneGeometry(W * 2, HALF * 2), 0xf3c3ad, 91);
    flat(new THREE.PlaneGeometry(W * 2, 0.07), 0xd4583a, 92, 0, HALF);
    flat(new THREE.PlaneGeometry(W * 2, 0.07), 0xd4583a, 92, 0, -HALF);
    lipidEnds(g, W, HALF, 0.1);
    // The receptor and its relay protein are drawn from real structures, cut through the middle (see molecules.js): the
    // adrenaline receptor at rest and active, and the G protein that docks under the active receptor.
    const RESTING = new THREE.Color(0x8f7fc4), ACTIVE = new THREE.Color(0x7a4dff), OFF = new THREE.Color(0x8a8f98), ON = new THREE.Color(0x5fc040);
    const relayShape = sliceMesh('gprotein', 0x8a8f98, PER_A);
    relayShape.renderOrder = 95;
    const receptor = sliceMesh('receptor', 0x8f7fc4, PER_A);
    receptor.renderOrder = 96;
    g.add(relayShape, receptor);
    const POCKET = { x: -0.05, y: 0.11 };                              // where the signal molecule binds, inside the receptor
    v.anchor = tok(ball, 0x7a4dff, {}, 96, g, false);                 // carries the receptor's name tag
    v.ligand = tok(ball, 0xffc21a, {}, 101, g);
    v.relayOff = tok(ball, 0x8a8f98, {}, 100, g);
    v.relayOn = tok(ball, 0x7ed957, {}, 100, g);
    v.first = tok(ball, 0x3f7fd0, {}, 100, g);                         // the first signalling protein of the cascade
    const mix = (x, y, f) => x + (y - x) * f;
    // stage 0: the signal binds and the receptor becomes active; stage 1: the message is passed on; stage 4: all switched off
    v.run = (stage, t) => {
      let lig = 1, active = 1, meet = 0, relay = 0, first = 0, lit = 0;   // how far each change has gone
      if (stage === 0) {
        lig = ease(seg(t, 0.05, 0.42)); active = seg(t, 0.52, 0.7);
      } else if (stage === 1) {
        meet = ease(seg(t, 0.05, 0.3)) - ease(seg(t, 0.5, 0.72)); relay = seg(t, 0.36, 0.46);
        first = ease(seg(t, 0.6, 0.86)); lit = seg(t, 0.88, 0.96);
      } else {
        lig = 1 - ease(seg(t, 0.05, 0.32)); active = 1 - seg(t, 0.36, 0.5); relay = 1 - seg(t, 0.62, 0.72);
      }
      receptor.userData.state(active);                                // the real change of shape: the cytosol end opens out
      receptor.userData.tint.copy(RESTING).lerp(ACTIVE, active);
      show(v.anchor, tmp.set(0, 0.5, 0), 0.001);
      // the signal molecule comes to a point above the receptor, then down into its pocket
      if (lig > 0) {
        const f = Math.min(1, lig / 0.65), d = Math.max(0, (lig - 0.65) / 0.35);
        show(v.ligand, tmp.set(mix(-1.2, POCKET.x, f), mix(1.05, 0.62, f) + (POCKET.y - 0.62) * d, 0), 0.1);
      }
      // the relay protein, on the inner face of the membrane, meets the active receptor and is switched on
      const flip = Math.sin(Math.PI * (stage === 4 ? seg(t, 0.62, 0.72) : stage === 1 ? relay : 0));
      const gx = mix(0.72, 0, meet);                                   // it slides along the inner face and docks under the receptor
      relayShape.position.set(gx, -SLICE_LIFT * PER_A, 0);
      relayShape.scale.setScalar(1 + 0.06 * flip);
      relayShape.userData.tint.copy(relay >= 0.5 ? ON : OFF);
      show(relay >= 0.5 ? v.relayOn : v.relayOff, tmp.set(gx + 0.15, -0.7, 0), 0.001);   // unseen: carries the name tag
      if (first > 0) {
        v.first.material.color.setHex(0x3f7fd0).lerp(DULL_PANEL, 0.75 * (lit >= 1 ? 0 : 1));
        show(v.first, tmp.set(mix(0.4, 1.0, first), mix(-1.8, -1.35, first), 0), 0.18 * (1 + 0.3 * Math.sin(Math.PI * lit)));
      }
    };
    return v;
  };
  const sigPanel = signalView(marks.rtkMag);

  // ---------- Magnified view of the plasma membrane: six ways across it, one after another along the membrane ----------
  // Local axes: x along the membrane, y up (outside the cell above, cytosol below). One stage of the pathway for each way.
  // The way being shown sits in the middle; the view slides along the membrane from one to the next.
  const transportView = (where) => {
    const g = new THREE.Group();
    g.visible = false;
    hud.add(g);
    const world = new THREE.Group();                         // everything that slides along with the membrane
    g.add(world);
    const v = { group: g }, B = where.box;
    const mesh = (geo, color, order, parent = g) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, side: THREE.DoubleSide }));
      m.renderOrder = order;
      parent.add(m);
      return m;
    };
    const plate = (w, h, color, order, y) => { mesh(new THREE.PlaneGeometry(w, h), color, order).position.set(0, y, 0); };
    plate(B.W * 2, B.top, 0xdcebf5, 90, B.top / 2);          // outside the cell
    plate(B.W * 2, -B.bottom, 0xf4e3cf, 90, B.bottom / 2);   // cytosol
    const HALF = 0.25;                                       // half the thickness of the membrane
    plate(B.W * 2, HALF * 2, 0xf3c3ad, 91, 0);               // the oily middle of the bilayer
    plate(B.W * 2, 0.07, 0xd4583a, 92, HALF);                // and its two water-loving faces
    plate(B.W * 2, 0.07, 0xd4583a, 92, -HALF);
    lipidEnds(g, B.W, HALF);
    g.add(frameLines(B));
    const label = (text, x, y, h, parent = g) => { const s = textSprite(text, 103, text !== PANEL_TITLE); s.scale.set(h * s.userData.aspect, h, 1); s.position.set(x, y, 0); parent.add(s); return s; };
    label(PANEL_TITLE, 0, B.top + 0.13, 0.17);
    const leftAt = (s, x) => { s.position.x = x + s.scale.x / 2; return s; };   // wording that starts at x
    leftAt(label('Outside the cell', 0, 0.47, 0.16), -B.W + 0.14);
    leftAt(label('Cytosol', 0, -0.47, 0.16), -B.W + 0.14);
    const GAP = 1.25, X = [0, 1, 2, 3, 4, 5].map((k) => k * GAP);   // where each way across sits along the membrane
    const names = ['Simple diffusion', 'Channel', 'Water channel', 'Carrier', 'Pump', 'Cotransporter'].map((n, k) => leftAt(label(n, 0, B.top - 0.2, 0.25), -B.W + 0.14));
    // what is happening, step by step, along the bottom: [until this point in the stage, wording]
    const NOTES = [
      [[1, 'Small uncharged molecules slip between the lipids']],
      [[0.14, 'The gate is shut'], [0.86, 'Gate open: ions stream down their gradient'], [1, 'The gate shuts again']],
      [[1, 'Osmosis: water moves towards more dissolved solute']],
      [[0.17, '1. Glucose binds to the carrier'], [0.3, '2. The carrier changes shape'], [0.5, '3. Glucose is released inside'], [1, 'The carrier turns back for the next glucose']],
      [[0.15, '1. Three sodium ions bind from the cytosol'], [0.29, '2. ATP becomes ADP: its phosphate goes to the pump'], [0.39, '3. The pump changes shape: open to the outside'],
        [0.53, '4. Sodium is released outside'], [0.65, '5. Two potassium ions bind'], [0.8, '6. Phosphate comes off: open to the inside again'], [1, '7. Potassium is released into the cytosol']],
      [[0.17, '1. Two sodium ions and one glucose bind'], [0.3, '2. The cotransporter changes shape'], [0.5, '3. All three are released inside'], [1, 'Sodium moving down its gradient carried glucose in']],
    ].map((list) => list.map(([until, text]) => ({ until, s: label(text, 0, B.bottom + 0.17, 0.185) })));

    // what kind of transport each is, at the right of the view
    const kinds = [
      'Passive transport: no protein, no energy', 'Passive transport: through a channel', 'Passive transport: through a water channel',
      'Passive transport: facilitated diffusion', 'Active transport: energy from ATP', 'Active transport: driven by the sodium gradient',
    ].map((n) => leftAt(label(n, 0, B.top - 0.47, 0.18), -B.W + 0.14));
    // ---- proteins: rounded shapes with a dark edge. Each belongs to one way across, and is pale unless that one is being shown
    const rounded = (w, h, r) => {
      const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
      r = Math.min(r, w / 2, h / 2);
      s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
      s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
      s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
      return new THREE.ShapeGeometry(s, 10);
    };
    const owned = [[], [], [], [], [], []];
    // one rounded lump of a protein, w wide and h tall, at (x, y) in `parent`
    const lump = (k, parent, color, x, y, w, h) => {
      const rim = mesh(rounded(w + 0.045, h + 0.045, w), 0x0d1b26, 95, parent), fill = mesh(rounded(w, h, w), color, 96, parent);
      rim.position.set(x, y, 0); fill.position.set(x, y, 0);
      owned[k].push([rim, fill]);
    };
    const holderAt = (x, y) => { const h = new THREE.Group(); h.position.set(x, y, 0); world.add(h); return h; };
    // half of a protein that spans the membrane: a body through the bilayer, with a wider head outside and a foot inside.
    // side: -1 the left half, +1 the right half
    const half = (k, color, side, o = {}) => {
      const holder = holderAt(X[k] + side * (o.apart || 0.12), 0);
      lump(k, holder, color, 0, 0, 0.17, 0.62);
      lump(k, holder, color, side * 0.035, 0.27, 0.2, 0.2);
      lump(k, holder, color, side * 0.03, -0.27, 0.19, 0.17);
      if (o.waist) lump(k, holder, color, -side * 0.035, 0, 0.14, 0.2);      // narrows the pore in the middle
      return holder;
    };
    // a channel: two halves with a pore between them, and a gate
    half(1, 0x4f9db3, -1, { apart: 0.135 }); half(1, 0x4f9db3, 1, { apart: 0.135 });
    const gate = holderAt(X[1], -0.3);
    lump(1, gate, 0x2c6f82, 0, 0, 0.15, 0.085);
    // a water channel: always open, but so narrow in the middle that only water fits
    half(2, 0x3b8ed0, -1, { apart: 0.13, waist: true }); half(2, 0x3b8ed0, 1, { apart: 0.13, waist: true });
    // carrier, pump and cotransporter: two halves that rock, so the pocket between them opens to one side at a time
    const rocker = (k, color) => [-1, 1].map((s) => half(k, color, s));
    const carrier = rocker(3, 0x8e6bd6);
    const pump = rocker(4, 0xd9822b);
    const SITE = { x: 0.27, y: -0.34 };                                      // on the right half, in the cytosol: where ATP is used
    lump(4, pump[1], 0xd9822b, SITE.x, SITE.y, 0.3, 0.22);
    // where that site is, as the right half rocks
    // Where things bind on the real pump (from the two structures; see tools/molslice.py): the aspartate that takes the
    // phosphate, down in the part of the pump that lies in the cytosol, and the ion sites in the middle of the membrane.
    const siteAt = (open, out) => { const f = (open + 1) / 2; out.x = X[4] + mixn(0.06, 0.22, f); out.y = mixn(-0.71, -0.63, f); return out; };
    const ION_SITE_Y = -0.07;
    const flash = mesh(new THREE.CircleGeometry(1, 32), 0xfff06a, 94, world);
    const energy = label('Energy', 0, 0, 0.18, world);
    const cotransporter = rocker(5, 0x5b9a45);
    const rock = (pair, open) => { pair[0].rotation.z = 0.2 * open; pair[1].rotation.z = -0.2 * open; };   // open: +1 to the outside, -1 to the cytosol
    // The proteins are drawn from real structures, each cut through the middle so its pore or pocket shows (see
    // molecules.js); the rounded lumps above are kept out of sight. The membrane is 0.5 thick here, as 40 angstroms.
    const REAL = [null, ['channel', 0x4f9db3], ['aquaporin', 0x3b8ed0], ['carrier', 0x8e6bd6], ['pump', 0xd9822b], ['cotransporter', 0x5b9a45]].map((r, k) => {
      if (!r) return null;
      const m = sliceMesh(r[0], r[1], 0.0125);
      m.position.set(X[k], 0, 0);
      m.renderOrder = 96;
      world.add(m);
      return m;
    });

    // ---- a key to the molecules of each stage, at the right. How many there are on each side shows the gradient.
    const SODIUM = 0xffc21a, POTASSIUM = 0x35c46a, OXYGEN = 0xe53935, WATER = 0x4fa8e8, SOLUTE = 0xb05a8c;
    const round = new THREE.CircleGeometry(1, 24), six = new THREE.CircleGeometry(1, 6), four = new THREE.CircleGeometry(1, 4);
    const amounts = [];
    // for each stage: [shape, colour, name, size]. Those listed second, for the pump, are the ones found in the cytosol
    [
      [[[round, OXYGEN, 'Oxygen', 1]], []],
      [[[round, SODIUM, 'Sodium ion', 1]], []],
      [[[round, WATER, 'Water', 0.8], [round, SOLUTE, 'Large solute', 1.3]], []],
      [[[six, BLUE, 'Glucose', 1.3]], []],
      [[[round, SODIUM, 'Sodium ion', 1], [round, POTASSIUM, 'Potassium ion', 1]], [[four, 0xffb300, 'ATP', 1.3], [four, 0xc9a45a, 'ADP', 1.3], [round, 0xff7a1a, 'Phosphate', 0.7]]],
      [[[round, SODIUM, 'Sodium ion', 1], [six, BLUE, 'Glucose', 1.3]], []],
    ].forEach((sides, stage) => sides.forEach((items, inside) => items.forEach(([geo, color, name, size], row) => {
      const y = inside ? -0.6 - row * 0.21 : 0.72 - row * 0.21;
      const far = stage === 4 ? 0.4 : 0;                     // beside the pump the key stands further off, clear of the waiting ions
      const text = leftAt(label(name, 0, y, 0.17, world), X[stage] + 1.02 + far);
      const rim = mesh(geo, 0x0d1b26, 95, world), dot = mesh(geo, color, 96, world);
      rim.scale.setScalar(0.058 * size); dot.scale.setScalar(0.046 * size);
      rim.position.set(X[stage] + 0.91 + far, y, 0); dot.position.copy(rim.position);
      amounts.push({ stage, parts: [text, rim, dot] });
    })));

    v.o2 = many(8, () => tok(ball, OXYGEN, {}, 100, world));
    v.na = many(14, () => tok(ball, SODIUM, {}, 100, world));
    v.k = many(10, () => tok(ball, POTASSIUM, {}, 100, world));
    v.water = many(12, () => tok(ball, WATER, {}, 100, world));
    v.solute = many(6, () => tok(ball, SOLUTE, {}, 100, world));
    v.glu = many(8, () => { const m = tok(poly(6, 0.19), BLUE, {}, 100, world); m.rotation.x = Math.PI / 2; return m; });
    // ATP arrives, ADP leaves, and the phosphate that makes the difference stays on the pump for a while
    v.atp = tok(new THREE.OctahedronGeometry(0.09), 0xffb300, {}, 101, world);
    v.adp = tok(new THREE.OctahedronGeometry(0.09), 0xc9a45a, {}, 101, world);
    v.pi = tok(ball, 0xff7a1a, {}, 102, world);
    v.block = many(10, () => tok(ball, 0xffffff, { opacity: 0 }, 90, world));  // unseen: they keep name tags off the protein being shown, and off the wording
    const ION = 0.062, GAS = 0.054, DROP = 0.046, BIG = 0.07, SUGAR = 0.38;
    const mixn = (a, b, f) => a + (b - a) * f;
    // fourteen places for molecules to wait on each side of each way across, in two rows of seven, well apart
    const spot = (k, side, j, now, out) => {
      const col = j % 7, row = Math.floor(j / 7), id = j * 2.7 + k * 1.3 + (side > 0 ? 0 : 9.1);
      // each jiggles about its own place, never far enough to touch a neighbour (places are 0.21 apart; the widest molecule is 0.14)
      const jig = (p) => (Math.sin(now * 2.3 + id + p) + 0.7 * Math.sin(now * 3.9 + id * 1.9 + p * 2.3) + 0.4 * Math.sin(now * 6.1 + id * 3.1 + p)) / 2.1;
      out.x = X[k] - 0.63 + col * 0.21 + 0.033 * jig(0) + (k === 4 ? Math.sign(col - 3) * 0.38 : 0);   // the pump is wide: its ions wait further off
      out.y = side * (0.58 + row * 0.22) + 0.033 * jig(4.2);
      return out;
    };
    const a = { x: 0, y: 0 }, b = { x: 0, y: 0 };
    const place = (m, x, y, scale) => show(m, tmp.set(x, y, 0), scale);
    const wait = (m, k, side, j, now, scale) => { spot(k, side, j, now, a); place(m, a.x, a.y, scale); };
    // from a place on one side to a place on the other, straight through the membrane at x = through
    const crossing = (m, k, side, j0, j1, through, f, now, scale) => {
      spot(k, side, j0, now, a); spot(k, -side, j1, now, b);
      if (f < 0.35) { const u = ease(f / 0.35); place(m, mixn(a.x, through, u), mixn(a.y, side * 0.5, u), scale); }
      else if (f < 0.65) place(m, through, mixn(side * 0.5, -side * 0.5, (f - 0.35) / 0.3), scale);
      else { const u = ease((f - 0.65) / 0.35); place(m, mixn(through, b.x, u), mixn(-side * 0.5, b.y, u), scale); }
    };
    // bound in the pocket of a rocker: carried across as it rocks. `bind`, `rockT`, `free`: progress of each part
    // `held`: the height of the binding site, where it is the same whichever way the protein is open
    const carried = (m, k, side, j0, j1, dx, bind, rockT, free, now, scale, held) => {
      spot(k, side, j0, now, a); spot(k, -side, j1, now, b);
      const sx = X[k] + dx, sy = held === undefined ? side * 0.12 : held, sy2 = held === undefined ? -sy : held;
      const mouth = side * 0.56;                             // just outside the opening, straight above or below the pocket
      const via = (x0, y0, x1, y1, x2, y2, f) => {           // two straight legs, turning at the mouth
        if (f < 0.5) { const u = ease(f * 2); place(m, mixn(x0, x1, u), mixn(y0, y1, u), scale); }
        else { const u = ease(f * 2 - 1); place(m, mixn(x1, x2, u), mixn(y1, y2, u), scale); }
      };
      if (free > 0) via(sx, sy2, sx, -mouth, b.x, b.y, free);
      else if (bind < 1) via(a.x, a.y, sx, mouth, sx, sy, bind);
      else place(m, sx, mixn(sy, sy2, ease(rockT)), scale);
    };
    v.run = (stage, time) => {
      const now = performance.now() / 1000;
      const at = X[stage], t = time;                              // each stage shows its own protein, in the middle
      world.position.x = -at;
      const near = (k) => k === stage;
      owned.forEach((list, k) => list.forEach(([rim, fill]) => {
        rim.visible = fill.visible = near(k) && !REAL[k];
        rim.material.opacity = k === stage ? 1 : 0; fill.material.opacity = k === stage ? 1 : 0.38;   // the others lose their edge and turn pale
      }));
      names.forEach((s, k) => { s.visible = k === stage; });
      NOTES.forEach((list, k) => { let shown = false; list.forEach((n) => { n.s.visible = k === stage && !shown && t <= n.until; if (n.s.visible) shown = true; }); });
      amounts.forEach((e) => e.parts.forEach((m) => { m.visible = e.stage === stage; }));
      kinds.forEach((m, k) => { m.visible = k === stage; });
      if (stage > 0) for (let k = 0; k < 2; k++) place(v.block[k], X[stage], k ? 0.2 : -0.22, 0.3);

      gate.position.x = X[1];
      rock(carrier, 1); rock(pump, -1); rock(cotransporter, 1);
      REAL.forEach((m, k) => { if (m) { m.visible = near(k); m.userData.state(0); } });
      flash.visible = energy.visible = false;
      // The numbers on each side are part of the picture: they show the gradient, at the start and at the end of each stage.
      // (Place 3 on each side is the one in line with the opening of a protein, so nothing waits there.)
      if (stage === 0) {
        // oxygen: 6 outside, none inside. Every other one crosses, together, and the two sides end level: 3 and 3
        for (let j = 0; j < 6; j++) {
          const f = j % 2 === 0 ? seg(t, 0.22 + 0.012 * j, 0.78 + 0.012 * j) : 0;
          if (f > 0 && f < 1) { spot(0, 1, j, now, a); spot(0, -1, j, now, b); place(v.o2[j], a.x, mixn(a.y, b.y, ease(f)), GAS); }   // straight down: nothing to go round
          else wait(v.o2[j], 0, f >= 1 ? -1 : 1, j, now, GAS);
        }
      } else if (stage === 1) {
        // sodium: 10 outside, 1 inside. While the gate is open three pass; it shuts with 7 outside and 4 inside, still a gradient
        const open = ease(seg(t, 0.14, 0.24)) - ease(seg(t, 0.86, 0.96));
        gate.position.x = X[1] + 0.22 * open;
        REAL[1].userData.state(open);                    // shut, then open
        const FROM = [3, 2, 4], TO = [10, 2, 4];
        for (let j = 0; j < 10; j++) {
          const n = FROM.indexOf(j), f = n >= 0 ? seg(t, 0.28 + 0.17 * n, 0.5 + 0.17 * n) : 0;
          if (f > 0 && f < 1) crossing(v.na[j], 1, 1, j, TO[n], X[1], f, now, ION);
          else wait(v.na[j], 1, f >= 1 ? -1 : 1, f >= 1 ? TO[n] : j, now, ION);
        }
        wait(v.na[10], 1, -1, 0, now, ION);
      } else if (stage === 2) {
        // water: 8 outside with 2 solute, 4 inside with 4 solute. Four water molecules cross, and then both sides hold
        // one solute for every two water: 4 water and 2 solute outside, 8 water and 4 solute inside
        const FROM = [3, 2, 4, 1], TO = [1, 5, 7, 3];
        for (let j = 0; j < 8; j++) {
          const n = FROM.indexOf(j), f = n >= 0 ? seg(t, 0.12 + 0.17 * n, 0.36 + 0.17 * n) : 0;
          if (f > 0 && f < 1) crossing(v.water[j], 2, 1, j, TO[n], X[2], f, now, DROP);
          else wait(v.water[j], 2, f >= 1 ? -1 : 1, f >= 1 ? TO[n] : j, now, DROP);
        }
        [0, 2, 4, 6].forEach((at2, k) => wait(v.water[8 + k], 2, -1, at2, now, DROP));
        [8, 10, 11, 13].forEach((at2, k) => wait(v.solute[k], 2, -1, at2, now, BIG));
        [10, 12].forEach((at2, k) => wait(v.solute[4 + k], 2, 1, at2, now, BIG));
      } else if (stage === 3) {
        // glucose: 5 outside, 1 inside. The carrier takes two across, one at a time, and the two sides end level: 3 and 3
        let open = 1;
        const FROM = [2, 4];
        for (let c = 0; c < 2; c++) {
          const u = seg(t, 0.02 + 0.5 * c, 0.5 + 0.5 * c);
          if (u > 0 && u < 1) open = 1 - 2 * ease(seg(u, 0.36, 0.58)) + 2 * ease(seg(u, 0.92, 1));
          if (u > 0 && u < 1) carried(v.glu[c], 3, 1, FROM[c], FROM[c], 0, seg(u, 0, 0.3), seg(u, 0.36, 0.58), seg(u, 0.64, 0.9), now, SUGAR);
          else wait(v.glu[c], 3, u >= 1 ? -1 : 1, FROM[c], now, SUGAR);
        }
        rock(carrier, open);
        REAL[3].userData.state((1 - open) / 2);          // open to the outside, then to the cytosol
        [1, 5, 10].forEach((at2, k) => wait(v.glu[2 + k], 3, 1, at2, now, SUGAR));
        wait(v.glu[5], 3, -1, 10, now, SUGAR);
      } else if (stage === 4) {
        // the pump works against both gradients, and makes them steeper.
        // Sodium: 6 outside and 4 inside become 9 and 1. Potassium: 5 inside and 3 outside become 7 and 1.
        // Each step finishes, and is held for a moment, before the next begins.
        const out = ease(seg(t, 0.31, 0.37)), back = ease(seg(t, 0.72, 0.78));
        const open = -1 + 2 * out - 2 * back;
        rock(pump, open);
        REAL[4].userData.state((open + 1) / 2);          // holding sodium (open to the cytosol), then holding potassium
        [0, 1, 2, 4, 5, 6].forEach((at2, k) => wait(v.na[k], 4, 1, at2, now, ION));      // the crowd of sodium outside
        wait(v.na[9], 4, -1, 0, now, ION);                                             // one sodium ion is left inside
        const NA_FROM = [2, 4, 1], NA_TO = [8, 10, 12];
        for (let k = 0; k < 3; k++) {                                                  // three sodium ions leave
          const m = v.na[6 + k];
          if (t < 0.03) wait(m, 4, -1, NA_FROM[k], now, ION);
          else if (t > 0.5) wait(m, 4, 1, NA_TO[k], now, ION);
          else carried(m, 4, -1, NA_FROM[k], NA_TO[k], -0.02 + (k - 1) * 0.085, seg(t, 0.03, 0.12), seg(t, 0.31, 0.37), seg(t, 0.41, 0.5), now, ION, ION_SITE_Y);
        }
        [8, 9, 10, 11, 12].forEach((at2, k) => wait(v.k[k], 4, -1, at2, now, ION));     // the crowd of potassium inside
        wait(v.k[5], 4, 1, 13, now, ION);                                              // one potassium ion is left outside
        const K_FROM = [9, 11], K_TO = [2, 4];
        for (let k = 0; k < 2; k++) {                                                  // two potassium ions come in
          const m = v.k[6 + k];
          if (t < 0.54) wait(m, 4, 1, K_FROM[k], now, ION);
          else if (t > 0.93) wait(m, 4, -1, K_TO[k], now, ION);
          else carried(m, 4, 1, K_FROM[k], K_TO[k], -0.02 + (k - 0.5) * 0.1, seg(t, 0.54, 0.62), seg(t, 0.72, 0.78), seg(t, 0.83, 0.93), now, ION, ION_SITE_Y);
        }
        // ATP arrives, gives up a phosphate to the pump and leaves as ADP; the phosphate comes off again later
        siteAt(open, a);
        const P = 0.04, dock = { x: a.x - 0.04, y: a.y - 0.17 }, far = X[4] - 1.75, lane = -1.03;   // ATP comes in low from the left and stops at `dock`, against the site
        if (t < 0.25) {
          const u = ease(seg(t, 0.13, 0.23));
          place(v.atp, mixn(far, dock.x, u), mixn(lane, dock.y, u), 1);
        } else {
          // a phosphate stays on the pump, and energy is released; what leaves, the way ATP came, is ADP
          const u = ease(seg(t, 0.28, 0.44));
          if (u < 1) place(v.adp, mixn(dock.x, far, u), mixn(dock.y, lane, u), 1 - 0.35 * u);
          if (t < 0.8) { const w = ease(seg(t, 0.66, 0.8)); place(v.pi, mixn(a.x, far + 0.3, w), mixn(a.y, lane, w), P * (1.25 - 0.9 * w)); }
          const burst = Math.sin(Math.PI * seg(t, 0.25, 0.37));
          flash.visible = burst > 0.02;
          flash.position.set(a.x, a.y, 0); flash.scale.setScalar(0.12 + 0.2 * burst); flash.material.opacity = 0.75 * burst;
        }
      } else {
        // sodium: 10 outside and none inside become 6 and 4, still a gradient (the pump keeps it so).
        // Glucose goes against its own: 3 outside and 5 inside become 1 and 7. Two sodium ions go with each glucose.
        let open = 1;
        const NA_FROM = [[2, 4], [1, 5]], NA_TO = [[1, 2], [4, 5]], G_FROM = [11, 12], G_TO = [7, 13];
        for (let c = 0; c < 2; c++) {
          const u = seg(t, 0.02 + 0.5 * c, 0.5 + 0.5 * c), bind = seg(u, 0, 0.3), rockT = seg(u, 0.36, 0.58), free = seg(u, 0.64, 0.9);
          if (u > 0 && u < 1) open = 1 - 2 * ease(rockT) + 2 * ease(seg(u, 0.92, 1));
          const going = u > 0 && u < 1, side = u >= 1 ? -1 : 1;
          if (going) carried(v.glu[c], 5, 1, G_FROM[c], G_TO[c], 0, bind, rockT, free, now, SUGAR); else wait(v.glu[c], 5, side, side > 0 ? G_FROM[c] : G_TO[c], now, SUGAR);
          for (let n = 0; n < 2; n++) {
            const m = v.na[2 * c + n];
            if (going) carried(m, 5, 1, NA_FROM[c][n], NA_TO[c][n], (n ? 1 : -1) * 0.095, bind, rockT, free, now, ION);
            else wait(m, 5, side, side > 0 ? NA_FROM[c][n] : NA_TO[c][n], now, ION);
          }
        }
        rock(cotransporter, open);
        REAL[5].userData.state((1 - open) / 2);
        [0, 6, 7, 8, 9, 10].forEach((at2, k) => wait(v.na[4 + k], 5, 1, at2, now, ION));   // the crowd of sodium outside
        wait(v.glu[7], 5, 1, 13, now, SUGAR);                                              // one glucose is left outside
        [8, 9, 10, 11, 12].forEach((at2, k) => wait(v.glu[2 + k], 5, -1, at2, now, SUGAR)); // the crowd of glucose inside
      }
    };
    return v;
  };
  const transPanel = transportView(marks.transMag);

  // ---------- The simplified cell used for cell division ----------
  const division = createDivision();
  group.add(division.group);
  const meiosis = createMeiosis();
  group.add(meiosis.group);
  const apoptosis = createApoptosis();
  group.add(apoptosis.group);
  const autophagy = createAutophagy(marks.autoAt, marks.LYS, marks.autoDir);   // this one happens inside the detailed cell
  group.add(autophagy.group);
  const quality = createQuality(marks.qualityAt, marks.autoDir);                // and so does protein quality control
  group.add(quality.group);

  // ---------- Name tags. A tag sits above a symbol while it moves; one of each kind is always tagged. ----------
  const kinds = [];
  const nameTag = (text, tokens, max = 2) => {
    const items = [].concat(tokens).map((m) => {
      const s = textSprite(text, 104);
      s.visible = false;
      hud.add(s);     // tags are drawn flat on the screen, wherever there is room
      return { m, s, last: new V3(), seen: false, movedAt: -9, alpha: 0, want: false };
    });
    kinds.push({ max, items });
  };
  nameTag('mRNA', [T.mrna, ...ribo.codon], 1);
  nameTag('Secreted protein', [T.protein, ...T.released, ...sort.others, ...exo.particle], 1);
  nameTag('Gene (DNA)', T.gene);
  nameTag('RNA polymerase', T.polymerase);
  nameTag('Nuclear pore', T.pore);
  nameTag('Protein chain', ribo.chain, 1);
  nameTag('Amino acid', ribo.amino, 1);
  nameTag('Protein', T.madeProtein);
  nameTag('Bound for a lysosome', T.dest[0]);
  nameTag('Bound for outside the cell', T.dest[1]);
  nameTag('Microtubule', T.trackMark);
  nameTag('Motor protein', T.foot, 1);
  nameTag('SNARE proteins', exo.snare, 1);
  // cell division: tags point at markers kept in place by the dividing cell itself
  nameTag('Chromosome', division.markers.chromosome);
  nameTag('Sister chromatids', division.markers.sisters);
  nameTag('From the mother', division.markers.maternal);
  nameTag('From the father', division.markers.paternal);
  nameTag('Nuclear envelope', division.markers.envelope);
  nameTag('Centrosome', division.markers.centrosome);
  nameTag('Spindle fibre', division.markers.fibre);
  nameTag('Kinetochore', division.markers.kinetochore);
  nameTag('Contractile ring', division.markers.ring);
  nameTag('Daughter cell', division.markers.daughter);
  nameTag('Chromosome', meiosis.markers.chromosome);
  nameTag('Sister chromatids', meiosis.markers.sisters);
  nameTag('From the mother', meiosis.markers.maternal);
  nameTag('From the father', meiosis.markers.paternal);
  nameTag('Homologous pair', meiosis.markers.pair);
  nameTag('Crossing over', meiosis.markers.chiasma);
  nameTag('Nuclear envelope', meiosis.markers.envelope);
  nameTag('Centrosome', meiosis.markers.centrosome);
  nameTag('Spindle fibre', meiosis.markers.fibre);
  nameTag('Kinetochore', meiosis.markers.kinetochore);
  nameTag('Contractile ring', meiosis.markers.ring);
  nameTag('Mixed by crossing over', meiosis.markers.mixed);
  nameTag('Haploid cell', meiosis.markers.haploid);
  nameTag('Nucleus', apoptosis.markers.nucleus);
  nameTag('DNA damage', apoptosis.markers.damage);
  nameTag('Damage signal', apoptosis.markers.signal);
  nameTag('Guard protein', apoptosis.markers.guard);
  nameTag('Mitochondrion', apoptosis.markers.mito);
  nameTag('Pore', apoptosis.markers.pore);
  nameTag('Cytochrome c', apoptosis.markers.cytc);
  nameTag('Adaptor protein', apoptosis.markers.adaptor);
  nameTag('Apoptosome', apoptosis.markers.wheel);
  nameTag('Caspase, switched off', apoptosis.markers.off);
  nameTag('Caspase, switched on', apoptosis.markers.on);
  nameTag('Nuclear lamina', apoptosis.markers.lamina);
  nameTag('Cytoskeleton', apoptosis.markers.filament);
  nameTag('DNA is cut up', apoptosis.markers.cut);
  nameTag('Chromatin condenses', apoptosis.markers.chromatin);
  nameTag('Cup of membrane', apoptosis.markers.cup);
  nameTag('Phagosome', apoptosis.markers.phagosome);
  nameTag('Lysosome', apoptosis.markers.lysosome);
  nameTag('Bleb', apoptosis.markers.bleb);
  nameTag('Apoptotic body', apoptosis.markers.body);
  nameTag('Eat-me signal', apoptosis.markers.flag);
  nameTag('Phagocyte', apoptosis.markers.eater);
  nameTag('Mitochondrion', autophagy.markers.whole);
  nameTag('Damaged part', autophagy.markers.mito);
  nameTag('Ring that pinches it off', autophagy.markers.pinch);
  nameTag('Lysosome', autophagy.markers.lys);
  nameTag('Tag for removal', autophagy.markers.tag);
  nameTag('Growing double membrane', autophagy.markers.cup);
  nameTag('Autophagosome', autophagy.markers.auto);
  nameTag('Autolysosome', autophagy.markers.fused);
  nameTag('Digestive enzymes', autophagy.markers.enzyme);
  nameTag('Building blocks', autophagy.markers.block);
  nameTag('Ribosome', quality.markers.ribo);
  nameTag('mRNA', quality.markers.mrna);
  nameTag('New chain, folding as it is made', quality.markers.chain);
  nameTag('Folded correctly: sticky parts inside', quality.markers.good);
  nameTag('Misfolded protein', quality.markers.bad);
  nameTag('Sticky stretch, left outside', quality.markers.sticky);
  nameTag('Chaperone', quality.markers.chap);
  nameTag('ATP', quality.markers.atp);
  nameTag('Still misfolded', quality.markers.still);
  nameTag('Tagging enzyme', quality.markers.ligase);
  nameTag('Ubiquitin chain', quality.markers.ub);
  nameTag('Proteasome (cut open)', quality.markers.barrel);
  nameTag('Cap', quality.markers.cap);
  nameTag('Ubiquitin: used again', quality.markers.free);
  nameTag('Unfolded and drawn in', quality.markers.unfold);
  nameTag('Peptides', quality.markers.pep);
  nameTag('Amino acids: used again', quality.markers.amino);
  nameTag('Signal molecule', sigPanel.ligand);
  nameTag('Receptor', sigPanel.anchor);
  nameTag('Relay protein (off)', sigPanel.relayOff);
  nameTag('Relay protein (on)', [sigPanel.relayOn, T.sig.ras], 1);
  nameTag('Signalling protein 1', [sigPanel.first, T.sig.raf], 1);
  nameTag('Signalling protein 2', T.sig.mek, 1);
  nameTag('Signalling protein 3', T.sig.erk, 1);
  nameTag('Transcription factor', T.sig.tf);
  nameTag('Target protein', T.sig.target, 1);
  nameTag('Fast response: seconds to minutes', T.sig.fast);
  nameTag('Slow response: hours', T.sig.slow);
  nameTag('Steroid hormone', T.sig.hormone, 1);
  nameTag('Carrier protein', T.sig.carrier);
  nameTag('Hormone receptor', T.sig.rec, 1);
  nameTag('Chaperone protein', T.sig.chaperone, 1);
  nameTag('Ribosome', T.sig.ribo[0]);
  nameTag('New protein', T.sig.effector, 1);
  nameTag('Cargo', [T.ldl, ...ldl.particle], 1);
  nameTag('Receptor', ldl.head, 1);
  nameTag('M6P receptor', sort.head, 1);
  nameTag('Clathrin coat', [...ldl.coat, ...sort.coat], 1);
  nameTag('Dynamin', [...ldl.dynamin, ...sort.dynamin], 1);
  nameTag('Receptor', T.receptor);
  nameTag('Breakdown products', T.cholesterol, 1);
  nameTag('Lysosomal enzyme', [T.enzyme, ...sort.particle], 1);
  nameTag('M6P tag', [T.tag, ...sort.tag], 1);
  nameTag('Glucose', T.glucose);
  nameTag('Glucose transporter', T.transporter[0]);
  nameTag('Pyruvate', T.pyruvate);
  nameTag('Acetyl-CoA', T.acetyl);
  nameTag('6C', T.c6); nameTag('5C', T.c5); nameTag('4C', T.c4);
  nameTag('ATP', T.atp); nameTag('ATP', magT.atp);


  nameTag('CO\u2082', T.co2);
  nameTag('NADH', T.nadh); nameTag('NADH', magT.carrier);
  nameTag('2 e\u207b', magT.electron);
  nameTag('H\u207a', magT.proton, 1);
  nameTag('O\u2082', magT.o2);
  nameTag('H\u2082O', magT.water, 1);

  const canvas = document.getElementById('scene');
  const TAG_PX = 20; // height of a tag on screen
  // Tags are placed the way careful figure labels are: each looks for a clear spot beside its symbol, trying
  // positions round it and then further out, and never sits on another tag or another symbol. A tag that has
  // to sit away from its symbol is joined to it by a thin leader line.
  const leadHalo = band(48, 0x0d1b26, 103, 0.7), leadCore = band(48, 0xffffff, 104, 0.9);
  hud.add(leadHalo, leadCore);
  const SLOTS = [];
  for (const ring of [0, 1, 2]) for (const a of [90, 55, 125, 20, 160, -20, -160, -55, -125, -90]) SLOTS.push([Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180), ring]);
  const onScreen = new V3();
  let leadsUsed = 0;
  function updateTags(now, dt) {
    const w = canvas.clientWidth || 800, h = canvas.clientHeight || 600, bar = document.getElementById('pathbar');
    const floor = h - (bar && !bar.hidden ? bar.offsetHeight + 16 : 0);                 // tags stay above the step bar
    const tan = Math.tan(THREE.MathUtils.degToRad((camera.fov || 40) / 2));
    const perPx = (2 * HUD_D * tan) / h;                                                // size of one pixel where the tags are drawn
    // protein quality control is drawn large, close up: its tags are larger to match
    const tagH = TAG_PX * (document.body.classList.contains('presenter') ? 1.4 : 1) * (quality.group.visible ? 1.25 : 1);
    // every symbol on screen is something a tag must keep clear of
    const discs = new Map();
    for (const m of all) {
      if (!m.visible || !m.geometry || !m.geometry.boundingSphere) continue;
      if (m.userData.opacity !== undefined && m.material.opacity < 0.5 && m.userData.opacity >= 0.9) continue;   // faded: ignore
      m.getWorldPosition(onScreen);
      const dist = camera.position.distanceTo(onScreen);
      onScreen.project(camera);
      if (onScreen.z > 1) continue;
      const size = m.geometry.boundingSphere.radius * m.scale.x * (m.parent === group ? 1 : m.parent.matrixWorld.getMaxScaleOnAxis());
      discs.set(m, { x: (onScreen.x * 0.5 + 0.5) * w, y: (-onScreen.y * 0.5 + 0.5) * h, r: Math.min((size * h) / (2 * dist * tan), 44) });
    }
    // where a symbol is on screen, and how big
    const discOf = (m) => {
      m.getWorldPosition(onScreen);
      const dist = camera.position.distanceTo(onScreen);
      onScreen.project(camera);
      const size = m.geometry.boundingSphere.radius * m.scale.x * (m.parent === group ? 1 : m.parent.matrixWorld.getMaxScaleOnAxis());
      return { x: (onScreen.x * 0.5 + 0.5) * w, y: (-onScreen.y * 0.5 + 0.5) * h, r: Math.min((size * h) / (2 * dist * tan), 44) };
    };
    const placed = [];
    let lead = 0;
    for (const kind of kinds) {
      let active = 0, first = null;
      for (const it of kind.items) {
        it.want = false;
        if (!it.m.visible || it.m.material.opacity < 0.5) { it.seen = false; it.alpha = 0; it.s.visible = false; continue; } // hidden or faded: no tag
        it.m.getWorldPosition(tmp);
        if (it.seen && tmp.distanceTo(it.last) > 0.12 * dt) it.movedAt = now;
        it.last.copy(tmp);
        it.seen = true;
        first = first || it;
        if (now - it.movedAt < 0.6 && active < kind.max) { it.want = true; active++; }
      }
      if (!active && first) first.want = true;
      for (const it of kind.items) {
        if (!it.m.visible || it.m.material.opacity < 0.5) continue;
        it.alpha = Math.min(Math.max(it.alpha + (it.want ? 5 : -2.5) * dt, 0), 1);
        const d = discs.get(it.m) || discOf(it.m);   // markers for tags are not among the moving symbols
        it.s.visible = it.alpha > 0.02 && !!d;
        if (!it.s.visible) continue;
        const hw = (tagH * it.s.userData.aspect) / 2 - 4, hh = tagH * 0.36;       // the wording itself, inside the sprite's margin
        // some tags must also stay off a larger thing than the point they name (a nucleus, a chromosome)
        let keep = null;
        if (it.m.userData.keepOut) {
          const k = it.m.userData.keepOut;
          onScreen.copy(k.at);
          const dist = camera.position.distanceTo(onScreen);
          onScreen.project(camera);
          keep = { x: (onScreen.x * 0.5 + 0.5) * w, y: (-onScreen.y * 0.5 + 0.5) * h, r: (k.r * h) / (2 * dist * tan) };
        }
        const clear = (j) => {
          const [cx, cy, ring] = SLOTS[j];
          let gap = d.r + 3 + ring * tagH * 1.05;
          if (keep) {
            const ox = d.x - keep.x, oy = d.y - keep.y, b = ox * cx - oy * cy, c = ox * ox + oy * oy - keep.r * keep.r;
            if (c < 0) gap += -b + Math.sqrt(b * b - c);
          }
          const x = d.x + cx * (gap + hw), y = d.y - cy * (gap + hh);
          if (x - hw < 4 || x + hw > w - 4 || y - hh < 4 || y + hh > floor) return null;
          for (const p of placed) if (Math.abs(p.x - x) < p.hw + hw + 3 && Math.abs(p.y - y) < p.hh + hh + 2) return null;
          for (const [m, o] of discs) {
            if (m === it.m) continue;
            const nx = Math.min(Math.max(o.x, x - hw), x + hw), ny = Math.min(Math.max(o.y, y - hh), y + hh);
            if (Math.hypot(o.x - nx, o.y - ny) < o.r + 1) return null;
          }
          return { x, y, hw, hh, gap };
        };
        // stay where it was last frame if that is still clear, so tags do not hop about
        let spot = it.slot !== undefined ? clear(it.slot) : null;
        if (!spot && keep) {   // the shortest way out
          for (let j = 0; j < SLOTS.length; j++) { const q = clear(j); if (q && (!spot || q.gap < spot.gap)) { spot = q; it.slot = j; } }
        }
        for (let j = 0; !spot && j < SLOTS.length; j++) { spot = clear(j); if (spot) it.slot = j; }
        if (!spot) { it.s.visible = false; continue; }
        placed.push(spot);
        it.s.material.opacity = it.alpha;
        it.s.scale.set(tagH * it.s.userData.aspect * perPx, tagH * perPx, 1);
        it.s.position.set((spot.x - w / 2) * perPx, -(spot.y - h / 2) * perPx, -HUD_D);
        // a leader line, from the edge of the symbol to the nearest edge of the tag, when they are apart
        const nx = Math.min(Math.max(d.x, spot.x - hw), spot.x + hw), ny = Math.min(Math.max(d.y, spot.y - hh), spot.y + hh);
        const len = Math.hypot(nx - d.x, ny - d.y);
        if (len - d.r > 7 && lead < 48) {
          const ux = (nx - d.x) / len, uy = (ny - d.y) / len;
          const ax = (d.x + ux * (d.r + 1) - w / 2) * perPx, ay = -(d.y + uy * (d.r + 1) - h / 2) * perPx;
          const bx = (nx - ux * 1 - w / 2) * perPx, by = -(ny - uy * 1 - h / 2) * perPx;
          leadHalo.userData.set(lead, ax, ay, -HUD_D, bx, by, -HUD_D, 3.4 * perPx);
          leadCore.userData.set(lead, ax, ay, -HUD_D, bx, by, -HUD_D, 1.3 * perPx);
          lead++;
        }
      }
    }
    for (let k = lead; k < leadsUsed; k++) { leadHalo.userData.set(k, 0, 0, 0, 0, 0, 0, 0); leadCore.userData.set(k, 0, 0, 0, 0, 0, 0, 0); }
    leadsUsed = lead;
  }

  // ---------- Fading trails: a short tail behind each moving symbol shows where it came from. ----------
  const TRAIL_N = 16, TRAIL_AGE = 0.55;
  const noTrail = new Set([...transPanel.block, T.vesicle, T.smallVesicle, T.endoVesicle, T.cage, T.ring, T.tag, ...T.transporter, ...T.glucoseSpare, ...magT.flow,
    ...ldl.stem, ...ldl.head, ...ldl.coat, ...ldl.dynamin,
    ...sort.stem, ...sort.head, ...sort.coat, ...sort.dynamin, ...sort.tag, ...sort.others,
    ...T.sig.ribo, T.sig.fast, T.sig.slow, ...T.sig.target, sigPanel.anchor, sigPanel.relayOff, sigPanel.relayOn, ...T.sig.p, T.sig.ras, T.sig.tf, T.sig.carrier,
    T.gene, T.pore, T.sugar, ...T.dest, T.trackMark, ...T.foot, ...exo.snare, ...ribo.codon, ...ribo.chain, ribo.sugar]);
  const tails = all.filter((m) => !noTrail.has(m)).map((m) => ({ m, pts: [] }));
  const tailGeo = new THREE.BufferGeometry();
  const tailPos = new Float32Array(tails.length * (TRAIL_N - 1) * 18), tailCol = new Float32Array(tails.length * (TRAIL_N - 1) * 24);
  tailGeo.setAttribute('position', new THREE.BufferAttribute(tailPos, 3));
  tailGeo.setAttribute('color', new THREE.BufferAttribute(tailCol, 4));
  const tailMesh = new THREE.Mesh(tailGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
  tailMesh.frustumCulled = false;
  tailMesh.renderOrder = 97;
  group.add(tailMesh);
  const wp = new V3(), along = new V3(), sideways = new V3(), toCam = new V3();
  const clearTails = () => { for (const tl of tails) tl.pts.length = 0; };
  function updateTails(now) {
    let v = 0;
    const put = (p, w, s, col, a) => {
      tailPos[v * 3] = p.x + sideways.x * w * s; tailPos[v * 3 + 1] = p.y + sideways.y * w * s; tailPos[v * 3 + 2] = p.z + sideways.z * w * s;
      tailCol[v * 4] = col.r; tailCol[v * 4 + 1] = col.g; tailCol[v * 4 + 2] = col.b; tailCol[v * 4 + 3] = a;
      v++;
    };
    for (const tl of tails) {
      const { m, pts } = tl;
      if (!m.visible || (api.endTrails && m.parent === group)) { pts.length = 0; continue; }   // whole-cell symbols have lasting trails instead
      m.getWorldPosition(wp);
      const last = pts[pts.length - 1];
      if (last && wp.distanceTo(last.p) > 0.5) pts.length = 0;        // it jumped: start a new tail
      if (!pts.length || wp.distanceTo(pts[pts.length - 1].p) > 0.004) {
        const o = pts.length >= TRAIL_N ? pts.shift() : { p: new V3(), time: 0 };
        o.p.copy(wp); o.time = now;
        pts.push(o);
      }
      while (pts.length && now - pts[0].time > TRAIL_AGE) pts.shift();
      const r = Math.min(m.geometry.boundingSphere.radius * m.scale.x, 0.1) * 0.75, col = m.material.color;
      for (let j = 0; j + 1 < pts.length; j++) {
        const a = pts[j], b = pts[j + 1];
        const fa = 1 - (now - a.time) / TRAIL_AGE, fb = 1 - (now - b.time) / TRAIL_AGE;
        along.subVectors(b.p, a.p);
        sideways.crossVectors(along, toCam.subVectors(camera.position, a.p)).normalize();
        put(a.p, r * fa, 1, col, 0.6 * fa); put(a.p, r * fa, -1, col, 0.6 * fa); put(b.p, r * fb, 1, col, 0.6 * fb);
        put(b.p, r * fb, 1, col, 0.6 * fb); put(a.p, r * fa, -1, col, 0.6 * fa); put(b.p, r * fb, -1, col, 0.6 * fb);
      }
    }
    tailGeo.setDrawRange(0, v);
    tailGeo.attributes.position.needsUpdate = true;
    tailGeo.attributes.color.needsUpdate = true;
  }

  // ---------- Lasting trails: each symbol that travels across the cell leaves the route it has taken so far ----------
  // The line stays as long as the stage is on screen, so a paused or finished frame still shows where things
  // came from and which way they went. The routes are found by running the stage's animation through quickly,
  // unseen, when the stage opens; the line is then drawn up to the present moment, so it is right however the
  // learner got there, including by dragging the timeline backwards.
  const TRACK_N = 48, TRACK_MAX = 240;   // samples along a stage; the most symbols that can have a trail
  const trackPos = new Float32Array(TRACK_MAX * (TRACK_N + 3) * 18), trackCol = new Float32Array(TRACK_MAX * (TRACK_N + 3) * 24);
  const trackGeo = new THREE.BufferGeometry();
  trackGeo.setAttribute('position', new THREE.BufferAttribute(trackPos, 3));
  trackGeo.setAttribute('color', new THREE.BufferAttribute(trackCol, 4));
  const trackMesh = new THREE.Mesh(trackGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
  trackMesh.frustumCulled = false;
  trackMesh.renderOrder = 97;
  trackMesh.visible = false;
  group.add(trackMesh);
  let tracks = [], trackKey = '';
  const resetSymbols = () => {
    for (const m of all) {
      m.visible = false;
      if (m.userData.opacity !== undefined) { m.material.opacity = m.userData.opacity; if (m.children[0]) m.children[0].visible = true; }
    }
  };
  function buildTracks(id, step, now) {
    // only whole-cell symbols: inside magnified views, where things shuffle about in a small space, lasting lines tangle
    tracks = tails.filter(({ m }) => m.parent === group).slice(0, TRACK_MAX).map(({ m }) => ({ m, run: [] }));
    for (let k = 0; k <= TRACK_N; k++) {
      resetSymbols();
      anim[id](step, k / TRACK_N, now);
      for (const tr of tracks) tr.run.push(tr.m.visible && tr.m.material.opacity >= 0.5 ? tr.m.position.clone() : null);
    }
  }
  const route = [];
  const tA = new V3(), tB = new V3(), tDir = new V3(), tSide = new V3(), tCam = new V3();
  function drawTracks(t) {
    let v = 0;
    const put = (p, s, w, col, a) => {
      trackPos[v * 3] = p.x + tSide.x * w * s; trackPos[v * 3 + 1] = p.y + tSide.y * w * s; trackPos[v * 3 + 2] = p.z + tSide.z * w * s;
      trackCol[v * 4] = col.r; trackCol[v * 4 + 1] = col.g; trackCol[v * 4 + 2] = col.b; trackCol[v * 4 + 3] = a;
      v++;
    };
    const upTo = Math.min(Math.floor(t * TRACK_N), TRACK_N);
    for (const { m, run } of tracks) {
      if (!m.visible || m.material.opacity < 0.5) continue;
      const R = Math.min(m.geometry.boundingSphere.radius * m.scale.x, 0.16), col = m.material.color;   // capped, so a long symbol such as mRNA does not get a fat trail
      // back from where the symbol is now, through the unbroken stretch of travel that brought it here
      route.length = 0;
      route.push(m.position);
      let length = 0;
      for (let k = upTo; k >= 0; k--) {
        const p = run[k], d = p ? p.distanceTo(route[route.length - 1]) : Infinity;
        if (d > Math.max(R * 14, 0.02)) break;       // a gap or a sudden jump: the journey started here
        if (d > R * 0.25) { route.push(p); length += d; }
      }
      if (route.length < 2 || length < R * 5) continue;   // only real journeys, not jiggles
      route.reverse();
      const last = route.length - 1;
      for (let k = 0; k < last; k++) {
        tA.copy(route[k]);
        tB.copy(route[k + 1]);
        tDir.subVectors(tB, tA);
        const segLen = tDir.length();
        if (k === last - 1) tB.addScaledVector(tDir, -Math.min(R * 3.0 / (segLen || 1), 0.9));   // stop short, to leave room for the arrowhead
        tSide.crossVectors(tDir, tCam.subVectors(camera.position, tA)).normalize();
        const fa = k / last, fb = (k + 1) / last, wa = R * (0.1 + 0.3 * fa), wb = R * (0.1 + 0.3 * fb), aa = 0.8 * fa * fa, ab = 0.8 * fb * fb;   // fades out towards the tail
        put(tA, 1, wa, col, aa); put(tA, -1, wa, col, aa); put(tB, 1, wb, col, ab);
        put(tB, 1, wb, col, ab); put(tA, -1, wa, col, aa); put(tB, -1, wb, col, ab);
        if (k === last - 1) {
          // the arrowhead, with its point touching the symbol
          tDir.normalize();
          tA.copy(tB).addScaledVector(tDir, R * 2.0);
          put(tB, 1, R * 1.05, col, 0.85); put(tB, -1, R * 1.05, col, 0.85); put(tA, 0, 0, col, 0.85);
        }
      }
    }
    trackGeo.setDrawRange(0, v);
    trackGeo.attributes.position.needsUpdate = true;
    trackGeo.attributes.color.needsUpdate = true;
  }

  // ---------- The animations. `i` is the step, `t` runs from 0 to 1 within it. ----------
  const n = marks.entryOut;                                        // outward direction at the LDL entry point
  const wall = new V3().crossVectors(n, UP).normalize();           // sideways, along the membrane
  const coneOut = new THREE.Quaternion().setFromUnitVectors(UP, n);
  const tagOffset = new V3(0.13, 0.12, 0), receptorOffset = new V3(-0.2, -0.14, 0);
  const atpDir = many(16, (_, j) => {
    // outwards in the plane of the cut, fanned over the lower half of the screen, away from the magnified view above
    const a = ((((j * 7) % 16) + 0.5) / 16) * Math.PI;
    return new V3(0, 0.1, 0).addScaledVector(marks.heroAxis, Math.cos(a)).addScaledVector(marks.heroSide, Math.sin(a)).normalize();
  });

  // Making ATP: fixed places
  const gOut = marks.glucoseOut, gWall = new V3().crossVectors(gOut, UP).normalize();
  const gateQ = new THREE.Quaternion().setFromUnitVectors(UP, gOut);
  const spare = many(6, (_, k) => (k < 5
    ? marks.glucoseEntry.clone().addScaledVector(gOut, 0.9 + (k % 3) * 0.55).addScaledVector(gWall, (k - 2) * 0.55).addScaledVector(UP, ((k * 2) % 3 - 1) * 0.5)
    : marks.glucoseEntry.clone().addScaledVector(gOut, -1.5).addScaledVector(gWall, 0.9)));   // five outside, one inside
  const axis = marks.heroAxis;
  // where each electron carrier waits once loaded: 0-1 from glycolysis (outside the mitochondrion), 2-9 on the folds
  const rest = many(10, (_, j) => (j < 2
    ? marks.mito(j ? 0.55 : -0.25, 0.12, 0.85)
    : marks.cristae[(j - 2) % marks.cristae.length].clone().add(new V3(0, 0.06, 0)).addScaledVector(marks.heroSide, 0.17 * Math.floor((j - 2) / marks.cristae.length))));   // a second row sits beside the first, not above it
  const acetylRest = [marks.mito(-0.14, 0.02, 0.0), marks.mito(0.4, 0.02, 0.0)];
  const ringCentre = marks.tca.clone().add(new V3(0, 0.42, 0)), RING_R = 0.3;
  const onRing = (angle, out = tmp) => out.copy(ringCentre).addScaledVector(camRight, Math.cos(angle) * RING_R).addScaledVector(camUp, Math.sin(angle) * RING_R);
  const PULL_BACK = 0.62; // when the last step leaves the magnified view

  // Protein synthesis and secretion: fixed things
  const sugarDone = new THREE.Color(0x1e4fd9);
  const sideQ = new THREE.Quaternion().setFromAxisAngle(new V3(0, 0, 1), Math.PI / 2);
  const poreQ = new THREE.Quaternion().setFromUnitVectors(new V3(0, 0, 1), marks.erDir.clone().normalize());
  const track = new THREE.Mesh(new THREE.TubeGeometry(C.trafficking[4].a, 40, 0.035, 6),
    new THREE.MeshBasicMaterial({ color: 0x5fae6b, depthTest: false, transparent: true, opacity: 0.85 }));
  track.renderOrder = 97;
  track.visible = false;
  group.add(track);

  // Signalling: places along the line from the membrane to the gene. `r` is the distance from the middle of the
  // nucleus, and `side` a step to one side of the line.
  const sg = marks.sig;
  const sigPerp = new V3(0, 1, 0).addScaledVector(sg.dir, -sg.dir.y).normalize();
  const sigAt = (r, side = 0, out = tmp) => out.copy(sg.origin).addScaledVector(sg.dir, r).addScaledVector(sigPerp, side);
  const sigPoreQ = new THREE.Quaternion().setFromUnitVectors(new V3(0, 0, 1), sg.dir);
  const DULL = new THREE.Color(0x8a8f98);
  const glow = (m, hex, on) => m.material.color.setHex(hex).lerp(DULL, 0.75 * (1 - on)); // dull until switched on
  const KIN = { target: 0x00b8d4, raf: 0x3f7fd0, mek: 0x8e5bd6, erk: 0xff7a3d, tf: 0x00a6a6, rec: 0xc45bd6 };
  const v1 = new V3(), v2 = new V3(), v3 = new V3();
  // The cascade is generic: a protein is dull when inactive and bright when active, with no mark for how it was activated.
  const mark = () => {};
  // the gene, with its nuclear pore; `copy` runs 0 to 1 as the gene is copied into mRNA
  const sigGene = (copy, ghost = false) => {
    sigAt(1.3, 0, v1);
    show(T.gene, v1, 1.8).quaternion.copy(camera.quaternion).multiply(sideQ);
    show(T.pore, sigAt(sg.nucR, 0, v2)).quaternion.copy(sigPoreQ);
    if (ghost) { fade(T.gene, 0.4); fade(T.pore, 0.4); }   // not yet in play
    if (copy > 0) {
      if (copy < 1) show(T.polymerase, v2.copy(v1).addScaledVector(camRight, -0.45 + 0.9 * copy), 0.14);
      show(T.mrna, v2.copy(v1).addScaledVector(camUp, -0.35), 0.3 + 1.2 * copy).quaternion.copy(camera.quaternion);
    }
  };

  // The gene's mRNA leaves the nucleus and a ribosome makes the new protein: the slow part of a response.
  const sigProtein = (t) => {
    const S = T.sig, riboAt = 5.6, leave = ease(seg(t, 0, 0.32));
    fade(T.gene, 0.4);
    sigAt(1.3, 0, v1).addScaledVector(camUp, -0.35).lerp(sigAt(riboAt, 0, v2).addScaledVector(camUp, 0.14), leave);
    show(T.mrna, v1, 1.5).quaternion.copy(camera.quaternion);
    show(S.ribo[0], sigAt(riboAt, 0, v2).addScaledVector(camUp, -0.12), 0.3);
    show(S.ribo[1], sigAt(riboAt, 0, v2).addScaledVector(camUp, 0.34), 0.2);
    if (leave < 1) { fade(S.ribo[0], 0.4); fade(S.ribo[1], 0.4); }
    // copies of the protein are made one after another and spread into the cytosol
    S.effector.forEach((m, k) => {
      const made = seg(t, 0.38 + k * 0.12, 0.6 + k * 0.12);
      if (made > 0) show(m, sigAt(riboAt, 0, v1).addScaledVector(camUp, -0.4).lerp(sigAt(riboAt + 1.3 + (k % 2) * 1.1, [1.5, -1.7, -0.6, 1.9][k], v2), ease(made)), 1.3 * Math.min(made * 2.5, 1));
    });
    if (t > 0.45) show(S.slow, sigAt(riboAt + 1.9, -2.7), 0.001);
  };

  const anim = {
    transport(i, t) { transPanel.run(i, t); },
    mitosis(i, t, time) { division.update(i, t, time); },
    meiosis(i, t, time) { meiosis.update(i, t, time); },
    apoptosis(i, t, time) { apoptosis.update(i, t, time); },
    autophagy(i, t, time) { autophagy.update(i, t, time); },
    quality(i, t, time) { quality.update(i, t, time); },

    rtk(i, t) {
      const L = sg.L, S = T.sig;
      if (i === 0 || i === 1 || i === 6) { sigPanel.run(i === 6 ? 4 : i, t); return; }   // at the membrane: the magnified view
      // stage 5 shows the new protein being made, with everything before it held as it ended
      const making = i === 5, t0 = t;
      if (making) { i = 4; t = 1; }
      const rafAt = L - 1.3, mekAt = L - 3.1, erkAt = L - 5.0, mekSide = [0.6, -0.6], erkSide = [1.15, 0.4, -0.4, -1.15];
      const targetSide = [2.3, -2.3];                    // two proteins in the cytosol that the last kinase acts on
      const done = i >= 3;                               // from stage 3 the upstream part of the chain has done its work
      show(S.ras, sigAt(L - 0.32), 0.2);
      glow(S.raf, KIN.raf, 1);
      show(S.raf, sigAt(rafAt), 0.32);
      if (done) { fade(S.ras); fade(S.raf); }
      const a1 = i > 2 ? 1 : seg(t, 0.12, 0.36), a2 = i > 2 ? 1 : seg(t, 0.5, 0.74);
      S.mek.forEach((m, k) => {
        glow(m, KIN.mek, a1 >= 1 ? 1 : 0);
        show(m, sigAt(mekAt, mekSide[k]), 0.28 * (i === 2 ? 1 + 0.25 * Math.sin(Math.PI * seg(t, 0.36, 0.46)) : 1));
        if (done) fade(m);
      });
      if (i === 2) {
        // the cascade: each kinase switches on two of the next, so the signal grows as it travels
        if (a1 > 0 && a1 < 1) for (let k = 0; k < 2; k++) show(S.pulse[k], sigAt(rafAt, 0, v1).lerp(sigAt(mekAt, mekSide[k], v2), ease(a1)), 0.08);
        if (a2 > 0 && a2 < 1) for (let k = 0; k < 4; k++) show(S.pulse[k], sigAt(mekAt, mekSide[k >> 1], v1).lerp(sigAt(erkAt, erkSide[k], v2), ease(a2)), 0.08);
      }
      // the outer two of the last kinases act in the cytosol (stage 3); the inner two go on to the nucleus (stage 4)
      const fast = i < 3 ? 0 : i > 3 ? 1 : ease(seg(t, 0.05, 0.45)), hit = i < 3 ? 0 : i > 3 ? 1 : seg(t, 0.48, 0.58);
      const go = i < 4 ? 0 : ease(seg(t, 0, 0.55)), on = i < 4 ? 0 : seg(t, 0.56, 0.64);
      S.erk.forEach((m, k) => {
        const outer = k === 0 || k === 3;
        glow(m, KIN.erk, a2 >= 1 ? 1 : 0);
        sigAt(erkAt, erkSide[k], v1);
        if (outer) v1.lerp(sigAt(erkAt, targetSide[k ? 1 : 0] * 0.8, v2), fast);
        else if (go > 0) {
          sigAt(sg.nucR + 0.3, k === 1 ? 0.12 : -0.12, v2);
          if (go < 0.6) v1.lerp(v2, go / 0.6); else v1.copy(v2).lerp(sigAt(2.05, k === 1 ? 0.3 : -0.3, v3), (go - 0.6) / 0.4);
        }
        show(m, v1, 0.25 * (i === 2 ? 1 + 0.25 * Math.sin(Math.PI * seg(t, 0.74, 0.84)) : 1));
        if (outer && i === 4) fade(m);                  // the fast response gives way to the slow one
      });
      S.target.forEach((m, k) => {
        glow(m, KIN.target, hit >= 1 ? 1 : 0);
        show(m, sigAt(erkAt, targetSide[k] * 1.08), 0.3 * (1 + 0.3 * Math.sin(Math.PI * hit)));
        if (i !== 3) fade(m);                           // in play only during the fast response
      });
      if (i === 3) show(S.fast, sigAt(erkAt, targetSide[1] * 1.08 - 1.0), 0.001);   // its caption sits under the lower target
      sigGene(i === 4 ? seg(t, 0.68, 1) : 0, i < 4);
      glow(S.tf, KIN.tf, on >= 1 ? 1 : 0);
      show(S.tf, sigAt(1.3, 0, v1).addScaledVector(camUp, 0.42), 0.26 * (1 + 0.3 * Math.sin(Math.PI * on)));
      if (i < 4) fade(S.tf);                             // not in play until the signal reaches the nucleus
      if (making) { S.erk.forEach((m) => fade(m)); fade(S.tf); sigProtein(t0); }
    },

    steroid(i, t) {
      const L = sg.L, S = T.sig, recAt = L - 3.4, side = [0.55, -0.55];
      // a receptor with its hormone; `on` is 1 once the receptor is active
      const complex = (k, r, s, on, withHormone = true) => {
        glow(S.rec[k], KIN.rec, on);
        show(S.rec[k], sigAt(r, s), 0.3);
        if (withHormone) show(S.hormone[k], v3.copy(S.rec[k].position).addScaledVector(camUp, 0.26), 0.13);
      };
      if (i === 0) {
        // carried in the blood on a protein, the hormone lets go and passes straight through the membrane
        show(S.carrier, sigAt(L + 1.8), 0.5);
        S.hormone.forEach((m, k) => {
          const leave = ease(seg(t, 0.1 + k * 0.1, 0.42 + k * 0.1)), cross = ease(seg(t, 0.45 + k * 0.1, 0.95));
          sigAt(L + 1.8, side[k] * 0.45, v1).addScaledVector(sg.dir, -0.35).lerp(sigAt(L + 0.6, side[k], v2), leave).lerp(sigAt(L - 1.3, side[k], v3), cross);
          show(m, v1, 0.13);
        });
        for (let k = 0; k < 2; k++) { complex(k, recAt, side[k], 0, false); fade(S.rec[k], 0.4); fade(show(S.chaperone[k], v3.copy(S.rec[k].position).addScaledVector(camRight, 0.4), 0.24), 0.4); } // waiting
        sigGene(0, true);
      } else if (i === 1) {
        // the hormone binds its receptor in the cytosol; the chaperone that held the receptor lets go
        const bind = ease(seg(t, 0, 0.42)), free = ease(seg(t, 0.48, 0.9));
        for (let k = 0; k < 2; k++) {
          complex(k, recAt, side[k], seg(t, 0.44, 0.5) >= 1 ? 1 : 0, false);
          v1.copy(S.rec[k].position).addScaledVector(camUp, 0.26);
          show(S.hormone[k], sigAt(L - 1.3, side[k], v2).lerp(v1, bind), 0.13);
          if (free < 1) show(S.chaperone[k], v3.copy(S.rec[k].position).addScaledVector(camRight, 0.4 + 1.1 * free).addScaledVector(camUp, (k ? -1 : 1) * 0.7 * free), 0.24 * (1 - 0.7 * free));
        }
        sigGene(0, true);
      } else if (i === 2) {
        // two hormone-receptor pairs join, then pass through a nuclear pore
        const join = ease(seg(t, 0, 0.25)), go = ease(seg(t, 0.25, 1));
        for (let k = 0; k < 2; k++) complex(k, recAt + (2.05 - recAt) * go, side[k] * (1 - 0.6 * join), 1);
        sigGene(0);
      } else if (i === 3) {
        // on the DNA, the pair switches the gene on
        for (let k = 0; k < 2; k++) complex(k, 2.05 - 0.4 * ease(seg(t, 0, 0.15)), side[k] * 0.4, 1);
        sigGene(seg(t, 0.2, 0.85));
      } else {
        // the mRNA leaves the nucleus and a ribosome makes the new protein, which carries out the response
        for (let k = 0; k < 2; k++) { complex(k, 1.65, side[k] * 0.4, 1); fade(S.rec[k], 0.4); fade(S.hormone[k], 0.4); }
        sigGene(0);
        sigProtein(t);
      }
    },

    gene(i, t) {
      const c = C.gene;
      c[1].a.getPoint(0, tmp);                                   // where the gene is
      const geneAt = () => tmp2.copy(tmp).addScaledVector(camUp, -0.17);
      if (i === 0) {
        // transcription: an enzyme moves along the gene and the mRNA copy grows
        const copy = seg(t, 0.1, 0.85);
        show(T.gene, geneAt()).quaternion.copy(camera.quaternion).multiply(sideQ);
        show(T.polymerase, geneAt().addScaledVector(camRight, -0.25 + 0.5 * copy), 0.08);
        show(T.mrna, tmp.addScaledVector(camUp, 0.12), 0.15 + 0.85 * copy).quaternion.copy(camera.quaternion);
      } else if (i === 1) {
        // the mRNA leaves through a nuclear pore and reaches the rough ER
        fade(show(T.gene, geneAt()), 0.4).quaternion.copy(camera.quaternion).multiply(sideQ);   // copied already
        show(T.pore, marks.pore).quaternion.copy(poreQ);
        show(T.mrna, c[1].a.getPoint(ease(t), tmp)).quaternion.copy(camera.quaternion);
      } else {
        ribo.run(t);               // magnified for the whole stage: the chain is made, threaded into the ER, and folds
      }
    },

    endocytosis(i, t) {
      const c = C.endocytosis;
      if (i < 4) {
        ldl.run(i, t);          // binding, folding in, fusing with the endosome, and sorting: all in the magnified view
      } else if (i === 4) {
        // at full size: the endosome carries the LDL on to a lysosome and merges with it
        const u = ease(seg(t, 0.05, 1));
        c[4].a.getPoint(u, tmp);
        show(T.ldl, tmp, 0.2);
        if (u < 0.9) show(T.endoVesicle, tmp, 0.4);
      } else {
        // the particle is broken down and cholesterol leaves
        show(T.ldl, marks.LYS, 0.2 * (1 - 0.8 * seg(t, 0, 0.55)));
        const e = ease(seg(t, 0.25, 1));
        if (t > 0.25) T.cholesterol.forEach((m, k) => show(m, tmp.copy(marks.LYS).addScaledVector(spread(k), 0.15 + 1.5 * e), 0.09));
      }
    },

    atp(i, t, time) {
      const c = C.atp;
      // carriers loaded in earlier steps stay where they are waiting
      const loaded = [0, 0, 2, 4, 10, 0][i];
      for (let j = 0; j < loaded; j++) fade(show(T.nadh[j], rest[j], 0.055), 0.3);   // waiting: faint until they are used

      if (i === 0) {
        // more glucose outside than inside; one molecule passes through the transporter
        T.transporter.forEach((m, k) => { show(m, tmp.copy(marks.glucoseEntry).addScaledVector(gWall, k ? 0.15 : -0.15)).quaternion.copy(gateQ); });
        T.glucoseSpare.forEach((m, k) => face(show(m, tmp.copy(spare[k]).addScaledVector(camUp, 0.06 * Math.sin(time * 1.3 + k * 2)))));
        face(show(T.glucose, c[0].a.getPoint(ease(t))));
      } else if (i === 1) {
        // one hexagon (6 carbons) splits into two triangles (3 carbons each), giving 2 ATP and loading 2 carriers
        if (t < 0.4) {
          face(show(T.glucose, marks.GLY, 1 + 0.12 * Math.sin(t * 30)));
        } else {
          const d = ease(seg(t, 0.4, 0.75));
          T.pyruvate.forEach((m, k) => face(show(m, tmp.copy(marks.GLY).addScaledVector(axis, (k ? 0.4 : -0.4) * d))));
          const a = seg(t, 0.5, 1);
          if (a > 0) for (let k = 0; k < 2; k++) {
            const sideways = k ? 0.25 : -0.25;
            show(T.atp[k], tmp.copy(marks.GLY).addScaledVector(camUp, 0.3 + 0.8 * ease(a)).addScaledVector(axis, sideways));
            show(T.nadh[k], tmp.copy(marks.GLY).addScaledVector(camUp, -0.3 - 0.5 * ease(a)).addScaledVector(axis, sideways), 0.055);
          }
        }
      } else if (i === 2) {
        // carriers from glycolysis go as far as the mitochondrion
        for (let k = 0; k < 2; k++) {
          show(T.nadh[k], tmp.copy(marks.GLY).addScaledVector(camUp, -0.8).addScaledVector(axis, k ? 0.25 : -0.25).lerp(rest[k], ease(seg(t, 0, 0.6))), 0.055);
        }
        // each pyruvate enters the matrix, then loses one carbon as carbon dioxide and loads a carrier
        T.pyruvate.forEach((m, k) => {
          const arrive = 0.5 + k * 0.14;
          c[2].a.getPoint(ease(seg(t, k * 0.14, arrive)), tmp);
          const change = seg(t, arrive, arrive + 0.22);
          if (change === 0) { face(show(m, tmp)); return; }
          face(show(T.acetyl[k], tmp2.copy(tmp).lerp(acetylRest[k], ease(change))));
          if (change < 1) show(T.co2[k], tmp2.copy(tmp).addScaledVector(camUp, 1.1 * change).addScaledVector(axis, (k ? 0.3 : -0.3) * change), 0.055);
          show(T.nadh[2 + k], tmp2.copy(tmp).lerp(rest[2 + k], ease(change)), 0.055);
        });
      } else if (i === 3) {
        // the cycle turns once for each two-carbon unit
        camRight.setFromMatrixColumn(camera.matrixWorld, 0);
        camUp.setFromMatrixColumn(camera.matrixWorld, 1);
        show(T.ring, ringCentre, RING_R).quaternion.copy(camera.quaternion);
        const turn = t < 0.5 ? 0 : 1, u = (t - turn * 0.5) / 0.5;      // u: progress through this turn
        const top = Math.PI / 2;
        for (let k = 0; k < 2; k++) {
          if (k > turn) face(fade(show(T.acetyl[k], acetylRest[k]), 0.4)); // still waiting its turn
          for (let j = 0; j < 3; j++) if (k < turn) fade(show(T.nadh[4 + k * 3 + j], rest[4 + k * 3 + j], 0.055), 0.3);
        }
        const join = seg(u, 0, 0.14), round = seg(u, 0.14, 0.95);
        if (join < 1) {
          // the 2-carbon unit meets the waiting 4-carbon molecule
          face(show(T.c4, onRing(top)));
          face(show(T.acetyl[turn], tmp2.copy(acetylRest[turn]).lerp(onRing(top), ease(join))));
        } else {
          // 6 carbons, then 5, then 4 again, as it goes round
          const shape = round < 1 / 3 ? T.c6 : round < 2 / 3 ? T.c5 : T.c4;
          face(show(shape, onRing(top - round * Math.PI * 2)));
          for (let j = 0; j < 2; j++) {
            const at = (j + 1) / 3, a = seg(round, at, at + 0.2);
            if (a > 0 && a < 1) show(T.co2[2 + turn * 2 + j], onRing(top - at * Math.PI * 2).addScaledVector(camUp, 0.9 * a).addScaledVector(camRight, (j ? 0.5 : -0.5) * a), 0.055);
          }
          for (let j = 0; j < 3; j++) {
            const at = [0.33, 0.66, 0.92][j], a = seg(round, at, at + 0.22), idx = 4 + turn * 3 + j;
            if (a > 0) show(T.nadh[idx], onRing(top - at * Math.PI * 2, tmp2).lerp(rest[idx], ease(a)), 0.055);
          }
          const a = seg(round, 0.78, 1);
          if (a > 0) show(T.atp[2 + turn], onRing(top - 0.78 * Math.PI * 2).addScaledVector(camUp, -0.25 - 0.5 * ease(a)));
        }
        if (turn === 1) fade(show(T.atp[2], tmp.copy(ringCentre).addScaledVector(camUp, -1.05).addScaledVector(camRight, -0.5)), 0.35); // made in the first turn
      } else if (i === 4) {
        // electron transport: two carriers unload in turn; protons are pumped as each electron pair passes
        const wob = (k) => 0.015 * Math.sin(time * 2.5 + k * 1.9);
        for (let k = 20; k < 28; k++) show(magT.proton[k], L(magT.pool[k].x, magT.pool[k].y + wob(k), magT.pool[k].z), 0.035);   // already there
        for (let k = 28; k < 32; k++) show(magT.proton[k], L(-1.5 + (k - 28) * 0.9, -0.6 + wob(k)), 0.035);                        // a few in the matrix
        for (let e = 0; e < 2; e++) {
          const start = 0.1 + e * 0.2;
          const arriving = seg(t, start - 0.1, start), leaving = seg(t, start, start + 0.12);
          if (leaving < 1 && t > start - 0.1) {
            const from = L(X.I - 0.75, -1.05), dock = L2(X.I - 0.6, -0.6);
            show(magT.carrier[e], leaving > 0 ? dock.lerp(from, ease(leaving)) : from.lerp(dock, ease(arriving)), 0.08 * (1 - 0.5 * leaving));
          }
          const along = seg(t, start, start + 0.45);
          if (along > 0 && along < 1) show(magT.electron[e], magT.wire.getPoint(along, tmp), 0.05);
          // protons pumped at complexes I, III and IV: 4, 4 and 2
          for (let q = 0; q < 10; q++) {
            const k = e * 10 + q;
            const x = (q < 4 ? X.I : q < 8 ? X.III : X.IV) + ((q % 4) - 1.5) * 0.06;
            const when = start + (q < 4 ? 0.05 : q < 8 ? 0.22 : 0.4) + (q % 4) * 0.012;
            const up = seg(t, when, when + 0.08), settle = seg(t, when + 0.08, when + 0.2);
            const p = magT.pool[k];
            if (settle > 0) show(magT.proton[k], L(x, 0.3).lerp(L2(p.x, p.y + wob(k), p.z), ease(settle)), 0.035);
            else show(magT.proton[k], L(x, -0.5 + 0.8 * up), 0.035);
          }
        }
        // oxygen takes the electrons and becomes water
        const o = seg(t, 0.62, 0.74);
        if (o > 0 && t < 0.84) show(magT.o2, L(X.IV + 0.5, -1.0).lerp(L2(X.IV, -0.42), ease(o)));
        if (t >= 0.84) magT.water.forEach((m, k) => show(m, L(X.IV, -0.42).lerp(L2(X.IV + 0.25 + 0.3 * k, -1.0), ease(seg(t, 0.84, 0.98))), 0.055));
      } else {
        // ATP synthase: protons flow back through the rotor, which turns and makes ATP
        const u = t / PULL_BACK;
        const wob = (k) => 0.015 * Math.sin(time * 2.5 + k * 1.9);
        for (let k = 0; k < 28; k++) show(magT.proton[k], L(magT.pool[k].x, magT.pool[k].y + wob(k), magT.pool[k].z), 0.035);
        for (let k = 28; k < 32; k++) show(magT.proton[k], L(-1.5 + (k - 28) * 0.9, -0.6 + wob(k)), 0.035);
        magT.rotor.rotation.y = u * Math.PI * 9;
        magT.flow.forEach((m, k) => {
          const f = (u * 9 + k / 4) % 1;
          if (f < 0.35) show(m, L(X.S - 0.35, 0.45).lerp(L2(X.S + X.P, 0.2), f / 0.35), 0.035);
          else if (f < 0.65) show(m, L(X.S + X.P, 0.2 - 0.4 * ((f - 0.35) / 0.3)), 0.035);
          else show(m, L(X.S + X.P, -0.2).lerp(L2(X.S - 0.45, -0.38), (f - 0.65) / 0.35), 0.035 * (1 - (f - 0.65) / 0.35));
        });
        magT.atp.forEach((m, k) => {
          const a = seg(u, (k + 0.7) / 6.6, (k + 0.7) / 6.6 + 0.2);
          if (a > 0) show(m, L(X.S, -0.7).lerp(L2(X.S - 0.4 - 0.3 * k, -1.2 - 0.12 * (k % 2)), ease(a)));
        });
        // meanwhile, below the magnified view, ATP streams out of the mitochondrion itself
        const out = seg(t, PULL_BACK, 1);
        if (out > 0) T.atp.forEach((m, j) => {
          const start = 0.12 + 0.04 * j;
          if (out > start) show(m, tmp.copy(marks.cristae[j % marks.cristae.length]).addScaledVector(atpDir[j], 2.3 * ease(seg(out, start, start + 0.45))));
        });
      }
    },

    trafficking(i, t) {
      const c = C.trafficking, open = marks.sortMag.open;
      // the enzyme and a protein that will be secreted travel side by side until the Golgi sorts them
      // rings mark where each protein is bound: bold at the start and when the enzyme arrives, faint in between,
      // and put away while a magnified view is open
      const panel = i === 3 || i === 4 || (i === 5 && t >= open);   // stage 5 has a magnified view open throughout
      if (!panel) {
        const pulse = 1 + 0.12 * Math.sin(performance.now() / 260);
        show(T.dest[0], marks.LYS2, i === 0 || i === 6 ? pulse : 1).quaternion.copy(camera.quaternion);
        show(T.dest[1], marks.exitOut, i === 0 ? pulse : 1).quaternion.copy(camera.quaternion);
        if (i !== 0 && i !== 6) fade(T.dest[0], 0.3);
        if (i !== 0) fade(T.dest[1], 0.3);
      }
      const pair = (gap, size) => {
        show(T.protein, tmp2.copy(tmp).addScaledVector(camRight, gap), size);
        show(T.enzyme, tmp.addScaledVector(camRight, -gap), size);
      };
      if (i === 0) {
        // the two proteins, and a ring marking where each is bound
        c[0].a.getPoint(ease(seg(t, 0.3, 1)), tmp);
        pair(0.22, 0.25 + 0.75 * seg(t, 0, 0.45));
      } else if (i === 1) {
        // a vesicle buds from the ER and fuses with the near side of the Golgi
        const u = ease(t), size = 0.46 * Math.min(seg(u, 0, 0.1), 1 - seg(u, 0.9, 1));
        c[1].a.getPoint(u, tmp);
        if (size > 0) show(T.vesicle, tmp, size);
        pair(0.14, 0.75);
      } else if (i === 2) {
        // the tag is added to the enzyme alone as the two pass through the stack
        c[2].a.getPoint(ease(t), tmp);
        pair(0.22, 1);
        const a = seg(t, 0.45, 0.6);
        if (a > 0) show(T.tag, tmp2.copy(tmp).add(tagOffset), 0.07 * a);
      } else if (i === 3) {
        // magnified for the whole stage: receptors bind the tagged enzymes, then a coated vesicle buds from the Golgi membrane
        if (t < 0.45) sort.run(0, t / 0.45); else sort.run(1, (t - 0.45) / 0.55);
      } else if (i === 4 && t < marks.kinEnd) {
        // a secretory vesicle buds from the Golgi, and a motor protein walks it along a microtubule, one foot passing the other
        // (the first close-up shows this walk; see `kinesin` among the views)
        const u = ease(t / marks.kinEnd), s = u * 12;
        c[4].a.getPoint(u, tmp).addScaledVector(camUp, 0.3);
        show(T.smallVesicle, tmp, 0.38 * Math.min(u * 6, 1));
        show(T.protein, tmp, 0.75);
        show(T.foot[0], c[4].a.getPoint(Math.min((Math.floor((s + 1) / 2) * 2) / 12, 1), tmp2), 0.045);
        show(T.foot[1], c[4].a.getPoint(Math.min((Math.floor(s / 2) * 2 + 1) / 12, 1), tmp2), 0.045);
        show(T.trackMark, c[4].a.getPoint(0.3, tmp2), 0.02);
      } else if (i === 4 && t < marks.exoMag.at) {
        // the second close-up: SNARE proteins pull the vesicle on to the membrane. In the cell, the vesicle waits there
        c[4].a.getPoint(1, tmp).addScaledVector(camUp, 0.3);
        show(T.smallVesicle, tmp, 0.38);
        show(T.protein, tmp, 0.75);
      } else if (i === 4) {
        exo.exo(seg(t, marks.exoMag.at, 1));   // magnified to the end of the stage: the vesicle docks, fuses and opens
      } else if (i === 5 && t < open) {
        // at full size: the enzyme's coated vesicle travels from the Golgi to an endosome
        const u = ease(t / open);
        c[5].a.getPoint(u, tmp);
        show(T.vesicle, tmp, 0.42 * Math.min(u * 6, 1));
        show(T.enzyme, tmp, 0.75);
        show(T.tag, tmp2.copy(tmp).add(tagOffset), 0.07);
      } else if (i === 5) {
        // magnified to the end of the stage: the vesicle fuses with the endosome, the enzymes are let go, the receptors return
        const u = seg(t, open, 1);
        if (u < 0.55) sort.run(2, u / 0.55); else sort.run(3, (u - 0.55) / 0.45);
      } else {
        // at full size: the endosome carries the enzyme to a lysosome, where the tag is removed
        const u = ease(seg(t, 0.05, 0.7));
        c[6].a.getPoint(u, tmp);
        if (u < 0.92) show(T.endoVesicle, tmp, 0.46);
        show(T.enzyme, tmp, t > 0.7 ? 1 + 0.15 * Math.sin((t - 0.7) * 25) : 1);
        const tagLeft = 1 - seg(t, 0.72, 0.85);
        if (tagLeft > 0) show(T.tag, tmp2.copy(tmp).add(tagOffset), 0.07 * tagLeft);
      }
    },
  };

  const prev = { id: null, step: -1, t: 0, now: 0 };
  function update(id, step, t) {
    for (const m of all) {
      m.visible = false;
      if (m.userData.opacity !== undefined) { m.material.opacity = m.userData.opacity; if (m.children[0]) m.children[0].visible = true; }
    }
    const magnified = MAGNIFIED && id === 'atp' && (step === 4 || step === 5);
    mag.visible = magnified;
    // a magnified view, once open, stays open until its stage ends
    ldl.group.visible = id === 'endocytosis' && step < 4;
    sort.group.visible = id === 'trafficking' && (step === 3 || (step === 5 && t >= marks.sortMag.open));
    ribo.group.visible = id === 'gene' && step === 2;
    exo.group.visible = id === 'trafficking' && step === 4 && t >= marks.exoMag.at;
    track.visible = id === 'trafficking' && step === 4 && t < marks.exoMag.at;
    const secreting = id === 'trafficking' && step === 4;
    apoViewsMade.kinesin.group.visible = secreting && t < marks.kinEnd;
    apoViewsMade.snare.group.visible = secreting && t >= marks.kinEnd && t < marks.exoMag.at;
    // each flat view grows out of the real spot when it opens
    link.visible = false;
    const grow = (from) => ease(seg(t, from, from + 0.07));
    zoom(ldl, marks.ldlMag, step === 0 ? grow(0) : 1);
    zoom(sort, marks.sortMag, grow(step === 5 ? marks.sortMag.open : 0));
    zoom(ribo, marks.riboMag, grow(0));
    zoom({ group: mag }, marks.atpMag, step === 4 ? grow(0) : 1);
    zoom(exo, marks.exoMag, grow(marks.exoMag.at));
    sigPanel.group.visible = id === 'rtk' && (step === 0 || step === 1 || step === 6);
    transPanel.group.visible = id === 'transport';
    zoom(transPanel, marks.transMag, step === 0 ? grow(0) : 1);
    zoom(sigPanel, marks.rtkMag, step === 1 ? 1 : grow(0));
    crossPanel.group.visible = id === 'meiosis' && ((step === 1 && t >= marks.crossMag.open) || step === 2);
    zoom(crossPanel, marks.crossMag, step === 1 ? grow(marks.crossMag.open) : 1);
    if (crossPanel.group.visible) crossPanel.run(step, t);
    apoViewsMade.pore.group.visible = id === 'apoptosis' && step === 1;
    apoViewsMade.wheel.group.visible = id === 'apoptosis' && step === 2;
    zoom(apoViewsMade.pore, marks.apoPore, grow(0));
    zoom(apoViewsMade.kinesin, marks.kinMag, grow(0));
    zoom(apoViewsMade.snare, marks.snareMag, grow(marks.kinEnd));
    if (apoViewsMade.kinesin.group.visible) apoViewsMade.kinesin.run(t / marks.kinEnd);
    if (apoViewsMade.snare.group.visible) apoViewsMade.snare.run(seg(t, marks.kinEnd, marks.exoMag.at));
    zoom(apoViewsMade.wheel, marks.apoWheel, grow(0));
    if (apoViewsMade.pore.group.visible) apoViewsMade.pore.run(t);
    if (apoViewsMade.wheel.group.visible) apoViewsMade.wheel.run(t);
    apoViewsMade.quality.group.visible = QUALITY_PANEL && id === 'quality';
    zoom(apoViewsMade.quality, marks.qualMag, step === 0 ? grow(0) : 1);
    if (apoViewsMade.quality.group.visible) apoViewsMade.quality.run(step, t);
    if (!MAGNIFIED) { for (const v of [ldl, sort, ribo, exo, sigPanel, transPanel, crossPanel, apoViewsMade.pore, apoViewsMade.wheel, apoViewsMade.quality, apoViewsMade.kinesin, apoViewsMade.snare]) v.group.visible = false; link.visible = false; }
    // while a flat magnified view is open, the dotted routes and the structure labels behind it are put away
    // (held back while the detailed cell is still on screen: see the lead-in in main.js)
    division.group.visible = id === 'mitosis' && !api.holdCells;
    meiosis.group.visible = id === 'meiosis' && !api.holdCells;
    apoptosis.group.visible = id === 'apoptosis' && !api.holdCells;
    autophagy.group.visible = id === 'autophagy';
    quality.group.visible = id === 'quality' && !QUALITY_PANEL;
    for (const d of [division, meiosis, apoptosis, autophagy, quality]) if (!d.group.visible) for (const m of Object.values(d.markers)) m.visible = false;   // no tags for a cell that is put away
    api.panelOpen = magnified || transPanel.group.visible || division.group.visible || meiosis.group.visible || apoptosis.group.visible || autophagy.group.visible || quality.group.visible || apoViewsMade.quality.group.visible || ldl.group.visible || sort.group.visible || ribo.group.visible || exo.group.visible || sigPanel.group.visible || apoViewsMade.kinesin.group.visible || apoViewsMade.snare.group.visible;
    if (trails[id] && trails[id][step]) trails[id][step].forEach((l) => { l.visible = false; });   // lasting trails have replaced the dotted routes
    if (magnified) {
      magT.chainLabel.visible = magT.chainArrows.visible = step === 4;
      magT.synthaseLabel.visible = magT.flowArrow.visible = step === 5;
    }
    const now = performance.now() / 1000;
    camRight.setFromMatrixColumn(camera.matrixWorld, 0);
    camUp.setFromMatrixColumn(camera.matrixWorld, 1);
    // when a stage opens, work out the route each symbol will take (once), then draw the real frame
    const lasting = api.endTrails;
    if (lasting && trackKey !== `${id}:${step}`) { trackKey = `${id}:${step}`; buildTracks(id, step, now); resetSymbols(); }
    anim[id](step, t, now);
    // a symbol inside a view that is put away is put away with it (and so gets no name tag)
    for (const m of all) if (m.visible) for (let p = m.parent; p && p !== hud && p !== group; p = p.parent) if (!p.visible) { m.visible = false; break; }
    if (api.holdCells) for (const d of [division, meiosis, apoptosis]) for (const m of Object.values(d.markers)) m.visible = false;   // nor its tags
    trackMesh.visible = lasting;
    if (lasting) drawTracks(t);
    // a new step, or the same step starting again: the old tails no longer apply
    if (id !== prev.id || step !== prev.step || t < prev.t) clearTails();
    updateTails(now);
    updateTags(now, Math.min(Math.max(now - prev.now, 0.001), 0.1));
    prev.id = id; prev.step = step; prev.t = t; prev.now = now;
  }

  // `symbols` lets the page keep structure labels from sitting on top of anything that is moving
  const api = { holdCells: false, panelBottom, group, update, setTrail, seconds: SECONDS, symbols: all.filter((m) => m.parent === group), panelOpen: false, hud, endTrails: true, magnified: MAGNIFIED };   // endTrails: trails stay on screen for whole-cell symbols
  return api;
}
