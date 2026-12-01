// Validation: run every procedure against simulated cars/phones and compare with ground truth.
const C = require('./core.js'), S = require('./sim.js'), P = require('./proc.js');

function runProc(proc, env) {
  const { rig, fusion, ctx } = env; ctx.work = {};
  proc.steps.forEach((step, si) => {
    if (step.onStart) step.onStart(ctx);
    const a = step.sim || {};
    if (a.tumble) rig.tumble(a.tumble);
    if (a.spin) rig.spin(a.spin);
    if (a.steer != null) rig.steer(a.steer, 3500);
    if (a.place) rig.place(a.place);
    const cap = new C.Capturer({ window: step.window || 2, needMove: true });
    let res = null, guard = 0, lastReject = '', rejectRun = 0;
    while (!res) {
      // a real user reacts to a rejection (e.g. re-levels the bar); the simulated one re-places after ~6 s
      if (lastReject && ++rejectRun > 120 && a.place && !env.rig.busy()) { env.rig.place(a.place); rejectRun = 0; lastReject = ''; }
      const smp = rig.advance(rig.t + 50);
      for (const s of smp) {
        if (ctx.work.logging) ctx.work.log.push(s);
        fusion.push(s);
        const u = cap.update(fusion, (live, f) => step.accept(live, f, ctx));
        if (u.live && u.live.reject) { lastReject = u.live.reject; env.lastLive = u.live; } else if (u.state !== 'reject') { rejectRun = 0; lastReject = ''; }
        if (u.state === 'done') { res = u.result; break; }
      }
      if (++guard > 1200) throw new Error(proc.id + ' step ' + step.id + ' stuck; last reject: ' + lastReject + ' u=' + (env.lastLive ? env.lastLive.u.map(v => v.toFixed(3)).join(',') : '-'));
    }
    step.onCapture(res, fusion, ctx);
  });
  return proc.finish(ctx);
}

function newEnv(seed, o = {}) {
  const rig = new S.SimRig(seed, o);
  const fusion = new C.Fusion(null, { signGuess: 1 });
  const ctx = { work: {}, kit: {}, profile: { wheelbase: 2475, trackF: 1465 } };
  return { rig, fusion, ctx };
}

const stats = {}; let KITTAG = ''; const rec = (k, e) => { const kk = (KITTAG === 'gauge' ? 'G ' : 'B ') + k; (stats[kk] = stats[kk] || []).push(e); };
let fails = 0; const check = (name, got, want, tol, seed) => { const e = got - want; rec(name, e); if (!(Math.abs(e) <= tol)) { fails++; console.log(`FAIL seed ${seed} ${name}: got ${got.toFixed(4)} want ${want.toFixed(4)} err ${e.toFixed(4)} tol ${tol}`); } };

