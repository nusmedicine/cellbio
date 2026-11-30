"""Cut-through slices of membrane proteins, for the flat magnified views.

Each protein is turned so the membrane lies flat (y = 0 in its middle, outside the cell up), then a thin slab through
its pore or pocket is flattened into a picture of how much protein lies at each point. The page draws the outline from
that picture, so the real pore shows as a gap. Two states of one protein are laid over each other so the page can
change one into the other.
usage: molslice.py <folder of .cif files> <output .bin or ''> <preview .png>
"""
import sys, json
import numpy as np
from scipy import ndimage
from molparse import read, helix_axis

PX = 1.5          # angstroms per pixel
W, H = 96, 144    # pixels: 144 x 216 angstroms
BLUR = 1.5        # pixels


def unit(v):
    return v / np.linalg.norm(v)


def res(a, chain, lo, hi):
    return (a['chain'] == chain) & (a['seq'] >= lo) & (a['seq'] <= hi)


def kabsch(P, Q):
    """Rotation and shift taking points P onto Q."""
    pc, qc = P.mean(0), Q.mean(0)
    u, s, vt = np.linalg.svd((P - pc).T @ (Q - qc))
    d = np.sign(np.linalg.det(u @ vt))
    R = u @ np.diag([1, 1, d]) @ vt
    return R, pc, qc


def align(x, y):
    """Pairs of positions (i, j) where sequences x and y line up (plain global alignment, scored by identity)."""
    n, m = len(x), len(y)
    eq = (np.array(x)[:, None] == np.array(y)[None, :])
    S = np.zeros((n + 1, m + 1), dtype=np.int32)
    S[:, 0] = -np.arange(n + 1)
    S[0, :] = -np.arange(m + 1)
    for i in range(1, n + 1):
        diag = S[i - 1, :-1] + np.where(eq[i - 1], 3, -1)
        up = S[i - 1, 1:] - 2
        row = np.maximum(diag, up)
        # gaps along the row have to be done in order
        prev = S[i, 0]
        for j in range(1, m + 1):
            prev = max(row[j - 1], prev - 2)
            S[i, j] = prev
    pairs, i, j = [], n, m
    while i > 0 and j > 0:
        if S[i, j] == S[i - 1, j - 1] + (3 if eq[i - 1, j - 1] else -1):
            if eq[i - 1, j - 1]:
                pairs.append((i - 1, j - 1))
            i, j = i - 1, j - 1
        elif S[i, j] == S[i - 1, j] - 2:
            i -= 1
        else:
            j -= 1
    return pairs[::-1]


def frame(a, s):
    """Coordinates with y along the membrane normal (outside up) and the origin in the middle of the membrane."""
    xyz = a['xyz']
    tm = res(a, s['chain'], *s.get('tm', (-9, 99999)))
    if s.get('all_chains'):
        lo, hi = s.get('tm', (-9, 99999))
        tm = (a['seq'] >= lo) & (a['seq'] <= hi)
    n, v, mid = helix_axis({k: a[k][tm] for k in ('name', 'chain', 'seq', 'xyz')})
    al = np.abs(v @ n) > 0.9
    origin = mid[al].mean(0)
    # Settle it in the middle of the membrane: the 30 angstrom band with the most oily residues and the fewest charged ones
    ca = tm & (a['name'] == 'CA') if s.get('all_chains') else (a['chain'] == s['chain']) & (a['name'] == 'CA')
    h = (xyz[ca] - origin) @ n
    oily = np.isin(a['resname'][ca], ['LEU', 'ILE', 'VAL', 'PHE', 'MET', 'TRP', 'ALA'])
    charged = np.isin(a['resname'][ca], ['ASP', 'GLU', 'LYS', 'ARG'])
    shifts = np.arange(-25, 26)
    score = [(oily & (np.abs(h - c) < 15)).sum() - 3 * (charged & (np.abs(h - c) < 15)).sum() for c in shifts]
    best = shifts[int(np.argmax(score))]
    print(f"  {s['name']}: membrane middle moved {best} A along the normal")
    origin = origin + best * n
    inside = xyz[res(a, s['chain'], *s['inside'])].mean(0) if 'inside' in s else None
    if 'inside_chain' in s:
        inside = xyz[a['chain'] == s['inside_chain']].mean(0)
    outside = xyz[res(a, s['chain'], *s['outside'])].mean(0) if 'outside' in s else None
    if s.get('tail_inside') and ((xyz - origin) @ n).max() > -((xyz - origin) @ n).min():
        n = -n
    if inside is not None and (inside - origin) @ n > 0:
        n = -n
    if outside is not None and (outside - origin) @ n < 0:
        n = -n
    if 'through' in s:
        origin = origin + np.cross(n, np.cross(s['through'](a) - origin, n))   # move the origin sideways onto the pore
    flat = lambda p: p - np.multiply.outer(p @ n, n)
    x = unit(flat(s['toward'](a) - origin)) if 'toward' in s else unit(flat(np.array([1.0, 0.3, 0.2])))
    z = np.cross(x, n)
    M = np.stack([x, n, z], axis=1)
    return origin, M


