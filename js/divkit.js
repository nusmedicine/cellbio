// Shared parts for the simplified dividing cells (mitosis and meiosis):
// a membrane that can pinch in two, chromosome threads, spindle fibres and markers for name tags.
import * as THREE from 'three';

const V3 = THREE.Vector3;
export const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const seg = (t, a, b) => Math.min(Math.max((t - a) / (b - a), 0), 1);
export const mix = (a, b, f) => a + (b - a) * f;
// distance from the centromere along an arm, rounded off at the centromere so the two arms meet in a curve, not a corner
export const arm = (a) => Math.sqrt(a * a + 0.012) - 0.1095;

export const DIVISION_COLORS = {
  maternal: 0xe0457b, paternal: 0x3f7fd0, membrane: 0xe8a08a, envelope: 0x8f7fd6,
  centrosome: 0xf2c230, spindle: 0x6fcf97, kinetochore: 0xffe066, ring: 0xff8a3d,
};

// radius of a cell at distance x along its axis: two spheres `shift` either side of the middle, joined by a rounded furrow
export const outline = (x, R, shift, soft) => {
  const ax = Math.abs(x);
  const a = Math.sqrt(Math.max(R * R - (ax - shift) * (ax - shift), 0));
  if (ax >= shift || soft <= 0) return a;
  const b = Math.sqrt(Math.max(R * R - (ax + shift) * (ax + shift), 0));
  const w = 1 - (ax / shift) * (ax / shift), k = soft * w * w;
  const h = Math.max(k - (a - b), 0) / Math.max(k, 1e-6);
  return Math.min(a + h * h * k / 4, R);
};

