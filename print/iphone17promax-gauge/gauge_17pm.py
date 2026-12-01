"""Hardware-free wheel gauge for iPhone 17 Pro Max (one ASA print, no screws, bands or bar).

Frame = the phone's own frame: x across the screen (right +), y along the phone (camera end +),
z out of the screen. z = 0 is the gauge's back face, which prints on the bed. Units mm.

The phone snaps in screen-up: bottom edge first under two corner lips, then press the top down until the
spring latch at the top clicks over the top edge. Two rigid pads on the left side and two spring bumps on
the right side hold it sideways; the latch pushes it against one pad at the bottom edge. Nothing presses a
button: the rails are low in the middle where the side buttons and Camera Control are.

Four feet (two on each long edge, 230 mm apart) touch the wheel's rim lip. Each foot face is a flat band
between radii 237 and 246 mm of an 18" lip, so the lip crown always lands on a flat face whatever the wheel
size (16-20" checked). The gauge's BACK always faces the hub.

Apple-published dimensions used: 163.4 x 78.0 x 8.75 mm (support.apple.com/125091). Not published in text
form, so designed around with margin: corner radius (<= 17 mm assumed), camera plateau (<= 4.9 mm proud,
<= 78 mm down from the top edge), side buttons (none within 18 mm of either end)."""
import manifold3d as mf
import numpy as np
import trimesh, sys, os, json

M = mf.Manifold
SEG = 2048  # segments for the large lip-radius cylinders (chord error < 0.001 mm)


def box(x0, x1, y0, y1, z0, z1):
    return M.cube([x1 - x0, y1 - y0, z1 - z0]).translate([x0, y0, z0])


def hull(pts):
    return M.hull_points([list(map(float, p)) for p in pts])


def cyl_x(x0, x1, r0, r1, yc, zc, seg=SEG):
    """Cylinder/frustum along +x from x0 (radius r0) to x1 (radius r1), axis through (y=yc, z=zc)."""
    return M.cylinder(x1 - x0, r0, r1, seg).rotate([0, 90, 0]).translate([x0, yc, zc])


def union(parts):
    out = parts[0]
    for p in parts[1:]:
        out = out + p
    return out


P = dict(
    PH_W=78.0, PH_L=163.4, PH_T=8.75,   # Apple: iPhone 17 Pro Max
    ZB=7.5,                              # phone back plane (camera plateau hangs below it, clear of the web)
    WEB=1.6,                             # floor web under the whole phone
    RAIL_IN=40.0, RAIL_OUT=47.0,         # rail faces (1.0 mm side clearance)
    RAIL_HI=14.0, RAIL_LO=9.0, RAIL_LO_Y=52.0,
    LIP=1.5,                             # lip thickness
    FOOT_Y=(104.0, 125.0), FOOT_X=69.0,  # feet: y range, contact face x
    R_OUT=246.0, R_BAND=237.0, ZC=-200.5,  # lip geometry the feet are cut to (18" rim lip)
    PAD_Y=64.0,                          # side pads / spring bumps (|y|)
    SPRING_PRE=0.35,                     # spring interference (mm)
    LATCH_PRE=0.5,                       # latch interference (mm)
)


def side_bump(xface, xroot, yc, z0, z1, half=1.5, lead=2.0):
    """Contact bump on a side wall: flat face at x=xface, root at x=xroot, chamfered all round for lead-in."""
    pts = []
    for z in (z0, z1):
        pts += [(xface, yc - half, z), (xface, yc + half, z), (xroot, yc - half - lead, z), (xroot, yc + half + lead, z)]
    pts += [(xroot, yc - half, z1 + abs(xroot - xface)), (xroot, yc + half, z1 + abs(xroot - xface))]
    pts += [(xroot, yc - half, z0 - abs(xroot - xface)), (xroot, yc + half, z0 - abs(xroot - xface))]
    return hull(pts)