def picture(p, half):
    """Protein within `half` angstroms of the plane z = 0, flattened, blurred."""
    m = np.abs(p[:, 2]) < half
    img = np.zeros((H, W), dtype=np.float32)
    i = np.floor(p[m, 0] / PX + W / 2).astype(int)
    j = np.floor(p[m, 1] / PX + H / 2).astype(int)
    ok = (i >= 0) & (i < W) & (j >= 0) & (j < H)
    np.add.at(img, (j[ok], i[ok]), 1.0)
    return ndimage.gaussian_filter(img, BLUR) / (0.055 * PX * PX * 2 * half)     # about 1 inside solid protein


def layers(p, half, whole=False):
    """The cut face, and behind it the rest of the protein: how much of it there is, and how near the viewer it comes."""
    # whole: nothing is cut off; the protein is seen entire, from in front
    cut = np.zeros((H, W), dtype=np.float32) if whole else picture(p, half)
    m = np.ones(len(p), bool) if whole else p[:, 2] < half
    i = np.floor(p[m, 0] / PX + W / 2).astype(int)
    j = np.floor(p[m, 1] / PX + H / 2).astype(int)
    ok = (i >= 0) & (i < W) & (j >= 0) & (j < H)
    i, j, z = i[ok], j[ok], p[m, 2][ok]
    count = np.zeros((H, W), dtype=np.float32)
    np.add.at(count, (j, i), 1.0)
    cover = ndimage.gaussian_filter(count, BLUR) / (0.055 * PX * PX * 14)        # about 1 where it is 14 angstroms deep or more
    near = np.full((H, W), -60.0, dtype=np.float32)
    np.maximum.at(near, (j, i), z)
    near = ndimage.grey_dilation(near, size=3)
    has = (near > -59).astype(np.float32)
    depth = ndimage.gaussian_filter(np.where(near > -59, near, 0) * 1.0, 1.2) / np.maximum(ndimage.gaussian_filter(has, 1.2), 1e-3)
    if whole:
        half = float(p[:, 2].max())
    depth = np.clip((depth + 45) / (45 + half), 0, 1)                             # 0 far behind, 1 at the cut
    return np.stack([np.clip(cut / 1.5, 0, 1), np.clip(cover, 0, 1), depth, np.ones_like(cut)], axis=-1)


def spin(p, deg):
    c, s_ = np.cos(np.radians(deg)), np.sin(np.radians(deg))
    return p @ np.array([[c, 0, -s_], [0, 1, 0], [s_, 0, c]])


