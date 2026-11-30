"""Reading the parts of an mmCIF file that the molecule builder needs."""
import shlex
import numpy as np


def read(path, het=False):
    """Returns (atoms, entities): atoms is a dict of arrays for model 1 protein atoms; entities maps id -> description."""
    lines = open(path, encoding='utf-8').read().split('\n')
    ents = {}
    i = 0
    cols = None
    rows = []
    while i < len(lines):
        ln = lines[i]
        if ln.startswith('loop_'):
            j = i + 1
            names = []
            while j < len(lines) and lines[j].startswith('_'):
                names.append(lines[j].strip())
                j += 1
            if names and names[0].startswith('_atom_site.'):
                cols = {n.split('.')[1]: k for k, n in enumerate(names)}
                while j < len(lines) and lines[j] and not lines[j].startswith('#'):
                    rows.append(lines[j])
                    j += 1
            elif names and names[0].startswith('_entity.'):
                c = {n.split('.')[1]: k for k, n in enumerate(names)}
                buf = []
                while j < len(lines) and not lines[j].startswith('#'):
                    if lines[j].startswith(';'):
                        # a multi-line text value
                        text = lines[j][1:]
                        j += 1
                        while not lines[j].startswith(';'):
                            text += lines[j]
                            j += 1
                        buf.append(text.strip())
                    else:
                        buf += shlex.split(lines[j])
                    j += 1
                n = len(names)
                for k in range(0, len(buf) - n + 1, n):
                    r = buf[k:k + n]
                    ents[r[c['id']]] = r[c['pdbx_description']]
            i = j
        else:
            i += 1
    out = {k: [] for k in ('name', 'chain', 'entity', 'seq', 'resname', 'xyz')}
    hets = {'het_name': [], 'het_xyz': []}
    model0 = None
    for r in rows:
        f = r.split()
        if f[cols['group_PDB']] != 'ATOM':
            if het and f[cols['label_comp_id']] != 'HOH':
                hets['het_name'].append(f[cols['label_comp_id']])
                hets['het_xyz'].append((float(f[cols['Cartn_x']]), float(f[cols['Cartn_y']]), float(f[cols['Cartn_z']])))
            continue
        m = f[cols['pdbx_PDB_model_num']]
        model0 = model0 or m
        if m != model0:
            continue
        alt = f[cols['label_alt_id']]
        if alt not in ('.', 'A'):
            continue
        if f[cols['type_symbol']] == 'H':
            continue
        out['name'].append(f[cols['label_atom_id']].strip('"'))
        out['chain'].append(f[cols['auth_asym_id']])
        out['entity'].append(f[cols['label_entity_id']])
        out['resname'].append(f[cols['label_comp_id']])
        out['seq'].append(int(f[cols['label_seq_id']]) if f[cols['label_seq_id']] != '.' else -1)
        out['xyz'].append((float(f[cols['Cartn_x']]), float(f[cols['Cartn_y']]), float(f[cols['Cartn_z']])))
    for k in out:
        out[k] = np.array(out[k])
    if het:
        out['het_name'] = np.array(hets['het_name'])
        out['het_xyz'] = np.array(hets['het_xyz']).reshape(-1, 3)
    return out, ents


def helix_axis(a):
    """The direction most of the helices run along (for a membrane protein, the membrane normal), and the helix vectors."""
    ca = a['name'] == 'CA'
    xyz, chain, seq = a['xyz'][ca], a['chain'][ca], a['seq'][ca]
    v = xyz[4:] - xyz[:-4]
    ok = (chain[4:] == chain[:-4]) & (seq[4:] - seq[:-4] == 4)
    d = np.linalg.norm(v, axis=1)
    ok &= (d > 5.6) & (d < 6.8)      # four residues along a helix rise about 6 angstroms
    v = v[ok] / d[ok, None]
    mid = (xyz[4:] + xyz[:-4])[ok] / 2
    w, e = np.linalg.eigh(v.T @ v)
    return e[:, -1], v, mid