def gauge(p=P):
    hw, hl, ZB = p['PH_W'] / 2, p['PH_L'] / 2, p['ZB']
    ZT = ZB + p['PH_T']                  # screen plane 16.25
    ZL = ZT + 0.05                       # lip underside
    ri, ro = p['RAIL_IN'], p['RAIL_OUT']
    y_bot_in = -hl - 0.6                 # bottom wall inner face (-82.3)
    y_bot_blk = y_bot_in - 2.0           # bottom end block face (-84.3)
    y_latch0, y_latch1 = hl + 1.3, hl + 3.3   # latch beam (83.0 .. 85.0)
    y_top_blk = y_latch1 + 2.5           # top end block face (87.5)
    yF0, yF1 = p['FOOT_Y']
    parts, cuts = [], []

    # floor web under the whole phone (stops short of the latch so the latch can flex)
    parts.append(box(-ri, ri, y_bot_blk, hl - 0.7, 0, p['WEB']))  # ends 1 mm short of the latch support
    # back support pads (phone back glass, clear of the camera plateau)
    for x in (-28.0, 28.0):
        for y in (-68.0, -8.0):
            parts.append(box(x - 4, x + 4, y - 4, y + 4, p['WEB'], ZB))
    # rails: high near the ends, low in the middle (side buttons and Camera Control stay exposed and untouched)
    for s in (-1, 1):
        x0, x1 = (ri, ro) if s > 0 else (-ro, -ri)
        parts.append(box(x0, x1, y_bot_blk, y_top_blk, 0, p['RAIL_LO']))
        parts.append(box(x0, x1, y_bot_blk, -p['RAIL_LO_Y'], 0, p['RAIL_HI']))
        parts.append(box(x0, x1, p['RAIL_LO_Y'], y_top_blk, 0, p['RAIL_HI']))
    # end blocks
    parts.append(box(-ro, ro, -yF1, y_bot_blk, 0, p['RAIL_HI']))
    parts.append(box(-ro, ro, y_top_blk, yF1, 0, p['RAIL_HI']))
    # bottom corner hooks: wall + lip over the screen edge, clear of the USB-C port and speaker in the middle
    for s in (-1, 1):
        xa, xb = sorted((s * 16.0, s * ri))
        parts.append(box(xa, xb, y_bot_blk, y_bot_in, 0, ZL + p['LIP']))
        xa2, xb2 = sorted((s * 16.0, s * (hw + 0.0)))
        parts.append(box(xa2, xb2, y_bot_blk, -hl + 1.5, ZL, ZL + p['LIP']))
    # bottom edge datum pad (left half, on the straight part of the bottom edge)
    parts.append(hull([(x, y, z) for x in (-22.0, -18.0) for y in (y_bot_in, -hl) for z in (9.9, 13.9)] +
                      [(x, y_bot_in, z) for x in (-23.0, -17.0) for z in (8.9, 14.9)]))
    # USB-C cable slot through the bottom end block
    cuts.append(box(-7.5, 7.5, -yF1 - 1, y_bot_in + 0.01, 8.0, 30))

    # top latch: a beam fixed to both rails, free to bow outward (+y); its catch pushes the phone's top edge
    parts.append(box(-ri, ri, y_latch0, y_latch1, 0, 13.0))
    cy = hl - p['LATCH_PRE']             # free-state contact face (81.2)
    parts.append(box(-8, 8, cy, y_latch0 + 0.01, 9.5, ZL))        # contact face (phone top edge)
    parts.append(box(-8, 8, hl + 0.3, y_latch0 + 0.01, 0, 9.5))  # support below, clear of the web
    lip = box(-8, 8, hl - p['LIP'], y_latch1, ZL, ZL + 2.5)       # lip over the screen + lead-in body
    lead = hull([(x, y, z) for x in (-9, 9) for (y, z) in ((hl - p['LIP'] - 0.01, ZL + 0.1), (hl - p['LIP'] - 0.01, ZL + 3.0), (hl + 0.9, ZL + 3.0))])
    parts.append(lip - lead)
    parts.append(box(-8, 8, y_latch0, y_latch1, 13.0, ZL + 5.0))  # pull tab (pull toward the top to release)

    # left side: two rigid pads (x datum). Right side: two cantilever springs with bumps.
    for yc in (p['PAD_Y'], -p['PAD_Y']):
        parts.append(side_bump(-hw, -ri, yc, 9.9, 13.9))
    xs0, xs1, xslot = ri, ri + 2.2, ri + 3.7
    for sgn in (1, -1):
        ytip, yroot = sgn * 55.0, sgn * 79.0
        ya, yb = sorted((ytip, yroot))
        cuts.append(box(xs1, xslot, ya, yb, -1, 30))                          # slot behind the beam
        ta, tb = sorted((ytip, ytip - sgn * 1.0))
        cuts.append(box(xs0 - 1.0, xslot, ta, tb, -1, 30))                    # free tip
        cuts.append(box(xs0 - 1.0, xs0, ya, yb, -1, p['WEB'] + 0.01))          # 1 mm web gap so the beam can flex
        parts_bump = side_bump(hw - p['SPRING_PRE'], ri, sgn * p['PAD_Y'], 9.9, 13.9)
        parts.append(parts_bump)

    # feet: flat bands cut to the rim-lip circle; recess below the band with a 45 deg chamfer
    cylOut = cyl_x(-80, 80, p['R_OUT'], p['R_OUT'], 0.0, p['ZC'])
    for sx in (-1, 1):
        for sy in (-1, 1):
            xa, xb = sorted((sx * ro, sx * p['FOOT_X']))
            ya, yb = sorted((sy * yF0, sy * yF1))
            parts.append(box(xa, xb, ya, yb, 0, 40) ^ cylOut)
        f = p['FOOT_X']
        if sx > 0:
            cuts.append(cyl_x(f - 3, f, p['R_BAND'] - 3, p['R_BAND'], 0.0, p['ZC']))
            cuts.append(cyl_x(f - 0.01, f + 6, p['R_BAND'], p['R_BAND'], 0.0, p['ZC']))
        else:
            cuts.append(cyl_x(-f, -f + 3, p['R_BAND'], p['R_BAND'] - 3, 0.0, p['ZC']))
            cuts.append(cyl_x(-f - 6, -f + 0.01, p['R_BAND'], p['R_BAND'], 0.0, p['ZC']))
    body = union(parts)
    for c in cuts:
        body = body - c
    return body