def best_spin(p, half):
    """The turn about the membrane normal that leaves the middle of the slice emptiest: the cut that shows the pore best."""
    best = None
    for deg in range(0, 180, 6):
        img = picture(spin(p, deg), half)
        core = img[H // 2 - 10:H // 2 + 10, W // 2 - 3:W // 2 + 3].mean()
        if best is None or core < best[0]:
            best = (core, deg)
    return best[1]


def ion(names):
    def f(a):
        return a['het_xyz'][np.isin(a['het_name'], names)].mean(0)
    return f


def centre(chain, lo, hi):
    return lambda a: a['xyz'][res(a, chain, lo, hi)].mean(0)


# name: states (file, chain to keep or None for all), how to orient the first state, slab half-thickness, spin
SPEC = [
    dict(name='channel', states=[('5VB2', None), ('5VB8', None)], chain='A', tm=(1, 215), all_chains=True, tail_inside=True, floor=-34, toward=centre('A', 130, 220), through=lambda a: a['xyz'][(a['seq'] >= 1) & (a['seq'] <= 215)].mean(0), half=4),
    dict(name='aquaporin', states=[('4CSK', 'A')], chain='A', inside=(1, 12), half=4, scan=True),
    dict(name='carrier', states=[('4ZWC', 'A'), ('4PYP', 'A')], chain='A', inside=(210, 262), toward=centre('A', 275, 450), through=lambda a: a['xyz'][a['chain'] == 'A'].mean(0), half=4),
    dict(name='pump', states=[('3WGV', 'ABG'), ('2ZXE', 'ABG')], chain='A', tm=(760, 1000), inside=(380, 590), toward=centre('A', 380, 590), half=10, keep_x=True, report=True, first_ions=['NA'], second_ions=['K']),
    dict(name='cotransporter', states=[('7WMV', 'A'), ('7SLA', 'A')], chain='A', outside=(20, 30), half=4, scan=True),
]


def load(folder, id, keep):
    a, _ = read(f'{folder}/{id}.cif', het=True)
    if keep:
        m = np.isin(a['chain'], list(keep))
        for k in ('name', 'chain', 'entity', 'seq', 'resname', 'xyz'):
            a[k] = a[k][m]
        # ions and other bound molecules: only those that belong to the chains kept
        if len(a['het_xyz']):
            from scipy.spatial import cKDTree
            d, _ = cKDTree(a['xyz']).query(a['het_xyz'])
            a['het_name'], a['het_xyz'] = a['het_name'][d < 5], a['het_xyz'][d < 5]
    return a


def build(folder):
    out = {}
    for s in SPEC:
        pics = []
        ref = None
        for n, (id, keep) in enumerate(s['states']):
            a = load(folder, id, keep)
            if n == 0:
                if 'first_ions' in s:
                    s = dict(s, through=ion(s['first_ions']))
                origin, M = frame(a, s)
                p = (a['xyz'] - origin) @ M
                deg = best_spin(p, s['half']) if s.get('scan') else 0
                deg += s.get('turn', 0)
                p = spin(p, deg)
                shift = np.zeros(3)
                if not s.get('keep_x'):
                    # slide it sideways so its pore or pocket is on the line the molecules travel along (x = 0)
                    img = picture(p, s['half'])
                    cols = ndimage.gaussian_filter1d(img[H // 2 - 9:H // 2 + 9].mean(0), 1.5)
                    lo, hi = W // 2 - 9, W // 2 + 10
                    dx = (lo + int(np.argmin(cols[lo:hi])) + 0.5 - W / 2) * PX
                    print(f"  {s['name']}: pore found {dx:.0f} A from the middle")
                    shift = np.array([dx, 0, 0])
                    p = p - shift
                T = (lambda origin, M, deg, shift: lambda q: spin((q - origin) @ M, deg) - shift)(origin, M, deg, shift)
                ca = (a['name'] == 'CA') & (a['chain'] == s['chain'])
                ref = dict(names=list(a['resname'][ca]), seq=a['seq'][ca], xyz=p[ca])
            else:
                ca = (a['name'] == 'CA') & (a['chain'] == s['chain'])
                lo, hi = s.get('tm', (-9, 99999))
                pairs = [(i, j) for i, j in align(list(a['resname'][ca]), ref['names']) if lo <= ref['seq'][j] <= hi]
                P = a['xyz'][ca][[i for i, _ in pairs]]
                Q = ref['xyz'][[j for _, j in pairs]]
                common = pairs
                R, pc, qc = kabsch(P, Q)
                p = (a['xyz'] - pc) @ R + qc
                T = (lambda R, pc, qc: lambda q: (q - pc) @ R + qc)(R, pc, qc)
                print(f"  {id} laid over the first state using {len(common)} residues, rms {np.sqrt((((P - pc) @ R + qc - Q) ** 2).sum(1).mean()):.1f} A")
            p = p + np.array([0, s.get('lift', 0), s.get('z', 0)])
            if s.get('report'):
                for comp in sorted(set(a['het_name'])):
                    q = T(a['het_xyz'][a['het_name'] == comp])
                    print(f"    {id} {comp:4} x{len(q):<3} at", np.round(q.mean(0)), ' each:', [tuple(np.round(r).astype(int)) for r in q[:4]] if len(q) <= 4 else '')
                ca = (a['name'] == 'CA') & (a['chain'] == s['chain'])
                names = list(a['resname'][ca])
                for k in range(len(names) - 4):
                    if names[k:k + 5] == ['ASP', 'LYS', 'THR', 'GLY', 'THR']:
                        print(f"    {id} phosphorylated aspartate at", np.round(T(a['xyz'][ca][k:k + 1])[0]))
            if 'floor' in s:
                p = p[p[:, 1] > s['floor']]          # leave off a tail that is there only to help the crystal form
            pics.append(layers(p, s['half']))
            print(s['name'], id, 'extent y %.0f..%.0f' % (p[:, 1].min(), p[:, 1].max()))
        out[s['name']] = pics
    out.update(receptor(folder))
    out.update(apoptosome(folder))
    out.update(apoptosis_parts(folder))
    out.update(ribosome_on_er(folder))
    out.update(secretion_parts(folder))
    return out


def apoptosome(folder):
    """One arm of the apoptosome wheel, seen along the wheel's axis, with the outward direction up."""
    a = load(folder, '3JBT', None)
    arms = 'ACEGIKM'
    cents = np.array([a['xyz'][a['chain'] == c].mean(0) for c in arms])
    centre = cents.mean(0)
    w, e = np.linalg.eigh(np.cov((cents - centre).T))
    z = e[:, 0]                                         # the axis of the wheel
    y = unit(cents[0] - centre - ((cents[0] - centre) @ z) * z)
    x = np.cross(y, z)
    M = np.stack([x, y, z], axis=1)
    arm = (a['xyz'][a['chain'] == 'A'] - cents[0]) @ M
    cyts = np.array([a['xyz'][a['chain'] == c].mean(0) for c in 'BDFHJLN'])
    mine = cyts[np.argmin(np.linalg.norm(cyts - cents[0], axis=1))]
    print('apoptosome: arm centre %.0f A from the axis; arm spans x %.0f..%.0f y %.0f..%.0f; its cytochrome c at' % (np.linalg.norm(cents[0] - centre), arm[:, 0].min(), arm[:, 0].max(), arm[:, 1].min(), arm[:, 1].max()), np.round((mine - cents[0]) @ M), '; whole wheel radius %.0f' % np.linalg.norm((a['xyz'] - centre) - np.outer((a['xyz'] - centre) @ z, z), axis=1).max())
    return {'apaf': [layers(arm, 0, whole=True)]}


def apoptosis_parts(folder):
    """Caspase-9 as the pair it works as, and a guard protein (Bcl-xL) with a signal protein's helix (Bim) in its groove."""
    out = {}
    # the two caspases of a working pair, each drawn where it sits in the pair: x runs from one to the other
    a = load(folder, '1JXQ', 'AB')
    ca, cb = a['xyz'][a['chain'] == 'A'].mean(0), a['xyz'][a['chain'] == 'B'].mean(0)
    mid = (ca + cb) / 2
    x = unit(cb - ca)
    rest = (a['xyz'] - mid) - np.outer((a['xyz'] - mid) @ x, x)
    w, e = np.linalg.eigh(np.cov(rest.T))
    y = unit(e[:, -1] - (e[:, -1] @ x) * x)
    M = np.stack([x, y, np.cross(x, y)], axis=1)
    p = (a['xyz'] - mid) @ M
    print('caspase pair: centres %.0f A apart; spans x %.0f..%.0f y %.0f..%.0f' % (np.linalg.norm(cb - ca), p[:, 0].min(), p[:, 0].max(), p[:, 1].min(), p[:, 1].max()))
    out['caspaseA'] = [layers(p[a['chain'] == 'A'], 0, whole=True)]
    out['caspaseB'] = [layers(p[a['chain'] == 'B'], 0, whole=True)]
    # the guard, with the signal's helix lying along the top of it
    b = load(folder, '3FDL', 'AB')
    G, S_ = b['chain'] == 'A', b['chain'] == 'B'
    gc = b['xyz'][G].mean(0)
    y = unit(b['xyz'][S_].mean(0) - gc)
    sig = b['xyz'][S_] - b['xyz'][S_].mean(0)
    w, e = np.linalg.eigh(np.cov(sig.T))
    x = unit(e[:, -1] - (e[:, -1] @ y) * y)
    M = np.stack([x, y, np.cross(x, y)], axis=1)
    q = (b['xyz'] - gc) @ M
    print('guard spans x %.0f..%.0f y %.0f..%.0f; signal helix x %.0f..%.0f y %.0f..%.0f' % (q[G, 0].min(), q[G, 0].max(), q[G, 1].min(), q[G, 1].max(), q[S_, 0].min(), q[S_, 0].max(), q[S_, 1].min(), q[S_, 1].max()))
    out['guard'] = [layers(q[G], 0, whole=True)]
    # cytochrome c, whole
    cy = load(folder, '3ZCF', 'A')
    pc = cy['xyz'] - cy['xyz'].mean(0)
    w, e = np.linalg.eigh(np.cov(pc.T))
    out['cytc'] = [layers(pc @ e[:, ::-1], 0, whole=True)]
    # BAX as it is once switched on: two of them locked together (the "core dimer"), seen edge-on with the flat oily
    # face, which is thought to lie on the membrane, downwards. The file's chains also carry a fluorescent protein,
    # fused on to help the crystal form: only the BAX part (the last 68 residues) is used.
    c = load(folder, '4BDU', None)
    bax = c['seq'] >= 236
    cents = {ch: c['xyz'][bax & (c['chain'] == ch)].mean(0) for ch in 'ABCD'}
    mate = min('BCD', key=lambda ch: np.linalg.norm(cents[ch] - cents['A']))
    m = bax & np.isin(c['chain'], ['A', mate])
    pts = c['xyz'][m] - c['xyz'][m].mean(0)
    w, e = np.linalg.eigh(np.cov(pts.T))
    x, n = e[:, 2], e[:, 0]
    ca = c['name'][m] == 'CA'
    oily = np.isin(c['resname'][m][ca], ['LEU', 'ILE', 'VAL', 'PHE', 'MET', 'TRP', 'ALA', 'TYR'])
    h = pts[ca] @ n
    if h[oily].mean() > h[~oily].mean():
        n = -n                                        # oily face down
    M = np.stack([x, n, np.cross(x, n)], axis=1)
    d = pts @ M
    print('BAX core dimer: chains A and %s, %.0f A apart; spans x %.0f..%.0f y %.0f..%.0f; oily side offset %.1f A' % (mate, np.linalg.norm(cents[mate] - cents['A']), d[:, 0].min(), d[:, 0].max(), d[:, 1].min(), d[:, 1].max(), abs(h[oily].mean() - h[~oily].mean())))
    out['bax'] = [layers(d, 0, whole=True)]
    out['signal'] = [layers(q[S_], 0, whole=True)]
    return out


META = {}      # for pictures on a grid of their own: angstroms per pixel, and how far up the picture's middle is


def ribosome_on_er(folder):
    """A ribosome making a protein on the ER membrane, cut down the middle, with the channel it sits on (Sec61)."""
    global PX, W, H
    a, ents = read(f'{folder}/3J7R.cif')
    sec_ents = [e for e, d in ents.items() if 'sec61' in d.lower()]
    sec = np.isin(a['entity'], sec_ents)
    chains = sorted(set(a['chain'][sec]), key=lambda c: -(a['chain'] == c).sum())
    alpha = a['chain'] == chains[0]
    n, v, mid = helix_axis({k: a[k][alpha] for k in ('name', 'chain', 'seq', 'xyz')})
    origin = mid[np.abs(v @ n) > 0.9].mean(0)
    if (a['xyz'][~sec].mean(0) - origin) @ n < 0:
        n = -n                                      # the ribosome, in the cytosol, is up
    rna = np.isin(a['resname'], ['A', 'C', 'G', 'U']) & (a['name'] == 'P')
    sizes = {c: int(((a['chain'] == c) & rna).sum()) for c in set(a['chain'][rna])}
    big, small = sorted(sizes, key=sizes.get, reverse=True)[:2]
    to_small = a['xyz'][a['chain'] == small].mean(0) - origin
    x = unit(to_small - (to_small @ n) * n)
    M = np.stack([x, n, np.cross(x, n)], axis=1)
    p = (a['xyz'] - origin) @ M
    print('ribosome on the ER: Sec61 chains', chains, '; ribosome spans x %.0f..%.0f y %.0f..%.0f; small subunit centre' % (p[~sec, 0].min(), p[~sec, 0].max(), p[~sec, 1].min(), p[~sec, 1].max()), np.round(to_small @ M))
    old = (PX, W, H)
    PX, W, H = 3.0, 128, 128
    lift = 150.0
    META['ribosomeCut'] = dict(px=PX, lift=lift)
    META['sec61'] = dict(px=PX, lift=lift)
    down = np.array([0, lift, 0])
    out = {'ribosomeCut': [layers(p[~sec] - down, 9)], 'sec61': [layers(p[sec] - down, 9)]}
    PX, W, H = old
    return out


def secretion_parts(folder):
    """For the close-ups of secretion: a tubulin pair with a kinesin head on it, and the SNARE bundle as its two sides."""
    out = {}
    # tubulin and kinesin, from a structure of a kinesin head bound to a tubulin pair. x runs along the microtubule
    # towards its plus end (alpha to beta); the kinesin is on top. Each is drawn about its own middle.
    a = load(folder, '4HNA', 'ABK')
    T, K = np.isin(a['chain'], ['A', 'B']), a['chain'] == 'K'
    ca, cb = a['xyz'][a['chain'] == 'A'].mean(0), a['xyz'][a['chain'] == 'B'].mean(0)
    x = unit(cb - ca)
    tc, kc = a['xyz'][T].mean(0), a['xyz'][K].mean(0)
    y = unit((kc - tc) - ((kc - tc) @ x) * x)
    M = np.stack([x, y, np.cross(x, y)], axis=1)
    t, k = (a['xyz'][T] - tc) @ M, (a['xyz'][K] - kc) @ M
    off = (kc - tc) @ M
    print('tubulin pair: %.0f A between its halves, spans x %.0f..%.0f y %.0f..%.0f; kinesin head spans x %.0f..%.0f y %.0f..%.0f, its middle at' % (np.linalg.norm(cb - ca), t[:, 0].min(), t[:, 0].max(), t[:, 1].min(), t[:, 1].max(), k[:, 0].min(), k[:, 0].max(), k[:, 1].min(), k[:, 1].max()), np.round(off))
    out['tubulin'] = [layers(t, 0, whole=True)]
    out['kinesinHead'] = [layers(k, 0, whole=True)]
    META['kinesinHead'] = dict(dx=float(off[0]), dy=float(off[1]))
    # the SNARE bundle: x along it, towards the ends that are anchored in the membranes; the strand from the vesicle on top
    b = load(folder, '1SFC', 'ABCD')
    V, Tm = b['chain'] == 'A', np.isin(b['chain'], ['B', 'C', 'D'])
    syn = b['chain'] == 'B'
    order = np.argsort(b['seq'][syn])
    pts = b['xyz'][syn][order]
    x = unit(pts[-80:].mean(0) - pts[:80].mean(0))
    c = b['xyz'].mean(0)
    up = b['xyz'][V].mean(0) - b['xyz'][Tm].mean(0)
    y = unit(up - (up @ x) * x)
    M = np.stack([x, y, np.cross(x, y)], axis=1)
    q = (b['xyz'] - c) @ M
    print('SNARE bundle spans x %.0f..%.0f; vesicle strand y %.0f..%.0f; membrane strands y %.0f..%.0f' % (q[:, 0].min(), q[:, 0].max(), q[V, 1].min(), q[V, 1].max(), q[Tm, 1].min(), q[Tm, 1].max()))
    out['snareV'] = [layers(q[V], 0, whole=True)]
    out['snareT'] = [layers(q[Tm], 0, whole=True)]
    return out


LIFT = 46.0   # the G protein hangs far below the membrane: its picture is centred this far down


def receptor(folder):
    """A receptor at rest and active, and the G protein that docks under the active one, all in one frame."""
    a = load(folder, '3SN6', 'RABG')
    s = dict(name='receptor', chain='R', inside_chain='A', toward=lambda a: a['xyz'][a['chain'] == 'B'].mean(0),
             through=lambda a: a['xyz'][a['chain'] == 'R'].mean(0))
    # the receptor's own helices only: its chain also carries a lysozyme, added to help it crystallise
    origin, M = frame(a, s)
    p = (a['xyz'] - origin) @ M
    R = a['chain'] == 'R'
    for comp in sorted(set(a['het_name'])):
        q = (a['het_xyz'][a['het_name'] == comp] - origin) @ M
        print(f"    3SN6 {comp:4} x{len(q):<3} at", np.round(q.mean(0)))
    active = p[R & (p[:, 1] < 30)]
    gprot = p[~R] + np.array([0, LIFT, 0])
    ca = (a['name'] == 'CA') & R
    ref = dict(names=list(a['resname'][ca]), xyz=p[ca])
    b = load(folder, '2RH1', 'A')
    cb = b['name'] == 'CA'
    pairs = [(i, j) for i, j in align(list(b['resname'][cb]), ref['names']) if abs(ref['xyz'][j][1]) < 20]
    P_, Q_ = b['xyz'][cb][[i for i, _ in pairs]], ref['xyz'][[j for _, j in pairs]]
    Rm, pc, qc = kabsch(P_, Q_)
    q = (b['xyz'] - pc) @ Rm + qc
    print(f"  2RH1 laid over the active receptor using {len(pairs)} residues, rms {np.sqrt((((P_ - pc) @ Rm + qc - Q_) ** 2).sum(1).mean()):.1f} A")
    for comp in sorted(set(b['het_name'])):
        h = (b['het_xyz'][b['het_name'] == comp] - pc) @ Rm + qc
        print(f"    2RH1 {comp:4} x{len(h):<3} at", np.round(h.mean(0)))
    resting = q[q[:, 1] > -28]
    print('receptor extents: active y %.0f..%.0f, resting y %.0f..%.0f, G protein y %.0f..%.0f x %.0f..%.0f' % (active[:, 1].min(), active[:, 1].max(), resting[:, 1].min(), resting[:, 1].max(), gprot[:, 1].min() - LIFT, gprot[:, 1].max() - LIFT, gprot[:, 0].min(), gprot[:, 0].max()))
    cut = np.array([0, 0, 10.0])      # the cut is made a little off the middle, so it passes through the pocket the signal binds in
    return {'receptor': [layers(resting + cut, 5), layers(active + cut, 5)], 'gprotein': [layers(gprot + cut, 8)]}


if __name__ == '__main__':
    from PIL import Image
    pics = build(sys.argv[1])
    tiles = []
    for name, states in pics.items():
        for img in states:
            if img.shape[:2] != (H, W):
                continue
            rgb = np.full((H, W, 3), 235, dtype=np.uint8)
            rgb[H // 2 - 13:H // 2 + 13] = (243, 195, 173)            # the membrane, 40 angstroms thick
            rgb[img[..., 1] > 0.15] = (20, 30, 40)
            rgb[img[..., 1] > 0.25] = (60, 110, 140)
            rgb[img[..., 0] * 1.5 > 0.3] = (20, 30, 40)
            rgb[img[..., 0] * 1.5 > 0.47] = (110, 180, 215)
            tiles.append(rgb[::-1][20:124])
    sheet = np.concatenate([np.pad(t, ((2, 2), (2, 2), (0, 0)), constant_values=255) for t in tiles], axis=1)
    Image.fromarray(sheet).resize((sheet.shape[1] * 4, sheet.shape[0] * 4), Image.BILINEAR).save(sys.argv[3])
    if sys.argv[2]:
        head, blobs, off = {}, [], 0
        for name, states in pics.items():
            b = np.round(np.stack(states) * 255).astype(np.uint8).tobytes()
            b += bytes((-len(b)) % 4)
            head[name] = dict(states=len(states), w=int(states[0].shape[1]), h=int(states[0].shape[0]), **META.get(name, {}), at=off, sources=next(([i for i, _ in s['states']] for s in SPEC if s['name'] == name), {'apaf': ['3JBT'], 'caspaseA': ['1JXQ'], 'caspaseB': ['1JXQ'], 'guard': ['3FDL'], 'signal': ['3FDL'], 'bax': ['4BDU'], 'cytc': ['3ZCF'], 'ribosomeCut': ['3J7R'], 'sec61': ['3J7R'], 'tubulin': ['4HNA'], 'kinesinHead': ['4HNA'], 'snareV': ['1SFC'], 'snareT': ['1SFC']}.get(name, ['2RH1', '3SN6'])))
            blobs.append(b)
            off += len(b)
        h = json.dumps(dict(px=PX, full=1.5, lift=LIFT, slices=head)).encode()
        h += b' ' * ((-len(h)) % 4)
        with open(sys.argv[2], 'wb') as out:
            out.write(np.array([len(h)], dtype=np.uint32).tobytes() + h + b''.join(blobs))
        print('bytes', 4 + len(h) + off)
    print('ok')
