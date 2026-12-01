"""A flat-faceted shell finite-element check of the Slit Boom's beam-theory stiffnesses.

Written in the independent review of this idea; it shares no code with boom.js. Needs numpy and scipy.
    python3 shellcheck.py          prints the closed-tube check and one mesh-convergence check
    python3 shellcheck.py --regen  re-solves all 52 settings and rewrites shellcheck.json (about 6 minutes)
boom.test.mjs reads shellcheck.json and compares it with the page's beam theory.

Model: every facet of the tube is a flat rectangle with a 4-node membrane element (selective reduced
shear), a Mindlin plate element with MITC4 transverse shear, and a drilling penalty on the rotation
about the normal (0.1 G t; the capped default tube moved by 0.4% and the L = 80 mm one by 0.3% when it was
varied from 0.01 to 1).
Circumferential facets of 5 degrees, 2.5 mm axial elements; at four settings a 2.5 degree, 1.0 mm mesh
agreed to within 1%. The root ring (z = 0) is clamped. Units N, mm, MPa; E = 3000, nu = 0.36.

Cases:  'capped' root clamped, top ring tied to a rigid cap that is free to translate, pure torque
        'bare'   root clamped, top edge loaded by equal tangential nodal forces with the net force removed;
                 stiffness T^2 / (work done by the loads)
        'hand'   root clamped, top ring translations follow a rigid rotation about the tube axis,
                 everything else at the top free
Checks: a closed tube gives G Jc / L to 0.3% in every case; the element has exactly six zero modes (rigid body).
"""
import numpy as np, scipy.sparse as sp, scipy.sparse.linalg as spl, sys, math

def local_K(E, nu, t, ha, hb, alpha_d=0.1):
    G = E / (2 * (1 + nu))
    Dm = E * t / (1 - nu ** 2) * np.array([[1, nu, 0], [nu, 1, 0], [0, 0, (1 - nu) / 2]])
    Db = E * t ** 3 / (12 * (1 - nu ** 2)) * np.array([[1, nu, 0], [nu, 1, 0], [0, 0, (1 - nu) / 2]])
    ks = 5.0 / 6.0 * G * t
    xi = np.array([-1, 1, 1, -1.0]); et = np.array([-1, -1, 1, 1.0])
    def N(x, e): return 0.25 * (1 + xi * x) * (1 + et * e)
    def dNx(x, e): return 0.25 * xi * (1 + et * e) / ha
    def dNy(x, e): return 0.25 * et * (1 + xi * x) / hb
    # dof order per node: u v w tx ty tz
    def col(i, d): return 6 * i + d
    K = np.zeros((24, 24))
    g = 1 / math.sqrt(3)
    gps = [(-g, -g), (g, -g), (g, g), (-g, g)]
    area_w = ha * hb  # weight 1 * 1 * det
    for (x, e) in gps:
        n, nx, ny = N(x, e), dNx(x, e), dNy(x, e)
        # membrane normal part (2x2 Gauss)
        B = np.zeros((2, 24))
        for i in range(4):
            B[0, col(i, 0)] = nx[i]; B[1, col(i, 1)] = ny[i]
        Dn = Dm[:2, :2]
        K += B.T @ Dn @ B * area_w
        # bending
        Bb = np.zeros((3, 24))
        for i in range(4):
            Bb[0, col(i, 4)] = nx[i]
            Bb[1, col(i, 3)] = -ny[i]
            Bb[2, col(i, 4)] = ny[i]; Bb[2, col(i, 3)] = -nx[i]
        K += Bb.T @ Db @ Bb * area_w
        # drilling: k (sum N tz - 0.5 (dv/dx - du/dy))^2
        Bd = np.zeros((1, 24))
        for i in range(4):
            Bd[0, col(i, 5)] = n[i]
            Bd[0, col(i, 1)] = -0.5 * nx[i]
            Bd[0, col(i, 0)] = 0.5 * ny[i]
        K += (alpha_d * G * t) * Bd.T @ Bd * area_w
        # MITC4 shear
        def Bxz(x2, e2):
            b = np.zeros(24)
            n2, nx2 = N(x2, e2), dNx(x2, e2)
            for i in range(4):
                b[col(i, 2)] = nx2[i]; b[col(i, 4)] = n2[i]
            return b
        def Byz(x2, e2):
            b = np.zeros(24)
            n2, ny2 = N(x2, e2), dNy(x2, e2)
            for i in range(4):
                b[col(i, 2)] = ny2[i]; b[col(i, 3)] = -n2[i]
            return b
        Bs = np.vstack([0.5 * (1 + e) * Bxz(0, 1) + 0.5 * (1 - e) * Bxz(0, -1),
                        0.5 * (1 + x) * Byz(1, 0) + 0.5 * (1 - x) * Byz(-1, 0)])
        K += ks * Bs.T @ Bs * area_w
    # membrane shear, 1-point
    nx, ny = dNx(0, 0), dNy(0, 0)
    Bsh = np.zeros((1, 24))
    for i in range(4):
        Bsh[0, col(i, 0)] = ny[i]; Bsh[0, col(i, 1)] = nx[i]
    K += Dm[2, 2] * Bsh.T @ Bsh * (4 * ha * hb)
    return K