def to_mesh(m):
    mm = m.to_mesh()
    return trimesh.Trimesh(vertices=np.array(mm.vert_properties)[:, :3], faces=np.array(mm.tri_verts), process=True)


def check(tm, name):
    info = dict(name=name, watertight=bool(tm.is_watertight), volume_cm3=round(tm.volume / 1000, 2),
                bounds=[[round(v, 2) for v in r] for r in tm.bounds.tolist()], bodies=len(tm.split(only_watertight=False)))
    # overhang audit: downward-facing area not on the bed and steeper than 50 deg from vertical
    n = tm.face_normals; c = tm.triangles_center; a = tm.area_faces
    down = (n[:, 2] < -np.cos(np.radians(40))) & (c[:, 2] > 0.05)
    info['overhang_mm2'] = round(float(a[down].sum()), 1)
    info['overhang_regions'] = []
    if down.any():
        cc = c[down]; aa = a[down]
        # coarse clustering by rounding position
        keys = {}
        for p, ar in zip(np.round(cc / 6) * 6, aa):
            k = tuple(p); keys[k] = keys.get(k, 0) + ar
        info['overhang_regions'] = sorted([(list(k), round(v, 1)) for k, v in keys.items()], key=lambda t: -t[1])[:12]
    return info


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else 'out17'
    os.makedirs(out, exist_ok=True)
    g = gauge()
    tm = to_mesh(g)
    tm.export(os.path.join(out, 'gauge_iphone17promax.stl'))
    rep = [check(tm, 'gauge')]
    for nm, (y0, y1) in {'fit_test_bottom': (-93, -50), 'fit_test_top': (50, 93)}.items():
        part = g ^ box(-60, 60, y0, y1, -1, 40)
        t2 = to_mesh(part); t2.export(os.path.join(out, nm + '.stl')); rep.append(check(t2, nm))
    print(json.dumps(rep, indent=1))
