"""Models the robots, desks and fighters, and writes models/kit.glb.
Run: ~/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P models/build.py
Everything is written in the page's space (y up, z towards the viewer). Vertex colour carries
R = how open the surface is (dirt gathers where it is low), G = how sharp the edge is (paint wears there), B = tone per plate."""
import bpy, math, os, random, sys, time
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

random.seed(7)
HERE = os.path.dirname(os.path.abspath(__file__))
HI = "--hi" in sys.argv      # the fine version, used only when you look at one robot up close
bpy.ops.wm.read_factory_settings(use_empty=True)
MATS = {n: bpy.data.materials.new(n) for n in "shell accent steel dark rubber cream brass leaf glow lamp glass cloth brown skin white pink hair tip green red ink haori".split()}


def rot(v, rx=0, ry=0, rz=0):
    for a, (i, j) in ((rx, (1, 2)), (ry, (2, 0)), (rz, (0, 1))):
        if a:
            c, s = math.cos(a), math.sin(a); v = v.copy(); p, q = v[:, i].copy(), v[:, j].copy()
            v[:, i], v[:, j] = c * p - s * q, s * p + c * q
    return v


class Part:
    """A named mesh made of pieces, each with its own material."""
    def __init__(self, name):
        self.name, self.v, self.f, self.m, self.tone, self.n = name, [], [], [], [], 0

    def put(self, v, f, mat, at=(0, 0, 0), r=(0, 0, 0), s=(1, 1, 1), warp=None):
        v = np.asarray(v, float)
        if warp: v = np.array([warp(*p) for p in v])
        v = rot(v * np.array(s), *r) + np.array(at)
        self.v.append(v); self.f += [[i + self.n for i in q] for q in f]; self.m += [mat] * len(f)
        self.tone.append(np.full(len(v), random.random())); self.n += len(v)
        return self

    def box(self, w, h, d, mat="shell", at=(0, 0, 0), r=(0, 0, 0), b=.04, warp=None, cut=4, seg=3):
        cut, seg = (cut + 1, 4) if HI else (max(1, (cut + 1) // 2), min(seg, 2))
        b = min(b, w / 2.02, h / 2.02, d / 2.02); half = np.array([w, h, d]) / 2; inner = half - b
        def line(k):
            corner = [half[k] - b + b * math.tan(a) for a in np.linspace(0, math.pi / 4, seg + 1)]
            mid = list(np.linspace(-inner[k], inner[k], cut + 1))
            return [-x for x in reversed(corner[1:])] + mid + corner[1:]
        idx, vs, fs = {}, [], []
        def vert(p):
            k = tuple(np.round(p, 5))
            if k not in idx:
                q = np.clip(p, -inner, inner); d_ = p - q; n = np.linalg.norm(d_); idx[k] = len(vs); vs.append(q + (d_ / n * b if n else 0))
            return idx[k]
        for ax in range(3):
            u, w_ = (ax + 1) % 3, (ax + 2) % 3; U, W = line(u), line(w_)
            for s in (-1, 1):
                g = [[0] * len(W) for _ in U]
                for i, x in enumerate(U):
                    for j, y in enumerate(W):
                        p = np.zeros(3); p[ax] = s * half[ax]; p[u] = x; p[w_] = y; g[i][j] = vert(p)
                for i in range(len(U) - 1):
                    for j in range(len(W) - 1):
                        q = [g[i][j], g[i + 1][j], g[i + 1][j + 1], g[i][j + 1]]; fs.append(q if s > 0 else q[::-1])
        return self.put(vs, fs, mat, at, r, warp=warp)

    def turn(self, prof, mat="shell", at=(0, 0, 0), r=(0, 0, 0), n=36, b=.025, s=(1, 1, 1), arc=(0, 1), warp=None):
        """Lathe: prof = [(radius, y)...] from bottom to top, corners rounded by b."""
        n = (n * 2 if HI else max(6, round(n * .66))) if n > 10 else n
        P = [np.array(p, float) for p in prof]; pts = [P[0]]
        for i in range(1, len(P) - 1):
            a, c, e = P[i - 1], P[i], P[i + 1]; la, le = np.linalg.norm(a - c), np.linalg.norm(e - c); k = min(b, la * .45, le * .45)
            p0, p2 = c + (a - c) / la * k, c + (e - c) / le * k
            pts += [(1 - t) ** 2 * p0 + 2 * t * (1 - t) * c + t * t * p2 for t in ((0, .2, .4, .6, .8, 1) if HI else (0, .5, 1))]
        pts.append(P[-1]); full = arc == (0, 1); m = n if full else n + 1; vs, fs = [], []
        for p in pts:
            for i in range(m):
                a = 2 * math.pi * (arc[0] + (arc[1] - arc[0]) * i / n); vs.append((p[0] * math.sin(a), p[1], p[0] * math.cos(a)))
        for k in range(len(pts) - 1):
            for i in range(n):
                j = (i + 1) % m; fs.append([k * m + i, k * m + j, (k + 1) * m + j, (k + 1) * m + i])
        return self.put(vs, fs, mat, at, r, s, warp)

    def dome(self, R, mat="shell", at=(0, 0, 0), a0=0, a1=90, r=(0, 0, 0), n=40, s=(1, 1, 1), thick=.045, arc=(0, 1), warp=None, nl=8):
        """Piece of a spherical shell between two latitudes, with rolled edges."""
        L = [math.radians(a) for a in np.linspace(a0, a1, nl)]
        outer = [(R * math.cos(a), R * math.sin(a)) for a in L]; q = R - thick; inner = [(q * math.cos(a), q * math.sin(a)) for a in reversed(L)]
        prof = [inner[-1]] + outer + ([inner[0]] if a1 < 89 else [])
        return self.turn(prof, mat, at, r, n, .018, s, arc, warp)

    def blob(self, a, b, c, n=2.6, mat="shell", at=(0, 0, 0), r=(0, 0, 0), nu=40, nv=24, lo=-90, hi=90, warp=None):
        """Soft squircle solid (n=2 is an egg, higher is boxier)."""
        nu, nv = (nu * 2, nv * 2) if HI else (nu, nv)
        vs, fs = [], []
        for k in range(nv + 1):
            p = math.radians(lo + (hi - lo) * k / nv)
            for i in range(nu):
                t = 2 * math.pi * i / nu; d = (math.cos(p) * math.sin(t), math.sin(p), math.cos(p) * math.cos(t)); q = (abs(d[0] / a) ** n + abs(d[1] / b) ** n + abs(d[2] / c) ** n) ** (-1 / n); vs.append(tuple(x * q for x in d))
        for k in range(nv):
            for i in range(nu): j = (i + 1) % nu; fs.append([k * nu + i, k * nu + j, (k + 1) * nu + j, (k + 1) * nu + i])
        return self.put(vs, fs, mat, at, r, warp=warp)

    def surf(self, fn, nu, nv, mat="shell", at=(0, 0, 0), r=(0, 0, 0)):
        """Closed skin from fn(angle, t): t runs 0..1 from bottom to top."""
        vs = [fn(2 * math.pi * i / nu, k / nv) for k in range(nv + 1) for i in range(nu)]; fs = [[k * nu + i, k * nu + (i + 1) % nu, (k + 1) * nu + (i + 1) % nu, (k + 1) * nu + i] for k in range(nv) for i in range(nu)]
        return self.put(vs, fs, mat, at, r)

    def bolt(self, x, y, z, r=(math.pi / 2, 0, 0), R=.026, mat="steel"):
        return self.turn([(0, -.02), (R, -.02), (R, .012), (R * .6, .018), (0, .018)], mat, (x, y, z), r, 6, .004)

    def tube(self, pts, R=.035, mat="rubber", rib=0, n=10, steps=30):
        n, steps = (14, steps) if HI else (min(n, 7), max(5, steps // 2))
        P = [np.array(p, float) for p in pts]; P = [2 * P[0] - P[1]] + P + [2 * P[-1] - P[-2]]; line = []
        for i in range(1, len(P) - 2):
            for t in np.linspace(0, 1, steps, endpoint=False):
                a, b, c, d = P[i - 1:i + 3]; line.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
        line.append(P[-2]); vs, fs = [], []; up = np.array([.13, .97, .2])
        for k, p in enumerate(line):
            d = line[min(k + 1, len(line) - 1)] - line[max(k - 1, 0)]; d = d / np.linalg.norm(d); x = np.cross(up, d); x /= np.linalg.norm(x); y = np.cross(d, x)
            q = R * (1 + (rib if k % 3 == 0 else 0))
            vs += [p + q * (math.cos(a) * x + math.sin(a) * y) for a in np.linspace(0, 2 * math.pi, n, endpoint=False)]
        for k in range(len(line) - 1):
            for i in range(n): j = (i + 1) % n; fs.append([k * n + i, k * n + j, (k + 1) * n + j, (k + 1) * n + i])
        return self.put(vs, fs, mat)

    def vents(self, x, y, z, w, n, gap=.06, r=(0, 0, 0), mat="dark"):
        for i in range(n): self.box(w, gap * .5, .05, mat, (x, y + i * gap, z), r, .012, cut=1, seg=2)
        return self

    def piston(self, a, b, R=.035):
        a, b = np.array(a, float), np.array(b, float); d = b - a; l = np.linalg.norm(d); ry = math.atan2(d[0], d[2]); rx = math.acos(d[1] / l)
        self.turn([(0, 0), (R, 0), (R, l * .55), (0, l * .55)], "dark", a, (rx, ry, 0), 14, .01)
        return self.turn([(0, l * .5), (R * .55, l * .5), (R * .55, l), (0, l)], "steel", a, (rx, ry, 0), 12, .008)

    OLD = "head_builder head_courier head_scout head_gardener head_architect head_tv head_unit head_captain captain_trim torso_box torso_slim torso_egg torso_barrel upper fore palm finger brow leg hips legs_tread legs_wheel legs_tripod legs_slim legs_four legs_struts head_twin_l head_twin_r c_builder c_courier c_scout c_gardener c_architect c_tv c_unit c_captain c_twin_l c_twin_r c_torso c_leg c_hips c_trim cape legs_pot legs_thruster".split()   # first cast, kept for reference, not exported

    def done(self):
        if self.name in self.OLD: return
        v = np.concatenate(self.v); tone = np.concatenate(self.tone)
        me = bpy.data.meshes.new(self.name); me.from_pydata([(p[0], -p[2], p[1]) for p in v], [], self.f)
        names = sorted(set(self.m)); [me.materials.append(MATS[n]) for n in names]
        me.polygons.foreach_set("material_index", [names.index(m) for m in self.m]); me.polygons.foreach_set("use_smooth", [True] * len(self.f)); me.update()
        # closed solids must face outwards whatever order the pieces were wound in
        import bmesh
        bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); me.update()
        n = len(me.vertices); co = np.empty(n * 3); no = np.empty(n * 3); me.vertices.foreach_get("co", co); me.vertices.foreach_get("normal", no); co, no = co.reshape(-1, 3), no.reshape(-1, 3)
        # sharpness: how far the neighbours fall away below the tangent plane
        ed = np.empty(len(me.edges) * 2, int); me.edges.foreach_get("vertices", ed); ed = ed.reshape(-1, 2); acc, cnt = np.zeros(n), np.zeros(n)
        for i, j in ((0, 1), (1, 0)):
            d = co[ed[:, j]] - co[ed[:, i]]; l = np.linalg.norm(d, axis=1) + 1e-9; np.add.at(acc, ed[:, i], -(d / l[:, None] * no[ed[:, i]]).sum(1)); np.add.at(cnt, ed[:, i], 1)
        wear = np.clip((acc / np.maximum(cnt, 1) - .1) / .17, 0, 1)
        # openness: rays from each vertex over its hemisphere
        tree = BVHTree.FromPolygons([tuple(c) for c in co], [tuple(p.vertices) for p in me.polygons]); rng = np.random.default_rng(3); dirs = rng.normal(size=(20, 3)); dirs /= np.linalg.norm(dirs, axis=1)[:, None]; ao = np.ones(n)
        for i in range(n):
            N = no[i]; o = Vector(co[i] + N * .006); hit = 0.
            for d in dirs:
                q = d + N * 1.02
                h = tree.ray_cast(o, Vector(q).normalized(), .45)
                if h[0] is not None: hit += 1 - h[3] / .45
            ao[i] = 1 - hit / len(dirs)
        col = me.color_attributes.new("Color", "FLOAT_COLOR", "POINT"); col.data.foreach_set("color", np.stack([ao, wear, tone, np.ones(n)], 1).ravel()); me.color_attributes.active_color = col; me.color_attributes.render_color_index = 0
        ob = bpy.data.objects.new(self.name, me); bpy.context.collection.objects.link(ob)
        w = ob.modifiers.new("n", "WEIGHTED_NORMAL"); w.keep_sharp = False; w.weight = 80
        print(f"{self.name}: {len(self.f)} faces", flush=True)


P2 = math.pi / 2
def taper(top=1., bottom=1., h=1., bulge=0.):
    """Narrow towards the top or bottom, and puff the middle out a little."""
    def f(x, y, z):
        t = min(1, max(0, y / h + .5)); k = bottom + (top - bottom) * t; k *= 1 + bulge * math.sin(t * math.pi); return x * k, y, z * k
    return f

def visor(p, w, h, x, y, z):
    """Deep rubber gasket and a bolted rim round the face screen."""
    p.box(w + .1, h + .1, .16, "rubber", (x, y, z - .05), b=.07)
    for s in (-1, 1):
        p.box(w + .22, .075, .17, "dark", (x, y + s * (h / 2 + .055), z + .01), b=.03); p.box(.075, h + .16, .17, "dark", (x + s * (w / 2 + .07), y, z + .01), b=.03)
        for t in (-1, 1): p.bolt(x + s * (w / 2 + .07), y + t * (h / 2 + .055), z + .1, R=.02)

# ---------------------------------------------------------------- arms
p = Part("upper")
p.turn([(0, -.17), (.1, -.15), (.165, -.05), (.165, .05), (.1, .15), (0, .17)], "steel", r=(0, 0, P2))
p.dome(.225, "accent", (0, -.02, 0), 8, 90, s=(1, .95, 1)); p.turn([(.2, -.02), (.235, -.02), (.235, .035), (.2, .035)], "dark", (0, 0, 0)); [p.bolt(.19 * math.sin(a), .1, .19 * math.cos(a), (.9, a, 0)) for a in (-.8, 0, .8)]
p.turn([(0, -.46), (.062, -.46), (.062, -.1), (0, -.1)], "steel"); [p.turn([(.06, y), (.098, y + .008), (.098, y + .03), (.06, y + .038)], "rubber") for y in np.arange(-.4, -.16, .05)]
p.piston((.1, -.42, .02), (.1, -.1, .02), .026); p.tube([(-.08, -.06, -.08), (-.14, -.22, -.1), (-.06, -.42, -.1)], .02, "rubber", .2); p.done()
p = Part("fore")
p.turn([(0, -.115), (.125, -.115), (.125, .115), (0, .115)], "steel", r=(0, 0, P2)); p.turn([(0, -.14), (.07, -.14), (.07, .14), (0, .14)], "brass", r=(0, 0, P2)); 
p.turn([(.075, -.1), (.115, -.12), (.16, -.31), (.15, -.36), (.09, -.36)], "shell", arc=(.03, .47)); p.turn([(.075, -.1), (.115, -.12), (.16, -.31), (.15, -.36), (.09, -.36)], "shell", arc=(.53, .97))
p.turn([(0, -.38), (.1, -.38), (.1, -.1), (0, -.1)], "dark"); p.turn([(.09, -.335), (.172, -.335), (.172, -.285), (.09, -.285)], "accent"); p.turn([(0, -.43), (.085, -.43), (.085, -.37), (0, -.37)], "steel")
p.box(.12, .1, .05, "dark", (0, -.21, .13), b=.015); p.bolt(-.03, -.21, .16, R=.015, mat="brass"); p.bolt(.03, -.21, .16, R=.015, mat="brass"); p.done()
p = Part("palm"); p.turn([(0, -.05), (.07, -.05), (.105, -.02), (.105, .03), (.06, .05), (0, .05)], "dark"); p.turn([(.09, -.012), (.115, -.012), (.115, .02), (.09, .02)], "accent"); p.done()
p = Part("finger"); p.turn([(0, -.03), (.03, -.03), (.03, .03), (0, .03)], "steel", r=(0, 0, P2), n=14, b=.008); p.box(.046, .1, .05, "dark", (0, -.06, 0), b=.015, cut=1); p.turn([(0, -.025), (.026, -.025), (.026, .025), (0, .025)], "steel", (0, -.115, 0), (0, 0, P2), 14, .008); p.box(.042, .08, .045, "rubber", (0, -.155, .012), (-.25, 0, 0), .018, cut=1); p.done()
p = Part("brow"); p.box(.3, .062, .1, "accent", b=.026, cut=3); p.box(.14, .02, .03, "dark", (0, 0, .045), b=.008, cut=1); p.bolt(-.11, 0, .052, R=.013); p.bolt(.11, 0, .052, R=.013); p.done()

# ---------------------------------------------------------------- torsos
def chest(p, w=1., front=.37):
    p.box(.5 * w, .34, .07, "cream", (0, .03, front), b=.03); [p.bolt(sx * .215 * w, .03 + sy * .135, front + .035, R=.014) for sx in (-1, 1) for sy in (-1, 1)]
    p.turn([(.085, 0), (.125, 0), (.125, .035), (.085, .035)], "steel", (-.11 * w, .07, front + .025), (P2, 0, 0), 28, .01)
    for i, m in enumerate(("accent", "dark", "brass")): p.box(.15, .035, .03, m, (.12 * w, .12 - i * .065, front + .04), b=.01, cut=1)
def neck(p, y=.5):
    p.turn([(0, y - .1), (.2, y - .1), (.2, y - .02), (0, y - .02)], "steel"); [p.turn([(.1, y - .03 + i * .045), (.16, y - .02 + i * .045), (.1, y + .01 + i * .045)], "rubber", b=.008) for i in range(3)]
def pack(p, z=-.4):
    p.box(.62, .56, .22, "dark", (0, .04, z), b=.05); [p.turn([(0, -.22), (.085, -.22), (.1, -.18), (.1, .16), (.06, .22), (0, .22)], "accent", (s * .17, .06, z - .13)) for s in (-1, 1)]; [p.turn([(.09, y), (.108, y), (.108, y + .03), (.09, y + .03)], "steel", (s * .17, .06, z - .13)) for s in (-1, 1) for y in (-.1, .09)]
    p.tube([(.17, .3, z - .13), (.26, .46, z - .02), (.2, .44, z + .2)], .028, "rubber", .25)
def boxy(name, w=1., slim=1.):
    p = Part(name); W = 1.0 * w; warp = taper(1.04, .84, .9, .05)
    p.box(W * .9, .84, .6, "dark", b=.1, warp=warp); p.box(W * .94, .5, .13, "shell", (0, .12, .3), b=.055, warp=taper(1.02, .95, .5)); p.box(W * .8, .2, .12, "shell", (0, -.28, .275), (.12, 0, 0), .05)
    for s in (-1, 1):
        p.box(.13, .52, .52, "shell", (s * W * .465, .13, 0), (0, 0, -s * .05), .05); p.box(.1, .2, .42, "accent", (s * W * .415, -.28, 0), (0, 0, -s * .12), .04)
        p.turn([(0, -.05), (.2, -.05), (.2, .05), (0, .05)], "steel", (s * (W * .52 + .02), .42 - .02, 0), (0, 0, P2)); p.vents(s * W * .32, -.33, .335, .14, 3, .05); [p.bolt(s * W * .42, y, .372, R=.02) for y in (.3, -.06)]
    p.box(W * .86, .1, .5, "shell", (0, .41, 0), b=.045); p.box(.3, .05, .06, "accent", (0, -.16, .355), b=.015); chest(p, 1 if w > .9 else .86); pack(p); neck(p)
    [p.turn([(.22, y), (.29, y + .012), (.29, y + .035), (.22, y + .05)], "rubber") for y in (-.5, -.55, -.6)]; p.done()
boxy("torso_box"); boxy("torso_slim", .82)
p = Part("torso_egg")
p.turn([(0, -.46), (.3, -.44), (.46, -.12), (.47, .1), (.33, .4), (0, .46)], "dark", b=.18, s=(1, 1, .86)); 
for a0, a1, arc, m in ((6, 62, (.02, .98), "shell"), (-52, -6, (.0, .235), "shell"), (-52, -6, (.265, .49), "shell"), (-52, -6, (.51, .735), "shell"), (-52, -6, (.765, .99), "shell")): p.dome(.525, m, (0, 0, 0), a0, a1, s=(1, .9, .88), arc=arc)
p.turn([(.5, -.028), (.545, -.028), (.545, .028), (.5, .028)], "accent", s=(1, 1, .88), n=48); chest(p, .86, .42); pack(p, -.42); neck(p); [p.turn([(0, -.05), (.18, -.05), (.18, .05), (0, .05)], "steel", (s * .52, .38, 0), (0, 0, P2)) for s in (-1, 1)]; [p.bolt(.55 * math.sin(a), 0, .485 * math.cos(a), (P2, a, 0), .018) for a in np.arange(.5, 6, .55)]; p.done()
p = Part("torso_barrel")
p.turn([(0, -.46), (.4, -.46), (.4, .42), (0, .42)], "dark"); [p.turn([(.36, -.2), (.47, -.2), (.49, 0), (.47, .3), (.36, .3)], "shell", arc=(a + .012, a + .238)) for a in (0, .25, .5, .75)]
for y in (-.4, -.24, .32): p.turn([(.38, y), (.495, y), (.495, y + .07), (.38, y + .07)], "accent" if y < -.3 else "steel", n=48)
chest(p, .8, .47); p.vents(0, -.32, .43, .3, 2, .05); [p.turn([(0, -.05), (.17, -.05), (.17, .05), (0, .05)], "steel", (s * .5, .4, 0), (0, 0, P2)) for s in (-1, 1)]; neck(p); p.tube([(-.42, .1, -.25), (-.62, -.1, -.2), (-.45, -.38, -.2)], .035, "rubber", .25); p.box(.4, .5, .2, "dark", (0, 0, -.48), b=.05); p.done()

# ---------------------------------------------------------------- legs (floor = 0, hips about .45)
p = Part("legs_tread")
for s in (-1, 1):
    x = s * .36; p.box(.24, .24, .74, "dark", (x, .19, 0), b=.1); path = [(z, y) for z, y in [(-.42 + .84 * i / 13, .02) for i in range(14)] + [(.42 + .17 * math.sin(a), .19 - .17 * math.cos(a)) for a in np.linspace(.35, 2.8, 6)] + [(.42 - .84 * i / 13, .36) for i in range(14)] + [(-.42 - .17 * math.sin(a), .19 + .17 * math.cos(a)) for a in np.linspace(.35, 2.8, 6)]]
    for i, (z, y) in enumerate(path): z2, y2 = path[(i + 1) % len(path)]; p.box(.31, .045, .062, "rubber", (x, y, z), (-math.atan2(y2 - y, z2 - z), 0, 0), .014, cut=1, seg=1)
    [p.turn([(0, -.14), (.1, -.14), (.1, .14), (0, .14)], "steel", (x, .19, z), (0, 0, P2), 20) for z in (-.32, 0, .32)]; p.box(.12, .14, .62, "accent", (s * .54, .23, 0), b=.045); [p.bolt(s * .605, .23, z, (0, 0, P2), .022) for z in (-.22, 0, .22)]; p.box(.3, .08, .56, "shell", (x, .42, 0), b=.035); p.piston((s * .2, .36, .16), (s * .12, .62, .02), .04)
p.box(.62, .14, .34, "dark", (0, .42, 0), b=.05); p.turn([(0, .36), (.2, .36), (.2, .56), (0, .56)], "steel"); p.done()
p = Part("legs_wheel"); p.turn([(0, -.17), (.27, -.17), (.38, -.1), (.38, .1), (.27, .17), (0, .17)], "rubber", (0, .38, 0), (0, 0, P2), 48); [p.turn([(0, 0), (.24, 0), (.2, .05), (.08, .07), (0, .07)], "accent", (s * .16, .38, 0), (0, 0, -s * P2), 32) for s in (-1, 1)]; [p.box(.2, .03, .09, "dark", (0, .38 + .385 * math.cos(a), .385 * math.sin(a)), (a, 0, 0), .01, cut=1, seg=1) for a in np.arange(0, 6.28, .285)]
for s in (-1, 1): p.box(.1, .5, .2, "shell", (s * .3, .52, 0), b=.04); p.turn([(0, -.03), (.09, -.03), (.09, .05), (0, .05)], "steel", (s * .33, .38, 0), (0, 0, P2), 18); p.piston((s * .3, .42, -.12), (s * .2, .72, -.12), .035)
p.box(.66, .14, .4, "dark", (0, .74 - .04, 0), b=.05); p.done()
p = Part("legs_tripod")
for i in range(3):
    a = i * 2.094 + math.pi; c, s = math.cos(a), math.sin(a); at = lambda r_, y: (s * r_, y, c * r_)
    p.piston(at(.26, .5), at(.5, .28), .05); p.turn([(0, -.07), (.08, -.07), (.08, .07), (0, .07)], "brass", at(.5, .28), (0, a, P2), 16); p.box(.13, .3, .11, "shell", at(.55, .17), (-.2, a, 0), .04); p.turn([(0, 0), (.17, 0), (.17, .05), (.09, .1), (0, .1)], "rubber", at(.58, 0), n=20); p.box(.16, .06, .3, "accent", at(.35, .5), (.5, a, 0), .025)
p.turn([(0, .44), (.26, .44), (.3, .5), (.2, .6), (0, .6)], "dark"); p.done()
p = Part("legs_pot"); p.turn([(0, .14), (.36, .14), (.4, .18), (.52, .5), (.6, .5), (.6, .6), (.48, .6), (0, .56)], "accent", n=48); p.turn([(.41, .27), (.465, .27), (.475, .31), (.42, .31)], "cream", n=48); [p.turn([(0, -.05), (.1, -.05), (.1, .05), (0, .05)], "rubber", (.34 * math.sin(a), .1, .34 * math.cos(a)), (0, a, P2), 20) for a in (.5, 2.6, 4.7)]; [p.bolt(.56 * math.sin(a), .55, .56 * math.cos(a) + .04, (P2, a, 0), .02) for a in np.arange(-.9, .95, .45)]; p.done()
p = Part("legs_slim")
for s in (-1, 1): x = s * .2; p.turn([(0, -.06), (.085, -.06), (.085, .06), (0, .06)], "brass", (x, .54, 0), (0, 0, P2), 18); p.turn([(0, .12), (.05, .12), (.075, .3), (.05, .52), (0, .52)], "shell", (x, 0, 0), n=20); p.turn([(0, 0), (.055, 0), (.055, .12), (0, .12)], "steel", (x, .07, -.02), n=16); p.box(.23, .1, .42, "accent", (x, .06, .06), b=.045, warp=taper(.85, 1, .1)); p.box(.24, .03, .44, "rubber", (x, .016, .06), b=.012); p.piston((x, .13, -.09), (x, .5, -.08), .024)
p.box(.52, .12, .3, "dark", (0, .56, 0), b=.05); p.done()
p = Part("legs_four")
for sx in (-1, 1):
    for sz in (-1, 1): p.turn([(0, 0), (.13, 0), (.13, .05), (.07, .12), (.055, .4), (0, .4)], "steel", (sx * .34, 0, sz * .25), n=20); p.turn([(0, 0), (.145, 0), (.145, .035), (0, .035)], "rubber", (sx * .34, 0, sz * .25), n=20); [p.turn([(.06, y), (.095, y + .012), (.06, y + .03)], "rubber", (sx * .34, 0, sz * .25), n=16, b=.006) for y in (.2, .25, .3)]
p.box(.92, .13, .68, "accent", (0, .44, 0), b=.05); p.done()
p = Part("leg"); p.turn([(0, -.1), (.115, -.1), (.115, .1), (0, .1)], "steel", r=(0, 0, P2)); p.turn([(0, -.27), (.08, -.27), (.12, -.17), (.11, -.05), (0, -.02)], "shell", b=.04); [p.turn([(.05, y), (.095, y + .012), (.05, y + .03)], "rubber", n=18, b=.006) for y in (-.33, -.3, -.27)]
p.box(.36, .22, .5, "accent", (0, -.36, .05), b=.1, warp=taper(.78, 1, .22)); p.box(.4, .075, .58, "rubber", (0, -.435, .065), b=.035); p.box(.3, .1, .16, "cream", (0, -.355, .27), b=.05); [p.bolt(s * .185, -.36, .02, (0, 0, P2), .022) for s in (-1, 1)]; p.done()
p = Part("hips"); p.box(.6, .17, .38, "dark", (0, 0, 0), b=.07); p.turn([(.2, .06), (.27, .06), (.27, .12), (.2, .12)], "brass"); p.box(.2, .12, .05, "accent", (0, 0, .19), b=.03); p.done()
p = Part("cargo"); p.box(.5, .36, .36, "cream", b=.05); p.box(.52, .08, .38, "accent", b=.03); p.box(.14, .12, .04, "lamp", (0, .08, .185), b=.02); p.done()
p = Part("legs_struts")
for s in (-1, 1): p.box(.2, .56, .36, "accent", (s * .56, .5, 0), b=.07, warp=taper(.85, 1, .56)); p.box(.26, .16, .74, "dark", (s * .56, .11, .04), b=.06); p.box(.28, .05, .78, "rubber", (s * .56, .028, .04), b=.02); p.turn([(0, -.06), (.13, -.06), (.13, .06), (0, .06)], "steel", (s * .63, .68, 0), (0, 0, P2), 24); p.piston((s * .56, .18, .24), (s * .54, .62, .14), .034)
p.turn([(0, .3), (.3, .3), (.36, .4), (.36, .5), (0, .5)], "steel"); p.done()
p = Part("legs_thruster"); p.turn([(0, .5), (.16, .5), (.3, .3), (.34, .3), (.34, .36), (.2, .58), (0, .58)], "dark"); p.turn([(.27, .285), (.36, .285), (.36, .325), (.27, .325)], "brass"); [p.box(.05, .26, .16, "accent", (.33 * math.sin(a), .44, .33 * math.cos(a)), (-.25, a, 0), .02) for a in np.arange(0, 6, 1.57)]; p.done()

# ---------------------------------------------------------------- heads (base = 0)
def ear(p, s, x, y, z=0, R=.17): p.turn([(0, 0), (R, 0), (R, .06), (R * .7, .1), (0, .1)], "accent", (s * x, y, z), (0, 0, -s * P2), 28); p.turn([(R * .3, .08), (R * .5, .08), (R * .5, .13), (R * .3, .13)], "steel", (s * x, y, z), (0, 0, -s * P2), 20)
def helmet(p, y, w=.63, d=.54):
    p.dome(w, "accent", (0, y, -.02), 0, 90, s=(1, .74, d / w), n=48); p.turn([(w - .04, -.03), (w + .1, -.045), (w + .1, -.01), (w - .02, .035)], "accent", (0, y, .0), s=(1, 1, d / w * 1.06), n=56)
    for x in (-.2, 0, .2): p.dome(w + .035, "accent", (x, y + .0, -.02), -2, 90, s=(.07, .75, d / w), n=24)
    p.box(.24, .17, .12, "steel", (0, y + .17, d - .06), (-.35, 0, 0), .04); p.turn([(0, 0), (.07, 0), (.075, .03), (0, .035)], "cream", (0, y + .19, d + .0), (P2 - .35, 0, 0), 24)
p = Part("head_builder"); w_ = taper(.95, .97, .8, .04); p.box(1.14, .74, .8, "dark", (0, .4, 0), b=.14, warp=w_); p.box(1.2, .19, .86, "shell", (0, .09, .0), b=.08); 
for s in (-1, 1): p.box(.16, .5, .8, "shell", (s * .56, .43, 0), b=.07); ear(p, s, .63, .42); p.vents(s * .3, .06, .43, .16, 2, .055)
p.box(1.1, .55, .12, "shell", (0, .42, -.4), b=.05); visor(p, .92, .46, 0, .42, .42); helmet(p, .74); p.done()
p = Part("head_courier"); p.turn([(0, .0), (.3, .02), (.52, .3), (.54, .55), (.4, .9), (0, 1.04)], "dark", b=.25)
for a0, a1, arc in ((35, 88, (0, .492)), (35, 88, (.508, 1)), (-60, -27, (0, .325)), (-60, -27, (.34, .66)), (-60, -27, (.675, 1)), (-24, 32, (.19, .5)), (-24, 32, (.512, .81))): p.dome(.6, "shell", (0, .5, 0), a0, a1, arc=arc)
[ear(p, s, .57, .5, 0, .19) for s in (-1, 1)]; p.box(1.0, .6, .3, "leaf" if False else "accent", (0, .5, .36), b=.13); visor(p, .78, .42, 0, .5, .5); p.turn([(0, 1.02), (.12, 1.02), (.09, 1.12), (.04, 1.24), (0, 1.24)], "steel"); p.done()
p = Part("rotor"); p.turn([(0, -.04), (.09, -.04), (.09, .03), (.04, .07), (0, .07)], "brass"); [p.box(.62, .022, .13, "accent", (s * .4, 0, 0), (s * .22, 0, 0), .01, cut=3) for s in (-1, 1)]; p.done()
for nm, m in (("head_twin_l", "shell"), ("head_twin_r", "accent")):
    p = Part(nm); p.box(.66, .58, .6, "dark", (0, .36, 0), b=.12); p.box(.7, .15, .64, m, (0, .64, 0), b=.065); p.box(.7, .13, .64, m, (0, .08, 0), b=.055); [p.box(.1, .42, .58, m, (s * .32, .36, -.02), b=.045) for s in (-1, 1)]; p.box(.6, .4, .1, m, (0, .36, -.3), b=.04); visor(p, .5, .31, 0, .36, .3); [p.bolt(s * .375, y, .1, (0, 0, P2), .02) for s in (-1, 1) for y in (.22, .5)]; p.done()
p = Part("head_scout"); p.box(1.1, .6, .68, "dark", (0, .4, 0), b=.26); p.box(1.2, .26, .78, "shell", (0, .66, -.03), (.03, 0, 0), .12, warp=taper(.86, 1.02, .26)); p.box(1.06, .17, .7, "shell", (0, .1, 0), b=.08)
for s in (-1, 1): p.turn([(0, -.24), (.17, -.24), (.2, -.18), (.2, .2), (.15, .26), (0, .26)], "accent", (s * .62, .4, .02), (P2, 0, 0), 28); p.turn([(0, 0), (.13, 0), (.13, .04), (0, .02)], "brass", (s * .62, .4, .27), (P2, 0, 0), 24)
p.box(1.0, .06, .3, "accent", (0, .72, .3), (.25, 0, 0), .025); p.box(.9, .4, .12, "shell", (0, .4, -.34), b=.05); visor(p, .88, .44, 0, .4, .37); p.done()
p = Part("dish"); p.turn([(0, 0), (.05, 0), (.035, .3), (0, .3)], "steel"); q = [(0, .0), (.12, .02), (.25, .08), (.35, .18), (.37, .18), (.27, .05), (.12, -.02), (0, -.03)]; p.turn(q[::-1], "cream", (0, .42, .05), (1.0, 0, 0), 40, .01); p.tube([(0, .42, .06), (.0, .52, .2), (0, .56, .3)], .014, "steel"); p.done()
p = Part("head_gardener"); p.box(1.02, .56, .74, "dark", (0, .33, 0), b=.12); p.box(1.12, .15, .84, "shell", (0, .08, 0), b=.065); [p.box(.14, .42, .76, "shell", (s * .5, .35, 0), b=.06) for s in (-1, 1)]; p.box(1.0, .4, .12, "shell", (0, .35, -.36), b=.05); p.turn([(.4, .6), (.6, .6), (.63, .64), (.63, .7), (.56, .74), (.4, .74)], "accent", s=(1, 1, .86), n=52); p.turn([(0, .7), (.5, .7), (.44, .76), (0, .79)], "rubber", s=(1, 1, .86)); [ear(p, s, .57, .34, 0, .14) for s in (-1, 1)]; visor(p, .86, .4, 0, .34, .38); p.done()
p = Part("plant"); p.tube([(0, 0, 0), (.02, .16, .01), (-.01, .34, 0)], .024, "leaf", 0, 8, 10)
for a, y, k, tl in ((.3, .3, 1, .5), (2.4, .32, 1.05, .45), (4.4, .27, .9, .6), (1.3, .17, .7, .8), (5.4, .36, .7, .2)):
    vs, fs = [], []; n, m = 10, 5
    for side in (1, -1):
        for i in range(n + 1):
            t = i / n
            for j in range(m + 1): u = j / m * 2 - 1; vs.append((u * .1 * math.sin(math.pi * t ** .8) * k, .05 * math.sin(t * 3) - t * t * .1 + abs(u) * .025 + side * .004, t * .3 * k))
    N = (n + 1) * (m + 1)
    for i in range(n):
        for j in range(m): q = [i * (m + 1) + j, i * (m + 1) + j + 1, (i + 1) * (m + 1) + j + 1, (i + 1) * (m + 1) + j]; fs.append(q); fs.append([x + N for x in q[::-1]])
    p.put(rot(np.array(vs), -tl, 0, 0), fs, "leaf", (0, y, 0), (0, a, 0))
p.done()
p = Part("head_architect"); wt = taper(.93, 1.02, .9); p.box(.94, .8, .62, "dark", (0, .46, 0), b=.1, warp=wt); [p.box(.13, .68, .66, "shell", (s * .45, .48, 0), (0, 0, s * .04), .055) for s in (-1, 1)]; p.box(.98, .16, .72, "shell", (0, .1, 0), b=.07); p.box(.86, .15, .7, "shell", (0, .86, 0), b=.06); p.box(.82, .56, .1, "shell", (0, .48, -.32), b=.04); visor(p, .74, .44, 0, .5, .32)
p.box(1.16, .06, .98, "accent", (0, 1.0, 0), (0, .785, 0), .022, cut=5); p.box(.5, .1, .5, "dark", (0, .95, 0), b=.03); p.turn([(0, 0), (.06, 0), (.05, .05), (0, .06)], "brass", (0, 1.03, 0)); p.tube([(-.5, .78, .2), (-.56, .9, .1), (-.52, .98, -.05)], .016, "steel"); p.done()
p = Part("head_tv"); wt = taper(.97, 1, .9, .02); p.box(1.22, .88, .66, "shell", (0, .46, .06), b=.12, warp=wt, cut=6); p.box(.86, .62, .4, "dark", (0, .46, -.36), b=.12, warp=lambda x, y, z: (x * (1 + z * .5), y * (1 + z * .5), z)); p.box(1.12, .78, .06, "cream", (0, .46, .385), b=.03, cut=6); visor(p, .8, .5, -.12, .47, .43)
for y in (.66, .47): p.turn([(0, 0), (.075, 0), (.065, .07), (0, .07)], "brass", (.45, y, .41), (P2, 0, 0), 20); p.box(.015, .08, .02, "dark", (.45, y, .49), b=.005, cut=1, seg=1)
p.vents(.45, .2, .42, .15, 4, .045); p.turn([(0, 0), (.2, 0), (.16, .07), (0, .09)], "accent", (0, .9, .0), n=32); p.done()
p = Part("head_unit"); p.turn([(0, 0), (.42, 0), (.42, .5), (0, .5)], "dark"); [p.turn([(.38, .02), (.5, .02), (.52, .07), (.52, .42), (.5, .47), (.38, .47)], "shell", arc=a) for a in ((.13, .36), (.375, .625), (.64, .87))]; p.turn([(.4, .46), (.54, .46), (.54, .53), (.4, .53)], "steel", n=48); [p.dome(.52, "accent", (0, .52, 0), 4, 58, s=(1, .72, 1), arc=(a + .01, a + .323), n=16) for a in (0, .333, .667)]; p.turn([(0, .82), (.26, .82), (.22, .9), (.12, .92), (0, .92)], "steel"); p.box(.72, .46, .2, "dark", (0, .26, .4), b=.07); visor(p, .58, .34, 0, .26, .48); p.done()

# ---------------------------------------------------------------- the lead
p = Part("head_captain"); w_ = taper(.96, .97, .8, .04); p.box(1.12, .74, .8, "dark", (0, .4, 0), b=.16, warp=w_); p.box(1.2, .19, .86, "shell", (0, .09, 0), b=.085)
for s in (-1, 1): p.box(.16, .54, .8, "shell", (s * .56, .43, 0), b=.075); ear(p, s, .63, .42, 0, .18)
p.box(1.1, .55, .12, "shell", (0, .42, -.4), b=.05); visor(p, .92, .46, 0, .42, .42)
p.turn([(.4, .7), (.6, .7), (.61, .74), (.61, .92), (.4, .92)], "dark", s=(1, 1, .84), n=56); p.turn([(.58, .73), (.635, .73), (.635, .79), (.58, .79)], "brass", s=(1, 1, .84), n=56)
p.turn([(0, .88), (.6, .88), (.76, 1.06), (.74, 1.13), (.5, 1.19), (0, 1.2)], "accent", (0, 0, 0), (-.06, 0, 0), 60, .06, (1, 1, .86))
p.turn([(.5, 0), (.76, -.05), (.78, -.02), (.5, .04)], "dark", (0, .73, .08), (.16, 0, 0), 30, .01, (.86, 1, .86), arc=(-.2, .2))
star = [(math.sin(k * math.pi / 5) * (.15 if k % 2 == 0 else .065), math.cos(k * math.pi / 5) * (.15 if k % 2 == 0 else .065)) for k in range(10)]
p.put([(x, y, 0) for x, y in star] + [(0, 0, .05), (0, 0, -.02)], [[k, (k + 1) % 10, 10] for k in range(10)] + [[(k + 1) % 10, k, 11] for k in range(10)], "brass", (0, .93, .545), (-.1, 0, 0)); p.done()
p = Part("captain_trim")
for s in (-1, 1): p.box(.34, .07, .4, "brass", (s * .56, .56, 0), (0, 0, -s * .12), .03); [p.turn([(0, 0), (.022, 0), (.022, .11), (0, .11)], "brass", (s * .73, .42, z), n=8, b=.005) for z in np.arange(-.16, .17, .064)]
p.box(1.02, .09, .7, "brass", (0, -.4, 0), b=.03); p.box(.18, .15, .08, "brass", (0, -.4, .35), b=.03); p.done()
p = Part("cape"); vs, fs = [], []; n, m = 18, 24
for side in (0, 1):
    for i in range(n + 1):
        t = i / n
        for j in range(m + 1):
            u = j / m * 2 - 1; fold = math.sin(u * 13) * .045 * t; vs.append((u * (.42 + .36 * t), -t * 1.12, -.08 - .22 * t + (.2 * abs(u) ** 2) * (1 - t * .4) + fold - side * .025))
N = (n + 1) * (m + 1)
for i in range(n):
    for j in range(m): a = i * (m + 1) + j; q = [a, a + 1, a + m + 2, a + m + 1]; fs.append(q[::-1]); fs.append([x + N for x in q])
p.put(vs, fs, "accent"); p.done()
p = Part("podium"); p.turn([(0, 0), (1.62, 0), (1.62, .08), (1.5, .14), (1.42, .3), (0, .3)], "dark", n=64, b=.04); p.turn([(1.36, .28), (1.46, .28), (1.46, .335), (1.36, .335)], "brass", n=64); p.turn([(1.5, .02), (1.67, .02), (1.67, .07), (1.5, .07)], "brass", n=64); [p.bolt(1.54 * math.sin(a), .13, 1.54 * math.cos(a), (.8, a, 0), .035) for a in np.arange(0, 6.28, .392)]; p.done()

# ---------------------------------------------------------------- furniture and ships
p = Part("console"); p.turn([(0, 0), (.5, 0), (.5, .07), (.34, .13), (.28, .44), (0, .44)], "dark", n=8, b=.03); p.box(1.72, .14, .64, "shell", (0, .55, 0), (.24, 0, 0), .055, cut=6); p.box(1.46, .03, .42, "rubber", (0, .625, -.02), (.24, 0, 0), .012); p.box(1.6, .09, .1, "accent", (0, .47, .3), b=.03); [p.box(.1, .17, .6, "steel", (s * .84, .55, 0), (.24, 0, 0), .035) for s in (-1, 1)]; p.tube([(-.3, .4, -.2), (-.55, .2, -.35), (-.5, .03, -.7), (-.2, .03, -.95)], .035, "rubber", .2); p.vents(0, .16, .33, .3, 4, .055); p.done()
p = Part("machine"); p.box(1.56, .44, .72, "dark", (0, .25, 0), b=.07); p.box(1.46, .3, .08, "shell", (0, .27, .36), b=.035); [p.bolt(s * .66, y, .41, R=.022) for s in (-1, 1) for y in (.17, .37)]; p.vents(.36, .18, .4, .4, 4, .055); p.turn([(0, 0), (.12, 0), (.12, .04), (0, .04)], "brass", (-.3, .27, .39), (P2, 0, 0), 28); p.turn([(0, 0), (.085, 0), (.085, .05), (0, .05)], "cream", (-.3, .27, .4), (P2, 0, 0), 24); p.box(1.64, .06, .8, "rubber", (0, .03, 0), b=.025)
for i in (-1, 0, 1): p.turn([(.12, 0), (.2, 0), (.2, .1), (.17, .14), (.12, .14)], "steel", (i * .45, .46, 0), n=28)
p.tube([(.7, .3, 0), (1.05, .16, -.25), (1.0, .06, -.8), (.55, .4, -1.05), (.3, .7, -1.0)], .05, "rubber", .22); p.tube([(-.7, .3, .1), (-.98, .2, 0), (-.95, .06, -.6), (-.5, .3, -.95)], .035, "accent"); p.done()
p = Part("mat"); p.box(3.9, .05, 3.5, "accent", (0, .02, 0), b=.02, cut=10); p.box(3.66, .06, 3.26, "cloth", (0, .022, 0), b=.02, cut=10); p.done()
p = Part("rack"); [p.box(.08, 1.5, .5, "steel", (s * .5, .75, 0), b=.025) for s in (-1, 1)]; p.box(1.0, 1.2, .05, "dark", (0, .86, -.18), b=.02, cut=5); [p.box(1.06, .06, .52, "accent", (0, y, 0), b=.02) for y in (.12, .62, 1.12, 1.5)]
for x, y, h, m in ((-.32, .15, .3, "brass"), (-.1, .15, .22, "cream"), (.2, .15, .34, "shell"), (.3, .65, .26, "cream"), (.02, .65, .2, "accent")): p.turn([(0, 0), (.1, 0), (.1, h * .8), (.06, h), (0, h)], m, (x, y, .03), n=20)
p.box(.3, .2, .3, "shell", (-.3, .76, .02), (0, .2, 0), .03); p.turn([(0, 0), (.035, 0), (.035, .36), (0, .36)], "accent", (-.3, 1.15, .1), (0, 0, .15), 12); p.turn([(.05, 0), (.1, 0), (.1, .05), (.05, .05)], "steel", (-.36, 1.5 - .02, .1), (P2, 0, 0), 20); p.box(.3, .12, .16, "steel", (.2, 1.22, .05), (0, .3, 0), .03); p.done()
p = Part("dock"); p.turn([(0, 0), (.38, 0), (.36, .08), (.2, .14), (0, .14)], "dark"); p.turn([(0, .1), (.1, .1), (.1, 1.1), (.17, 1.16), (.17, 1.42), (.1, 1.5), (0, 1.5)], "shell"); [p.turn([(.09, y), (.17, y + .02), (.17, y + .05), (.09, y + .07)], "brass") for y in (.3, .45, .6)]; p.box(.2, .16, .12, "accent", (0, 1.28, .14), b=.03); p.tube([(.1, 1.2, .05), (.38, .95, .1), (.32, .4, .15), (.14, .7, .14)], .03, "rubber", .22); p.done()
p = Part("toolbox"); p.box(.72, .32, .4, "accent", (0, .18, 0), b=.04); p.box(.74, .08, .42, "steel", (0, .36, 0), b=.025); [p.box(.08, .1, .05, "brass", (x, .32, .21), b=.012) for x in (-.2, .2)]; p.tube([(-.22, .4, 0), (-.18, .53, 0), (.18, .53, 0), (.22, .4, 0)], .028, "dark"); p.done()
p = Part("mug"); p.turn([(0, 0), (.1, 0), (.105, .2), (.085, .2), (.08, .03), (0, .03)], "cream", n=26, b=.01); p.turn([(.098, .06), (.109, .06), (.109, .12), (.098, .12)], "accent", n=26, b=.006); p.tube([(.1, .15, 0), (.17, .14, 0), (.165, .06, 0), (.1, .05, 0)], .017, "cream"); p.turn([(0, .165), (.084, .165)], "dark", n=20); p.done()
p = Part("crate"); p.box(.9, .9, .9, "dark", (0, .45, 0), b=.04); [p.box(.78, .78, .06, "accent", a, r, .03) for a, r in (((0, .45, .45), (0, 0, 0)), ((0, .45, -.45), (0, 0, 0)), ((.45, .45, 0), (0, P2, 0)), ((-.45, .45, 0), (0, P2, 0)), ((0, .9, 0), (P2, 0, 0)))]; [p.box(.12, .94, .12, "steel", (x, .47, z), b=.03) for x in (-.43, .43) for z in (-.43, .43)]; p.box(.3, .06, .08, "steel", (0, .55, .49), b=.02); p.done()
p = Part("dart"); hull = [(0, -1.35), (.24, -1.35), (.34, -.9), (.36, -.2), (.24, .7), (.1, 1.75), (0, 1.8)]; p.turn(hull, "shell", r=(P2, 0, 0), n=20, b=.12, s=(1, 1, 1)); p.box(.42, .16, 1.5, "shell", (0, .22, -.55), b=.07); p.dome(.24, "glow", (0, .24, .28), 0, 90, s=(.8, .85, 1.9)); p.turn([(.2, 0), (.245, 0), (.245, .05), (.2, .05)], "dark", (0, .24, .28), s=(.84, 1, 1.95))
for s in (-1, 1):
    sweep = lambda x, y, z, s=s: (x, y * (1 - .4 * abs(x + s * .75) / 1.5), z * (1 - .5 * (x * s + .75) / 1.5) - (x * s + .75) * .5)
    p.box(1.5, .1, 1.0, "shell", (s * 1.0, .02, -.45), (0, 0, s * .06), .035, sweep, 6); p.box(.5, .115, .8, "accent", (s * 1.3, .04, -.62), (0, 0, s * .06), .03, lambda x, y, z, s=s: (x, y, z * (1 - .35 * (x * s + .25)) - (x * s + .25) * .5)); p.turn([(0, -.62), (.15, -.62), (.2, -.5), (.2, .3), (.13, .52), (0, .52)], "steel", (s * .47, .1, -.95), (P2, 0, 0), 24); p.turn([(.13, -.72), (.17, -.72), (.19, -.6), (.13, -.6)], "dark", (s * .47, .1, -.95), (P2, 0, 0), 24); p.turn([(0, -.9), (.035, -.9), (.035, .7), (.05, .72), (.05, .84), (0, .84)], "dark", (s * 1.74, .06, -.6), (P2, 0, 0), 12); p.box(.05, .5, .5, "accent", (s * .47, .42, -1.2), (-.35, 0, -s * .3), .02); p.vents(s * .3, .1, .2, .1, 1)
[p.box(random.uniform(.06, .16), .05, random.uniform(.06, .2), random.choice(["dark", "steel", "brass"]), (random.uniform(-.14, .14), .31, z), b=.012, cut=1) for z in np.arange(-1.2, -.1, .16)]; p.done()
p = Part("ring"); p.turn([(.8, -.1), (1.02, -.12), (1.1, 0), (1.02, .12), (.8, .1), (.76, 0), (.8, -.1)], "shell", n=64, b=.05); [p.turn([(.79, -.13), (1.13, -.13), (1.13, .13), (.79, .13), (.79, -.13)], "accent", arc=(a, a + .06), n=8) for a in (.095, .345, .595, .845)]; p.dome(.44, "dark", (0, 0, 0), -90, -4); p.dome(.44, "shell", (0, 0, 0), 4, 90); p.turn([(.4, -.04), (.47, -.04), (.47, .04), (.4, .04)], "steel", n=44); p.dome(.24, "glow", (0, .22, .22), -20, 90, r=(.8, 0, 0))
for s in (-1, 1): p.box(.56, .12, .26, "steel", (s * .62, 0, 0), b=.04); p.box(.2, .05, .4, "accent", (s * .62, .07, 0), b=.02); p.turn([(0, -.3), (.05, -.3), (.05, .8), (.07, .82), (.07, .95), (0, .95)], "dark", (s * .95, 0, .2), (P2, 0, 0), 12); p.turn([(0, -.3), (.14, -.3), (.16, -.1), (.1, .2), (0, .2)], "steel", (s * .42, 0, -.75), (P2, 0, 0), 20)
p.done()

# ---------------------------------------------------------------- the cute cast: round heads, bean bodies, mittens and boots
# head shapes are repeated in station.js (HEADS), which wraps the glowing face round them
def chead(name, a, b, c, n, cy=.54, mat="shell", ears=True, stripe=True):
    p = Part(name); p.blob(a, b, c, n, mat, (0, cy, 0), nu=52, nv=32); p.turn([(0, -.03), (.3, -.03), (.34, .02), (.3, .07), (0, .07)], "dark", n=40)
    if stripe: p.blob(.13, b * 1.022, c * 1.022, n, "accent", (0, cy, 0), nu=28, nv=32, lo=24, hi=90)
    if ears:
        for s in (-1, 1): p.blob(.1, .2, .2, 2.4, "accent", (s * (a + .015), cy - .03, 0), nu=26, nv=16); p.blob(.05, .1, .1, 2.2, "cream", (s * (a + .1), cy - .03, 0), nu=18, nv=10)
    return p
p = chead("c_builder", .69, .54, .58, 2.7, stripe=False); p.dome(.56, "accent", (0, .84, -.03), 0, 90, s=(1.04, .74, .92), n=54, thick=.03); p.turn([(.5, -.03), (.69, -.045), (.72, -.01), (.69, .03), (.5, .045)], "accent", (0, .85, .02), (.06, 0, 0), 54, .02, (1, 1, .95)); p.dome(.6, "cream", (0, .84, -.03), 0, 90, s=(.17, .74, .92), n=24, thick=.03); p.done()
p = chead("c_courier", .64, .58, .6, 2.1); p.turn([(0, 1.08), (.13, 1.08), (.1, 1.16), (.04, 1.26), (0, 1.26)], "cream"); p.done()
chead("c_scout", .73, .5, .56, 2.6).done()
p = chead("c_gardener", .68, .5, .58, 2.7, stripe=False); p.turn([(.3, .93), (.5, .93), (.53, .99), (.5, 1.05), (.3, 1.05)], "accent", n=52); p.turn([(0, 1.0), (.42, 1.0), (.3, 1.06), (0, 1.09)], "leaf", n=36); p.done()
p = chead("c_architect", .65, .54, .57, 3.0, stripe=False); p.box(1.22, .07, 1.22, "accent", (0, 1.13, 0), (0, .785, 0), .03, cut=5); p.blob(.46, .16, .44, 2.6, "dark", (0, 1.03, 0), nu=30, nv=14); p.blob(.07, .05, .07, 2, "brass", (0, 1.18, 0), nu=16, nv=10); p.done()
p = chead("c_tv", .7, .56, .54, 4.2, stripe=False); p.blob(.24, .1, .2, 2.2, "accent", (0, 1.11, 0), nu=28, nv=14); p.done()
p = chead("c_unit", .62, .54, .58, 2.3, stripe=False); p.turn([(.4, .9), (.5, .9), (.5, .96), (.4, .98)], "accent", n=48); p.blob(.22, .14, .22, 2.2, "steel", (0, 1.06, 0), nu=28, nv=14); p.done()
p = chead("c_captain", .69, .54, .58, 2.7, stripe=False); p.turn([(.4, .86), (.58, .86), (.6, .9), (.6, 1.02), (.4, 1.02)], "dark", s=(1, 1, .9), n=56); p.turn([(.56, .86), (.625, .86), (.625, .91), (.56, .91)], "brass", s=(1, 1, .9), n=56); p.blob(.76, .17, .69, 2.3, "accent", (0, 1.13, -.02), (-.08, 0, 0), nu=52, nv=18)
p.turn([(.45, 0), (.76, -.06), (.78, -.02), (.45, .05)], "dark", (0, .87, .04), (.2, 0, 0), 34, .012, (.84, 1, .92), arc=(-.19, .19)); p.put([(x * 1.15, y * 1.15, 0) for x, y in star] + [(0, 0, .06), (0, 0, -.02)], [[k, (k + 1) % 10, 10] for k in range(10)] + [[(k + 1) % 10, k, 11] for k in range(10)], "brass", (0, 1.03, .575), (-.12, 0, 0)); p.done()
chead("c_twin_l", .42, .4, .4, 2.6, .42, ears=False).done(); chead("c_twin_r", .42, .4, .4, 2.6, .42, mat="accent", ears=False, stripe=False).done()
p = Part("c_torso"); p.blob(.45, .44, .39, 2.5, "shell", (0, -.02, 0), nu=44, nv=26, warp=lambda x, y, z: (x * (1 - y * .22), y, z * (1 - y * .22))); p.blob(.29, .27, .1, 2.4, "cream", (0, -.04, .335), (-.09, 0, 0), nu=36, nv=18); p.turn([(.09, 0), (.125, 0), (.125, .035), (.09, .035)], "accent", (0, .04, .42), (P2 - .09, 0, 0), 28, .01); [p.blob(.03, .03, .02, 2, "accent" if k else "brass", (-.05 + k * .1, -.17, .43), nu=14, nv=8) for k in (0, 1)]
p.turn([(0, .36), (.2, .36), (.24, .4), (.2, .45), (0, .45)], "dark", n=36); p.blob(.27, .28, .14, 2.8, "accent", (0, .02, -.41), nu=30, nv=18); p.turn([(0, -.03), (.16, -.03), (.16, .03), (0, .03)], "cream", (0, .06, -.54), (P2, 0, 0), 26); [p.blob(.1, .12, .12, 2.2, "accent", (s * .44, .2, 0), nu=22, nv=14) for s in (-1, 1)]; p.done()
p = Part("c_upper"); p.turn([(0, -.09), (.1, -.09), (.1, .09), (0, .09)], "steel", r=(0, 0, P2)); p.turn([(0, -.06), (.055, -.06), (.055, .13), (0, .13)], "brass", r=(0, 0, P2)); p.turn([(0, -.27), (.05, -.27), (.05, -.05), (0, -.05)], "steel", n=22); p.turn([(.045, -.2), (.075, -.2), (.075, -.08), (.045, -.08)], "dark", n=22); p.piston((.075, -.26, .02), (.075, -.02, .02), .022); p.done()
p = Part("c_fore"); p.turn([(0, -.085), (.08, -.085), (.08, .085), (0, .085)], "steel", r=(0, 0, P2)); p.turn([(0, -.27), (.062, -.27), (.078, -.2), (.078, -.07), (.05, -.03), (0, -.03)], "shell", n=30, b=.012); p.turn([(.06, -.19), (.085, -.19), (.085, -.15), (.06, -.15)], "accent", n=30, b=.006); p.turn([(0, -.34), (.042, -.34), (.042, -.26), (0, -.26)], "steel", n=20); p.tube([(-.07, .0, -.05), (-.12, -.1, -.06), (-.05, -.26, -.05)], .014, "rubber", .2); p.done()
p = Part("c_palm"); p.turn([(0, -.075), (.05, -.075), (.082, -.045), (.082, .0), (.05, .02), (0, .02)], "dark", n=30, b=.01); p.turn([(.07, -.035), (.09, -.035), (.09, -.012), (.07, -.012)], "steel", n=30, b=.004); p.done()
p = Part("c_finger"); p.box(.032, .08, .036, "steel", (0, -.035, 0), b=.01, cut=1); p.turn([(0, -.022), (.021, -.022), (.021, .022), (0, .022)], "dark", (0, -.08, 0), (0, 0, P2), 12, .005); p.box(.028, .065, .03, "rubber", (0, -.11, .008), (-.25, 0, 0), .01, cut=1); p.done()
p = Part("c_leg"); p.turn([(0, -.24), (.1, -.24), (.12, -.12), (.11, .03), (0, .06)], "dark", n=26, b=.05); [p.turn([(.09, y), (.128, y + .02), (.09, y + .04)], "rubber", n=24, b=.008) for y in (-.2, -.14, -.08)]; p.blob(.2, .165, .29, 2.5, "accent", (0, -.32, .06), nu=34, nv=20, warp=lambda x, y, z: (x, max(y, -.12), z)); p.turn([(0, 0), (.21, 0), (.225, .03), (.21, .06), (0, .06)], "cream", (0, -.47, .06), n=36, s=(1, 1, 1.38)); p.done()
p = Part("c_hips"); p.blob(.3, .12, .26, 2.6, "dark", nu=30, nv=14); p.done()
p = Part("c_trim"); p.turn([(.4, -.05), (.475, -.05), (.475, .03), (.4, .03)], "brass", (0, -.2, 0), s=(1, 1, .9), n=48); p.box(.17, .14, .06, "brass", (0, -.21, .43), b=.03)
for s in (-1, 1): p.blob(.17, .07, .17, 2.4, "brass", (s * .42, .32, 0), (0, 0, -s * .3), nu=26, nv=12)
p.done()

# ---------------------------------------------------------------- the rolling cast: ball bodies with a dome head that slides on top
p = Part("ball"); p.blob(.715, .715, .715, 2, "shell", nu=48, nv=28)
p.dome(.728, "dark", (0, 0, 0), -11, 11, r=(0, 0, P2), n=84, thick=.03, nl=4)
for k in range(26): a = 2 * math.pi * k / 26; p.box(.2, .035, .075, "rubber", (0, .735 * math.cos(a), .735 * math.sin(a)), (a, 0, 0), .012, cut=1)
for q in (-1, 1):
    p.dome(.732, "accent", (0, 0, 0), 16, 31, r=(0, 0, -q * P2), n=72, thick=.03, nl=3); p.dome(.734, "accent", (0, 0, 0), 56, 90, r=(0, 0, -q * P2), n=8, thick=.03, nl=4); p.dome(.744, "steel", (0, 0, 0), 76, 90, r=(0, 0, -q * P2), n=8, thick=.03, nl=3)
    for k in range(6): a = 2 * math.pi * k / 6; n = Vector((q * .72, .7 * math.cos(a), .7 * math.sin(a))).normalized(); p.turn([(0, -.03), (.075, -.03), (.075, .012), (.05, .02), (0, .008)], "dark", tuple(n * .717), (math.atan2(n.z, math.hypot(n.x, n.y)) if False else math.acos(n.y), math.atan2(n.x, n.z), 0), 6, .006)
p.done()
# the head sits with y = 0 on top of the ball; its eye looks along +z, a little up
EY = math.radians(24)
def lens(p, yaw, pitch, rad, R=.56, y0=.17):
    c = math.cos(pitch); at = (R * c * math.sin(yaw), y0 + R * math.sin(pitch), R * c * math.cos(yaw)); q = (P2 - pitch, yaw, 0)
    p.turn([(0, -.08), (rad * 1.2, -.08), (rad * 1.2, .035), (rad * 1.02, .06), (rad, .03), (0, .02)], "dark", at, q, 48, .012); p.turn([(rad * 1.16, -.05), (rad * 1.32, -.05), (rad * 1.3, .012), (rad * 1.16, .025)], "steel", at, q, 48, .008)
for nm, eye in (("dome", .27), ("dome_small", .27)):
    p = Part(nm); p.turn([(0, -.04), (.3, -.04), (.36, .02), (.36, .07), (0, .07)], "dark", n=48, b=.015); p.blob(.62, .34, .5, 2.7, "shell", (0, .36, -.03), nu=56, nv=32); p.blob(.13, .352, .515, 2.7, "accent", (0, .366, -.036), nu=24, nv=32, lo=12)
    for q in (-1, 1): p.turn([(0, 0), (.17, 0), (.19, .04), (.15, .11), (0, .12)], "accent", (q * .57, .36, -.03), (0, 0, -q * P2), 34, .02); p.turn([(0, .1), (.07, .1), (.07, .15), (0, .15)], "steel", (q * .57, .36, -.03), (0, 0, -q * P2), 22, .01)
    p.box(.44, .05, .06, "dark", (0, .5, -.52), b=.02); lens(p, 0, EY, eye); [p.blob(.032, .032, .02, 2, "lamp", (q * .37, .2, .425), nu=14, nv=8) for q in (-1, 1)]; p.done()
p = Part("cap"); p.turn([(.36, 0), (.5, 0), (.52, .03), (.52, .14), (.36, .14)], "dark", n=52); p.turn([(.49, 0), (.545, 0), (.545, .04), (.49, .04)], "brass", n=52); p.blob(.66, .15, .62, 2.3, "accent", (0, .23, -.02), (-.08, 0, 0), nu=52, nv=18)
p.turn([(.4, 0), (.66, -.05), (.68, -.02), (.4, .045)], "dark", (0, .01, .03), (.2, 0, 0), 32, .012, (.84, 1, .92), arc=(-.18, .18)); p.put([(x, y, 0) for x, y in star] + [(0, 0, .055), (0, 0, -.02)], [[k, (k + 1) % 10, 10] for k in range(10)] + [[(k + 1) % 10, k, 11] for k in range(10)], "brass", (0, .14, .54), (-.12, 0, 0)); p.done()
p = Part("board"); p.box(1.08, .06, 1.08, "accent", (0, .12, 0), (0, .785, 0), .025, cut=5); p.blob(.34, .13, .34, 2.4, "dark", (0, .04, 0), nu=30, nv=14); p.blob(.06, .045, .06, 2, "brass", (0, .165, 0), nu=16, nv=10); p.done()

# ---------------------------------------------------------------- special guests: a sapling and a robot cat
def bark(k=1.):
    def f(x, y, z):
        a = math.atan2(x, z); q = 1 + k * (.055 * math.sin(a * 7 + y * 4 + math.sin(y * 9)) + .03 * math.sin(a * 17 + y * 11) + .02 * math.sin(y * 31 + a * 3)); return x * q, y, z * q
    return f
def leaf_at(p, at, r, s=1.): p.blob(.085 * s, .15 * s, .018, 1.7, "accent", at, r, nu=14, nv=10, warp=lambda x, y, z: (x, y, z + .9 * x * x / s - .5 * y * y / s))
# Truffle, a shy mushroom forager
p = Part("mush_head"); p.blob(.36, .36, .34, 2.3, "white", (0, .34, 0), nu=44, nv=26); p.turn([(.2, .5), (.62, .47), (.7, .53), (.66, .66), (.5, .86), (.26, 1.0), (0, 1.05)], "shell", n=72, b=.08, warp=lambda x, y, z: (x, y + .035 * math.sin(math.atan2(x, z) * 3 + 1), z)); p.turn([(.3, .52), (.6, .485), (.6, .5), (.3, .55)], "white", n=60, b=.01)
for a, h, q in ((.2, .74, .1), (1.25, .7, .075), (2.3, .78, .09), (3.5, .7, .1), (4.6, .76, .07), (5.6, .8, .085), (.9, .92, .06), (3.0, .94, .07)): c = .66 - (h - .66) * 1.15; p.blob(q, q * .8, q * .5, 2, "white", (c * math.sin(a), h, c * math.cos(a)), (-.75 * math.cos(a), a, 0), nu=18, nv=10)
p.tube([(-.07, .2, .325), (0, .175, .338), (.07, .2, .325)], .0095, "ink", 0, 6, 10); [p.blob(.05, .032, .015, 2, "pink", (q * .225, .24, .265), (0, q * .7, 0), nu=16, nv=10) for q in (-1, 1)]; p.done()
p = Part("mush_body"); p.blob(.27, .4, .25, 2.4, "white", nu=40, nv=24, warp=lambda x, y, z: (x * (1 - y * .35), y, z * (1 - y * .35)))
for k in range(9): a = math.pi + (k - 4) * .5; p.blob(.13, .25, .02, 1.7, "accent", (.25 * math.sin(a), .1, .24 * math.cos(a)), (.28 * math.cos(a), a, 0), nu=16, nv=14)
p.turn([(.14, .24), (.25, .22), (.26, .28), (.17, .33)], "accent", n=40, b=.02); p.blob(.05, .05, .03, 2, "brass", (0, .26, .25), nu=16, nv=10); p.tube([(.2, .24, .1), (.02, .05, .27), (-.26, -.12, .1)], .017, "brown", 0, 7, 12); p.box(.15, .16, .1, "brown", (-.27, -.18, .1), (0, -.6, 0), .035); p.done()
p = Part("mush_leg"); p.blob(.095, .22, .095, 2.3, "white", (0, -.15, 0), nu=22, nv=14); p.blob(.12, .09, .17, 2.4, "brown", (0, -.385, .035), nu=24, nv=14); p.done()
p = Part("mush_upper"); p.blob(.07, .18, .07, 2.2, "white", (0, -.12, 0), nu=20, nv=12); p.done()
p = Part("mush_fore"); p.blob(.068, .17, .068, 2.2, "white", (0, -.1, 0), nu=20, nv=12); p.blob(.085, .085, .08, 2.1, "white", (0, -.27, .01), nu=20, nv=12); p.done()

# Nimbus, a pocket-sized storm
def fluff(p, spots, mat="white"): [p.blob(q, q * .86, q, 2, mat, c, nu=20, nv=12) for *c, q in spots]
p = Part("volt_head"); p.blob(.52, .44, .46, 2.3, "shell", (0, .45, 0), nu=48, nv=28); fluff(p, [(0, .93, .02, .21), (-.23, .87, .04, .18), (.23, .87, .04, .18), (-.41, .73, -.02, .15), (.41, .73, -.02, .15), (-.12, .9, -.22, .19), (.14, .9, -.22, .18), (0, .8, .27, .13), (-.2, .78, .23, .11), (.2, .78, .23, .11), (-.36, .7, -.24, .16), (.36, .7, -.24, .16)])
for q in (-1, 1): p.tube([(q * .2, .98, 0), (q * .28, 1.14, .02), (q * .24, 1.28, .05)], .035, "ink", 0, 8, 10); p.blob(.06, .06, .06, 2, "lamp", (q * .235, 1.33, .06), nu=16, nv=10); fluff(p, [(q * .52, .4, 0, .11), (q * .5, .27, -.02, .085)])
p.tube([(-.08, .29, .435), (0, .25, .448), (.08, .29, .435)], .011, "ink", 0, 6, 10); p.done()
p = Part("volt_body"); p.blob(.36, .4, .33, 2.3, "shell", nu=42, nv=26); p.blob(.23, .25, .09, 2.2, "white", (0, -.04, .265), nu=28, nv=16); fluff(p, [(-.2, .3, .14, .13), (0, .3, .22, .13), (.2, .3, .14, .13), (-.27, .28, -.08, .13), (.27, .28, -.08, .13), (0, .28, -.24, .15), (0, -.16, -.42, .17), (.1, -.05, -.52, .12), (-.09, -.03, -.5, .11)]); p.done()
p = Part("volt_leg"); p.blob(.14, .2, .15, 2.3, "shell", (0, -.17, 0), nu=24, nv=14); p.blob(.15, .1, .2, 2.3, "white", (0, -.37, .04), nu=24, nv=14); p.done()
p = Part("volt_upper"); p.blob(.09, .17, .09, 2.2, "shell", (0, -.11, 0), nu=20, nv=12); p.done()
p = Part("volt_fore"); p.blob(.085, .14, .085, 2.2, "shell", (0, -.07, 0), nu=20, nv=12); fluff(p, [(0, -.21, .01, .1)]); p.done()

# Mirelle, a very small stargazer
p = Part("moon_head"); p.blob(.43, .42, .4, 2.25, "skin", (0, .42, .02), nu=48, nv=28, warp=lambda x, y, z: (x * (1 + min(0, y) * .3), y, z)); p.blob(.49, .47, .45, 2.2, "hair", (0, .47, -.06), nu=48, nv=28, warp=lambda x, y, z: (x, y, z if z < .1 else .1 + (z - .1) * (.98 if y > .2 else .1)))
for k in range(7): x = (k - 3) * .115; p.tube([(x * .7, .84, .24), (x * .95, .74, .39 - abs(x) * .2), (x * 1.08, .61, .425 - abs(x) * .3)], .062, "hair", 0, 9, 8)
for q in (-1, 1): p.tube([(q * .4, .62, .14), (q * .48, .36, .17), (q * .46, .14, .2), (q * .37, .05, .24)], .075, "hair", 0, 9, 10); p.blob(.05, .032, .015, 2, "pink", (q * .265, .28, .33), (0, q * .65, 0), nu=16, nv=10)
for k in range(8): a = math.pi + (k - 3.5) * .36; p.tube([(.34 * math.sin(a), .7, .32 * math.cos(a)), (.5 * math.sin(a), .32, .45 * math.cos(a)), (.42 * math.sin(a), .06, .38 * math.cos(a))], .095, "hair", 0, 9, 8)
p.tube([(-.045, .22, .4), (0, .205, .405), (.045, .22, .4)], .009, "ink", 0, 6, 8)
p.turn([(.3, .76), (.78, .72), (.8, .75), (.46, .83), (.4, .9), (.3, 1.1), (.17, 1.32), (.05, 1.55), (0, 1.58)], "accent", n=66, b=.03, warp=lambda x, y, z: (x + max(0, y - 1.05) ** 2 * .75, y - max(0, y - 1.25) ** 2 * .6, z - max(0, y - 1.05) ** 2 * .3)); p.turn([(.4, .84), (.455, .84), (.42, .93), (.38, .93)], "brass", n=60, b=.01); p.blob(.05, .05, .05, 2, "lamp", (.2, 1.5, -.09), nu=16, nv=10)
p.put([(x * .62, y * .62, 0) for x, y in star] + [(0, 0, .035), (0, 0, -.02)], [[k, (k + 1) % 10, 10] for k in range(10)] + [[(k + 1) % 10, k, 11] for k in range(10)], "brass", (0, .9, .425), (-.25, 0, 0)); p.done()
p = Part("moon_body"); p.surf(lambda a, t: ((.13 + .2 * (1 - t) ** 1.2) * math.sin(a), -.4 + t * .77, (.12 + .19 * (1 - t) ** 1.2) * math.cos(a)), 44, 20, "white"); p.surf(lambda a, t: ((.16 + .23 * (1 - t) ** 1.1 + .012 * math.sin(a * 9) * (1 - t)) * math.sin(a), -.36 + t * .75, (.14 + .22 * (1 - t) ** 1.1 + .012 * math.sin(a * 9) * (1 - t)) * math.cos(a) - .055), 72, 20, "accent"); p.turn([(.36, -.36), (.405, -.36), (.4, -.33), (.36, -.33)], "brass", (0, 0, -.055), s=(1, 1, .94), n=60, b=.008); p.blob(.05, .05, .025, 2, "brass", (0, .27, .15), nu=18, nv=10); p.done()
p = Part("moon_leg"); p.turn([(0, -.38), (.06, -.38), (.065, .05), (0, .06)], "white", n=22, b=.02); p.turn([(0, -.36), (.09, -.36), (.1, -.2), (.08, -.19), (0, -.2)], "brown", n=24, b=.015); p.blob(.095, .075, .16, 2.4, "brown", (0, -.395, .045), nu=24, nv=12); p.done()
p = Part("moon_upper"); p.turn([(0, -.3), (.095, -.3), (.065, .04), (0, .07)], "accent", n=28, b=.03); p.done()
p = Part("moon_fore"); p.turn([(0, -.17), (.08, -.2), (.13, -.2), (.095, .02), (0, .05)], "accent", n=28, b=.02); p.turn([(.09, -.21), (.137, -.21), (.137, -.185), (.09, -.185)], "brass", n=28, b=.005); p.blob(.052, .07, .048, 2.2, "skin", (0, -.255, 0), nu=18, nv=12); p.done()

p = Part("cat_head"); p.blob(.6, .47, .5, 2.9, "shell", (0, .5, 0), nu=52, nv=32); p.blob(.47, .2, .1, 3, "dark", (0, .56, .45), nu=44, nv=18); p.blob(.15, .1, .09, 2.2, "cream", (0, .3, .46), nu=24, nv=14)
for s_ in (-1, 1): p.surf(lambda a, t: ((.17 * (1 - t) ** .75 + .004) * math.sin(a), t * .5, (.17 * (1 - t) ** .75 + .004) * .5 * math.cos(a)), 26, 16, "shell", (s_ * .36, .84, -.02), (0, 0, -s_ * .26)); p.surf(lambda a, t: ((.1 * (1 - t) ** .75 + .003) * math.sin(a), t * .36, (.1 * (1 - t) ** .75 + .003) * .35 * math.cos(a)), 20, 12, "accent", (s_ * .365, .88, .05), (0, 0, -s_ * .26)); p.blob(.03, .03, .02, 2, "lamp", (s_ * .5, .32, .33), nu=12, nv=8)
p.blob(.045, .03, .03, 2, "accent", (0, .35, .545), nu=14, nv=8); p.tube([(-.07, .27, .535), (-.03, .245, .548), (0, .27, .552), (.03, .245, .548), (.07, .27, .535)], .009, "ink", 0, 6, 8); p.done()
p = Part("cat_body"); p.blob(.37, .43, .33, 2.5, "shell", nu=44, nv=26); p.turn([(.2, .3), (.29, .28), (.29, .35), (.2, .39)], "accent", n=44, b=.02); p.box(.2, .13, .05, "dark", (0, .02, .32), b=.03); [p.box(.035, .06 + .03 * k, .02, "lamp", (-.05 + k * .05, .005 + .012 * k, .35), b=.006) for k in range(3)]
p.tube([(0, -.22, -.3), (.05, -.2, -.6), (.12, .15, -.72), (.02, .48, -.62), (.1, .66, -.6)], .038, "shell", 0, 9, 14); [p.turn([(.03, y), (.052, y + .015), (.03, y + .03)], "accent", (.03, 0, -.63), n=16, b=.004) for y in (.4, .47)]; p.done()
p = Part("cat_leg"); p.blob(.17, .23, .18, 2.3, "shell", (0, -.15, 0), nu=28, nv=16); p.blob(.19, .12, .27, 2.4, "cream", (0, -.36, .06), nu=30, nv=16); p.done()
p = Part("cat_upper"); p.blob(.1, .19, .1, 2.2, "shell", (0, -.13, 0), nu=22, nv=14); p.done()
p = Part("cat_fore"); p.blob(.095, .17, .095, 2.2, "shell", (0, -.1, 0), nu=22, nv=14); p.turn([(.06, -.24), (.105, -.24), (.105, -.2), (.06, -.2)], "accent", n=24, b=.01); p.blob(.135, .125, .135, 2.1, "cream", (0, -.31, .01), nu=24, nv=14); p.done()

# ---------------------------------------------------------------- the station itself
def beam(p):
    p.box(4.9, .36, .5, "dark", (0, 2.88, 0), b=.06, cut=8); p.box(4.9, .08, .56, "accent", (0, 3.09, 0), b=.03, cut=8); p.box(4.3, .07, .06, "lamp", (0, 2.76, .25), b=.02); [p.bolt(x, 2.93, .26, R=.03) for x in np.arange(-2, 2.1, .5)]
    for s in (-1, 1): p.box(.32, 3.0, .56, "cream", (s * 2.45, 1.5, 0), b=.05, cut=6); p.box(.34, .12, .58, "accent", (s * 2.45, 1.02, 0), b=.02)
p = Part("wall"); beam(p); p.box(4.9, .96, .36, "dark", (0, .48, 0), b=.04, cut=8); p.box(4.9, .1, .54, "steel", (0, .99, .04), b=.03, cut=8)
for x in (-1.5, 0, 1.5): p.box(1.4, .66, .08, "cream", (x, .52, .2), b=.04); [p.bolt(x + a * .6, .52 + b * .24, .245, R=.022) for a in (-1, 1) for b in (-1, 1)]
p.vents(-1.5, .42, .245, .7, 4, .06); p.box(.5, .2, .04, "lamp", (1.5, .52, .24), b=.02); p.tube([(-2.4, .1, .3), (-1, .1, .3), (1, .1, .3), (2.4, .1, .3)], .05, "brass")
for s in (-1, 1): p.box(.1, 1.78, .16, "steel", (s * .82, 1.86, 0), b=.03)
p.box(4.6, 1.72, .02, "glass", (0, 1.86, -.06), b=.005, cut=1, seg=1); p.done()
p = Part("door"); beam(p)
for s in (-1, 1):
    p.box(1.42, 2.72, .36, "dark", (s * 1.7, 1.36, 0), b=.04, cut=5); p.box(1.12, .8, .08, "cream", (s * 1.72, .55, .2), b=.04); p.box(1.12, 1.4, .08, "cream", (s * 1.72, 1.78, .2), b=.04); p.box(.16, 2.52, .6, "accent", (s * 1.04, 1.26, 0), b=.04, cut=5); [p.bolt(s * 1.72 + a * .47, y, .245, R=.022) for a in (-1, 1) for y in (.27, .83, 1.2, 2.36)]
p.box(2.24, .2, .6, "accent", (0, 2.56, 0), b=.04); p.box(1.96, 2.5, .04, "rubber", (0, 1.25, -.22), b=.01); p.box(.36, .5, .05, "dark", (1.66, 1.6, .25), b=.03); p.box(.24, .16, .03, "lamp", (1.66, 1.7, .28), b=.01); p.box(.9, .1, .05, "lamp", (0, 2.56, .3), b=.02); p.done()
p = Part("leaf_door"); p.box(.98, 2.46, .1, "cream", (0, 1.23, 0), b=.03, cut=5); p.box(.8, .5, .05, "dark", (0, 1.75, .05), b=.05); p.box(.68, .38, .03, "glass", (0, 1.75, .08), b=.02); [p.box(.98, .09, .03, "accent", (0, y, .055), b=.01) for y in (.55, .72, .89)]; p.done()
p = Part("step")
for k, h in enumerate((.6, .4, .2)): p.box(4.9, h, .42, "dark", (0, h / 2, .2 + .4 * k), b=.03, cut=10); p.box(4.9, .05, .1, "accent", (0, h - .01, .36 + .4 * k), b=.02, cut=10); p.box(4.5, .025, .02, "lamp", (0, h - .07, .415 + .4 * k), b=.005, cut=1, seg=1)
p.done()
p = Part("rail"); [p.turn([(0, 0), (.09, 0), (.09, .05), (.045, .09), (.04, .74), (0, .74)], "steel", (0, 0, z), n=16) for z in (-1.42, 0, 1.42)]; p.tube([(0, .74, -1.5), (0, .74, -.5), (0, .74, .5), (0, .74, 1.5)], .055, "accent"); p.tube([(0, .42, -1.5), (0, .42, -.5), (0, .42, .5), (0, .42, 1.5)], .03, "steel"); p.box(.06, .16, 3.0, "dark", (0, .1, 0), b=.02, cut=6); p.done()
p = Part("pylon"); p.turn([(0, 0), (.36, 0), (.34, .1), (.2, .16), (0, .16)], "dark"); p.turn([(0, .1), (.13, .1), (.11, 1.3), (.17, 1.36), (.17, 1.46), (0, 1.46)], "cream"); p.turn([(0, 1.44), (.15, 1.44), (.15, 1.82), (0, 1.82)], "lamp"); [p.turn([(.14, y), (.19, y), (.19, y + .05), (.14, y + .05)], "accent") for y in (1.44, 1.6, 1.78)]; p.turn([(0, 1.8), (.22, 1.8), (.12, 1.94), (0, 1.96)], "dark"); p.done()
p = Part("table"); p.turn([(0, 0), (.62, 0), (.6, .08), (.3, .18), (.22, .6), (.7, .72), (0, .72)], "dark", n=48); p.turn([(0, .7), (1.0, .7), (1.05, .76), (1.0, .84), (.72, .84), (.7, .8), (0, .8)], "cream", n=60); p.turn([(.8, .83), (.88, .83), (.88, .86), (.8, .86)], "lamp", n=60); p.turn([(1.02, .73), (1.08, .73), (1.08, .79), (1.02, .79)], "accent", n=60); [p.box(.22, .03, .14, "dark", (.94 * math.sin(a), .85, .94 * math.cos(a)), (0, a, 0), .01) for a in (.8, 2.4, 3.9, 5.5)]; p.done()
p = Part("bar"); p.box(1.7, 2.0, .7, "accent", (0, 1.0, 0), b=.12, cut=8); p.box(1.4, .74, .16, "dark", (0, 1.0, .32), b=.05); p.box(1.5, .1, .5, "steel", (0, .62, .42), b=.03); p.box(1.3, .3, .05, "lamp", (0, 1.62, .36), b=.04)
for x, m in ((-.42, "brass"), (0, "cream"), (.42, "brass")): p.turn([(0, 0), (.15, 0), (.15, .4), (.08, .48), (0, .48)], m, (x, .9, .3), n=26); p.turn([(0, 0), (.03, 0), (.03, .16), (0, .16)], "steel", (x, .9, .46), (P2, 0, 0), 12)
for x in (-.5, -.2, .5): p.turn([(0, 0), (.1, 0), (.105, .2), (.085, .2), (.08, .03), (0, .03)], "cream", (x, .67, .52), n=22, b=.01)
p.box(1.3, .3, .06, "cream", (0, .28, .35), b=.04); p.vents(.35, .22, .39, .4, 3, .06); p.turn([(0, 0), (.2, 0), (.2, .24), (.1, .32), (0, .32)], "steel", (-.4, 1.98, 0), n=28); p.tube([(-.4, 2.25, 0), (-.1, 2.45, 0), (.3, 2.3, 0), (.4, 1.98, 0)], .05, "brass"); p.done()
p = Part("pouf"); p.turn([(0, 0), (.38, 0), (.46, .12), (.46, .3), (.36, .42), (0, .44)], "cloth", n=36, b=.08); p.turn([(.43, .19), (.485, .19), (.485, .235), (.43, .235)], "accent", n=36); p.done()
p = Part("pot"); p.turn([(0, 0), (.28, 0), (.42, .5), (.48, .52), (.48, .62), (.38, .62), (.36, .54), (0, .54)], "cream", n=40); p.turn([(.36, .26), (.4, .26), (.415, .34), (.37, .34)], "accent", n=40); p.done()
p = Part("scrub"); p.turn([(0, .06), (.4, .06), (.46, .12), (.46, .22), (.38, .32), (0, .36)], "cream", n=44); p.turn([(.44, .1), (.5, .1), (.5, .17), (.44, .17)], "accent", n=44); p.turn([(0, 0), (.36, 0), (.36, .07), (0, .07)], "rubber", n=30); p.box(.34, .18, .2, "dark", (0, .32, .2), b=.06); p.box(.1, .1, .03, "lamp", (-.07, .33, .3), b=.03); p.box(.1, .1, .03, "lamp", (.07, .33, .3), b=.03); p.turn([(0, 0), (.02, 0), (.012, .3), (0, .3)], "steel", (-.2, .3, -.15), n=12); p.turn([(0, 0), (.04, .02), (.04, .06), (0, .08)], "accent", (-.2, .58, -.15), n=12); p.done()

bpy.ops.export_scene.gltf(filepath=os.path.join(HERE, ("kit-fine.glb" if HI else "kit.glb")), export_format="GLB", export_apply=True, export_yup=True, export_texcoords=False, export_tangents=False, export_animations=False, export_materials="PLACEHOLDER" if "--ph" in sys.argv else "EXPORT", export_vertex_color="ACTIVE", export_all_vertex_colors=True)
print(("kit-fine.glb" if HI else "kit.glb"), os.path.getsize(os.path.join(HERE, ("kit-fine.glb" if HI else "kit.glb"))) // 1024, "KB")
