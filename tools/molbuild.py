"""Builds simplified surfaces of real protein structures for the magnified views.

Each protein is turned so the membrane lies flat (y = 0 at its middle, matrix below), blurred to a smooth surface that
keeps its true outline, and coloured by subunit. Output: one binary file read by js/molecules.js.
usage: molbuild.py <folder of .cif files> <output .bin>
"""
import sys, json, colorsys
import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree
from skimage import measure
from molparse import read, helix_axis

VOXEL = 4.0     # angstroms
BLUR = 1.15     # in voxels
LEVEL = 1.6     # atoms per voxel at the surface

# name: file, chains kept (None = all), chains in the membrane, chains on the matrix side, chains that set "left/right",
# base colour, and which chains form each separate mesh
SPEC = [
    dict(name='c1', id='5XTD', mem='ijklmrs', matrix='A', side=('A', -1), color=0x6f8fd6),
    dict(name='c3', id='5XTE', mem='JV', matrix='KLWY', pair=('J', 'V'), color=0x5aa6c8),
    dict(name='c4', id='5Z62', mem='AC', matrix='EF', color=0x4fb3a5),
    dict(name='cytc', id='3ZCF', keep='A', color=0xd45a5a),
    # for the simplified cell of apoptosis: pale, so the colour they are given there shows (switched off, switched on)
    dict(name='caspase9', id='1JXQ', keep='AB', color=0xe4e4e4),
    dict(name='caspase7', id='1F1J', keep='AB', color=0xe4e4e4),
    dict(name='synthase', id='8H9S', drop='J', mem='12345678', matrix='ABCDEF', side=('K', 1), color=0xe08a1e,
         parts={'rotor': '12345678GHI', 'stator': None}, tint={'rotor': 0xc98a2b}, axis_from='12345678'),
]


def unit(v):
    return v / np.linalg.norm(v)


def sel(a, chains):
    return np.isin(a['chain'], list(chains))


def orient(a, s):
    xyz = a['xyz']
    if 'mem' not in s:
        c = xyz.mean(0)
        w, e = np.linalg.eigh(np.cov((xyz - c).T))
        return (xyz - c) @ e[:, ::-1]
    mem = sel(a, s['mem'])
    sub = {k: v[mem] for k, v in a.items()}
    n, _, _ = helix_axis(sub)
    origin = xyz[mem].mean(0)
    if (xyz[sel(a, s['matrix'])].mean(0) - origin) @ n > 0:
        n = -n                                   # matrix side is down
    flat = lambda v: v - np.multiply.outer(v @ n, n)
    if 'pair' in s:
        p, q = s['pair']
        x = unit(flat(xyz[sel(a, q)].mean(0) - xyz[sel(a, p)].mean(0)))
        origin = (xyz[sel(a, p)].mean(0) + xyz[sel(a, q)].mean(0)) / 2
    elif 'side' in s and s['name'] == 'c1':
        # the membrane arm runs along x; the arm in the matrix is at the left end
        r = flat(xyz[mem] - origin)
        w, e = np.linalg.eigh(np.cov(r.T))
        x = unit(flat(e[:, -1]))
        if (xyz[sel(a, s['side'][0])].mean(0) - origin) @ x * s['side'][1] < 0:
            x = -x
    elif 'side' in s:
        x = unit(flat(xyz[sel(a, s['side'][0])].mean(0) - origin)) * s['side'][1]
    else:
        r = flat(xyz - origin)
        w, e = np.linalg.eigh(np.cov(r.T))
        x = unit(flat(e[:, -1]))
    z = np.cross(x, n)
    out = (xyz - origin) @ np.stack([x, n, z], axis=1)
    if 'axis_from' in s:
        # the rotor must turn about the y axis exactly: centre it on its ring
        ring = out[sel(a, s['axis_from'])]
        out[:, 0] -= ring[:, 0].mean()
        out[:, 2] -= ring[:, 2].mean()
    return out


