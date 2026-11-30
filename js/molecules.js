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
