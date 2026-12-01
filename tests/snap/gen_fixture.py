#!/usr/bin/env python3
"""Regenerates fixture.json from the library GLBs: snap points (local x/z) and the visible shell box (x/z) of each counter piece.
The shell is the primitive without a material (top slab and body skin). usage: gen_fixture.py <library dir>"""
import json, struct, sys
import numpy as np
lib = sys.argv[1]
FILES = {'counter_small': 'Counter Small', 'counter_medium': 'Counter Medium', 'corner_connector': 'Corner Counter Connector', 'counter_connector': 'Counter Connector'}
def load(p):
    b = open(p, 'rb').read(); jl = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + jl]); rest = b[20 + jl:]
    return j, rest[8:8 + struct.unpack('<I', rest[:4])[0]]
def local(n):
    M = np.eye(4); t = n.get('translation', [0, 0, 0]); x, y, z, w = n.get('rotation', [0, 0, 0, 1])
    R = np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)], [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)], [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])
    M[:3, :3] = R * np.array(n.get('scale', [1, 1, 1])); M[:3, 3] = t; return M
out = {}
for mid, f in FILES.items():
    j, b = load(f'{lib}/models/backdrops/Moduluxe/{f}.glb'); snaps = []; boxes = []
    def rec(i, P):
        n = j['nodes'][i]; M = P @ local(n)
        if (n.get('name') or '').startswith('snap_'): snaps.append({'name': n['name'].split('.')[0], 'x': round(M[0, 3], 4), 'z': round(M[2, 3], 4)})
        if 'mesh' in n:
            for pr in j['meshes'][n['mesh']]['primitives']:
                a = j['accessors'][pr['attributes']['POSITION']]; lo, hi = np.array(a['min']), np.array(a['max'])
                C = np.array([[x, y, z, 1] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])]) @ M.T
                boxes.append({'material': pr.get('material'), 'min': C.min(0)[:3].round(4).tolist(), 'max': C.max(0)[:3].round(4).tolist()})
        for c in n.get('children', []): rec(c, M)
    for r in j['scenes'][0]['nodes']: rec(r, np.eye(4))
    # outer skins: tall flat faces of the painted fabric along x or z -> {"nx","nz","v"}: plane n.p = v, the largest one per direction
    skins, area = {}, {}
    def rec2(i, P):
        n = j['nodes'][i]; M = P @ local(n)
        if 'mesh' in n:
            for pr in j['meshes'][n['mesh']]['primitives']:
                if pr.get('material') is None or j['materials'][pr['material']]['name'] != 'paint_color': continue
                a = j['accessors'][pr['attributes']['POSITION']]; bv = j['bufferViews'][a['bufferView']]; off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
                V = np.frombuffer(b[off:off + a['count'] * 12], dtype='<f4').reshape(-1, 3).astype(float) @ M[:3, :3].T + M[:3, 3]
                ia = j['accessors'][pr['indices']]; ib = j['bufferViews'][ia['bufferView']]; io = ib.get('byteOffset', 0) + ia.get('byteOffset', 0)
                I = np.frombuffer(b[io:io + ia['count'] * (2 if ia['componentType'] == 5123 else 4)], dtype='<u2' if ia['componentType'] == 5123 else '<u4').reshape(-1, 3)
                for t in I:
                    v = V[t]; nr = np.cross(v[1] - v[0], v[2] - v[0]); L = np.linalg.norm(nr)
                    if L < 1e-12: continue
                    nr /= L; ax = int(np.argmax(abs(nr)))
                    if ax == 1 or abs(nr[ax]) < 0.98 or v[:, 1].max() - v[:, 1].min() < 0.5: continue
                    sg = 1 if nr[ax] > 0 else -1; key = ('x' if ax == 0 else 'z') + ('+' if sg > 0 else '-'); val = sg * v[:, ax].mean()
                    k2 = (key, round(float(val), 3)); lo_, hi_ = area.get(k2, (9, -9)); oc = 2 if ax == 0 else 0; area[k2] = (min(lo_, v[:, oc].min()), max(hi_, v[:, oc].max()))
        for c in n.get('children', []): rec2(c, M)
    for r in j['scenes'][0]['nodes']: rec2(r, np.eye(4))
    for key in {k for (k, _) in area}:                         # skin = the plane that spans the widest (the real skin, not a door leaf, a liner or a recess)
        skins[key] = max(((hi - lo), val) for (k, val), (lo, hi) in area.items() if k == key)[1]
    shell = [bx for bx in boxes if bx['material'] is None]
    out[mid] = {'snaps': snaps, 'shell': shell[0] if shell else boxes[0], 'skins': skins, 'boxes': boxes}
json.dump(out, open(__file__.replace('gen_fixture.py', 'fixture.json'), 'w'), indent=1)
print('fixture written', {k: [s['name'] for s in v['snaps']] for k, v in out.items()})
