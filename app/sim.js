/* AlignSim: a virtual car, alignment kit and phone, producing raw DeviceMotion samples.
   Used by the in-app practice mode and by the validation tests. */
(function (root) {
  'use strict';
  const C = root.AlignCore || (typeof require !== 'undefined' ? require('./core.js') : null);
  const { V, Q, D2R, R2D } = C;
  const G = 9.80665;

  function rng(seed) { let s = (seed >>> 0) % 2147483647; if (s <= 0) s += 2147483646; return () => (s = s * 16807 % 2147483647) / 2147483647; }
  const gauss = r => { let u = 0; while (!u) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); };
  const smooth = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (x * (6 * x - 15) + 10);
  const slerp = (a, b, t) => { let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]; if (d < 0) { b = b.map(v => -v); d = -d; } if (d > 0.9995) return Q.norm(a.map((v, i) => v + t * (b[i] - v))); const th = Math.acos(d), s = Math.sin(th); return a.map((v, i) => (Math.sin((1 - t) * th) * v + Math.sin(t * th) * b[i]) / s); };
  const rotAbout = (v, ax, deg) => Q.rot(Q.axisAngle(ax, deg * D2R), v);

  class SimCar {
    constructor(r, o = {}) {
      const g = s => gauss(r) * s;
      this.truth = o.truth || {
        LF: { toe: 0.05 + g(0.12), camber: -2.6 + g(0.35), caster: 6.6 + g(0.5), sai: 13.2 + g(0.5) },
        RF: { toe: 0.05 + g(0.12), camber: -2.6 + g(0.35), caster: 6.6 + g(0.5), sai: 13.2 + g(0.5) },
        LR: { toe: 0.08 + g(0.1), camber: -1.8 + g(0.3) },
        RR: { toe: 0.08 + g(0.1), camber: -1.8 + g(0.3) },
      };
      this.yaw0 = o.yaw0 != null ? o.yaw0 : r() * 360;
      this.pitch = o.pitch != null ? o.pitch : g(0.35); // nose up +
      this.roll = o.roll != null ? o.roll : g(0.3);    // right side down +
      this.bodyYaw = o.bodyYaw != null ? o.bodyYaw : 1 + g(1.5); // symmetric body reference surfaces
      this.bodyTilt = o.bodyTilt != null ? o.bodyTilt : -10 + g(4); // rocker face tilt (top inward negative)
      this.wb = 2475; this.track = 1465; this.ack = o.ack != null ? o.ack : 0.55 + g(0.1);
      // car -> world: yaw, then pitch (nose-up = rotation about +Y by -pitch), then roll (about +X)
      this.Rc = Q.mul(Q.mul(Q.axisAngle([0, 0, 1], this.yaw0 * D2R), Q.axisAngle([0, 1, 0], -this.pitch * D2R)), Q.axisAngle([1, 0, 0], this.roll * D2R));
      this.rackFn = () => 0;
    }
    rack(t) { return this.rackFn(t); }
    wheelAngles(rack) { // rack = left wheel angle in a left turn; inner wheel gets |rack|
      const outer = x => { const ideal = Math.atan(1 / (1 / Math.tan(x * D2R) + this.track / this.wb)) * R2D; return x - this.ack * (x - ideal); };
      if (Math.abs(rack) < 1e-9) return { L: 0, R: 0 };
      return rack > 0 ? { L: rack, R: outer(rack) } : { L: -outer(-rack), R: rack };
    }
    w(v) { return Q.rot(this.Rc, v); }
    // surface frame in world: f (forward line), u (in-plane up), n (outward normal)
    surface(name, t) {
      const side = name[0] === 'L' || name === 'BL' ? 'L' : 'R'; const s = side === 'L' ? 1 : -1;
      if (name === 'BL' || name === 'BR') {
        const a = this.bodyYaw * D2R; const f = [Math.cos(a), s * Math.sin(a), 0];
        const nh = side === 'L' ? V.cross([0, 0, 1], f) : V.cross(f, [0, 0, 1]); const gm = this.bodyTilt * D2R;
        const u = V.add(V.mul([0, 0, 1], Math.cos(gm)), V.mul(nh, Math.sin(gm))), n = V.sub(V.mul(nh, Math.cos(gm)), V.mul([0, 0, 1], Math.sin(gm)));
        return { side, f: this.w(f), u: this.w(u), n: this.w(n) };
      }
      const tr = this.truth[name]; const tt = tr.toe * D2R, gm = tr.camber * D2R;
      const f = [Math.cos(tt), -s * Math.sin(tt), 0];
      const nh = side === 'L' ? V.cross([0, 0, 1], f) : V.cross(f, [0, 0, 1]);
      let u = V.add(V.mul([0, 0, 1], Math.cos(gm)), V.mul(nh, Math.sin(gm))), n = V.sub(V.mul(nh, Math.cos(gm)), V.mul([0, 0, 1], Math.sin(gm))), ff = f;
      if (name[1] === 'F') {
        const d = this.wheelAngles(this.rack(t || 0))[side];
        const k = this.axis(name);
        const q = Q.axisAngle(k, d * D2R); ff = Q.rot(q, ff); u = Q.rot(q, u); n = Q.rot(q, n);
      }
      return { side, f: this.w(ff), u: this.w(u), n: this.w(n) };
    }
    axis(name) { const tr = this.truth[name], s = name[0] === 'L' ? 1 : -1; return V.unit([-Math.tan(tr.caster * D2R), -s * Math.tan(tr.sai * D2R), 1]); }
    floorNormal() { return this.w([0, 0, 1]); }
  }

  class SimRig {
    constructor(seed, o = {}) {
      const r = this.r = rng(seed || 1); const g = s => gauss(r) * s;
      this.car = new SimCar(r, o.car || {});
      this.platform = o.platform || 'ios';
      this.kit = Object.assign({ wedge: g(0.3), Lerr: g(0.8), edgeErr: g(0.25), bump: o.flatCase ? g(0.05) : 1.2 + g(0.4) }, o.kit || {});
      const E = s => [[1 + g(s), g(s / 2), g(s / 2)], [g(s / 2), 1 + g(s), g(s / 2)], [g(s / 2), g(s / 2), 1 + g(s)]];
      this.sens = Object.assign({
        aM: E(0.008), aBias: [g(0.05), g(0.05), g(0.07)], aNoise: 0.012,
        gM: E(0.004), gBias: [g(0.0003), g(0.0003), g(0.0003)], gWalk: 6e-7, gNoise: 0.0007,
        rate: 60, jitter: 1.5, unitRad: false, gyro: true,
      }, o.sens || {});
      // printed phone gauge: pad-face errors per side of feet (deg about gauge z and y), phone seat in the cradle,
      // and per-placement contact noise (roll about the chord, heading), user's level / plumb error
      this.gauge = Object.assign({ aP: g(0.05), aM: g(0.05), bP: g(0.4), bM: g(0.4), phi: [g(0.15), g(0.15), g(0.1)], psi: 0.15, contact: 0.006, level: 0.3, plumb: 0.35 }, o.gauge || {});
      this.earth = V.mul([Math.cos(28.5 * D2R), 0, Math.sin(28.5 * D2R)], 7.2921e-5);
      this.tableN = V.unit([g(0.008), g(0.008), 1]); this.tableYaw = r() * 360;
      this.t = 0; this.lastQ = null; this.carryAcc = 0;
      this.segs = []; this.holdFn = this.poseFn({ kind: 'table', face: 'up' });
      this.gb = this.sens.gBias.slice();
      this.events = [];
    }
    /* ---- poses: return function(t) -> body->world quaternion ---- */
    poseFn(spec) {
      const r = this.r, g = s => gauss(r) * s, car = this.car, kit = this.kit;
      const seat = [g(0.02), g(0.02), g(0.006)]; // placement repeatability (deg) about body x,y,z
      const applySeat = q => Q.mul(Q.mul(Q.mul(q, Q.axisAngle([1, 0, 0], seat[0] * D2R)), Q.axisAngle([0, 1, 0], seat[1] * D2R)), Q.axisAngle([0, 0, 1], seat[2] * D2R));
      if (spec.kind === 'table') {
        const n = this.tableN, a = (this.tableYaw + (spec.turned ? 180 : 0) + g(2)) * D2R;
        let y = V.unit(V.sub([Math.cos(a), Math.sin(a), 0], V.mul(n, V.dot([Math.cos(a), Math.sin(a), 0], n))));
        let z = spec.face === 'up' ? n : V.mul(n, -1); const x = V.cross(y, z);
        let q = Q.fromAxes(x, y, z); if (spec.face === 'up') q = Q.mul(q, Q.axisAngle([1, 0, 0], kit.bump * D2R));
        q = applySeat(q); return () => q;
      }
      if (spec.kind === 'stand') { // leaning back against a wall on one edge
        const lam = (8 + r() * 14) * D2R, a = r() * 2 * Math.PI, w = [Math.cos(a), Math.sin(a), 0];
        const z = V.add(V.mul(w, Math.cos(lam)), [0, 0, Math.sin(lam)]), up = V.sub(V.mul([0, 0, 1], Math.cos(lam)), V.mul(w, Math.sin(lam)));
        let x, y;
        if (spec.axis === 'yu' || spec.axis === 'yd') { y = spec.axis === 'yu' ? up : V.mul(up, -1); x = V.cross(y, z); }
        else { x = spec.axis === 'xl' ? up : V.mul(up, -1); y = V.cross(z, x); }
        const q = applySeat(Q.fromAxes(x, y, z)); return () => q;
      }
      if (spec.kind === 'gtoe' || spec.kind === 'gcam') return this.gaugePose(spec);
      if (spec.kind === 'floor') {
        // a 250 mm gauge samples less floor than a long bar: more local unevenness, but its back is flat (no camera bump)
        const n = car.floorNormal(); const ls = spec.gauge ? 0.03 : 0.015; const local = [g(ls), g(ls)];
        const lat = spec.axis === 'front' || spec.axis === 'rear';
        let dir = lat ? car.w([0, -1, 0]) : car.w([1, 0, 0]); if (spec.dir < 0) dir = V.mul(dir, -1);
        const nn = V.unit(V.add(n, V.add(V.mul(car.w([1, 0, 0]), local[0] * D2R), V.mul(car.w([0, 1, 0]), local[1] * D2R))));
        const key = spec.axis; this._floorLocal = this._floorLocal || {}; if (!this._floorLocal[key]) this._floorLocal[key] = nn; const N = this._floorLocal[key];
        const y = V.unit(V.sub(dir, V.mul(N, V.dot(dir, N)))), z = N, x = V.cross(y, z);
        let q = Q.mul(Q.fromAxes(x, y, z), Q.axisAngle([1, 0, 0], (spec.gauge ? this.gauge.phi[0] : kit.bump) * D2R)); q = applySeat(q); return () => q;
      }
      if (spec.kind === 'toe') {
        const e = Math.max(-0.5, Math.min(0.5, g(0.3)));
        return t => {
          const S = car.surface(spec.surf, t); const side = S.side;
          // the user levels the bar against gravity (the app shows its slope), to within e
          const psi = e * D2R - Math.asin(Math.max(-1, Math.min(1, S.f[2])));
          const d = V.unit(V.add(V.mul(S.f, Math.cos(psi)), V.mul(S.u, Math.sin(psi))));
          const e1 = side === 'L' ? d : V.mul(d, -1), e2 = S.n, e3 = V.cross(e1, e2);
          const c1 = rotAbout(e1, e3, kit.wedge), s = rotAbout(e3, c1, kit.Lerr);
          const z = spec.faceDown ? V.mul(s, -1) : s;
          const sgn = side === 'L' ? spec.dir : -spec.dir; const y = V.unit(V.sub(V.mul(c1, sgn), V.mul(z, V.dot(V.mul(c1, sgn), z))));
          const x = V.cross(y, z);
          let q = Q.fromAxes(x, y, z);
          const right = V.dot(x, V.mul(e2, -1)) > 0; q = Q.mul(q, Q.axisAngle([0, 0, 1], (right ? 1 : -1) * kit.edgeErr / 2 * D2R));
          if (!spec.faceDown) q = Q.mul(q, Q.axisAngle([1, 0, 0], kit.bump * 0.1 * D2R));
          return applySeat(q);
        };
      }
      if (spec.kind === 'strapFlat') { // carrier clamped flat on a bar bungeed level across the rim: rigid with the wheel from strapping on
        const toeFn = this.poseFn({ kind: 'toe', surf: spec.surf, dir: 1 }); let local = null;
        return t => { const S = car.surface(spec.surf, t); const W = Q.fromAxes(S.f, S.u, V.cross(S.f, S.u)); if (!local) local = Q.mul(Q.conj(W), toeFn(t)); return Q.mul(W, local); };
      }
      if (spec.kind === 'camber' || spec.kind === 'strap') {
        const inplane = g(2), bow = g(0.01);
        let local = null;
        const build = t => {
          const S = car.surface(spec.surf, t);
          const e1 = rotAbout(S.u, S.n, inplane), e2 = rotAbout(S.n, V.cross(e1, S.n), bow);
          const z = e2, y0 = spec.ori === 'D' ? V.mul(e1, -1) : e1; const y = V.unit(V.sub(y0, V.mul(z, V.dot(y0, z)))), x = V.cross(y, z);
          let q = Q.fromAxes(x, y, z); q = Q.mul(q, Q.axisAngle([1, 0, 0], kit.bump * D2R)); return { q, S };
        };
        if (spec.kind === 'camber') { return t => applySeat(build(t).q); }
        // strapped: fixed relative to the knuckle from the moment of strapping
        return t => {
          const S = car.surface(spec.surf, t);
          const W = Q.fromAxes(S.f, S.u, V.cross(S.f, S.u)); // right-handed frame fixed to the wheel
          if (!local) { const b = build(t); local = Q.mul(Q.conj(W), applySeat(b.q)); }
          return Q.mul(W, local);
        };
      }
      throw new Error('unknown pose ' + spec.kind);
    }
    /* Phone gauge on the rim lip (or a body surface). The feet facing the surface set the gauge's x axis to the
       surface normal (plus that pair's pad error); the user turns it in the surface plane until the phone reads
       level (toe: top chord, phone flat) or plumb (camber: A upright at the rear, D upside down at the front). */
    gaugePose(spec) {
      const r = this.r, g = s => gauss(r) * s, car = this.car, G = this.gauge;
      const psi = g(G.psi), cn = g(G.contact);
      const clampD = (x, m) => Math.max(-m, Math.min(m, x));
      const target = spec.kind === 'gtoe' ? clampD(g(G.level), 0.5) : clampD(g(G.plumb), 0.8);
      const phiQ = Q.mul(Q.mul(Q.axisAngle([1, 0, 0], G.phi[0] * D2R), Q.axisAngle([0, 1, 0], G.phi[1] * D2R)), Q.axisAngle([0, 0, 1], G.phi[2] * D2R));
      const build = (S, rot) => {
        let gy, gz;
        if (spec.kind === 'gtoe') { gy = V.mul(S.f, spec.dir < 0 ? -1 : 1); gz = S.u; }
        // camber poses, back of the gauge toward the hub: A upright at the rear, D upside down at the front,
        // B upright at the front, E upside down at the rear
        else if (spec.ori === 'D') { gy = V.mul(S.u, -1); gz = S.f; } else if (spec.ori === 'B') { gy = S.u; gz = S.f; }
        else if (spec.ori === 'E') { gy = V.mul(S.u, -1); gz = V.mul(S.f, -1); } else { gy = S.u; gz = V.mul(S.f, -1); }
        const qr = Q.axisAngle(S.n, rot * D2R); gy = Q.rot(qr, gy); gz = Q.rot(qr, gz);
        const y = V.unit(gy), z = V.unit(V.sub(gz, V.mul(y, V.dot(gz, y)))), x = V.cross(y, z);
        const plus = V.dot(x, S.n) < 0; // +x feet face the surface
        const Rp = Q.mul(Q.axisAngle([0, 0, 1], (plus ? G.aP : G.aM) * D2R), Q.axisAngle([0, 1, 0], (plus ? G.bP : G.bM) * D2R));
        let q = Q.fromAxes(x, y, z);
        q = Q.mul(q, Q.axisAngle([0, 1, 0], psi * D2R)); q = Q.mul(q, Q.axisAngle([0, 0, 1], cn * D2R));
        q = Q.mul(q, Q.conj(Rp)); return Q.mul(q, phiQ);
      };
      const meas = q => spec.kind === 'gtoe' ? C.asinD(Q.rot(q, [0, 1, 0])[2]) : C.asinD(Q.rot(q, [0, 0, 1])[2]);
      return t => {
        const S = car.surface(spec.surf, t);
        // the user turns the gauge in the surface plane until the phone reads the target level/plumb (secant steps)
        let a = 0, m0 = meas(build(S, 0)) - target, b = 0.5, m1 = meas(build(S, b)) - target;
        for (let i = 0; i < 6 && Math.abs(m1) > 1e-9; i++) { const d = (m1 - m0) / (b - a); if (Math.abs(d) < 1e-9) break; const c = b - m1 / d; a = b; m0 = m1; b = c; m1 = meas(build(S, b)) - target; }
        return build(S, b);
      };
    }
    /* ---- actions ---- */
    endT() { return this.segs.length ? this.segs[this.segs.length - 1].t1 : this.t; }
    qAt(t) {
      for (const s of this.segs) if (t >= s.t0 && t < s.t1) return s.fn(t);
      return this.holdFn(t);
    }
    place(spec, ms) {
      const r = this.r; const t0 = Math.max(this.t, this.endT()); const dur = ms || (2500 + r() * 2500);
      const from = this.qAt(t0), toFn = this.poseFn(spec);
      const lift = Q.mul(Q.axisAngle(V.unit([gauss(r), gauss(r), 0.3 * gauss(r)]), (12 + r() * 20) * D2R), from);
      const fromFixed = from;
      this.segs.push({ t0, t1: t0 + dur, carry: true, fn: t => { const x = (t - t0) / dur, to = toFn(t); return x < 0.45 ? slerp(fromFixed, lift, smooth(x / 0.45)) : slerp(lift, to, smooth((x - 0.45) / 0.55)); } });
      this.holdFn = toFn; return t0 + dur;
    }
    tumble(ms) {
      const r = this.r, t0 = Math.max(this.t, this.endT()), dur = ms || 4000; const from = this.qAt(t0); const way = [from];
      for (let i = 0; i < 4; i++) way.push(Q.mul(Q.axisAngle([gauss(r), gauss(r), gauss(r)], (50 + r() * 60) * D2R), way[way.length - 1]));
      way.push(from); const n = way.length - 1;
      this.segs.push({ t0, t1: t0 + dur, carry: true, fn: t => { const x = (t - t0) / dur * n, i = Math.min(n - 1, Math.floor(x)); return slerp(way[i], way[i + 1], smooth(x - i)); } });
      return t0 + dur;
    }
    spin(ms) { // one full turn about the vertical, starting and ending at the current pose
      const t0 = Math.max(this.t, this.endT()), dur = ms || 4000; const from = this.qAt(t0);
      this.segs.push({ t0, t1: t0 + dur, carry: true, fn: t => Q.mul(Q.axisAngle([0, 0, 1], 2 * Math.PI * smooth((t - t0) / dur)), from) });
      return t0 + dur;
    }
    steer(rack, ms) {
      const t0 = Math.max(this.t, this.endT()), dur = ms || 4000, car = this.car; const prev = car.rackFn, from = prev(t0);
      car.rackFn = t => t <= t0 ? prev(t) : t >= t0 + dur ? rack : from + (rack - from) * smooth((t - t0) / dur);
      const hf = this.holdFn; this.segs.push({ t0, t1: t0 + dur, carry: false, fn: t => hf(t) }); return t0 + dur;
    }
    wait(ms) { const t0 = Math.max(this.t, this.endT()); const hf = this.holdFn; this.segs.push({ t0, t1: t0 + ms, carry: false, fn: t => hf(t) }); return t0 + ms; }
    busy() { return this.endT() > this.t; }
    /* ---- sensor samples up to time tEnd (ms) ---- */
    advance(tEnd) {
      const S = this.sens, r = this.r, out = [], dt = 1000 / S.rate;
      while (this.t + dt <= tEnd) {
        const tn = this.t + dt + (r() - 0.5) * S.jitter; const q = this.qAt(tn);
        const trem = Q.axisAngle([gauss(r), gauss(r), gauss(r)], 0.0015 * D2R * Math.abs(gauss(r)));
        const qn = Q.mul(q, trem);
        const qPrev = this.lastQ || qn; const dts = (tn - (this.lastT || tn - dt)) / 1000;
        const wb = V.mul(Q.toRotVec(Q.mul(Q.conj(qPrev), qn)), 1 / Math.max(dts, 1e-3));
        const carry = this.segs.some(s => s.carry && tn >= s.t0 && tn < s.t1);
        let lin = [gauss(r) * 0.01, gauss(r) * 0.01, gauss(r) * 0.01]; if (carry) lin = V.add(lin, [Math.sin(tn / 300) * 0.8, Math.cos(tn / 410) * 0.6, Math.sin(tn / 250) * 0.5]);
        const fW = V.add([0, 0, G], lin); const fB = Q.rot(Q.conj(qn), fW);
        const M = S.aM; let a = [0, 1, 2].map(i => M[i][0] * fB[0] + M[i][1] * fB[1] + M[i][2] * fB[2] + S.aBias[i] + gauss(r) * S.aNoise);
        if (this.platform === 'ios') a = a.map(v => -v);
        for (let i = 0; i < 3; i++) this.gb[i] += gauss(r) * S.gWalk;
        const wTrue = V.add(wb, Q.rot(Q.conj(qn), this.earth)); const GM = S.gM;
        let w = [0, 1, 2].map(i => GM[i][0] * wTrue[0] + GM[i][1] * wTrue[1] + GM[i][2] * wTrue[2] + this.gb[i] + gauss(r) * S.gNoise);
        w = S.unitRad ? w : w.map(v => v * R2D);
        if (S.permuted) w = [w[1], w[2], w[0]]; // WebKit-style: alpha=x, beta=y, gamma=z, read as [beta, gamma, alpha]
        out.push({ t: tn, a, w: S.gyro ? w : null });
        this.lastQ = qn; this.lastT = tn; this.t = tn;
      }
      this.segs = this.segs.filter(s => s.t1 > this.t);
      return out;
    }
    toEvent(s) { return { accelerationIncludingGravity: { x: s.a[0], y: s.a[1], z: s.a[2] }, rotationRate: s.w ? { beta: s.w[0], gamma: s.w[1], alpha: s.w[2] } : null, timeStamp: s.t }; }
    /* ---- truth for checks ---- */
    truthReport() {
      const c = this.car, T = c.truth; const thrust = (T.RR.toe - T.LR.toe) / 2;
      const ang = c.wheelAngles(20);
      return {
        camber: { LF: T.LF.camber, RF: T.RF.camber, LR: T.LR.camber, RR: T.RR.camber },
        toe: { LF: T.LF.toe, RF: T.RF.toe, LR: T.LR.toe, RR: T.RR.toe },
        frontTotal: T.LF.toe + T.RF.toe, rearTotal: T.LR.toe + T.RR.toe, thrustAngle: thrust,
        vsThrust: { LF: T.LF.toe + thrust, RF: T.RF.toe - thrust },
        caster: { LF: T.LF.caster, RF: T.RF.caster }, sai: { LF: T.LF.sai, RF: T.RF.sai },
        pitch: c.pitch, roll: c.roll, ack20: { inner: ang.L, outer: ang.R },
      };
    }
  }

  const AlignSim = { SimCar, SimRig, rng, gauss };
  if (typeof module !== 'undefined' && module.exports) module.exports = AlignSim;
  root.AlignSim = AlignSim;
})(typeof globalThis !== 'undefined' ? globalThis : this);