def slit_angle(R, t, g):
    return 2 * math.asin(min(1.0, g / (2 * (R - t / 2))))

def solve(R, t, L, g, E=3000.0, nu=0.36, case='capped', dth_deg=4.0, dz=1.5, closed=False, alpha_d=0.1, T=1000.0):
    if closed:
        alpha = 2 * math.pi
    else:
        g = min(g, 2 * (R - t / 2) * 0.999999)
        alpha = 2 * math.pi - slit_angle(R, t, g)
    nc = max(8, int(math.ceil(alpha / math.radians(dth_deg))))
    nz = max(4, int(math.ceil(L / dz)))
    ths = -alpha / 2 + alpha * np.arange(nc + 1) / nc
    zs = L * np.arange(nz + 1) / nz
    ncn = nc if closed else nc + 1   # number of distinct node columns
    def nid(ic, k): return (ic % ncn) * (nz + 1) + k
    nnode = ncn * (nz + 1)
    X = np.zeros((nnode, 3))
    for ic in range(ncn):
        for k in range(nz + 1):
            X[nid(ic, k)] = (R * math.cos(ths[ic]), R * math.sin(ths[ic]), zs[k])
    # element stiffness: chord length same for all elements
    chord = 2 * R * math.sin(alpha / nc / 2)
    ha, hb = chord / 2, (L / nz) / 2
    Kl = local_K(E, nu, t, ha, hb, alpha_d)
    rows, cols, vals = [], [], []
    for ic in range(nc):
        thm = 0.5 * (ths[ic] + ths[ic + 1])
        ex = np.array([-math.sin(thm), math.cos(thm), 0]); ey = np.array([0, 0, 1.0]); ez = np.array([math.cos(thm), math.sin(thm), 0])
        Lam = np.vstack([ex, ey, ez])
        Tm = np.zeros((24, 24))
        for i in range(8):
            Tm[3 * i:3 * i + 3, 3 * i:3 * i + 3] = Lam
        Kg = Tm.T @ Kl @ Tm
        ks = np.arange(nz)
        n0 = (ic % ncn) * (nz + 1) + ks; n1 = ((ic + 1) % ncn) * (nz + 1) + ks
        nodes = np.stack([n0, n1, n1 + 1, n0 + 1], axis=1)  # (nz,4)
        dofs = (6 * nodes[:, :, None] + np.arange(6)[None, None, :]).reshape(nz, 24)
        rows.append(np.repeat(dofs, 24, axis=1).ravel())
        cols.append(np.tile(dofs, (1, 24)).ravel())
        vals.append(np.tile(Kg.ravel(), nz))
    ndof = 6 * nnode
    Kfull = sp.coo_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), shape=(ndof, ndof)).tocsr()
    # boundary conditions
    root = [nid(ic, 0) for ic in range(ncn)]
    top = [nid(ic, nz) for ic in range(ncn)]
    fixed = set(6 * n + d for n in root for d in range(6))
    master = ndof  # master dofs ndof..ndof+5 (translation x,y,z, rotation x,y,z) at (0,0,L)
    # build P: reduced -> full (+ master)
    free_dofs = [d for d in range(ndof) if d not in fixed]
    if case == 'capped':
        topdofs = set(6 * n + d for n in top for d in range(6))
        indep = [d for d in free_dofs if d not in topdofs]
        red = {d: i for i, d in enumerate(indep)}
        nred = len(indep) + 6
        pr, pc, pv = [], [], []
        for d, i in red.items(): pr.append(d); pc.append(i); pv.append(1.0)
        m0 = len(indep)
        for n in top:
            x, y, z = X[n]; rx, ry, rz = x - 0.0, y - 0.0, 0.0
            # u = um + th x r : ux = umx + thy*rz - thz*ry ; uy = umy + thz*rx - thx*rz ; uz = umz + thx*ry - thy*rx
            for d in range(3): pr.append(6 * n + d); pc.append(m0 + d); pv.append(1.0)
            pr += [6 * n + 0, 6 * n + 0]; pc += [m0 + 4, m0 + 5]; pv += [rz, -ry]
            pr += [6 * n + 1, 6 * n + 1]; pc += [m0 + 5, m0 + 3]; pv += [rx, -rz]
            pr += [6 * n + 2, 6 * n + 2]; pc += [m0 + 3, m0 + 4]; pv += [ry, -rx]
            for d in range(3, 6): pr.append(6 * n + d); pc.append(m0 + d); pv.append(1.0)
        P = sp.coo_matrix((pv, (pr, pc)), shape=(ndof, nred)).tocsr()
        Kr = (P.T @ Kfull @ P).tocsc()
        f = np.zeros(nred); f[m0 + 5] = T
        # tiny regularisation not needed: root clamped
        xr = spl.splu(Kr, permc_spec="MMD_AT_PLUS_A").solve(f)
        phi = xr[m0 + 5]
        return T / phi
    if case == 'hand':
        # translations of top nodes follow rigid rotation about the axis (master theta_z); rotations free
        topt = set(6 * n + d for n in top for d in range(2))
        indep = [d for d in free_dofs if d not in topt]
        red = {d: i for i, d in enumerate(indep)}
        nred = len(indep) + 1
        pr, pc, pv = [], [], []
        for d, i in red.items(): pr.append(d); pc.append(i); pv.append(1.0)
        m0 = len(indep)
        for n in top:
            x, y, z = X[n]
            pr += [6 * n + 0, 6 * n + 1]; pc += [m0, m0]; pv += [-y, x]
        P = sp.coo_matrix((pv, (pr, pc)), shape=(ndof, nred)).tocsr()
        Kr = (P.T @ Kfull @ P).tocsc()
        f = np.zeros(nred); f[m0] = T
        xr = spl.splu(Kr, permc_spec="MMD_AT_PLUS_A").solve(f)
        return T / xr[m0]
    if case == 'bare':
        # tangential nodal forces equal per unit arc, net force removed by a uniform lateral force on the edge
        idx = {d: i for i, d in enumerate(free_dofs)}
        Kr = Kfull[free_dofs][:, free_dofs].tocsc()
        f = np.zeros(ndof)
        w = np.full(len(top), 1.0)
        if not closed: w[0] = w[-1] = 0.5
        F = np.zeros((len(top), 2))
        for j, n in enumerate(top):
            x, y, _ = X[n]; r = math.hypot(x, y)
            F[j] = w[j] * np.array([-y, x]) / r  # tangential direction
        net = F.sum(axis=0)
        F -= net / len(top)  # uniform lateral correction (weighted equally per node)
        Tq = sum(X[n][0] * F[j][1] - X[n][1] * F[j][0] for j, n in enumerate(top))
        for j, n in enumerate(top):
            f[6 * n + 0] = F[j][0]; f[6 * n + 1] = F[j][1]
        scale = T / Tq
        f *= scale
        u = np.zeros(ndof)
        u[free_dofs] = spl.splu(Kr, permc_spec="MMD_AT_PLUS_A").solve(f[free_dofs])
        W = f @ u  # = T * phi_eff
        return T * T / W
    raise ValueError(case)


