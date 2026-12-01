"""Printable phone carrier, rim feet and side shims for the Wheel Alignment app.
Units mm. Print the carrier and feet with the bottom face (z=0) on the bed: that face is the camber datum.
Hardware: 4x M4x16 socket head screws + 4x M4 hex nuts (carrier clamps); 2x M4x12 + 2 nuts (feet)."""
import manifold3d as mf
import numpy as np
import trimesh, json, sys

M = mf.Manifold
def box(x0, x1, y0, y1, z0, z1):
    return M.cube([x1 - x0, y1 - y0, z1 - z0]).translate([x0, y0, z0])
def cyl(r, h, n=48):
    return M.cylinder(h, r, r, n)
def cyl_y(x, y0, y1, z, r, n=40):  # cylinder along +Y from y0 to y1
    return cyl(r, y1 - y0, n).rotate([-90, 0, 0]).translate([x, y0, z])
def cyl_z(x, y, z0, z1, r, n=40):
    return cyl(r, z1 - z0, n).translate([x, y, z0])
def prism_x(pts_yz, x0, x1):
    """Prism along X whose cross-section is given as (y, z) points."""
    sec = M.extrude(mf.CrossSection([[list(map(float, q)) for q in pts_yz]]), x1 - x0)
    mat = np.array([[0, 0, 1, x0], [1, 0, 0, 0], [0, 1, 0, 0]], dtype=float)
    return sec.transform(mat)
def union(parts):
    out = parts[0]
    for p in parts[1:]: out = out + p
    return out

P = dict(
    L=172.0, HALF_W=56.0, H=20.0,          # block
    SLOT_W=8.6, SLOT_D=15.0, SLOT_C=42.5,  # keel slots (fit 1/8" to 1/4" bar legs)
    CLAMP_X=(30.0, 142.0), CLAMP_Z=7.5,    # clamp screw positions
    POCKET=44.0, WALL_T=4.5, WALL_TOP=30.0,
    RAIL_Y=((-34.0, -26.0), (0.0, 8.0)), RAIL_X=(10.0, 88.0), RAIL_TOP=26.0,
    POSTS_X=(20.0, 125.0),
)

def carrier(p=P):
    L, hw, H = p['L'], p['HALF_W'], p['H']
    body = box(0, L, -hw, hw, 0, H)
    cut = []
    sw, sd, sc = p['SLOT_W'], p['SLOT_D'], p['SLOT_C']
    for s in (1, -1):
        y0, y1 = sorted((s * (sc - sw / 2), s * (sc + sw / 2)))
        cut.append(box(-1, L + 1, y0, y1, -1, sd))
        # entry chamfer (keeps elephant foot from pinching the slot)
        cut.append(prism_x([(y0 - 1.2, -1.0), (y1 + 1.2, -1.0), (y1 + 1.2, -0.0), (y1, 1.2), (y0, 1.2), (y0 - 1.2, 0.0)], -1, L + 1))
        # clamp screws: hole through outer wall into slot, nut slot dropped from the top
        yo, ys = s * hw, s * (sc + sw / 2)
        for cx in p['CLAMP_X']:
            ya, yb = sorted((yo + s * 1.0, ys - s * 0.5))
            cut.append(cyl_y(cx, ya, yb, p['CLAMP_Z'], 2.25))
            n0, n1 = sorted((s * 49.6, s * 53.2))
            cut.append(box(cx - 3.95, cx + 3.95, n0, n1, p['CLAMP_Z'] - 4.1, H + 1))
    body = body - union(cut)
    pocket = p['POCKET']; wt = p['WALL_T']
    adds = [box(0, L, -pocket - wt, -pocket, H - 0.01, p['WALL_TOP']), box(0, L, pocket, pocket + wt, H - 0.01, p['WALL_TOP'])]
    for (y0, y1) in p['RAIL_Y']:
        adds.append(box(p['RAIL_X'][0], p['RAIL_X'][1], y0, y1, H - 0.01, p['RAIL_TOP']))
    adds.append(box(0, 6, -pocket, -12, H - 0.01, p['WALL_TOP']))
    adds.append(box(0, 6, 12, pocket, H - 0.01, p['WALL_TOP']))
    for px in p['POSTS_X']:
        for s in (1, -1):
            yc = s * (pocket + wt / 2)
            adds.append(cyl_z(px, yc, p['WALL_TOP'] - 0.01, p['WALL_TOP'] + 6, 2.0))
            adds.append(M.cylinder(1.2, 2.0, 3.2, 40).translate([px, yc, p['WALL_TOP'] + 6 - 0.01]))  # flared head
            adds.append(cyl_z(px, yc, p['WALL_TOP'] + 7.19, p['WALL_TOP'] + 8.0, 3.2))
    body = union([body] + adds)
    # arrow engraved in the deck under the phone's top end: the phone top points this way
    tri = M.extrude(mf.CrossSection([[[150, -6], [166, 0], [150, 6]]]), 0.8).translate([0, 0, H - 0.79])
    shaft = box(120, 151, -2, 2, H - 0.79, H + 0.01)
    body = body - (tri + shaft)
    return body

def rim_foot():
    """Clamps on the bar leg near its end; a 25 mm nose touches the rim lip so the bar clears the tire."""
    sw = P['SLOT_W']
    blk = box(0, 36, -8, sw + 9, 0, 30)
    slot = box(-1, 37, 0, sw, -1, 20)
    hole = cyl_y(18, sw - 0.5, sw + 10, 10, 2.25)
    nut = box(18 - 3.95, 18 + 3.95, sw + 2.6, sw + 6.2, 10 - 4.1, 31)
    nose = cyl_y(18, -33.0 + 5.0, -7.99, 24.0, 5.0)  # shaft
    tip = M.sphere(5.0, 48).translate([18, -33.0 + 5.0, 24.0])
    gus = prism_x([(-8, 13), (-8, 29), (-24, 29), (-8, 13)][:3], 13, 23)
    return (blk + nose + tip + gus) - (slot + hole + nut)

def shim(t):
    return box(0, 150, 0, t, 0, 9.0)

def save(man, path):
    mesh = man.to_mesh()
    tm = trimesh.Trimesh(vertices=np.asarray(mesh.vert_properties)[:, :3], faces=np.asarray(mesh.tri_verts), process=True)
    tm.export(path)
    return tm

if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else '.'
    info = {}
    c = carrier(); tc = save(c, f'{out}/carrier.stl'); info['carrier'] = dict(watertight=bool(tc.is_watertight), volume_cm3=round(tc.volume / 1000, 1), bounds=tc.bounds.round(2).tolist(), genus=c.genus())
    f = rim_foot(); tf = save(f, f'{out}/rim_foot_x2.stl'); info['rim_foot'] = dict(watertight=bool(tf.is_watertight), volume_cm3=round(tf.volume / 1000, 1), bounds=tf.bounds.round(2).tolist())
    shims = None
    for t in (2, 4, 8, 16):
        s = shim(t).translate([0, (t + 6) * 0 , 0])
        shims = s.translate([0, 0, 0]) if shims is None else shims + s.translate([0, sum(x + 5 for x in (2, 4, 8, 16) if x < t), 0])
    ts = save(shims, f'{out}/side_shims_2_4_8_16mm.stl'); info['shims'] = dict(watertight=bool(ts.is_watertight), bounds=ts.bounds.round(2).tolist())
    print(json.dumps(info, indent=1))