def shade(base, k, n):
    r, g, b = ((base >> 16) & 255) / 255, ((base >> 8) & 255) / 255, (base & 255) / 255
    h, l, sat = colorsys.rgb_to_hls(r, g, b)
    # four shades of the one colour, so neighbouring subunits can be told apart without looking blotchy
    t = ((k * 3) % 4) / 3 if n > 1 else 0.5
    l = min(0.8, max(0.34, l + (t - 0.5) * 0.2))
    h = (h + ((k % 3) - 1) * 0.012) % 1
    return colorsys.hls_to_rgb(h, l, sat)


def surface(xyz, chain, base):
    lo = xyz.min(0) - 4 * VOXEL
    shape = np.ceil((xyz.max(0) - lo) / VOXEL).astype(int) + 4
    grid = np.zeros(shape, dtype=np.float32)
    ijk = np.floor((xyz - lo) / VOXEL).astype(int)
    np.add.at(grid, tuple(ijk.T), 1.0)
    grid = ndimage.gaussian_filter(grid, BLUR)
    v, f, _, _ = measure.marching_cubes(grid, LEVEL)
    # shade the hollows: a point with a lot of protein around it is in a groove, so it is drawn darker
    wide = ndimage.gaussian_filter(grid, 3.0)
    around = ndimage.map_coordinates(wide, v.T, order=1)
    lo_, hi_ = np.percentile(around, [15, 92])
    hollow = np.clip((around - lo_) / (hi_ - lo_), 0, 1)
    v = v * VOXEL + lo + VOXEL / 2
    # drop specks: keep pieces that are a fair share of the largest
    names = sorted(set(chain))
    col = np.array([shade(base, k, len(names)) for k in range(len(names))])
    index = {c: k for k, c in enumerate(names)}
    _, near = cKDTree(xyz).query(v)
    colors = col[[index[c] for c in chain[near]]]
    colors = colors * np.where(hollow > 0.66, 0.8, 1.05)[:, None]     # one flat step, to suit the cartoon shading
    colors = np.clip(colors, 0, 1)
    return v, f, colors


chunks, header, off = [], {}, 0


def put(arr):
    global off
    b = arr.tobytes()
    pad = (-len(b)) % 4
    chunks.append(b + b'\0' * pad)
    at = off
    off += len(b) + pad
    return at


for s in SPEC:
    a, ents = read(f"{sys.argv[1]}/{s['id']}.cif")
    keep = np.ones(len(a['xyz']), bool)
    if 'keep' in s:
        keep = sel(a, s['keep'])
    if 'drop' in s:
        keep = ~sel(a, s['drop'])
    a = {k: v[keep] for k, v in a.items()}
    xyz = orient(a, s)
    parts = s.get('parts', {s['name']: None})
    used = np.zeros(len(xyz), bool)
    for name, chains in parts.items():
        m = sel(a, chains) if chains else ~used
        used |= m
        v, f, colors = surface(xyz[m], a['chain'][m], s.get('tint', {}).get(name, s['color']))
        q = np.round(v * 8).astype(np.int16)          # eighths of an angstrom
        header[name] = dict(source=s['id'], verts=len(v), tris=len(f),
                            pos=put(q), col=put(np.round(colors * 255).astype(np.uint8)),
                            idx=put(f.astype(np.uint32)),
                            box=[[round(float(x), 1) for x in v.min(0)], [round(float(x), 1) for x in v.max(0)]])
        print(name, s['id'], len(v), 'verts', len(f), 'tris', 'box', header[name]['box'])

h = json.dumps(dict(unit=0.125, meshes=header)).encode()
h += b' ' * ((-len(h)) % 4)
with open(sys.argv[2], 'wb') as out:
    out.write(np.array([len(h)], dtype=np.uint32).tobytes())
    out.write(h)
    for c in chunks:
        out.write(c)
print('bytes', 4 + len(h) + off)