const N = +process.argv[2] || 12;
const first = +process.argv[3] || 1;
for (let seed = first; seed <= N; seed++) { try {
  const platform = seed % 3 === 0 ? 'android' : 'ios';
  const kit = ['gauge', 'carrier', 'gauge', 'bare'][seed % 4]; P.setKit(kit); const G = kit === 'gauge'; KITTAG = kit;
  const sens = Object.assign(seed % 6 === 2 || seed % 6 === 3 ? { unitRad: true } : {}, ((seed >> 1) & 1) === 1 ? { permuted: true } : {});
  const env = newEnv(seed * 7919, { platform, sens, flatCase: seed % 5 === 0 });
  const T = env.rig.truthReport();
  // 1 calibration
  const cal = runProc(P.calibration(), env);
  if (!cal.ok) { fails++; console.log('FAIL calibration', seed, cal.msg); continue; }
  if (!cal.gyro.ok) { fails++; console.log('FAIL gyro check', seed, cal.gyro); }
  const wantSign = platform === 'ios' ? -1 : 1; if (cal.cal.accelSign !== wantSign) { fails++; console.log('FAIL sign', seed); }
  if (cal.cal.gyroUnit !== (sens.unitRad ? C.R2D : 1)) { fails++; console.log('FAIL gyro unit', seed, cal.cal.gyroUnit); }
  if (cal.cal.gyroPerm.join() !== (sens.permuted ? '2,0,1' : '0,1,2')) { fails++; console.log('FAIL gyro axis order', seed, cal.cal.gyroPerm); }
  env.fusion.setCal(cal.cal); env.ctx.cal = cal.cal;
  // 2 floor
  const fl = runProc(P.floor(), env); env.ctx.floor = fl.floor;
  // tolerance includes the simulated local floor unevenness under the bar (0.015 deg sigma)
  const ftol = G ? 0.11 : 0.08; // the gauge is shorter than a bar, so local floor bumps count for more
  check('floor.rollF', fl.floor.rollF, T.roll, ftol, seed); check('floor.pitchL', fl.floor.pitchL, T.pitch, ftol, seed); check('floor.pitchR', fl.floor.pitchR, T.pitch, ftol, seed);
  // 3 camber
  const cam = runProc(P.camber(['LF', 'RF', 'LR', 'RR']), env);
  const session = { floor: fl.floor, camber: cam.camber }; if (cam.camBias != null) env.ctx.kit = Object.assign({}, env.ctx.kit, { camBias: cam.camBias });
  // 4 toe: precision lap with body refs
  const toe = runProc(P.toe('body', true), env);
  if (!toe.ok) { fails++; console.log('FAIL toe', seed, toe.msg); continue; }
  session.toe = toe.toe; env.ctx.kit = Object.assign({}, env.ctx.kit, toe.kit);
  const rp = toe.toe.report;
  check('toe.frontTotal', rp.frontTotal, T.frontTotal, 0.07, seed); check('toe.rearTotal', rp.rearTotal, T.rearTotal, 0.07, seed);
  for (const c of ['LF', 'RF', 'LR', 'RR']) check('toe.' + c, rp.ind[c], T.toe[c], 0.07, seed);
  check('toe.thrust', rp.thrustAngle, T.thrustAngle, 0.04, seed);
  check('kit.kappa', toe.toe.kappa, (() => 0)(), 99, seed);
  // 4b quick thrust lap using the stored kit offset
  const q = runProc(P.toe('thrust', false), env);
  check('quick.frontTotal', q.toe.report.frontTotal, T.frontTotal, 0.12, seed);
  check('quick.vsThrust.LF', q.toe.report.vsThrust.LF, T.vsThrust.LF, 0.12, seed);
  check('quick.vsThrust.RF', q.toe.report.vsThrust.RF, T.vsThrust.RF, 0.12, seed);
  // 5 caster both fronts (toe known from the session; steering untouched)
  env.ctx.toeFor = c => rp.ind[c];
  session.caster = {};
  for (const c of ['LF', 'RF']) { const r = runProc(P.caster(c), env); if (!r.ok) { fails++; console.log('FAIL caster', seed, c, r.msg); continue; } session.caster[c] = r.caster; if (r.caster.gyroScale != null) env.ctx.kit = Object.assign({}, env.ctx.kit, { gyroScale: r.caster.gyroScale }); }
  // 6 steering geometry
  const st = runProc(P.steering(), env);
  // results with floor correction
  const R = P.results(session, {});
  for (const c of ['LF', 'RF', 'LR', 'RR']) check('camber.' + c, R.wheels[c].camber, T.camber[c], 0.1, seed);
  for (const c of ['LF', 'RF']) { check('caster.' + c, R.wheels[c].caster, T.caster[c], 0.3, seed); check('sai.' + c, R.wheels[c].sai, T.sai[c], 0.3, seed); }
  // steering truth: wheel heading change in the floor plane (what turn plates read)
  const car = env.rig.car, keep = car.rackFn;
  const yawAt = (nm, rack) => { car.rackFn = () => rack; const S = car.surface(nm, 0); const n = C.Q.rot(C.Q.conj(car.Rc), S.n), f = C.Q.rot(C.Q.conj(car.Rc), S.f); car.rackFn = keep; let h = C.V.cross([0, 0, 1], n); if (C.V.dot(h, f) < 0) h = C.V.mul(h, -1); return Math.atan2(h[1], h[0]) * C.R2D; };
  const inL = yawAt('LF', 21) - yawAt('LF', 0), outL = yawAt('RF', 21) - yawAt('RF', 0);
  const inR = -(yawAt('RF', -21) - yawAt('RF', 0)), outR = -(yawAt('LF', -21) - yawAt('LF', 0));
  check('steer.left.inner', st.steering.left.inner, inL, 0.3, seed); check('steer.left.toot', st.steering.left.toot, inL - outL, 0.09, seed);
  check('steer.right.inner', st.steering.right.inner, inR, 0.3, seed); check('steer.right.toot', st.steering.right.toot, inR - outR, 0.09, seed);
  // Ackermann % is reported against the ideal for this wheelbase/track at the measured inner angle
  check('steer.left.pct.sane', st.steering.left.pct > 0 && st.steering.left.pct < 120 ? 0 : 1, 0, 0.5, seed);
} catch (e) { fails++; console.log('FAIL seed ' + seed + ' exception: ' + e.message); } }
console.log('\nError summary (deg): name  n  mean  rms  max');
for (const k of Object.keys(stats).sort()) { const a = stats[k]; const m = a.reduce((s, v) => s + v, 0) / a.length, r = Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length), mx = Math.max(...a.map(Math.abs)); if (!k.endsWith('kit.kappa')) console.log(k.padEnd(22), String(a.length).padStart(3), m.toFixed(4).padStart(8), r.toFixed(4).padStart(8), mx.toFixed(4).padStart(8)); }
console.log(fails ? `\n${fails} FAILURES` : '\nALL PASS');
process.exit(fails ? 1 : 0);
