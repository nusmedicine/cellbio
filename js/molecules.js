// Real protein shapes for the magnified views.
// data/molecules.bin holds simplified surfaces made from Protein Data Bank structures: each protein keeps its true
// outline, is turned so the membrane lies flat (y = 0 at the middle of the membrane) and is coloured by subunit.
// Sources: 5XTD (complex I), 5XTE (complex III), 5Z62 (complex IV), 3ZCF (cytochrome c), 8H9S (ATP synthase); all human.
import * as THREE from 'three';

const buf = await (await fetch('data/molecules.bin')).arrayBuffer();
const headLen = new Uint32Array(buf, 0, 1)[0];
const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, headLen)));
const base = 4 + headLen;

export const ANGSTROM = 1 / 200;   // how large the proteins are drawn: scene units per angstrom, the same for all of them

// The surface of one protein, in scene units.
export function moleculeGeometry(name, scale = ANGSTROM) {
  const m = head.meshes[name];
  const q = new Int16Array(buf, base + m.pos, m.verts * 3), c8 = new Uint8Array(buf, base + m.col, m.verts * 3);
  const pos = new Float32Array(m.verts * 3), col = new Float32Array(m.verts * 3), c = new THREE.Color();
  for (let i = 0; i < m.verts; i++) {
    for (let k = 0; k < 3; k++) pos[i * 3 + k] = q[i * 3 + k] * head.unit * scale;
    c.setRGB(c8[i * 3] / 255, c8[i * 3 + 1] / 255, c8[i * 3 + 2] / 255, THREE.SRGBColorSpace);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // marching cubes winds its triangles the other way round from three.js
  const idx = new Uint32Array(buf, base + m.idx, m.tris * 3).slice();
  for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  return geo;
}

// ---------- Cut-through slices, for the flat views ----------
// data/slices.bin holds, for each membrane protein, a picture of how much protein lies at each point of a thin slab cut
// through its pore or pocket (y = 0 in the middle of the membrane, outside the cell up). The outline is drawn from it, so
// the real pore shows as a gap. Some proteins have two pictures, of two real states; the drawing changes from one to the other.
// Sources: 5VB2 and 5VB8 (sodium channel NavAb, shut and open; bacterial), 4CSK (aquaporin-1), 4ZWC and 4PYP (glucose
// carriers GLUT3 open outwards, GLUT1 open inwards), 3WGV and 2ZXE (sodium-potassium pump with sodium, with potassium),
// 7WMV and 7SLA (SGLT1, open outwards and inwards).
const sbuf = await (await fetch('data/slices.bin')).arrayBuffer();
const sLen = new Uint32Array(sbuf, 0, 1)[0];
const sHead = JSON.parse(new TextDecoder().decode(new Uint8Array(sbuf, 4, sLen)));

// A flat drawing of one protein's slice, `perAngstrom` scene units to the angstrom. userData.state(t) sets how far it has
// changed from its first state to its second; userData.fade(a) how strongly it is drawn.
export function sliceMesh(name, color, perAngstrom) {
  const s = sHead.slices[name], n = s.w * s.h;
  const tex = (k) => {
    const t = new THREE.DataTexture(new Uint8Array(sbuf, 4 + sLen + s.at + Math.min(k, s.states - 1) * n, n), s.w, s.h, THREE.RedFormat);
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  };
  const material = new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    uniforms: { a: { value: tex(0) }, b: { value: tex(1) }, t: { value: 0 }, fade: { value: 1 }, fill: { value: new THREE.Color(color) }, edge: { value: new THREE.Color(0x0d1b26) } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D a, b; uniform float t, fade; uniform vec3 fill, edge; varying vec2 vUv;
      void main() {
        float d = mix(texture2D(a, vUv).r, texture2D(b, vUv).r, t) * ${sHead.full.toFixed(2)};
        float w = fwidth(d) * 0.8;
        float body = smoothstep(0.30 - w, 0.30 + w, d), inner = smoothstep(0.47 - w, 0.47 + w, d);
        gl_FragColor = vec4(mix(edge, fill, inner), body * fade);
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(s.w * sHead.px * perAngstrom, s.h * sHead.px * perAngstrom), material);
  m.userData.state = (t) => { material.uniforms.t.value = t; };
  m.userData.fade = (f) => { material.uniforms.fade.value = f; };
  return m;
}