export function createKit(group, seed = 90210) {
  const C = DIVISION_COLORS;
  const solid = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.45, ...o });
  const add = (geo, material, parent = group) => { const m = new THREE.Mesh(geo, material); parent.add(m); return m; };

  // ---------- Plasma membrane: one smooth surface, which narrows at the middle and pinches into two ----------
  // It divides along its own x axis; turn the mesh to divide along another.
  const CN = 110, CM = 56;
  const cellIndex = [];
  for (let n = 0; n < CN; n++) for (let m = 0; m < CM; m++) {
    const a = n * CM + m, b = n * CM + (m + 1) % CM, c = a + CM, d = b + CM;
    cellIndex.push(a, b, c, b, d, c);
  }
  const cellSurface = () => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array((CN + 1) * CM * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(cellIndex);
    const mesh = add(geo, new THREE.MeshPhysicalMaterial({
      color: C.membrane, transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide, roughness: 0.35, clearcoat: 0.6,
    }));
    mesh.renderOrder = 5;
    mesh.frustumCulled = false;
    const shape = (R, shift, soft) => {
      const reach = shift + R;
      for (let n = 0, o = 0; n <= CN; n++) {
        const x = -reach * Math.cos(Math.PI * n / CN), r = outline(x, R, shift, soft);
        for (let m = 0; m < CM; m++, o += 3) {
          const a = 2 * Math.PI * m / CM;
          pos[o] = x; pos[o + 1] = r * Math.cos(a); pos[o + 2] = r * Math.sin(a);
        }
      }
      geo.attributes.position.needsUpdate = true;
      geo.computeVertexNormals();
    };
    return { mesh, shape };
  };

  const envMat = () => new THREE.MeshPhysicalMaterial({ color: C.envelope, transparent: true, opacity: 0.34, depthWrite: false, roughness: 0.4 });

  // ---------- Threads: a chromatid, or a curved spindle fibre ----------
  const N = 72, M = 8;                 // points along a thread, and round it
  const rand = (() => { let a = seed; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
  // a loose path wandering through one part of the nucleus: how a chromosome lies in interphase
  const tangle = (centre) => {
    const ctrl = Array.from({ length: 12 }, () => {
      let v;
      do { v = new V3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1); } while (v.lengthSq() > 1);
      v.multiplyScalar(1.1).addScaledVector(centre, 0.85);
      if (v.length() > 1.7) v.setLength(1.7);
      return v;
    });
    return new THREE.CatmullRomCurve3(ctrl, false, 'centripetal').getSpacedPoints(N - 1);
  };
  const threadIndex = [];
  for (let n = 0; n < N - 1; n++) for (let m = 0; m < M; m++) {
    const a = n * M + m, b = n * M + (m + 1) % M, c = a + M, d = b + M;
    threadIndex.push(a, b, c, b, d, c);
  }
  // `colours`: the thread can be a different colour along its length (give the material vertexColors)
  const thread = (material, colours = false) => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(N * M * 3), nor = new Float32Array(N * M * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage));
    let col = null;
    if (colours) { col = new Float32Array(N * M * 3); geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage)); }
    geo.setIndex(threadIndex);
    const mesh = add(geo, material);
    mesh.frustumCulled = false;
    return { mesh, geo, pos, nor, col, pts: new Float32Array(N * 3), rad: new Float32Array(N), mid: new V3() };
  };
  // colour point n of a thread
  const paint = (th, n, r, g, b) => { for (let m = 0, o = n * M * 3; m < M; m++, o += 3) { th.col[o] = r; th.col[o + 1] = g; th.col[o + 2] = b; } };
  // wrap a round skin of radius rad[n] about the points pts[n]
  const skin = (th) => {
    const { pts, rad, pos, nor } = th;
    let nx = 0, ny = 0, nz = 1;
    for (let n = 0, o = 0; n < N; n++) {
      const i0 = Math.max(n - 1, 0) * 3, i1 = Math.min(n + 1, N - 1) * 3;
      let tx = pts[i1] - pts[i0], ty = pts[i1 + 1] - pts[i0 + 1], tz = pts[i1 + 2] - pts[i0 + 2];
      const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      const d = nx * tx + ny * ty + nz * tz; nx -= d * tx; ny -= d * ty; nz -= d * tz;
      let nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-4) { nx = -ty; ny = tx; nz = 0; nl = Math.hypot(nx, ny, nz); if (nl < 1e-4) { nx = 1; ny = 0; nz = 0; nl = 1; } }
      nx /= nl; ny /= nl; nz /= nl;
      const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
      const px = pts[n * 3], py = pts[n * 3 + 1], pz = pts[n * 3 + 2], r = rad[n];
      for (let m = 0; m < M; m++, o += 3) {
        const a = 2 * Math.PI * m / M, ca = Math.cos(a), sa = Math.sin(a);
        const ox = ca * nx + sa * bx, oy = ca * ny + sa * by, oz = ca * nz + sa * bz;
        pos[o] = px + r * ox; pos[o + 1] = py + r * oy; pos[o + 2] = pz + r * oz;
        nor[o] = ox; nor[o + 1] = oy; nor[o + 2] = oz;
      }
    }
    th.geo.attributes.position.needsUpdate = true;
    th.geo.attributes.normal.needsUpdate = true;
    if (th.col) th.geo.attributes.color.needsUpdate = true;
  };
  // lay a thread along a smooth curve from a, bending towards b, to e; `grow` (0 to 1) is how much of it is there yet
  const curve = (th, a, b, e, grow, radius = 0.03) => {
    for (let n = 0; n < N; n++) {
      const u = grow * n / (N - 1), v = 1 - u, wa = v * v, wb = 2 * u * v, we = u * u;
      th.pts[n * 3] = wa * a.x + wb * b.x + we * e.x;
      th.pts[n * 3 + 1] = wa * a.y + wb * b.y + we * e.y;
      th.pts[n * 3 + 2] = wa * a.z + wb * b.z + we * e.z;
      th.rad[n] = radius * Math.min((N - 1 - n) / 3, 1);
    }
    skin(th);
  };

  // ---------- Straight spindle fibres, taken from a pool each frame ----------
  // (no depth written: otherwise a faint fibre hides the far wall of the cell behind it and shows as a dark line)
  const beamMat = new THREE.MeshBasicMaterial({ color: C.spindle, transparent: true, opacity: 0.8, depthWrite: false });
  const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 6);
  const Y = new V3(0, 1, 0), along = new V3();
  const beamPool = (count) => {
    const beams = Array.from({ length: count }, () => add(beamGeo, beamMat.clone()));
    let used = 0;
    return {
      start() { used = 0; },
      finish() { for (let k = used; k < beams.length; k++) beams[k].visible = false; },
      beam(a, b, strength, width = 0.03) {
        const m = beams[used++];
        if (!m) return;
        along.subVectors(b, a);
        const len = along.length();
        m.visible = strength > 0.02 && len > 0.02;
        if (!m.visible) return;
        m.position.copy(a).addScaledVector(along, 0.5);
        m.quaternion.setFromUnitVectors(Y, along.normalize());
        m.scale.set(width, len, width);
        m.material.opacity = 0.8 * strength;
      },
    };
  };

  // ---------- Markers for name tags: tiny, at the place each tag should point to ----------
  const markerGeo = new THREE.SphereGeometry(0.001, 4, 3);
  markerGeo.computeBoundingSphere();
  const marker = () => { const m = add(markerGeo, new THREE.MeshBasicMaterial()); m.visible = false; return m; };
  // a tag keeps out of this circle, so its wording does not cover what it names
  const keepOut = (m, x, y, r) => { const k = m.userData.keepOut || (m.userData.keepOut = { at: new V3(), r: 0 }); k.at.set(x, y, 0); k.r = r; };
  const mark = (m, on, x, y, z = 0) => { m.visible = on; if (on) m.position.set(x, y, z); };

  return { solid, add, cellSurface, envMat, N, M, tangle, thread, paint, skin, curve, beamMat, beamPool, marker, keepOut, mark };
}
