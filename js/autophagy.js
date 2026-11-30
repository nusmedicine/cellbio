// Autophagy of a damaged mitochondrion (mitophagy), shown inside the detailed cell, beside the cut-open lysosome.
//   0 part of a mitochondrion is damaged, splits off and is tagged      1 a double membrane grows round it
//   2 it closes: the autophagosome, which travels to a lysosome         3 the two fuse into one body, and enzymes
//   break down what is inside                                            4 the building blocks go back to the cytosol
// Everything is laid out in a flat frame facing the viewer: x runs from the mitochondrion towards the lysosome, and
// the membranes are drawn cut open in that plane, like the lysosome itself.
import * as THREE from 'three';
import { ease, seg, mix, createKit } from './divkit.js';

const V3 = THREE.Vector3;

// How long each stage lasts, in seconds.
export const AUTOPHAGY_SECONDS = [10, 9, 7, 10, 8];

// at: where the damaged part ends up; lys: the middle of the lysosome; dir: from the scene towards the viewer
export function createAutophagy(at, lys, dir) {
  const group = new THREE.Group();
  group.visible = false;
  const { solid, add, marker, mark } = createKit(group, 99);

  // ---------- The frame ----------
  const fz = dir.clone().normalize();
  const fx = lys.clone().sub(at); fx.addScaledVector(fz, -fx.dot(fz)).normalize();
  const fy = new V3().crossVectors(fz, fx);
  group.position.copy(at);
  group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(fx, fy, fz));
  const toLys = lys.clone().sub(at), LYS = new V3(toLys.dot(fx), toLys.dot(fy), toLys.dot(fz));   // the lysosome, in this frame
  const LYS_R = 0.52, OUT_R = 0.64, IN_R = 0.55, BAND = 0.045, FRONT = 0.34;
  const DOCK = LYS.x - (LYS_R + OUT_R);             // the autophagosome travels until the two just touch
  const FUSED_R = 0.84, FUSED_X = LYS.x - 0.22;     // the single body they become: it holds the whole of the old lysosome

  // ---------- A mitochondrion: see-through, with its cristae inside ----------
  const HEALTHY = new THREE.Color(0xe07a4f), DAMAGED = new THREE.Color(0x8d7068), FOLD = new THREE.Color(0xb9512a), FOLD_BAD = new THREE.Color(0x6a514a);
  const MITO_R = 0.22;
  const makeMito = (half, folds) => {                // half: half the length of its straight part
    const g = new THREE.Group();
    const cristae = folds.map((y, n) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.155, 0.04, 18), solid(0xb9512a, { roughness: 0.6 }));
      m.position.set(n % 2 ? 0.05 : -0.05, y, 0);
      g.add(m);
      return m;
    });
    const shell = new THREE.Mesh(new THREE.CapsuleGeometry(MITO_R, half * 2, 6, 18),
      new THREE.MeshPhysicalMaterial({ color: 0xe07a4f, transparent: true, opacity: 0.5, depthWrite: false, roughness: 0.35, clearcoat: 0.5 }));
    shell.renderOrder = 3;
    g.add(shell);
    return { g, shell, cristae };
  };
  // the part that stays, and the damaged part that splits off from it; at the start they are one mitochondrion
  const PART_HALF = 0.17, REST_HALF = 0.38, PART_Y0 = 0.5, REST_Y0 = PART_Y0 + PART_HALF + REST_HALF, REST_Y1 = 1.45;
  const rest = makeMito(REST_HALF, [-0.26, -0.09, 0.09, 0.26]);
  group.add(rest.g);
  const pod = new THREE.Group();                      // everything that travels with the damaged part
  group.add(pod);
  const into = (m) => { pod.add(m); return m; };
  const part = makeMito(PART_HALF, [-0.12, 0.02, 0.15]);
  pod.add(part.g);
  // the ring of protein that pinches the mitochondrion in two
  const pinch = add(new THREE.TorusGeometry(1, 0.03, 8, 28).rotateX(Math.PI / 2), solid(0x4a3a8c));

  // tags: small proteins hung on its outer membrane that mark it for removal
  const TAG_N = 10;
  const tags = Array.from({ length: TAG_N }, () => into(add(new THREE.SphereGeometry(0.05, 10, 8), solid(0xff3fa4))));
  const TAG_AT = tags.map((_, k) => {
    const y = -0.3 + (0.6 * (k >> 1)) / (TAG_N / 2 - 1), side = k % 2 ? 1 : -1;       // along it, on alternate sides
    const end = Math.max(Math.abs(y) - PART_HALF, 0);
    return new V3(side * Math.sqrt(Math.max((MITO_R + 0.03) * (MITO_R + 0.03) - end * end, 0.004)), y, 0.07);
  });

  // ---------- Membranes, drawn where they are cut ----------
  const MEMBRANE = 0x4f9fe0, RIM = 0x1c6352, LUMEN = 0xbfe6dc;
  const ARC_N = 64;
  const strip = (color, order) => {
    const geo = new THREE.BufferGeometry(), pos = new Float32Array((ARC_N + 1) * 2 * 3), index = [];
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    for (let a = 0; a < ARC_N; a++) { const c = a * 2; index.push(c, c + 1, c + 2, c + 1, c + 3, c + 2); }
    geo.setIndex(index);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true }));
    mesh.renderOrder = order; mesh.frustumCulled = false;
    return { mesh, geo, pos };
  };
  // an arc of radius r and width w about (cx, 0), reaching `span` each way round from the side away from the lysosome
  const arc = (s, r, w, span, cx = 0) => {
    for (let a = 0, o = 0; a <= ARC_N; a++) {
      const ang = Math.PI - span + (2 * span * a) / ARC_N, c = Math.cos(ang), sn = Math.sin(ang);
      s.pos[o++] = cx + c * (r - w / 2); s.pos[o++] = sn * (r - w / 2); s.pos[o++] = 0;
      s.pos[o++] = cx + c * (r + w / 2); s.pos[o++] = sn * (r + w / 2); s.pos[o++] = 0;
    }
    s.geo.attributes.position.needsUpdate = true;
  };
  // the growing membrane is one flattened sac: its two layers are joined round its edge, seen here as two rounded tips
  const GAP = OUT_R - IN_R;
  const tips = [-1, 1].map(() => {
    const m = new THREE.Mesh(new THREE.CircleGeometry((GAP + BAND) / 2, 20), new THREE.MeshBasicMaterial({ color: MEMBRANE, side: THREE.DoubleSide }));
    m.renderOrder = 9;
    pod.add(m);
    return m;
  });
  const outer = strip(MEMBRANE, 9), inner = strip(MEMBRANE, 9);
  pod.add(outer.mesh, inner.mesh);
  // the far half of the growing membrane's wall
  const WALL_W = 24, WALL_H = 18;
  const wallGeo = new THREE.BufferGeometry(), wallPos = new Float32Array((WALL_W + 1) * (WALL_H + 1) * 3), wallIndex = [];
  wallGeo.setAttribute('position', new THREE.BufferAttribute(wallPos, 3).setUsage(THREE.DynamicDrawUsage));
  for (let a = 0; a < WALL_H; a++) for (let b = 0; b < WALL_W; b++) { const c = a * (WALL_W + 1) + b, d = c + WALL_W + 1; wallIndex.push(c, d, c + 1, c + 1, d, d + 1); }
  wallGeo.setIndex(wallIndex);
  const wall = into(new THREE.Mesh(wallGeo, new THREE.MeshPhysicalMaterial({ color: MEMBRANE, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide, roughness: 0.4 })));
  wall.renderOrder = 4; wall.frustumCulled = false;
  const setWall = (r, span) => {
    let o = 0;
    for (let a = 0; a <= WALL_H; a++) {
      const phi = (span * a) / WALL_H, x = -Math.cos(phi) * r, rr = Math.sin(phi) * r;
      for (let b = 0; b <= WALL_W; b++) { const psi = Math.PI + (b / WALL_W) * Math.PI; wallPos[o++] = x; wallPos[o++] = rr * Math.cos(psi); wallPos[o++] = rr * Math.sin(psi); }
    }
    wallGeo.attributes.position.needsUpdate = true;
    wallGeo.computeVertexNormals();
  };

  // ---------- The fused body: the outline of two circles that have run together, and what fills it ----------
  const edge = strip(0xffffff, 8);
  edge.col = new Float32Array((ARC_N + 1) * 2 * 3);
  edge.geo.setAttribute('color', new THREE.BufferAttribute(edge.col, 3).setUsage(THREE.DynamicDrawUsage));
  edge.mesh.material.vertexColors = true;
  group.add(edge.mesh);
  const BLUE = new THREE.Color(MEMBRANE), GREEN = new THREE.Color(RIM), ink = new THREE.Color();
  const fillGeo = new THREE.BufferGeometry(), fillPos = new Float32Array((ARC_N + 2) * 3), fillIndex = [];
  fillGeo.setAttribute('position', new THREE.BufferAttribute(fillPos, 3).setUsage(THREE.DynamicDrawUsage));
  for (let a = 0; a < ARC_N; a++) fillIndex.push(0, a + 1, a + 2);
  fillGeo.setIndex(fillIndex);
  const fill = new THREE.Mesh(fillGeo, new THREE.MeshBasicMaterial({ color: LUMEN, side: THREE.DoubleSide, transparent: true }));
  fill.renderOrder = 7; fill.frustumCulled = false;
  group.add(fill);
  // circles (ax, ay, ar) and (bx, by, br), which touch or overlap; z: how far towards the viewer the picture lies;
  // K: how sharp the join between them is (large: two separate circles); mixed: how far the first has taken the colour of the second
  const shapeFused = (ax, ay, ar, bx, by, br, z, K, mixed) => {
    const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy);
    // a point inside both circles: every part of the outline can be seen from it
    const along = d > 0.02 ? Math.min(Math.max((d * d + ar * ar - br * br) / (2 * d), 0), d) / d : 0.5;
    const mx = ax + dx * along, my = ay + dy * along;
    const reach = (cx, cy, r, ux, uy) => { const b = (cx - mx) * ux + (cy - my) * uy, q = b * b - ((cx - mx) * (cx - mx) + (cy - my) * (cy - my) - r * r); return b + Math.sqrt(Math.max(q, 0)); };
    fillPos[0] = mx; fillPos[1] = my; fillPos[2] = z;
    for (let a = 0, o = 0; a <= ARC_N; a++) {
      const ang = (a / ARC_N) * Math.PI * 2, ux = Math.cos(ang), uy = Math.sin(ang);
      const r1 = reach(ax, ay, ar, ux, uy), r2 = reach(bx, by, br, ux, uy);
      const r = Math.max(r1, r2) + Math.log(1 + Math.exp(-K * Math.abs(r1 - r2))) / K;      // the larger, with the corner between them rounded off
      fillPos[(a + 1) * 3] = mx + ux * r; fillPos[(a + 1) * 3 + 1] = my + uy * r; fillPos[(a + 1) * 3 + 2] = z;
      const rin = Math.max(r - BAND, 0);
      // blue where the outline belongs to the autophagosome, green where it belongs to the lysosome, blended across the join
      const mine = 1 / (1 + Math.exp(-Math.min(K, 30) * (r1 - r2)));
      ink.copy(GREEN).lerp(BLUE, mine * (1 - mixed));
      edge.col[o] = edge.col[o + 3] = ink.r; edge.col[o + 1] = edge.col[o + 4] = ink.g; edge.col[o + 2] = edge.col[o + 5] = ink.b;
      edge.pos[o++] = mx + ux * rin; edge.pos[o++] = my + uy * rin; edge.pos[o++] = z + 0.004;
      edge.pos[o++] = mx + ux * r; edge.pos[o++] = my + uy * r; edge.pos[o++] = z + 0.004;
    }
    fillGeo.attributes.position.needsUpdate = true;
    edge.geo.attributes.position.needsUpdate = true;
    edge.geo.attributes.color.needsUpdate = true;
  };

  // enzymes from the lysosome, and the building blocks that are left at the end
  const ENZ_N = 10, BLOCK_N = 12;
  const enzymes = Array.from({ length: ENZ_N }, () => add(new THREE.SphereGeometry(0.05, 10, 8), solid(0x15604f)));
  const ENZ_TO = enzymes.map((_, k) => { const a = k * 2.4, r = 0.3 + 0.2 * ((k * 7) % 5) / 5; return new V3(Math.cos(a) * r, Math.sin(a) * r, 0.1); });
  const blocks = Array.from({ length: BLOCK_N }, (_, k) => add(new THREE.SphereGeometry(0.06, 10, 8), solid([0xffd84a, 0xf2a03d, 0xfff2a8][k % 3])));
  const BLOCK_TO = blocks.map((_, k) => { const a = (k / BLOCK_N) * Math.PI * 2 + 0.3, r = 1.3 + 0.4 * ((k * 5) % 4) / 4; return new V3(Math.cos(a) * r, Math.sin(a) * r * 0.85, 0.1); });

  const markers = { whole: marker(), mito: marker(), pinch: marker(), tag: marker(), cup: marker(), auto: marker(), lys: marker(), fused: marker(), enzyme: marker(), block: marker() };

  const p = new V3();
  function update(i, t, time) {
    let damaged = 1, split = 1, tagged = 1, grown = 0, moved = 0, fused = 0, joined = 0, flowed = 0, entered = 0, unwrapped = 0, eaten = 0, freed = 0;
    if (i >= 2) grown = 1;
    if (i >= 3) moved = 1;
    if (i >= 4) { fused = joined = flowed = entered = unwrapped = 1; eaten = 0.55; }
    if (i === 0) { damaged = ease(seg(t, 0.1, 0.32)); split = ease(seg(t, 0.38, 0.62)); tagged = seg(t, 0.66, 0.97); }
    else if (i === 1) grown = ease(seg(t, 0.06, 0.94));
    else if (i === 2) moved = ease(seg(t, 0.18, 0.92));
    else if (i === 3) { fused = ease(seg(t, 0.04, 0.4)); joined = ease(seg(t, 0.22, 0.68)); flowed = seg(t, 0.1, 0.6); entered = seg(t, 0.5, 0.85); unwrapped = ease(seg(t, 0.66, 0.9)); eaten = 0.55 * ease(seg(t, 0.8, 1)); }
    else if (i === 4) { eaten = 0.55 + 0.45 * ease(seg(t, 0, 0.45)); freed = seg(t, 0.15, 0.95); }

    // where things are: the damaged part drops away from the rest, is carried to the lysosome, and ends in the middle of the fused body
    // The sac starts short and nearly flat, at one side; as it lengthens it curls round until its edges meet.
    const bend = OUT_R * (1 + 1.2 * (1 - grown) * (1 - grown)), span = Math.min((Math.PI * OUT_R * (0.1 + 0.9 * grown)) / bend, Math.PI);
    const lift = FRONT * Math.max(moved, i >= 2 ? 0 : 0);        // once it nears the lysosome it lies in front of the lysosome's cut face
    const px = mix(DOCK * moved, FUSED_X, joined), py = mix(PART_Y0 * (1 - split), LYS.y * moved, moved), pz = (LYS.z + FRONT) * moved + lift * 0;
    pod.position.set(px, py, pz);
    rest.g.position.set(0, mix(REST_Y0, REST_Y1, split), 0);
    rest.g.visible = i <= 2;
    const restFade = i === 2 ? 1 - seg(t, 0.2, 0.6) : 1;          // the view follows the autophagosome; the rest is no longer needed
    rest.shell.material.opacity = 0.5 * restFade;
    rest.cristae.forEach((m) => { m.visible = restFade > 0.5; });

    // the damaged part: it dulls, its cristae fall out of order, and at the end it is broken down
    const size = 1 - eaten;
    part.g.visible = size > 0.03;
    part.g.scale.setScalar(size * (1 + 0.08 * damaged));
    part.shell.material.color.copy(HEALTHY).lerp(DAMAGED, damaged);
    part.cristae.forEach((m, k) => {
      m.material.color.copy(FOLD).lerp(FOLD_BAD, damaged);
      m.rotation.z = damaged * (k - 1) * 0.55 + (i === 0 ? 0.05 * Math.sin(time * 22 + k) * Math.sin(Math.PI * seg(t, 0.1, 0.32)) : 0);
      m.scale.setScalar(1 - 0.25 * damaged);
    });
    // the ring that pinches it off, round the place where the two parts join
    const squeeze = i === 0 ? seg(t, 0.3, 0.5) : 1;
    pinch.visible = i === 0 && t > 0.28 && split < 0.7;
    pinch.position.set(0, mix(PART_Y0 + PART_HALF, PART_Y0 + PART_HALF + 0.1, split), 0);
    pinch.scale.setScalar(mix(MITO_R + 0.04, 0.06, ease(squeeze)));
    tags.forEach((m, k) => {
      const on = seg(tagged, k / TAG_N, k / TAG_N + 0.15);
      m.visible = on > 0.01 && size > 0.45 && unwrapped < 0.9;
      m.position.copy(TAG_AT[k]).multiplyScalar(size);
      m.scale.setScalar(on * (1 + 0.5 * Math.sin(Math.PI * on)));
    });

    // the membrane: two layers that spread round the damaged part and close. On fusion the outer layer becomes part of
    // the lysosome's membrane, and the inner layer is broken down.
    const there = i >= 1;
    outer.mesh.visible = there && i < 3;
    inner.mesh.visible = there && unwrapped < 0.97;
    tips.forEach((m) => { m.visible = there && span < 3.1; });
    if (there) {
      const born = i === 1 ? ease(seg(t, 0, 0.1)) : 1, cx = bend - OUT_R;
      arc(outer, bend, BAND * born, span, cx);
      arc(inner, bend - GAP, BAND * born * (1 - unwrapped), span, cx);
      tips.forEach((m, k) => {
        const ang = Math.PI + (k ? 1 : -1) * span;
        m.position.set(cx + Math.cos(ang) * (bend - GAP / 2), Math.sin(ang) * (bend - GAP / 2), 0.002);
        m.scale.setScalar(born);
      });
    }
    // its far wall is shown once it has closed
    wall.visible = i >= 2 && fused < 0.6;
    if (wall.visible) { setWall(OUT_R, Math.PI); wall.material.opacity = 0.28 * (i === 2 ? seg(t, 0, 0.15) : 1 - fused / 0.6); }
    // fusion: where the two membranes touch they join, the opening between them widens, and the two round up into one
    edge.mesh.visible = fill.visible = i >= 3;
    if (fill.visible) {
      const settle = i === 4 ? 1 - 0.06 * ease(seg(t, 0.4, 1)) : 1;
      shapeFused(px, py, mix(OUT_R, FUSED_R, joined) * settle, mix(LYS.x, FUSED_X, joined), LYS.y, mix(LYS_R, FUSED_R, joined) * settle, LYS.z + 0.03,
        mix(70, 6, Math.pow(fused, 0.6)), flowed);
      fill.material.opacity = 0.95 * flowed;
    }

    enzymes.forEach((m, k) => {
      const f = ease(seg(entered, k * 0.06, k * 0.06 + 0.45));
      m.visible = i >= 3 && fused > 0.7;
      // they start spread through the old lysosome and close in on the damaged part
      p.set(LYS.x + Math.cos(k * 1.9) * 0.3, LYS.y + Math.sin(k * 1.9) * 0.3, LYS.z + 0.12);
      m.position.copy(p).lerp(p.clone().set(px + ENZ_TO[k].x, py + ENZ_TO[k].y, pz + ENZ_TO[k].z), f);
      m.position.x += 0.015 * Math.sin(time * 3 + k * 2); m.position.y += 0.015 * Math.cos(time * 2.6 + k);
    });
    blocks.forEach((m, k) => {
      const f = ease(seg(freed, k * 0.03, k * 0.03 + 0.6));
      m.visible = i === 4 && f > 0.01;
      p.set(px + Math.cos(k * 2.1) * 0.2, py + Math.sin(k * 2.1) * 0.2, pz);
      m.position.copy(p).lerp(p.clone().set(px + BLOCK_TO[k].x, py + BLOCK_TO[k].y, pz), f);
      m.scale.setScalar(Math.min(f * 4, 1));
    });

    // where the name tags point
    mark(markers.whole, i === 0 || i === 1, MITO_R, rest.g.position.y + 0.2, 0);
    mark(markers.mito, i === 0 && damaged > 0.5, px - MITO_R * size, py - 0.1, pz);
    mark(markers.pinch, pinch.visible, -MITO_R - 0.05, pinch.position.y, 0);
    mark(markers.tag, i === 0 && tagged > 0.3, px + TAG_AT[9].x, py + TAG_AT[9].y, pz + 0.07);
    mark(markers.cup, i === 1 && t > 0.12 && span < 3.0, px - OUT_R, py, pz);
    mark(markers.auto, (i === 1 && span >= 3.0) || i === 2, px, py + OUT_R, pz);
    mark(markers.lys, i === 2 || (i === 3 && fused < 0.5), LYS.x + LYS_R * 0.7, LYS.y - LYS_R * 0.7, LYS.z);
    mark(markers.fused, (i === 3 && joined > 0.6) || (i === 4 && t < 0.4), FUSED_X, LYS.y + FUSED_R, LYS.z);
    mark(markers.enzyme, i === 3 && entered > 0.3 && entered < 1, enzymes[3].position.x, enzymes[3].position.y, enzymes[3].position.z);
    mark(markers.block, i === 4 && freed > 0.4, blocks[2].position.x, blocks[2].position.y, blocks[2].position.z);
  }

  return { group, update, markers };
}