def beam_closed(R, t, L, E=3000.0, nu=0.36):
    return E / (2 * (1 + nu)) * math.pi / 2 * ((R + t / 2) ** 4 - (R - t / 2) ** 4) / L

def _job(a):
    R, t, L, g, tag = a
    return dict(R=R, t=t, L=L, g=g, set=tag, **{c: round(solve(R, t, L, g, case=c, dth_deg=5.0, dz=2.5), 1) for c in ('capped', 'bare', 'hand')})

def points():
    named = [(10, 1, 150, 2), (10, 1, 100, 2), (10, 1, 80, 2), (10, 1, 40, 2), (16, .85, 160, 1.2), (16, .85, 80, 1.2),
             (12, 1.2, 60, 1.2), (16, 1.6, 40, 1.2), (16, .85, 160, 30), (8, 1.6, 160, 14.4), (8, .85, 40, 1.2), (8, 1.6, 40, 1.2)]
    pts = [(*p, 'named') for p in named]
    rng = np.random.default_rng(79)   # 40 settings from the printable box, slit gap log-uniform
    for _ in range(40):
        R = rng.uniform(8, 16); t = rng.uniform(.85, 1.6); L = rng.uniform(40, 160)
        g = math.exp(rng.uniform(math.log(1.2), math.log(30)))
        pts.append((round(R, 2), round(t, 2), round(L), round(g, 1), 'random'))
    return pts

if __name__ == '__main__':
    import json, os
    here = os.path.dirname(os.path.abspath(__file__))
    if '--regen' in sys.argv:
        from multiprocessing import Pool
        with Pool(4) as p:
            res = p.map(_job, points())
        json.dump(dict(E=3000, nu=0.36, mesh='5 deg facets, 2.5 mm axial elements', points=res), open(os.path.join(here, 'shellcheck.json'), 'w'), indent=1)
        print('wrote', len(res), 'settings')
    else:
        w = np.linalg.eigvalsh(local_K(3000, 0.36, 1.0, 0.35, 0.75))
        print('element: six smallest eigenvalues', np.round(w[:6], 9), ', seventh', round(w[6], 3))
        for case in ('capped', 'bare', 'hand'):
            k = solve(10, 1.0, 150, 2, closed=True, case=case, dth_deg=5.0, dz=2.5)
            print('closed tube,', case, ': shell / (G Jc / L) =', round(k / beam_closed(10, 1.0, 150), 4))
        for kw in (dict(dth_deg=5.0, dz=2.5), dict(dth_deg=2.5, dz=1.0)):
            print('default slit tube, capped, mesh', kw, ': %.1f N.mm/rad' % solve(10, 1.0, 150, 2, case='capped', **kw))
