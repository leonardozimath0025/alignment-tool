/* AlignCore: phone-sensor wheel alignment math. Pure functions, no DOM.
   Frames
   - Phone body (W3C device frame): x right, y toward top of screen, z out of the screen.
   - Accel "up" u: spec-sign accelerationIncludingGravity (reaction, points up at rest), bias-corrected, unit.
   - Gyro world GW: z up, yaw arbitrary. Yaw angles are CCW seen from above (turning left is positive).
   - Car: X forward, Y left, Z up.  Toe-in positive. Camber positive = top outward.
     Caster positive = top of steering axis rearward. SAI positive = top inboard.
     Floor roll positive = right side lower. Floor pitch positive = nose higher. */
(function (root) {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI, G0 = 9.80665;

  const V = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    len: a => Math.hypot(a[0], a[1], a[2]),
    unit: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
    angle: (a, b) => Math.atan2(Math.hypot(...V.cross(a, b)), V.dot(a, b)),
  };

  const Q = {
    mul: (a, b) => [
      a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
      a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
      a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
      a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]],
    conj: q => [q[0], -q[1], -q[2], -q[3]],
    norm: q => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; },
    axisAngle: (ax, ang) => { const u = V.unit(ax), s = Math.sin(ang / 2); return [Math.cos(ang / 2), u[0] * s, u[1] * s, u[2] * s]; },
    fromRotVec: r => { const a = V.len(r); if (a < 1e-12) return Q.norm([1, r[0] / 2, r[1] / 2, r[2] / 2]); return Q.axisAngle(r, a); },
    toRotVec: q => {
      let [w, x, y, z] = q; if (w < 0) { w = -w; x = -x; y = -y; z = -z; }
      const s = Math.hypot(x, y, z); if (s < 1e-12) return [2 * x, 2 * y, 2 * z];
      const a = 2 * Math.atan2(s, w); return [x * a / s, y * a / s, z * a / s];
    },
    rot: (q, v) => { const p = Q.mul(Q.mul(q, [0, v[0], v[1], v[2]]), Q.conj(q)); return [p[1], p[2], p[3]]; },
    fromTwo: (a, b) => {
      a = V.unit(a); b = V.unit(b); const c = V.cross(a, b), d = V.dot(a, b);
      if (d < -0.999999) { let ax = V.cross([1, 0, 0], a); if (V.len(ax) < 1e-6) ax = V.cross([0, 1, 0], a); return Q.axisAngle(ax, Math.PI); }
      return Q.norm([1 + d, c[0], c[1], c[2]]);
    },
    fromAxes: (x, y, z) => { // columns = body axes expressed in world
      const m00 = x[0], m01 = y[0], m02 = z[0], m10 = x[1], m11 = y[1], m12 = z[1], m20 = x[2], m21 = y[2], m22 = z[2];
      const tr = m00 + m11 + m22; let q;
      if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [0.25 * s, (m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s]; }
      else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [(m21 - m12) / s, 0.25 * s, (m01 + m10) / s, (m02 + m20) / s]; }
      else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m02 - m20) / s, (m01 + m10) / s, 0.25 * s, (m12 + m21) / s]; }
      else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m10 - m01) / s, (m02 + m20) / s, (m12 + m21) / s, 0.25 * s]; }
      return Q.norm(q);
    },
    avg: qs => {
      const r = [0, 0, 0, 0], q0 = qs[0];
      for (const q of qs) { const s = (q[0] * q0[0] + q[1] * q0[1] + q[2] * q0[2] + q[3] * q0[3]) < 0 ? -1 : 1; for (let i = 0; i < 4; i++) r[i] += s * q[i]; }
      return Q.norm(r);
    },
  };

  const wrap180 = a => { a = ((a + 180) % 360 + 360) % 360 - 180; return a; };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const asinD = x => Math.asin(clamp(x, -1, 1)) * R2D;

  /* ---------------- Sensor fusion ---------------- */
  const DEFAULT_CAL = { accelSign: 0, accelBias: [0, 0, 0], accelScale: [1, 1, 1], gyroPerm: [0, 1, 2], gyroMap: [1, 1, 1], gyroUnit: 1, gyroBias: [0, 0, 0], when: 0 };

  class Fusion {
    constructor(cal, opts = {}) {
      this.cal = Object.assign({}, DEFAULT_CAL, cal || {});
      this.signGuess = opts.signGuess || 1;
      this.q = null; this.t = null; this.gaps = 0; this.lastGapT = -1e12; this.count = 0;
      this.hist = []; this.keepMs = (opts.keepSec || 6) * 1000;
      this.tiltGain = opts.tiltGain == null ? 0.02 : opts.tiltGain;
      this.hasGyro = false;
    }
    setCal(cal) { this.cal = Object.assign({}, DEFAULT_CAL, cal || {}); this.q = null; this.hist = []; }
    sign() { return this.cal.accelSign || this.signGuess; }
    accel(a) { const s = this.sign(), b = this.cal.accelBias, k = this.cal.accelScale || [1, 1, 1]; return [(s * a[0] - b[0]) / k[0], (s * a[1] - b[1]) / k[1], (s * a[2] - b[2]) / k[2]]; }
    gyroMapped(w) { if (!w) return null; const m = this.cal.gyroMap, k = this.cal.gyroUnit * D2R, p = this.cal.gyroPerm || [0, 1, 2]; return [w[p[0]] * m[0] * k, w[p[1]] * m[1] * k, w[p[2]] * m[2] * k]; }
    push(s) {
      const a = this.accel(s.a), wm = this.gyroMapped(s.w);
      const w = wm ? V.sub(wm, this.cal.gyroBias) : null;
      if (w) this.hasGyro = true;
      this.count++;
      if (this.q === null) { this.q = Q.fromTwo(V.unit(a), [0, 0, 1]); this.t = s.t; this.rec(s, a, w, wm); return; }
      let dt = (s.t - this.t) / 1000; this.t = s.t;
      if (!(dt > 0)) dt = 0;
      if (dt > 0.12) { this.gaps++; this.lastGapT = s.t; }
      if (w && dt > 0) this.q = Q.norm(Q.mul(this.q, Q.fromRotVec(V.mul(w, Math.min(dt, 0.12)))));
      // gentle tilt correction while the phone is near-still (yaw-neutral: axis is horizontal)
      if (this.tiltGain > 0) {
        const am = V.len(a), wn = w ? V.len(w) : 0;
        const wt = Math.exp(-Math.pow(wn / 0.035, 2)) * Math.exp(-Math.pow((am - G0) / 0.25, 2));
        if (wt > 0.05) {
          const aW = Q.rot(this.q, V.unit(a)); const e = V.cross(aW, [0, 0, 1]);
          this.q = Q.norm(Q.mul(Q.fromRotVec(V.mul(e, this.tiltGain * wt)), this.q));
        }
      }
      this.rec(s, a, w, wm);
    }
    rec(s, a, w, wm) {
      this.hist.push({ t: s.t, a, ar: s.a, w, wm, wr0: s.w || null, q: this.q });
      const cut = s.t - this.keepMs; let i = 0; while (i < this.hist.length && this.hist[i].t < cut) i++; if (i) this.hist.splice(0, i);
    }
    // up vector (bias corrected) in GW frame check
    tilt() { const h = this.hist[this.hist.length - 1]; return h ? V.unit(h.a) : [0, 0, 1]; }
  }

  function windowOf(hist, t0, t1) { const r = []; for (const h of hist) if (h.t >= t0 && h.t <= t1) r.push(h); return r; }
  function stats(win) {
    const n = win.length; if (!n) return null;
    let am = [0, 0, 0], ar = [0, 0, 0], wr = 0, wn = 0;
    for (const h of win) { am = V.add(am, h.a); ar = V.add(ar, h.ar); if (h.w) { wr += V.dot(h.w, h.w); wn++; } }
    am = V.mul(am, 1 / n); ar = V.mul(ar, 1 / n); let as = 0; for (const h of win) { const d = V.sub(h.a, am); as += V.dot(d, d); }
    return { am, ar, u: V.unit(am), accStd: Math.sqrt(as / n), gyroRms: wn ? Math.sqrt(wr / wn) * R2D : 0, n };
  }

  function summarize(hist, t0, t1) {
    const win = windowOf(hist, t0, t1); const st = stats(win);
    let wm = [0, 0, 0], wr = [0, 0, 0], nw = 0; for (const h of win) { if (h.wm) { wm = V.add(wm, h.wm); wr = V.add(wr, h.wr0); nw++; } }
    wm = nw ? V.mul(wm, 1 / nw) : null; wr = nw ? V.mul(wr, 1 / nw) : null;
    const qa = Q.avg(win.map(h => h.q));
    const c = Q.fromTwo(Q.rot(qa, st.u), [0, 0, 1]); const qc = Q.norm(Q.mul(c, qa));
    return { t0, t1, t: (t0 + t1) / 2, n: win.length, u: st.u, am: st.am, aMag: V.len(st.am), accStd: st.accStd, gyroRms: st.gyroRms, aRaw: st.ar, wMapped: wm, wRaw: wr, q: qa, qc };
  }

  class Capturer {
    constructor(o) { this.o = Object.assign({ settle: 0.5, window: 2.0, gyroMax: 1.2, accStdMax: 0.09, look: 0.4, needMove: false }, o || {}); this.reset(); }
    reset() { this.stillSince = null; this.collect = null; this.state = 'moving'; this.progress = 0; this.locked = false; this.moved = !this.o.needMove; }
    update(f, accept) {
      const t = f.t; const win = windowOf(f.hist, t - this.o.look * 1000, t); const st = stats(win);
      if (!st) return { state: 'moving', live: null };
      const still = st.gyroRms < this.o.gyroMax && st.accStd < this.o.accStdMax && (t - f.lastGapT) > 400 && win.length >= 6;
      const live = { u: st.u, ar: st.ar, still, gyroRms: st.gyroRms, accStd: st.accStd, aMag: V.len(st.am), q: f.q };
      if (this.locked) return { state: 'done', live };
      if (!still) this.moved = true;
      if (!this.moved) { this.state = 'waiting'; this.progress = 0; live.reject = null; return { state: 'waiting', live }; }
      const bad = accept ? accept(live, f) : null; live.reject = bad || null;
      if (!still || bad) { this.stillSince = null; this.collect = null; this.progress = 0; this.state = still ? 'reject' : 'moving'; return { state: this.state, live }; }
      if (this.stillSince === null) this.stillSince = t;
      if ((t - this.stillSince) / 1000 < this.o.settle) { this.state = 'settling'; this.progress = 0; return { state: 'settling', live }; }
      if (this.collect === null) this.collect = t;
      const el = (t - this.collect) / 1000; this.progress = Math.min(1, el / this.o.window); this.state = 'collecting';
      if (el >= this.o.window) { this.locked = true; this.state = 'done'; return { state: 'done', live, result: summarize(f.hist, this.collect, t) }; }
      return { state: 'collecting', live };
    }
  }

  /* ---------------- Calibration ---------------- */
  // Decide gyro axis signs and units by checking that integrated rotation explains the measured gravity motion.
  function gyroCheck(samples, accelSign) {
    const s = accelSign || 1; if (samples.length < 30) return { ok: false, msg: 'Not enough motion data' };
    const A = samples.map(p => V.mul(p.a, s));
    // light smoothing of accel direction (+-3 samples)
    const U = A.map((_, i) => { let m = [0, 0, 0]; for (let k = Math.max(0, i - 3); k <= Math.min(A.length - 1, i + 3); k++) m = V.add(m, A[k]); return V.unit(m); });
    // Browsers disagree on rotationRate: some report rad/s, and some (WebKit) swap which of alpha/beta/gamma is
    // which axis. Try every axis order, sign and unit and keep the one that explains the gravity motion.
    const cands = [], perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    for (const perm of perms) for (const unit of [1, R2D]) for (const sx of [1, -1]) for (const sy of [1, -1]) for (const sz of [1, -1]) cands.push({ perm, map: [sx, sy, sz], unit });
    let total = 0; // total rotation seen by accel
    for (let i = 1; i < U.length; i++) total += V.angle(U[i - 1], U[i]);
    if (total * R2D < 60) return { ok: false, msg: 'Move the phone more: tumble it around for a few seconds' };
    if (!samples.some(p => p.w)) return { ok: false, noGyro: true, msg: 'This phone/browser reports no gyroscope' };
    let best = null, second = null;
    for (const c of cands) {
      let q = [1, 0, 0, 0], err = 0, cnt = 0;
      for (let i = 1; i < samples.length; i++) {
        const p = samples[i], w = p.w; let dt = (p.t - samples[i - 1].t) / 1000; if (!(dt > 0) || dt > 0.2) dt = 0;
        if (w) q = Q.norm(Q.mul(q, Q.fromRotVec(V.mul([w[c.perm[0]] * c.map[0], w[c.perm[1]] * c.map[1], w[c.perm[2]] * c.map[2]], c.unit * D2R * dt))));
        const mag = V.len(A[i]);
        if (Math.abs(mag - G0) < 1.5) { const pred = Q.rot(Q.conj(q), U[0]); const e = V.angle(pred, U[i]); err += e * e; cnt++; }
      }
      c.err = Math.sqrt(err / Math.max(cnt, 1)) * R2D;
      if (!best || c.err < best.err) { second = best; best = c; } else if (!second || c.err < second.err) second = c;
    }
    const ok = best.err < 12 && (!second || second.err > best.err * 1.5);
    return { ok, perm: best.perm, map: best.map, unit: best.unit, err: best.err, err2: second ? second.err : null, rotSeen: total * R2D, msg: ok ? '' : 'Gyro check was inconclusive; repeat with a slower, larger tumble' };
  }

  // Six still poses (screen up/down, upright/upside down, right/left edge down). Fits offset b and scale s per axis
  // so that |(a - b) / s| = g in every pose. Angles only depend on ratios, so g is taken as standard gravity.
  function calibrationFrom(w, gyro) {
    const need = ['up', 'dn', 'yu', 'yd', 'xr', 'xl'];
    for (const k of need) if (!w[k]) return { ok: false, msg: 'Missing pose ' + k };
    const sign = w.up.aRaw[2] >= 0 ? 1 : -1;
    const P = need.map(k => V.mul(w[k].aRaw, sign));
    if (!(P[0][2] > 8 && P[1][2] < -8 && P[2][1] > 8 && P[3][1] < -8 && P[4][0] < -8 && P[5][0] > 8)) return { ok: false, msg: 'A pose was not held the right way round; run calibration again' };
    let b = [(P[4][0] + P[5][0]) / 2, (P[2][1] + P[3][1]) / 2, (P[0][2] + P[1][2]) / 2];
    let s = [(P[5][0] - P[4][0]) / 2 / G0, (P[2][1] - P[3][1]) / 2 / G0, (P[0][2] - P[1][2]) / 2 / G0];
    const res = (bb, ss) => P.map(p => Math.hypot((p[0] - bb[0]) / ss[0], (p[1] - bb[1]) / ss[1], (p[2] - bb[2]) / ss[2]) - G0);
    for (let it = 0; it < 20; it++) {
      const r0 = res(b, s), x = [...b, ...s]; const J = r0.map(() => new Array(6).fill(0));
      for (let j = 0; j < 6; j++) { const xx = x.slice(); const h = j < 3 ? 1e-5 : 1e-7; xx[j] += h; const r1 = res(xx.slice(0, 3), xx.slice(3)); r0.forEach((v, i) => { J[i][j] = (r1[i] - v) / h; }); }
      const sol = solveNormal(J, r0.map(v => -v)); if (!sol) break;
      b = b.map((v, i) => v + sol.x[i]); s = s.map((v, i) => v + sol.x[3 + i]);
      if (Math.max(...sol.x.map(Math.abs)) < 1e-10) break;
    }
    const fitRms = Math.sqrt(res(b, s).reduce((a, v) => a + v * v, 0) / 6);
    if (!s.every(v => v > 0.9 && v < 1.1) || !isFinite(fitRms)) return { ok: false, msg: 'Calibration fit failed; hold each pose still and run it again' };
    const gyroMap = gyro && gyro.ok ? gyro.map : [1, 1, 1], gyroUnit = gyro && gyro.ok ? gyro.unit : 1, gyroPerm = gyro && gyro.ok ? gyro.perm : [0, 1, 2];
    let gyroBias = [0, 0, 0];
    if (w.up.wRaw) { const k = gyroUnit * D2R, r = w.up.wRaw; gyroBias = [r[gyroPerm[0]] * gyroMap[0] * k, r[gyroPerm[1]] * gyroMap[1] * k, r[gyroPerm[2]] * gyroMap[2] * k]; if (V.len(gyroBias) * R2D > 1.5) gyroBias = [0, 0, 0]; }
    const biasDeg = Math.atan(Math.hypot(...b) / G0) * R2D;
    return { ok: true, cal: { accelSign: sign, accelBias: b, accelScale: s, gyroPerm, gyroMap, gyroUnit, gyroBias, gyroOk: !!(gyro && gyro.ok), when: Date.now() }, fitRms, biasDeg };
  }

  /* ---------------- Placement geometry ---------------- */
  // Phone lying flat on the shelf of an L-angle whose upright leg is against the wheel/body surface.
  // The phone's x axis is the surface normal; the surface's horizontal line yaw is what we want.
  // Yaw of the surface's horizontal line, measured about N (the floor normal in the gyro frame; [0,0,1] if unknown).
  function planeYaw(n, y, N) {
    N = N || [0, 0, 1];
    let h = V.unit(V.cross(N, n)); if (V.dot(h, y) < 0) h = V.mul(h, -1);
    const e1 = V.unit(V.sub([1, 0, 0], V.mul(N, N[0]))), e2 = V.cross(N, e1);
    return Math.atan2(V.dot(h, e2), V.dot(h, e1)) * R2D;
  }
  function placementYaw(cap) {
    const n = Q.rot(cap.qc, [1, 0, 0]), y = Q.rot(cap.qc, [0, 1, 0]);
    return { yaw: planeYaw(n, y), n, y, elevY: asinD(y[2]), faceUp: cap.u[2] > 0, surfTilt: asinD(n[2]) };
  }
  // Floor normal in the gyro frame from floor pitch (nose up +) and roll (right side low +), given the car's forward yaw.
  function floorNormal(fwdYawDeg, pitch, roll) {
    const a = fwdYawDeg * D2R, F = [Math.cos(a), Math.sin(a), 0], L = [-Math.sin(a), Math.cos(a), 0];
    return V.unit(V.sub(V.sub([0, 0, 1], V.mul(F, Math.tan((pitch || 0) * D2R))), V.mul(L, Math.tan((roll || 0) * D2R))));
  }
  const elevY = u => asinD(u[1]);

  /* ---------------- Least squares helpers ---------------- */
  function solveNormal(A, b, w) { // weighted LS: minimise sum w_i (A_i x - b_i)^2
    const m = A.length, n = A[0].length; const N = Array.from({ length: n }, () => new Array(n).fill(0)), r = new Array(n).fill(0);
    for (let i = 0; i < m; i++) { const wi = w ? w[i] : 1; for (let j = 0; j < n; j++) { if (!A[i][j]) continue; r[j] += wi * A[i][j] * b[i]; for (let k = 0; k < n; k++) N[j][k] += wi * A[i][j] * A[i][k]; } }
    const inv = invert(N); if (!inv) return null;
    const x = inv.map(row => row.reduce((s, v, k) => s + v * r[k], 0));
    return { x, cov: inv };
  }
  function invert(M) {
    const n = M.length, A = M.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
    const scale = Math.max(1e-30, ...M.map((r, i) => Math.abs(r[i])));
    for (let c = 0; c < n; c++) {
      let p = c; for (let i = c + 1; i < n; i++) if (Math.abs(A[i][c]) > Math.abs(A[p][c])) p = i;
      if (Math.abs(A[p][c]) < 1e-10 * scale) return null;
      [A[c], A[p]] = [A[p], A[c]]; const d = A[c][c]; for (let j = 0; j < 2 * n; j++) A[c][j] /= d;
      for (let i = 0; i < n; i++) if (i !== c) { const f = A[i][c]; if (f) for (let j = 0; j < 2 * n; j++) A[i][j] -= f * A[c][j]; }
    }
    return A.map(r => r.slice(n));
  }

  /* ---------------- Gyro heading transfer solver (toe, thrust, body, Ackermann) ----------------
     Each placement: {surf, side:'L'|'R', dir:+1 (phone top to car front) | -1, t (s), yaw (deg), frame}
     Model: yaw - 180*[dir<0] = Y_surf + F_frame + drift(t) + kappa*[ (R,fwd) or (L,back) ]
     kappa is the kit's left/right assembly offset; a lap with the phone reversed cancels it. */
  function solveTransfer(pl, opts = {}) {
    if (!pl || pl.length < 2) return { ok: false, msg: 'Need at least two placements' };
    const surfs = [], frames = [];
    for (const p of pl) { if (!surfs.includes(p.surf)) surfs.push(p.surf); const f = p.frame || 0; if (!frames.includes(f)) frames.push(f); }
    const a0 = pl[0].yaw - (pl[0].dir < 0 ? 180 : 0);
    const obs = pl.map(p => { const y = p.yaw - (p.dir < 0 ? 180 : 0); return a0 + wrap180(y - a0); });
    const term = pl.map(p => ((p.side === 'R' && p.dir > 0) || (p.side === 'L' && p.dir < 0)) ? 1 : 0);
    const seen = new Set(), knots = [pl[0].t];
    // a knot only where an identical (surface, phone direction) reading repeats: that closure pins the drift slope
    pl.forEach((p, i) => { const key = (p.frame || 0) + '|' + p.surf + '|' + p.dir; if (i > 0 && seen.has(key) && p.t > knots[knots.length - 1]) knots.push(p.t); seen.add(key); });
    const nSeg = opts.noDrift ? 0 : knots.length - 1;
    const kappaFixed = opts.kappa != null;
    let wantKappa = !kappaFixed && term.some(v => v === 1) && term.some(v => v === 0) && pl.some(p => p.dir < 0) && pl.some(p => p.dir > 0);
    // A lap with the phone reversed follows a half turn of the phone; gyro scale error on that turn is a constant
    // offset for all reversed readings, so it gets its own unknown (B) and never leaks into kappa.
    const bothDirs = pl.some(p => p.dir < 0) && pl.some(p => p.dir > 0);
    const build = (useK) => {
      const cols = []; surfs.forEach(s => cols.push({ k: 'S', s })); frames.slice(1).forEach(f => cols.push({ k: 'F', f }));
      if (bothDirs) cols.push({ k: 'B' });
      for (let i = 0; i < nSeg; i++) cols.push({ k: 'D', i }); if (useK) cols.push({ k: 'K' });
      const A = pl.map((p, j) => cols.map(c => {
        if (c.k === 'S') return p.surf === c.s ? 1 : 0;
        if (c.k === 'B') return p.dir < 0 ? 1 : 0;
        if (c.k === 'F') return (p.frame || 0) === c.f ? 1 : 0;
        if (c.k === 'D') { const lo = knots[c.i], hi = c.i === nSeg - 1 ? Infinity : knots[c.i + 1]; return Math.max(0, Math.min(p.t, hi) - lo); }
        return term[j];
      }));
      const b = obs.map((y, j) => y - (kappaFixed ? opts.kappa * term[j] : 0));
      return { cols, A, b };
    };
    let sys = build(wantKappa), sol = solveNormal(sys.A, sys.b);
    if (!sol && wantKappa) { wantKappa = false; sys = build(false); sol = solveNormal(sys.A, sys.b); }
    if (!sol) return { ok: false, msg: 'Not enough linked readings to solve. Close each lap by returning to the first wheel.' };
    const { cols, A, b } = sys; const x = sol.x;
    const fit = A.map(row => row.reduce((s, v, k) => s + v * x[k], 0));
    const resid = b.map((v, j) => v - fit[j]);
    const m = pl.length, n = cols.length, dof = m - n;
    const ssr = resid.reduce((s, r) => s + r * r, 0);
    const sigma = Math.max(opts.priorSigma || 0.012, dof > 0 ? Math.sqrt(ssr / dof) : 0);
    const Y = {}, idx = {}; cols.forEach((c, k) => { if (c.k === 'S') { Y[c.s] = x[k]; idx[c.s] = k; } });
    const kIdx = cols.findIndex(c => c.k === 'K');
    // variance of a linear combination of surface yaws (coefficients sum to zero in every use)
    const varOf = coef => { let v = 0; const ks = Object.keys(coef); for (const a of ks) for (const bb of ks) { const ia = idx[a], ib = idx[bb]; if (ia == null || ib == null) continue; v += coef[a] * coef[bb] * sol.cov[ia][ib]; } return v * sigma * sigma; };
    return {
      ok: true, Y, surfs, kappa: kappaFixed ? opts.kappa : (kIdx >= 0 ? x[kIdx] : 0), kappaSolved: kIdx >= 0,
      kappaSigma: kIdx >= 0 ? Math.sqrt(sol.cov[kIdx][kIdx]) * sigma : null,
      drift: cols.map((c, k) => c.k === 'D' ? x[k] : null).filter(v => v != null), driftModeled: nSeg > 0,
      resid, rms: Math.sqrt(ssr / m), maxResid: Math.max(...resid.map(Math.abs)), dof, sigma, varOf,
    };
  }

  // Derive toe numbers from a transfer solution. All angles in degrees.
  function toeReport(sol) {
    const Y = sol.Y, has = k => Y[k] != null, sd = c => Math.sqrt(Math.max(0, sol.varOf(c)));
    const r = { frontTotal: null, rearTotal: null, ind: {}, ref: null, thrustAngle: null, steerOffset: null, sd: {} };
    if (has('LF') && has('RF')) { r.frontTotal = Y.RF - Y.LF; r.sd.frontTotal = sd({ RF: 1, LF: -1 }); }
    if (has('LR') && has('RR')) { r.rearTotal = Y.RR - Y.LR; r.sd.rearTotal = sd({ RR: 1, LR: -1 }); }
    const thrust = has('LR') && has('RR') ? (Y.LR + Y.RR) / 2 : null;
    const cl = has('BL') && has('BR') ? (Y.BL + Y.BR) / 2 : null;
    r.ref = cl != null ? 'centerline' : (thrust != null ? 'thrust' : null);
    const ref = cl != null ? cl : thrust; const refC = cl != null ? { BL: 0.5, BR: 0.5 } : { LR: 0.5, RR: 0.5 };
    const comb = (a, b) => { const o = Object.assign({}, a); for (const k in b) o[k] = (o[k] || 0) + b[k]; return o; };
    const neg = a => { const o = {}; for (const k in a) o[k] = -a[k]; return o; };
    if (ref != null) {
      if (has('LF')) { r.ind.LF = ref - Y.LF; r.sd.LF = sd(comb(refC, { LF: -1 })); }
      if (has('RF')) { r.ind.RF = Y.RF - ref; r.sd.RF = sd(comb({ RF: 1 }, neg(refC))); }
    }
    if (cl != null) {
      if (has('LR')) { r.ind.LR = cl - Y.LR; r.sd.LR = sd({ BL: 0.5, BR: 0.5, LR: -1 }); }
      if (has('RR')) { r.ind.RR = Y.RR - cl; r.sd.RR = sd({ RR: 1, BL: -0.5, BR: -0.5 }); }
      if (thrust != null) { r.thrustAngle = thrust - cl; r.sd.thrustAngle = sd({ LR: 0.5, RR: 0.5, BL: -0.5, BR: -0.5 }); }
    }
    if (thrust != null && has('LF') && has('RF')) {
      r.vsThrust = { LF: thrust - Y.LF, RF: Y.RF - thrust };
      r.steerOffset = (Y.LF + Y.RF) / 2 - thrust; // + = front wheels point left of the thrust line
    }
    return r;
  }

  /* ---------------- Camber, floor ---------------- */
  // Phone back flat against an upright bar on the rim lips, screen facing out. A = phone upright, D = upside down.
  const camberRaw = u => -asinD(u[2]);
  function camberPair(uA, uD) { const a = camberRaw(uA), d = camberRaw(uD); return { camber: (a + d) / 2, offset: (a - d) / 2 }; }
  // floor: phone flat on a bar lying on the floor, reading A then the phone turned 180 deg in place. Returns slope of direction A (deg, up positive).
  const floorSlope = (uA, uB) => (elevY(uA) - elevY(uB)) / 2;
  // Apply floor attitude to camber/caster/SAI measured against gravity.
  function floorCorrect(side, axleRoll, sidePitch, vals) {
    const r = axleRoll || 0, p = sidePitch || 0, o = Object.assign({}, vals);
    if (o.camber != null) o.camber += side === 'L' ? r : -r;
    if (o.caster != null) o.caster -= p;
    if (o.sai != null) o.sai += side === 'L' ? -r : r;
    return o;
  }

  /* ---------------- Steering sweep: caster & SAI ----------------
     Phone strapped to the bar on the wheel (back against bar, upright). Stops at several steer angles.
     stops: [{u (bias-corrected unit up, body), q (gyro attitude), straight: bool}] */
  function tangentBasis(v) { const a = Math.abs(v[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]; const t1 = V.unit(V.cross(v, a)); return [t1, V.cross(v, t1)]; }
  function solveSweep(stops, opts = {}) {
    const n = stops.length; if (n < 3) return { ok: false, msg: 'Need at least three steering positions (straight, left, right)' };
    let ref = stops.findIndex(s => s.straight); if (ref < 0) ref = 0;
    const useGyro = opts.useGyro !== false && stops.every(s => s.q);
    const qr = stops[ref].q;
    const rv = stops.map(s => useGyro ? Q.toRotVec(Q.mul(Q.conj(qr), s.q)) : null);
    const uRef = stops[ref].u;
    let k0;
    if (useGyro) {
      let big = 0; rv.forEach((r, i) => { if (V.len(r) > V.len(rv[big])) big = i; });
      let s = [0, 0, 0]; const kb = V.unit(rv[big]); rv.forEach(r => { s = V.add(s, V.mul(r, V.dot(r, kb) >= 0 ? 1 : -1)); }); k0 = V.unit(s);
    } else {
      const m = V.mul(stops.reduce((a, s) => V.add(a, s.u), [0, 0, 0]), 1 / n);
      // smallest-variance direction of the u cloud (power iteration on inverse is overkill: use cross of extremes)
      let i1 = 0, i2 = 0, best = -1; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const d = V.angle(stops[i].u, stops[j].u); if (d > best) { best = d; i1 = i; i2 = j; } }
      let i3 = 0, b3 = -1; for (let i = 0; i < n; i++) { const d = Math.min(V.angle(stops[i].u, stops[i1].u), V.angle(stops[i].u, stops[i2].u)); if (d > b3) { b3 = d; i3 = i; } }
      k0 = V.unit(V.cross(V.sub(stops[i2].u, stops[i1].u), V.sub(stops[i3].u, stops[i1].u)));
      if (!isFinite(k0[0])) return { ok: false, msg: 'Steering positions too close together' };
      void m;
    }
    if (V.dot(k0, uRef) < 0) k0 = V.mul(k0, -1);
    const [kt1, kt2] = tangentBasis(k0), [ut1, ut2] = tangentBasis(uRef);
    const kOf = p => V.unit(V.add(k0, V.add(V.mul(kt1, p[0]), V.mul(kt2, p[1]))));
    const uOf = p => V.unit(V.add(uRef, V.add(V.mul(ut1, p[2]), V.mul(ut2, p[3]))));
    const others = stops.map((s, i) => i).filter(i => i !== ref);
    const dInit = others.map(i => {
      if (useGyro) return V.dot(rv[i], k0);
      const a = V.unit(V.sub(uRef, V.mul(k0, V.dot(uRef, k0)))), b = V.unit(V.sub(stops[i].u, V.mul(k0, V.dot(stops[i].u, k0))));
      return -Math.atan2(V.dot(V.cross(a, b), k0), V.dot(a, b));
    });
    const sU = (opts.sigmaU || 0.012) * D2R;
    // With gyro steer angles the fit runs on full (bias-corrected) acceleration vectors and also solves a constant
    // offset e (perpendicular to the axis). The known rotation angles separate the rotating gravity from any
    // residual accelerometer offset, so caster/SAI do not depend on the accelerometer bias calibration.
    const raw = useGyro && stops.every(s => s.a);
    const gRef0 = raw ? stops[ref].a : uRef, gMag = raw ? V.len(stops[ref].a) : 1;
    const NB = 4; // params before the per-stop angles: k(2) + u(2)
    const nE = raw ? 3 : 0; // raw: g magnitude scale + e(2)
    const resFn = p => {
      const k = kOf(p), u = uOf(p), out = [];
      const g = raw ? V.mul(u, gMag * (1 + p[NB])) : u; const e = raw ? V.add(V.mul(kt1, p[NB + 1]), V.mul(kt2, p[NB + 2])) : [0, 0, 0];
      stops.forEach((s, i) => { const d = i === ref ? 0 : p[NB + nE + others.indexOf(i)]; const pr = V.add(Q.rot(Q.axisAngle(k, -d), g), e); const ev = V.sub(pr, raw ? s.a : s.u); const sc = raw ? 1 / (sU * gMag) : 1 / sU; out.push(ev[0] * sc, ev[1] * sc, ev[2] * sc); });
      if (useGyro) others.forEach((i, j) => { const dg = V.dot(rv[i], k); const sg = 0.005 * Math.abs(dg) + 0.03 * D2R; out.push((p[NB + nE + j] - dg) / sg); });
      return out;
    };
    void gRef0;
    let p = [0, 0, 0, 0, ...(raw ? [0, 0, 0] : []), ...dInit], lam = 1e-3, r = resFn(p), cost = r.reduce((s, v) => s + v * v, 0);
    for (let it = 0; it < 60; it++) {
      const J = r.map(() => new Array(p.length).fill(0));
      for (let j = 0; j < p.length; j++) { const h = 1e-7, pp = p.slice(); pp[j] += h; const r2 = resFn(pp); for (let i = 0; i < r.length; i++) J[i][j] = (r2[i] - r[i]) / h; }
      const N = p.map((_, a) => p.map((__, b) => J.reduce((s, row) => s + row[a] * row[b], 0)));
      const g = p.map((_, a) => J.reduce((s, row, i) => s + row[a] * r[i], 0));
      let improved = false;
      for (let tries = 0; tries < 8; tries++) {
        const Nd = N.map((row, a) => row.map((v, b) => v + (a === b ? lam * (N[a][a] || 1) : 0)));
        const inv = invert(Nd); if (!inv) { lam *= 10; continue; }
        const step = inv.map(row => -row.reduce((s, v, k) => s + v * g[k], 0));
        const pn = p.map((v, i) => v + step[i]); const rn = resFn(pn); const cn = rn.reduce((s, v) => s + v * v, 0);
        if (cn < cost) { p = pn; r = rn; const dc = cost - cn; cost = cn; lam = Math.max(lam / 3, 1e-9); improved = true; if (dc < 1e-10 * (1 + cost)) it = 999; break; }
        lam *= 10;
      }
      if (!improved) break;
    }
    const k = kOf(p), u = uOf(p), dOf = i => i === ref ? 0 : p[NB + nE + others.indexOf(i)];
    const deltas = stops.map((s, i) => dOf(i) * R2D);
    const g = raw ? V.mul(u, gMag * (1 + p[NB])) : u, e = raw ? V.add(V.mul(kt1, p[NB + 1]), V.mul(kt2, p[NB + 2])) : [0, 0, 0];
    const angRes = stops.map((s, i) => V.angle(V.add(Q.rot(Q.axisAngle(k, -dOf(i)), g), e), raw ? s.a : s.u) * R2D);
    const span = Math.max(...deltas) - Math.min(...deltas);
    return { ok: true, k, u, ref, deltas, rms: Math.sqrt(angRes.reduce((s, v) => s + v * v, 0) / n), span, usedGyro: useGyro, offset: raw ? Math.atan(V.len(e) / gMag) * R2D : null };
  }
  // Express the fitted steering axis in the car frame at the straight stop.
  // side 'L'|'R'; toe (deg, toe-in) of that wheel if known; phone z = outward wheel normal.
  function sweepAngles(sol, side, toe, nrmBody) {
    const Z = sol.u, nrm = nrmBody || [0, 0, 1];
    let X = V.unit(side === 'L' ? V.cross(nrm, Z) : V.cross(Z, nrm));
    if (toe) X = Q.rot(Q.axisAngle(Z, (side === 'L' ? 1 : -1) * toe * D2R), X);
    const Y = V.cross(Z, X); const k = sol.k;
    const kx = V.dot(k, X), ky = V.dot(k, Y), kz = V.dot(k, Z);
    return { caster: Math.atan2(-kx, kz) * R2D, sai: Math.atan2(side === 'L' ? -ky : ky, kz) * R2D, camberApprox: -asinD(V.dot(nrm, Z)) };
  }

  /* ---------------- Phone gauge (cradle with rim-lip feet on both long edges) ----------------
     The feet sit on the lip, so the phone's x axis is the wheel's normal. Upright or upside down, the phone x
     axis points to the car's right on both sides of the car (left wheel: inboard, right wheel: outboard).
     A = upright at the rear of the rim, D = upside down at the front: the average cancels the gauge offset. */
  // B = upright at the front, E = upside down at the rear: the phone x axis then points to the car's left, so
  // those readings flip sign. The mean of A+D (x right) and B+E (x left) also cancels the accelerometer's x offset.
  const camberRawGauge = (u, side, xLeft) => (side === 'L' ? 1 : -1) * (xLeft ? -1 : 1) * asinD(u[0]);
  function camberPairGauge(uA, uD, side) { const a = camberRawGauge(uA, side), d = camberRawGauge(uD, side); return { camber: (a + d) / 2, offset: (a - d) / 2 }; }
  function camberQuadGauge(uA, uD, uB, uE, side) { const a = camberRawGauge(uA, side), d = camberRawGauge(uD, side), b = camberRawGauge(uB, side, true), e = camberRawGauge(uE, side, true); return { camber: (a + d + b + e) / 4, bias: (side === 'L' ? 1 : -1) * (a + d - b - e) / 4, offset: (a - d) / 2 }; }
  // the accelerometer x offset (bias, deg) adds to A/D camber on the left and subtracts on the right
  const gaugeBiasFor = (side, bias) => (side === 'L' ? 1 : -1) * (bias || 0);
  // Caster and SAI from camber read with the wheel straight and at two steering positions, plus the measured
  // heading change of the wheel at each (gyro transfer against a fixed reference). Exact 3D model: the outward
  // wheel normal turns about the steering axis; camber is against gravity, heading in the horizontal plane.
  // o: { side, toe (deg, toe-in), cam0, stops: [{ cam, head (deg, + = toward the car's left) }] }
  function casterFromStops(o) {
    const s = o.side === 'L' ? 1 : -1, Z = [0, 0, 1];
    const t = (o.toe || 0) * D2R, f = [Math.cos(t), -s * Math.sin(t), 0];
    const nh = s > 0 ? V.cross(Z, f) : V.cross(f, Z);
    const headOf = n => { const h = s > 0 ? V.cross(n, Z) : V.cross(Z, n); return Math.atan2(h[1], h[0]) * R2D; };
    const at = (Cd, Kd, g0, d) => {
      const gr = g0 * D2R; const n0 = V.sub(V.mul(nh, Math.cos(gr)), V.mul(Z, Math.sin(gr)));
      const k = V.unit([-Math.tan(Cd * D2R), -s * Math.tan(Kd * D2R), 1]); const n = Q.rot(Q.axisAngle(k, d * D2R), n0);
      return { cam: -asinD(n[2]), head: wrap180(headOf(n) - headOf(n0)) };
    };
    const sc = o.sigmaCam || 0.012, sh = o.sigmaHead || 0.04, st = o.stops || [];
    if (st.length < 2) return { ok: false, msg: 'Need the wheel turned both ways' };
    const resFn = p => { const out = [(p[2] - o.cam0) / sc]; st.forEach((x, i) => { const m = at(p[0], p[1], p[2], p[3 + i]); out.push((m.cam - x.cam) / sc, wrap180(m.head - x.head) / sh); }); return out; };
    let best = null;
    for (const start of [[6, 12], [3, 8], [9, 16]]) {
      let p = [start[0], start[1], o.cam0, ...st.map(x => x.head)], r = resFn(p), cost = r.reduce((a, v) => a + v * v, 0), lam = 1e-3, J = null;
      for (let it = 0; it < 80; it++) {
        J = r.map(() => new Array(p.length).fill(0));
        for (let j = 0; j < p.length; j++) { const pp = p.slice(); pp[j] += 1e-6; const r2 = resFn(pp); for (let i = 0; i < r.length; i++) J[i][j] = (r2[i] - r[i]) / 1e-6; }
        const N = p.map((_, a) => p.map((__, b) => J.reduce((acc, row) => acc + row[a] * row[b], 0)));
        const gv = p.map((_, a) => J.reduce((acc, row, i) => acc + row[a] * r[i], 0));
        let improved = false;
        for (let tries = 0; tries < 10; tries++) {
          const inv = invert(N.map((row, a) => row.map((v, b) => v + (a === b ? lam * (N[a][a] || 1) : 0)))); if (!inv) { lam *= 10; continue; }
          const pn = p.map((v, i) => v - inv[i].reduce((acc, x, k) => acc + x * gv[k], 0)); const rn = resFn(pn), cn = rn.reduce((a, v) => a + v * v, 0);
          if (cn < cost) { const dc = cost - cn; p = pn; r = rn; cost = cn; lam = Math.max(lam / 4, 1e-10); improved = true; if (dc < 1e-14) it = 999; break; }
          lam *= 10;
        }
        if (!improved) break;
      }
      if (!best || cost < best.cost) best = { p, cost, J };
      if (best.cost < 1e-8) break;
    }
    const { p, J } = best; const N = p.map((_, a) => p.map((__, b) => J.reduce((acc, row) => acc + row[a] * row[b], 0))); const cov = invert(N);
    const sd = i => cov && cov[i][i] > 0 ? Math.sqrt(cov[i][i]) : null;
    return { ok: isFinite(p[0]) && isFinite(p[1]) && Math.abs(p[0]) < 25 && Math.abs(p[1]) < 30, caster: p[0], sai: p[1], camber: p[2], deltas: p.slice(3), rms: Math.sqrt(best.cost / Math.max(1, J.length)) * sc, sdCaster: sd(0), sdSai: sd(1), msg: 'Steering axis fit failed: repeat with the wheel turned further each way' };
  }

  /* ---------------- Manual (digital gauge) caster/SAI ----------------
     Exact 3D solve from camber readings with the wheel turned delta toward its own side (inside) and away (outside).
     Optional: fore-aft gauge readings (front end up positive) for SAI. */
  function manualSweep(o) {
    const side = o.side, s = side === 'L' ? 1 : -1, d = o.delta * D2R;
    const model = (C, K, g0, p0) => {
      const tC = Math.tan(C * D2R), tK = Math.tan(K * D2R); const k = V.unit([-tC, -s * tK, 1]);
      const f0 = Q.rot(Q.axisAngle([1, 0, 0], 0), [1, 0, 0]);
      const nh = side === 'L' ? [0, 1, 0] : [0, -1, 0]; const gr = g0 * D2R;
      let n = V.add(V.mul(nh, Math.cos(gr)), V.mul([0, 0, 1], -Math.sin(gr))); let f = f0;
      const pr = (p0 || 0) * D2R; f = V.unit(V.add(V.mul(f, Math.cos(pr)), V.mul([0, 0, 1], Math.sin(pr))));
      const at = ang => { const q = Q.axisAngle(k, ang); return { cam: -asinD(Q.rot(q, n)[2]), pit: asinD(Q.rot(q, f)[2]) }; };
      const inside = at(s * d), outside = at(-s * d); return { inside, outside };
    };
    const hasP = o.pitchIn != null && o.pitchOut != null;
    let C = 6, K = o.saiGuess != null ? o.saiGuess : 13, g0 = (o.camIn + o.camOut) / 2, p0 = 0;
    for (let it = 0; it < 30; it++) {
      const f = (C_, K_, g_, p_) => { const m = model(C_, K_, g_, p_); const r = [m.inside.cam - o.camIn, m.outside.cam - o.camOut]; if (hasP) r.push(m.inside.pit - o.pitchIn, m.outside.pit - o.pitchOut); return r; };
      const vars = hasP ? [C, K, g0, p0] : [C, g0]; const pack = v => hasP ? v : [v[0], K, v[1], 0];
      const r0 = f(...pack(vars)); const J = r0.map(() => vars.map(() => 0));
      vars.forEach((_, j) => { const vv = vars.slice(); vv[j] += 1e-5; const r1 = f(...pack(vv)); r0.forEach((x, i) => { J[i][j] = (r1[i] - x) / 1e-5; }); });
      const sol = solveNormal(J, r0.map(x => -x)); if (!sol) break;
      const nv = vars.map((v, i) => v + sol.x[i]); if (hasP) { [C, K, g0, p0] = nv; } else { [C, g0] = nv; }
      if (Math.max(...sol.x.map(Math.abs)) < 1e-9) break;
    }
    return { caster: C, sai: hasP ? K : null, camber: g0, saiAssumed: hasP ? null : K };
  }

  /* ---------------- Steering geometry (toe-out on turns) ---------------- */
  function ackermann(inner, outer, wheelbase, track) {
    const ideal = Math.atan(1 / (1 / Math.tan(inner * D2R) + track / wheelbase)) * R2D;
    return { inner, outer, toot: inner - outer, idealOuter: ideal, pct: (inner - outer) / (inner - ideal) * 100 };
  }

  /* ---------------- Formatting ---------------- */
  const fmt = {
    deg: (x, d = 2) => { if (x == null || !isFinite(x)) return '—'; const s = x.toFixed(d); if (parseFloat(s) === 0) return (0).toFixed(d) + '°'; return (x > 0 ? '+' : '') + s.replace('-', '−') + '°'; },
    dm: x => { if (x == null || !isFinite(x)) return '—'; const s = x < 0 ? '−' : '+'; let a = Math.abs(x), dd = Math.floor(a), mm = Math.round((a - dd) * 60); if (mm === 60) { dd++; mm = 0; } return s + dd + '°' + String(mm).padStart(2, '0') + '′'; },
    len: (deg, diaMm, unit) => { if (deg == null || !isFinite(deg)) return '—'; const mm = diaMm * Math.tan(deg * D2R); return unit === 'in' ? (mm / 25.4).toFixed(3).replace('-', '−') + '"' : mm.toFixed(1).replace('-', '−') + ' mm'; },
  };

  const AlignCore = { D2R, R2D, G0, V, Q, wrap180, clamp, asinD, Fusion, Capturer, summarize, windowOf, stats, gyroCheck, calibrationFrom, placementYaw, planeYaw, floorNormal, elevY, solveTransfer, toeReport, camberRaw, camberPair, camberRawGauge, camberPairGauge, camberQuadGauge, gaugeBiasFor, casterFromStops, floorSlope, floorCorrect, solveSweep, sweepAngles, manualSweep, ackermann, fmt, solveNormal, invert };
  if (typeof module !== 'undefined' && module.exports) module.exports = AlignCore;
  root.AlignCore = AlignCore;
})(typeof globalThis !== 'undefined' ? globalThis : this);
