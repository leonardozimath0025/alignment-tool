/* AlignProc: guided measurement procedures shared by the app UI, practice mode and validation tests.
   A procedure is a list of steps; each step accepts or rejects the live sensor state and stores its capture.
   Every step also carries the simulator action that performs it in practice mode. */
(function (root) {
  'use strict';
  const C = root.AlignCore || (typeof require !== 'undefined' ? require('./core.js') : null);
  const { V, Q, R2D, wrap180, asinD } = C;

  const cap1 = t => t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
  const NAME = { LF:'left front', RF: 'right front', LR: 'left rear', RR: 'right rear', BL: 'left body reference', BR: 'right body reference' };
  const SHORT = { LF: 'LF', RF: 'RF', LR: 'LR', RR: 'RR', BL: 'Body L', BR: 'Body R' };
  const sideOf = s => (s[0] === 'L' || s === 'BL') ? 'L' : 'R';
  const yawY = q => { const y = Q.rot(q, [0, 1, 0]); return Math.atan2(y[1], y[0]) * R2D; };
  const relRot = (q0, q) => Q.toRotVec(Q.mul(Q.conj(q0), q));

  const flat = (live, tol) => Math.abs(live.u[2]) >= (tol || 0.97);
  // Kit: 'gauge' = printed snap-in phone gauge whose feet sit on the rim lip (no other hardware);
  // 'carrier' = printed carrier riding on the bar's upright leg; 'bare' = phone on the angle's shelf.
  let KIT = 'gauge';
  const K = (carrier, bare, gauge) => { const b = bare == null ? carrier : bare; return KIT === 'gauge' ? (gauge == null ? b : gauge) : KIT === 'carrier' ? carrier : b; };
  const isG = () => KIT === 'gauge';
  const flatMsg = 'Lay the phone flat';

  /* ---------- calibration ---------- */
  function calibration() {
    // six still poses fit each accelerometer axis' offset and scale; the tumble between the first two checks the gyro.
    const sg = (ctx, live) => V.mul(live.ar, ctx.work.sign || 1);
    const pose = (id, title, say, hint, test, sim, extra) => Object.assign({ id, title, say, hint, window: 2.5,
      accept: (live, f, ctx) => test(sg(ctx, live)) ? null : title,
      onCapture: (cap, f, ctx) => { ctx.work[id] = cap; }, sim }, extra || {});
    const lean = 'Stand it on that edge, leaning back against a wall or box, hands off.';
    return {
      id: 'cal', name: 'Phone calibration', blurb: 'Six still poses and one slow tumble. Learns this phone’s accelerometer offsets and scales and checks the gyro.',
      steps: [
        pose('up', 'Screen up on a table', 'Lay the phone screen up on a table and let go.', 'Any table. Hands off until it beeps.', a => Math.abs(a[2]) > 9.0, { place: { kind: 'table', face: 'up' } },
          { window: 4, accept: live => Math.abs(live.ar[2]) > 9.0 ? null : 'Lay it flat, screen up',
            onStart: ctx => { ctx.work.log = []; ctx.work.logging = false; },
            onCapture: (cap, f, ctx) => { ctx.work.up = cap; ctx.work.sign = cap.aRaw[2] >= 0 ? 1 : -1; ctx.work.logging = true; ctx.work.log = []; } }),
        pose('dn', 'Tumble it, then screen down', 'Pick the phone up, slowly turn it over and around for a few seconds, then lay it screen down.', 'Slow, big rotations in every direction help the gyro check.', a => a[2] < -9.0, { tumble: 4500, place: { kind: 'table', face: 'down' } },
          { onCapture: (cap, f, ctx) => { ctx.work.dn = cap; ctx.work.logging = false; ctx.work.motion = ctx.work.log.filter(s => s.t >= ctx.work.up.t1 && s.t <= cap.t0); } }),
        pose('yu', 'Standing upright', 'Stand the phone on its bottom edge, screen facing you, leaning back against a wall.', lean, a => a[1] > 8.3, { place: { kind: 'stand', axis: 'yu' } }),
        pose('yd', 'Standing upside down', 'Now stand it upside down, on its top edge, leaning back.', lean, a => a[1] < -8.3, { place: { kind: 'stand', axis: 'yd' } }),
        pose('xr', 'On its right edge', 'Stand it on its right edge, leaning back.', lean, a => a[0] < -8.3, { place: { kind: 'stand', axis: 'xr' } }),
        pose('xl', 'On its left edge', 'Stand it on its left edge, leaning back.', lean, a => a[0] > 8.3, { place: { kind: 'stand', axis: 'xl' } }),
      ],
      finish(ctx) {
        const w = ctx.work; const sign = w.sign || 1;
        const gy = C.gyroCheck(w.motion || [], sign);
        const res = C.calibrationFrom(w, gy);
        if (!res.ok) return { ok: false, msg: res.msg };
        return { ok: true, cal: res.cal, fitRms: res.fitRms, biasDeg: res.biasDeg, gyro: gy, warn: gy.ok ? null : (gy.noGyro ? 'No gyroscope: toe and caster need one.' : gy.msg) };
      },
    };
  }

  /* ---------- floor ---------- */
  function floor() {
    const mk = (axis, dir, title, say, place) => ({ id: axis + (dir > 0 ? 'A' : 'B'), axis, dir, title, say, hint: dir > 0 ? K('Bar lying on the floor, one leg standing up. Carrier seated on that leg’s top edge, clamp snug.', 'Bar lying on the floor, phone flat on it and against the upright leg, centered.', 'Gauge on its back on a clean patch of floor, screen up. Hands off while it reads.') : K('Same spot. Unclamp, turn the carrier around, reseat it. Do not move the bar.', 'Same spot. Do not move the bar.', 'Same spot: pivot it 180° about its middle, do not slide it elsewhere.'), optional: axis !== 'front', kind: 'flat',
      accept: (live, f, ctx) => {
        if (!flat(live)) return flatMsg;
        if (dir < 0 && f.hasGyro && ctx.work[axis + 'A']) { const d = Math.abs(wrap180(yawY(live.q) - yawY(ctx.work[axis + 'A'].q))); if (d < 140) return 'Turn the phone around (turned ' + d.toFixed(0) + '°)'; }
        return null;
      },
      onCapture: (cap, f, ctx) => { ctx.work[axis + (dir > 0 ? 'A' : 'B')] = cap; }, sim: { place: Object.assign({}, place, { gauge: isG() }) } });
    return {
      id: 'floor', name: 'Floor level', blurb: 'Measures floor roll and pitch so camber, caster and SAI are referenced to the floor the car sits on.',
      steps: [
        mk('front', 1, K('Front: bar across, phone top to the right', null, 'Front: gauge across, top to the right'), K('Lay the bar on the floor across the car between the front tires. Phone flat on it, top pointing to the car’s right side.', null, 'Lay the gauge on its back on the floor across the car between the front tires, screen up, phone top pointing to the car’s right side.'), { kind: 'floor', axis: 'front', dir: 1 }),
        mk('front', -1, K('Front: turn the phone around', null, 'Front: turn the gauge around'), K('Turn the phone around on the bar so the top points to the car’s left.', null, 'Turn the gauge end for end on the same spot so the top points to the car’s left.'), { kind: 'floor', axis: 'front', dir: -1 }),
        mk('rear', 1, K('Rear: bar across, top to the right', null, 'Rear: gauge across, top to the right'), K('Move the bar between the rear tires, across the car. Phone top to the right.', null, 'Move the gauge between the rear tires, across the car. Top to the right.'), { kind: 'floor', axis: 'rear', dir: 1 }),
        mk('rear', -1, K('Rear: turn the phone around', null, 'Rear: turn the gauge around'), K('Turn the phone around on the bar.', null, 'Turn the gauge end for end on the same spot.'), { kind: 'floor', axis: 'rear', dir: -1 }),
        mk('left', 1, K('Left side: bar lengthwise, top forward', null, 'Left side: gauge lengthwise, top forward'), K('Lay the bar lengthwise beside the left tires. Phone top toward the front.', null, 'Lay the gauge lengthwise beside the left tires, between front and rear. Top toward the front.'), { kind: 'floor', axis: 'left', dir: 1 }),
        mk('left', -1, K('Left side: turn the phone around', null, 'Left side: turn the gauge around'), K('Turn the phone around on the bar.', null, 'Turn the gauge end for end on the same spot.'), { kind: 'floor', axis: 'left', dir: -1 }),
        mk('right', 1, K('Right side: bar lengthwise, top forward', null, 'Right side: gauge lengthwise, top forward'), K('Lay the bar lengthwise beside the right tires. Phone top toward the front.', null, 'Lay the gauge lengthwise beside the right tires, between front and rear. Top toward the front.'), { kind: 'floor', axis: 'right', dir: 1 }),
        mk('right', -1, K('Right side: turn the phone around', null, 'Right side: turn the gauge around'), K('Turn the phone around on the bar.', null, 'Turn the gauge end for end on the same spot.'), { kind: 'floor', axis: 'right', dir: -1 }),
      ],
      finish(ctx) {
        const w = ctx.work, o = {};
        const sl = a => (w[a + 'A'] && w[a + 'B']) ? C.floorSlope(w[a + 'A'].u, w[a + 'B'].u) : null;
        const f = sl('front'), r = sl('rear'), l = sl('left'), rt = sl('right');
        if (f != null) o.rollF = -f; if (r != null) o.rollR = -r; if (l != null) o.pitchL = l; if (rt != null) o.pitchR = rt;
        if (!Object.keys(o).length) return { ok: false, msg: 'No complete pair captured' };
        return { ok: true, floor: o };
      },
    };
  }

  /* ---------- camber ---------- */
  // Gauge on the rim lip, standing upright: A = upright at the rear of the rim (screen facing rearward),
  // D = upside down at the front (screen facing forward). The back of the gauge always faces the hub.
  const yawZ = q => { const z = Q.rot(q, [0, 0, 1]); return Math.atan2(z[1], z[0]) * R2D; };
  const GPOSE = {
    A: { up: true, where: 'rear', facing: 'back', title: 'upright at the rear of the rim' },
    D: { up: false, where: 'front', facing: 'front', title: 'upside down at the front of the rim' },
    B: { up: true, where: 'front', facing: 'front', title: 'upright at the front of the rim' },
    E: { up: false, where: 'rear', facing: 'back', title: 'upside down at the rear of the rim' },
  };
  // ctx.work.zA[c]: screen heading at reading A, so the app can tell the gauge was turned around for B and D
  const gcamAccept = (ori, c) => (live, f, ctx) => {
    const P_ = GPOSE[ori];
    if (P_.up ? !(live.u[1] > 0.94) : !(live.u[1] < -0.94)) return P_.up ? 'Stand the gauge upright, phone top up' : 'Turn the gauge upside down, phone top down';
    if (Math.abs(live.u[0]) > 0.25) return 'Put both feet flat on the rim lip';
    const th = asinD(live.u[2]); if (Math.abs(th) > 1.5) return 'Plumb it: tilt the top ' + (th > 0 ? 'toward you' : 'away from you') + ' (' + Math.abs(th).toFixed(1) + '°)';
    const zA = ctx && ctx.work.zA && c ? ctx.work.zA[c] : null;
    if (ori !== 'A' && zA != null && f.hasGyro) { const d = Math.abs(wrap180(yawZ(live.q) - zA)); const want = P_.facing === 'front'; if (want && d < 120) return 'Screen must face the front of the car: go to the front of the rim'; if (!want && d > 60) return 'Screen must face the back of the car: go to the rear of the rim'; }
    return null;
  };
  const gcamSay = (ori, lead) => (lead || '') + { A: 'Gauge upright at the rear of the rim: phone top up, screen facing the back of the car, both feet on the lip.', D: 'Now upside down at the front of the rim: phone top down, screen facing the front of the car.', B: 'Upright at the front of the rim: phone top up, screen facing the front of the car.', E: 'Last one: upside down at the rear of the rim, screen facing the back of the car.' }[ori];
  const gcamHint = 'Feet on the lip with their top edges level with the rim’s outer edge, never on the tire. The back of the gauge always faces the hub. Plumb within 1.5°: keep the dot centered left and right.';
  const gcamStep = (c, ori, key, lead, extra) => Object.assign({ id: c + ori, corner: c, kind: 'gcam', ori, title: NAME[c] + ': ' + GPOSE[ori].title, say: gcamSay(ori, lead), hint: gcamHint, accept: gcamAccept(ori, c),
    onCapture: (cap, f, ctx) => { const w = ctx.work; (w.cam = w.cam || {})[key || c] = Object.assign((w.cam[key || c] || {}), { [ori]: cap.u }); if (ori === 'A') (w.zA = w.zA || {})[c] = yawZ(cap.qc); },
    sim: { place: { kind: 'gcam', surf: c, ori } } }, extra || {});
  function camber(corners) {
    const steps = [];
    if (isG()) {
      // the first wheel gets all four positions: that also measures the phone's x-axis offset, used for the rest
      corners.forEach((c, i) => {
        steps.push(gcamStep(c, 'A', null, cap1(NAME[c]) + '. ' + (i === 0 ? 'This wheel gets four readings, the others two. ' : '')));
        steps.push(gcamStep(c, 'D'));
        if (i === 0) { steps.push(gcamStep(c, 'B')); steps.push(gcamStep(c, 'E')); }
      });
      return {
        id: 'camber', name: 'Camber', blurb: 'Readings with the gauge upright and upside down on each wheel cancel the gauge and phone offsets; the first wheel gets four.', steps,
        finish(ctx) {
          const out = {}; const W = (ctx.work.cam || {}); const c0 = corners[0], w0 = W[c0];
          let bias = ctx.kit && ctx.kit.camBias != null ? ctx.kit.camBias : null, biasNew = false;
          if (w0 && w0.A && w0.D && w0.B && w0.E) { const q = C.camberQuadGauge(w0.A, w0.D, w0.B, w0.E, sideOf(c0)); bias = q.bias; biasNew = true; out[c0] = { raw: q.camber, offset: q.offset, bias: q.bias, gauge: true, when: Date.now() }; }
          for (const c of corners) { if (out[c]) continue; const w = W[c]; if (w && w.A && w.D) { const p = C.camberPairGauge(w.A, w.D, sideOf(c)); out[c] = { raw: p.camber - C.gaugeBiasFor(sideOf(c), bias), offset: p.offset, bias: bias || 0, gauge: true, when: Date.now() }; } }
          // A-D offsets of wheels on the same side use the same feet: they should agree if every reading was seated well
          const spreadOf = (a, b) => out[a] && out[b] ? Math.abs(out[a].offset - out[b].offset) : 0;
          const offsetSpread = Math.max(spreadOf('LF', 'LR'), spreadOf('RF', 'RR'));
          return Object.keys(out).length ? { ok: true, camber: out, offsetSpread, camBias: biasNew ? bias : null, biasMissing: bias == null } : { ok: false, msg: 'No wheel completed' };
        },
      };
    }
    for (const c of corners) {
      steps.push({ id: c + 'A', corner: c, title: NAME[c] + ': phone upright', say: NAME[c] + K('. Bar upright on the rim lips. Carrier’s flat bottom against the bar, phone upright, centered.', '. Bar upright on the rim lips. Phone upright, back flat against the bar, centered.'), hint: 'Bar touches the top and bottom rim lips, not the tire. Phone at hub height.',
        accept: live => (live.u[1] > 0.94 && Math.abs(live.u[2]) < 0.17) ? null : 'Hold the phone upright with its back flat on the bar',
        onCapture: (cap, f, ctx) => { (ctx.work.cam = ctx.work.cam || {})[c] = { A: cap.u }; }, sim: { place: { kind: 'camber', surf: c, ori: 'A' } } });
      steps.push({ id: c + 'D', corner: c, title: NAME[c] + ': phone upside down', say: K('Same spot. Turn the carrier upside down.', 'Same spot. Turn the phone upside down.'), hint: K('Carrier bottom still flat on the bar, same height.', 'Back still flat on the bar, same height.'),
        accept: live => (live.u[1] < -0.94 && Math.abs(live.u[2]) < 0.17) ? null : 'Turn the phone upside down, back on the bar',
        onCapture: (cap, f, ctx) => { ctx.work.cam[c].D = cap.u; }, sim: { place: { kind: 'camber', surf: c, ori: 'D' } } });
    }
    return {
      id: 'camber', name: 'Camber', blurb: 'Two readings per wheel (phone upright, then upside down) cancel the phone and case offsets.',
      steps,
      finish(ctx) {
        const out = {}; for (const c of corners) { const w = ctx.work.cam && ctx.work.cam[c]; if (w && w.A && w.D) { const p = C.camberPair(w.A, w.D); out[c] = { raw: p.camber, offset: p.offset, when: Date.now() }; } }
        return Object.keys(out).length ? { ok: true, camber: out } : { ok: false, msg: 'No wheel completed' };
      },
    };
  }

  /* ---------- toe routes (gyro heading transfer) ---------- */
  const ROUTES = {
    front: { name: 'Front axle', blurb: 'Front total toe in about 30 s.', seq: ['LF', 'RF', 'LF'] },
    rear: { name: 'Rear axle', blurb: 'Rear total toe in about 30 s.', seq: ['LR', 'RR', 'LR'] },
    thrust: { name: 'Four wheels (thrust line)', blurb: 'Front toe per wheel against the rear thrust line, rear total toe.', seq: ['LF', 'RF', 'RR', 'LR', 'LF'] },
    body: { name: 'Four wheels + body', blurb: 'Every wheel against the body centerline, plus thrust angle.', seq: ['LF', 'RF', 'BR', 'RR', 'LR', 'BL', 'LF'] },
  };
  function toe(routeId, reversed, opts = {}) {
    const R = ROUTES[routeId]; const laps = reversed ? [1, -1] : [1]; const steps = [];
    laps.forEach((dir, li) => R.seq.forEach((s, i) => {
      const body = s === 'BL' || s === 'BR';
      steps.push({ id: s + (dir > 0 ? 'f' : 'b') + i + '_' + li, surf: s, dir, lap: li,
        title: NAME[s] + (dir > 0 ? '' : ' (phone reversed)'),
        say: (li === 1 && i === 0 ? 'Second lap. Phone top now points to the rear. ' : '') + NAME[s] + K('. Carrier on the bar, slot nearest the wheel, phone top toward the car’s ', '. Phone flat on the shelf, against the upright leg, top toward the car’s ', body ? '. Gauge flat, screen up, feet against the body surface, phone top toward the car’s ' : '. Gauge flat on top of the wheel, screen up, feet on the rim lip, phone top toward the car’s ') + (dir > 0 ? 'front.' : 'rear.'),
        hint: body ? K('Bar horizontal against the same straight body surface you will use on the other side.', null, 'Both feet on the same straight body surface you will use on the other side, gauge level.') : (i === 0 && li === 0 ? K('Bar level across the rim lips at hub height (feet on the lips). Seat the carrier on the bar’s top edge and snug the clamp. Keep the phone pointing the same way while you walk.', 'Bar horizontal across the rim lips at hub height, shelf pointing away from the car. Keep the phone pointing the same way while you walk.', 'Feet on the lip at the top of the wheel, their top edges level with the rim’s outer edge, back of the gauge toward the hub. Level it within 1°. Keep it pointing the same way while you walk.') : K('Carry the carrier flat and pointing the same way. No spinning. Snug the clamp each time.', 'Carry the phone flat and pointing the same way. No spinning.', 'Carry the gauge flat, screen up and pointing the same way. No spinning.')),
        kind: 'flat',
        accept: (live, f, ctx) => {
          if (!f.hasGyro) return 'This phone reports no gyroscope';
          if (!flat(live, body ? 0.88 : 0.97)) return K('Lay the phone flat on the shelf', null, 'Hold the gauge flat, screen up');
          const el = asinD(live.u[1]); if (Math.abs(el) > (body ? 1.5 : 1.0)) return K('Level the bar: ', null, 'Level the gauge: ') + (el > 0 ? 'lower' : 'raise') + ' the end the phone top points to (' + Math.abs(el).toFixed(1) + '°)';
          const w = ctx.work; const faceUp = live.u[2] > 0;
          if (w.face != null && w.face !== faceUp) return faceUp ? 'Keep it screen down, as at the first wheel' : 'Keep it screen up, as at the first wheel';
          if (w.yawFwd != null) { const exp = w.yawFwd + (dir > 0 ? 0 : 180); const d = Math.abs(wrap180(yawY(live.q) - exp)); if (d > (opts.wide ? 75 : 50)) return 'Point the top of the phone toward the car’s ' + (dir > 0 ? 'front' : 'rear'); }
          return null;
        },
        onCapture: (cap, f, ctx) => {
          const w = ctx.work; const py = C.placementYaw(cap);
          if (w.face == null) w.face = py.faceUp;
          if (w.yawFwd == null) w.yawFwd = yawY(cap.qc) - (dir > 0 ? 0 : 180);
          (w.pl = w.pl || []).push({ surf: s, side: sideOf(s), dir, t: cap.t / 1000, yaw: py.yaw, n: py.n, y: py.y, frame: f.gaps, elevY: py.elevY, face: py.faceUp });
        },
        sim: { place: { kind: isG() ? 'gtoe' : 'toe', surf: s, dir } } });
    }));
    return {
      id: 'toe-' + routeId + (reversed ? '-x2' : ''), route: routeId, name: 'Toe: ' + R.name + (reversed ? ' (precision, 2 laps)' : ''), blurb: R.blurb, needsGyro: true, steps,
      finish(ctx) {
        const pl = ctx.work.pl || []; const kit = ctx.kit || {};
        const useKit = !reversed && kit.kappa != null && kit.face === ctx.work.face;
        const kappa = reversed ? null : (useKit ? kit.kappa : 0);
        const r = toeSolve(pl, kappa, ctx.floor); if (!r.ok) return r;
        const sol = r.sol;
        const res = { ok: true, toe: { route: routeId, reversed, placements: pl, kappaIn: kappa, Y: sol.Y, report: r.report, rms: sol.rms, maxResid: sol.maxResid, kappa: sol.kappa, kappaSource: sol.kappaSolved ? 'measured' : (useKit ? 'kit' : 'none'), drift: sol.drift, driftModeled: sol.driftModeled, face: ctx.work.face, floorUsed: !!r.floorUsed, when: Date.now() } };
        if (sol.kappaSolved) res.kit = { kappa: sol.kappa, face: ctx.work.face, when: Date.now(), sigma: sol.kappaSigma };
        return res;
      },
    };
  }
  // Solve toe from stored placements, measuring each surface line in the floor plane when the floor is known.
  function toeSolve(pl, kappa, floorM) {
    let use = pl, floorUsed = false;
    if (floorM && Object.keys(floorM).length && pl.length && pl[0].n) {
      const f0 = pl[0]; const fwd = f0.yaw - (f0.dir < 0 ? 180 : 0);
      const pit = [floorM.pitchL, floorM.pitchR].filter(v => v != null); const pitch = pit.length ? pit.reduce((a, b) => a + b, 0) / pit.length : 0;
      const rf = floorM.rollF != null ? floorM.rollF : floorM.rollR, rr = floorM.rollR != null ? floorM.rollR : floorM.rollF;
      const rollFor = s => { const b = s.split('@')[0]; if (b[1] === 'F') return rf || 0; if (b[1] === 'R') return rr || 0; return ((rf || 0) + (rr || 0)) / 2; };
      use = pl.map(p => Object.assign({}, p, { yaw: C.planeYaw(p.n, p.y, C.floorNormal(fwd, pitch, rollFor(p.surf))) }));
      floorUsed = true;
    }
    const sol = C.solveTransfer(use, { kappa });
    if (!sol.ok) return { ok: false, msg: sol.msg };
    return { ok: true, sol, report: C.toeReport(sol), floorUsed };
  }

  /* ---------- caster / SAI sweep ---------- */
  /* Gauge version: nothing is strapped to the wheel. At each steering position the gauge reads the wheel's
     heading (flat on top, gyro transfer against the rear wheel on the same side, which does not steer) and
     its camber (upright at the rear of the rim). Straight ahead also gets the upside-down reading, which
     cancels the gauge offset. Caster and SAI come from an exact fit of the wheel turning about a tilted axis. */
  const CASTER_BOTH = true; // camber both ways (A and D) at every steering position: halves the SAI noise
  function casterGauge(corner) {
    const side = sideOf(corner), rear = side + 'R', s = corner;
    const toeAccept = turn => (live, f, ctx) => {
      if (!f.hasGyro) return 'This phone reports no gyroscope';
      if (!flat(live)) return 'Hold the gauge flat on top of the wheel, screen up';
      const el = asinD(live.u[1]); if (Math.abs(el) > 1.0) return 'Level the gauge: ' + (el > 0 ? 'lower' : 'raise') + ' the end the phone top points to (' + Math.abs(el).toFixed(1) + '°)';
      const w = ctx.work; if (w.face != null && w.face !== (live.u[2] > 0)) return 'Keep the screen up';
      if (w.yawFwd != null) { const d = Math.abs(wrap180(yawY(live.q) - w.yawFwd)); if (d > 75) return 'Point the top of the phone toward the car’s front'; }
      if (turn && w.base && w.base[s] != null) { const ang = wrap180(yawY(live.q) - w.base[s]); const a = turn === 'L' ? ang : -ang; if (a < 15) return 'Turn the wheel further ' + (turn === 'L' ? 'left' : 'right') + ' (now ' + a.toFixed(1) + '°)'; if (a > 40) return 'Too far: back off to about 30° (now ' + a.toFixed(1) + '°)'; }
      return null;
    };
    // each steering position is its own gyro frame: the wheel's heading is read against the rear wheel within that
    // position only (wheel, rear wheel, wheel, all flat), so the camber flips in between cannot leak into the angle
    const toeCap = (surf, isBase, state) => (cap, f, ctx) => {
      const w = ctx.work; const py = C.placementYaw(cap); if (w.face == null) w.face = py.faceUp; if (w.yawFwd == null) w.yawFwd = yawY(cap.qc);
      if (isBase) (w.base = w.base || {})[s] = yawY(cap.qc);
      (w.pl = w.pl || []).push({ surf, side, dir: 1, t: cap.t / 1000, yaw: py.yaw, frame: f.gaps + '|' + state });
    };
    // one full turn of the gauge between two readings on the same spot measures the gyro's scale (a 0.5% error
    // would otherwise be 0.15° on a 30° steer angle). The phone's yaw is unwrapped sample by sample during the turn.
    const spin = { id: 'spin', corner: s, kind: 'flat', title: 'Spin the gauge one full turn', say: 'Lift the gauge, spin it one full turn, flat and screen up, and put it back on the ' + NAME[rear] + ' in the same spot. This measures the gyro’s scale.', hint: 'Either direction. Keep it roughly flat while turning; speed does not matter.',
      accept: (live, f, ctx) => {
        const w = ctx.work; const yv = yawY(live.q); const tr = w.spinTrack = w.spinTrack || { last: yv, total: 0 };
        tr.total += wrap180(yv - tr.last); tr.last = yv;
        if (Math.abs(tr.total) < 330) return 'Spin it one full turn (' + Math.abs(tr.total).toFixed(0) + '° so far)';
        if (Math.abs(tr.total) > 420) return 'That was more than one turn: back up to one full turn';
        return toeAccept(null)(live, f, ctx);
      },
      onCapture: (cap, f, ctx) => { const w = ctx.work; w.spinYaw = yawY(cap.qc); w.spinDir = Math.sign(w.spinTrack ? w.spinTrack.total : 1) || 1; toeCap(rear, false, '0')(cap, f, ctx); },
      sim: { spin: 4500, place: { kind: 'gtoe', surf: rear, dir: 1 } } };
    const camCap = key => (cap, f, ctx) => { const w = ctx.work; (w.cam = w.cam || {})[key] = cap.u; if (key === 'A0') (w.zA = w.zA || {})[s] = yawZ(cap.qc); };
    const anchor = (id, state) => ({ id, corner: s, kind: 'flat', title: NAME[rear] + ' (fixed reference)', say: 'Walk to the ' + NAME[rear] + ' wheel: gauge flat on top, screen up, phone top toward the front.', hint: 'The rear wheel does not steer, so it anchors the gyro. Same spot on the lip each time.', accept: toeAccept(null), onCapture: toeCap(rear, false, state), sim: { place: { kind: 'gtoe', surf: rear, dir: 1 } } });
    const wheelToe = (id, state, first) => ({ id, corner: s, state, kind: 'flat', live: state !== '0' && first ? 'turn' : null,
      title: NAME[s] + (state === '0' ? ': straight' : ': turned ' + (state === 'L' ? 'left' : 'right')) + (first ? ', gauge on top' : ', on top again'),
      say: !first ? 'Back to the ' + NAME[s] + ' wheel: gauge flat on top again, top toward the front.' : state === '0' ? cap1(NAME[s]) + ', wheels straight: gauge flat on top of the wheel, feet on the lip, top toward the front.' : 'Set the gauge down screen up. Steer ' + (state === 'L' ? 'left' : 'right') + ' about thirty degrees and keep the brake held. Then gauge flat on top of the ' + NAME[s] + ' wheel, top toward the front.',
      hint: state === '0' || !first ? 'Level within 1°. Back of the gauge toward the hub. Carry it flat and pointing forward between readings.' : 'The live angle shows once the gauge is on the wheel. Anything from 20° to 35° works; more is better.',
      accept: toeAccept(state === '0' ? null : state), onCapture: toeCap(s + '@' + state, state === '0' && first, state),
      sim: first ? { steer: state === 'L' ? 28 : state === 'R' ? -28 : 0, place: { kind: 'gtoe', surf: s, dir: 1 } } : { place: { kind: 'gtoe', surf: s, dir: 1 } } });
    const cam = (id, ori, key) => ({ id, corner: s, kind: 'gcam', ori, title: NAME[s] + (ori === 'A' ? ': upright at the rear of the rim' : ': upside down at the front of the rim'), say: gcamSay(ori, 'Same wheel, do not touch the steering. '), hint: gcamHint, accept: gcamAccept(ori, s), onCapture: camCap(key), sim: { place: { kind: 'gcam', surf: s, ori } } });
    // the spin comes first, before any reading that enters the heading solve: its gyro scale error is a step
    const ref = { id: 'ref', corner: s, kind: 'flat', title: NAME[rear] + ': starting reference', say: 'Brake held, wheels straight. Start at the ' + NAME[rear] + ' wheel: gauge flat on top, screen up, phone top toward the front.', hint: 'The rear wheel does not steer, so it anchors the gyro. Use the same spot on its lip every time.', accept: toeAccept(null),
      onCapture: (cap, f, ctx) => { const w = ctx.work; w.ancYaw0 = yawY(cap.qc); if (w.face == null) w.face = cap.u[2] > 0; if (w.yawFwd == null) w.yawFwd = yawY(cap.qc); w.spinTrack = null; }, sim: { steer: 0, place: { kind: 'gtoe', surf: rear, dir: 1 } } };
    const state = k => k === '0' ? [ref, spin, wheelToe('toe0', '0', true), anchor('anc0', '0'), cam('camA0', 'A', 'A0'), cam('camD0', 'D', 'D0')] : [wheelToe('toe' + k + 'a', k, true), anchor('anc' + k, k), wheelToe('toe' + k + 'b', k, false), cam('camA' + k, 'A', 'A' + k), ...(CASTER_BOTH || k === '0' ? [cam('camD' + k, 'D', 'D' + k)] : [])];
    const steps = [...state('0'), ...state('L'), ...state('R')];
    return {
      id: 'caster-' + corner, corner, name: 'Caster & SAI: ' + NAME[corner], blurb: 'Gauge readings with the wheel straight and turned about 30° each way; the rear wheel is the fixed heading reference.', needsGyro: true, steps,
      finish(ctx) {
        const w = ctx.work; const sol = C.solveTransfer(w.pl || [], { kappa: 0 }); if (!sol.ok) return { ok: false, msg: sol.msg };
        const Y = sol.Y; if (Y[s + '@L'] == null || Y[s + '@R'] == null || Y[s + '@0'] == null) return { ok: false, msg: 'Missing a steering position' };
        // gyro scale from the full turn; a stored value from an earlier run is used if this one is missing
        let gs = w.spinYaw != null && w.ancYaw0 != null ? wrap180(w.spinYaw - w.ancYaw0) / (360 * w.spinDir) : (ctx.kit && ctx.kit.gyroScale != null ? ctx.kit.gyroScale : 0);
        if (!(Math.abs(gs) < 0.03)) gs = 0;
        const h = k => wrap180(Y[s + '@' + k] - Y[s + '@0']) / (1 + gs);
        const cm = w.cam || {}; if (!cm.A0 || !cm.D0 || !cm.AL || !cm.AR) return { ok: false, msg: 'Missing a camber reading' };
        const pair = C.camberPairGauge(cm.A0, cm.D0, side); const bias = C.gaugeBiasFor(side, ctx.kit && ctx.kit.camBias);
        const camAt = (a, d) => (d ? C.camberPairGauge(a, d, side).camber : C.camberRawGauge(a, side) - pair.offset) - bias;
        const toe = ctx.toeFor ? ctx.toeFor(corner) : 0;
        const nAt = d => d ? 0.5 : 1; // two readings average out half the noise
        const r = C.casterFromStops({ side, toe: toe || 0, cam0: pair.camber - bias, stops: [{ cam: camAt(cm.AL, cm.DL), head: h('L') }, { cam: camAt(cm.AR, cm.DR), head: h('R') }], sigmaCam: 0.012 * Math.sqrt(nAt(cm.DL)) });
        if (!r.ok) return { ok: false, msg: r.msg };
        return { ok: true, caster: { corner, raw: { caster: r.caster, sai: r.sai }, steer: [0, h('L'), h('R')], rms: r.rms, span: h('L') - h('R'), usedGyro: true, toeUsed: toe || 0, sd: { caster: r.sdCaster, sai: r.sdSai }, camber0: pair.camber - bias, gyroScale: gs, method: 'gauge', when: Date.now() } };
      },
    };
  }
  function caster(corner) {
    if (isG()) return casterGauge(corner);
    const steerOf = (live, ctx) => { const w = ctx.work; if (!w.q0) return 0; const r = relRot(w.q0, live.q); return V.dot(r, w.u0) * R2D; };
    const upright = live => (live.u[1] > 0.85 && Math.abs(live.u[2]) < 0.25) || Math.abs(live.u[2]) > 0.93;
    const st = (id, title, say, test, sim) => ({ id, corner, title, say, hint: K('Bar bungeed to the tire, carrier clamped on it. Brake pedal held down. Turn the steering wheel, then let go.', 'Phone and bar strapped to the wheel. Brake pedal held down. Turn the steering wheel, then let go.'), live: 'steer',
      accept: (live, f, ctx) => { if (!f.hasGyro) return 'This phone reports no gyroscope'; if (!upright(live)) return K('Carrier must stay clamped on the bar', 'Phone must stay strapped upright on the bar'); return test(steerOf(live, ctx)); },
      onCapture: (cap, f, ctx) => { const w = ctx.work; if (!w.q0) { w.q0 = cap.q; w.u0 = cap.u; } (w.stops = w.stops || []).push({ u: cap.u, a: cap.am, q: cap.q, straight: id === 'straight' }); }, sim });
    return {
      id: 'caster-' + corner, corner, name: 'Caster & SAI: ' + NAME[corner], blurb: 'Steering sweep with the phone strapped to the wheel.', needsGyro: true,
      steps: [
        st('straight', 'Straight ahead', K('Bungee the bar level across the ' + NAME[corner] + ' rim lips and clamp the carrier on it, phone top forward. Wheels straight, brake held.', 'Strap the bar and phone to the ' + NAME[corner] + ' wheel, phone upright. Wheels straight, brake held.'), () => null, { place: { kind: KIT === 'carrier' ? 'strapFlat' : 'strap', surf: corner } }),
        st('left', 'Steer left about 20°', 'Steer left about twenty degrees and hold.', d => d > 12 ? (d > 32 ? 'Too far: back off to about 20°' : null) : 'Steer left (now ' + d.toFixed(1) + '°)', { steer: 21 }),
        st('right', 'Steer right about 20°', 'Now steer right about twenty degrees past center and hold.', d => d < -12 ? (d < -32 ? 'Too far: back off to about 20°' : null) : 'Steer right (now ' + d.toFixed(1) + '°)', { steer: -21 }),
        st('center', 'Back to straight', 'Back to straight ahead and hold.', d => Math.abs(d) < 4 ? null : 'Return to straight (now ' + d.toFixed(1) + '°)', { steer: 0 }),
      ],
      finish(ctx) {
        const sol = C.solveSweep(ctx.work.stops || []); if (!sol.ok) return { ok: false, msg: sol.msg };
        const toeKnown = ctx.toeFor ? ctx.toeFor(corner) : 0;
        // mount: phone upright (screen = outward normal) or flat-clamped (x axis = normal; outward is the side the axis top leans away from)
        const s0 = ctx.work.stops[0]; const flatMount = Math.abs(s0.u[2]) > 0.8;
        let nrm = [0, 0, 1]; if (flatMount) { nrm = V.dot(sol.k, [1, 0, 0]) < 0 ? [1, 0, 0] : [-1, 0, 0]; }
        const a = C.sweepAngles(sol, sideOf(corner), toeKnown || 0, nrm);
        return { ok: true, caster: { corner, raw: { caster: a.caster, sai: a.sai }, steer: sol.deltas, rms: sol.rms, span: sol.span, usedGyro: sol.usedGyro, toeUsed: toeKnown || 0, when: Date.now() } };
      },
    };
  }

  /* ---------- toe-out on turns ---------- */
  function steering() {
    const steps = []; const states = [['0', 'straight', 0], ['L', 'turned left', 21], ['R', 'turned right', -21]];
    const seqFor = k => k === 'R' ? ['RF', 'LF', 'RF'] : ['LF', 'RF', 'LF'];
    states.forEach(([k, label, rack]) => seqFor(k).forEach((s, i) => {
      const surf = s + '@' + k;
      steps.push({ id: surf + i, surf, corner: s, state: k, title: NAME[s] + ', wheels ' + label,
        say: (i === 0 && k !== '0' ? K('Set the phone down. ', null, 'Set the gauge down, screen up. ') + 'Steer ' + (k === 'L' ? 'left' : 'right') + ' until the inside wheel is turned about twenty degrees. ' : '') + NAME[s] + K('. Phone flat on the shelf.', null, '. Gauge flat on top of the wheel, feet on the lip, top toward the front.'),
        hint: i === 0 && k !== '0' ? K('Inner wheel about 20°. The live angle shows once the phone is on the bar.', null, 'Inner wheel about 20°. The live angle shows once the gauge is on the wheel.') : K('Phone flat, same face as before.', null, 'Gauge flat, screen up, level within 1°.'), live: k !== '0' && i === 0 ? 'turn' : null, kind: 'flat',
        accept: (live, f, ctx) => {
          if (!f.hasGyro) return 'This phone reports no gyroscope';
          if (!flat(live)) return K('Lay the phone flat on the shelf', null, 'Hold the gauge flat, screen up');
          if (isG()) { const el = asinD(live.u[1]); if (Math.abs(el) > 1.5) return 'Level the gauge: ' + (el > 0 ? 'lower' : 'raise') + ' the end the phone top points to (' + Math.abs(el).toFixed(1) + '°)'; }
          const w = ctx.work; const faceUp = live.u[2] > 0; if (w.face != null && w.face !== faceUp) return 'Keep the same face up as before';
          if (w.yawFwd != null) { const d = Math.abs(wrap180(yawY(live.q) - w.yawFwd)); if (d > 75) return 'Point the top of the phone toward the car’s front'; }
          if (k !== '0' && i === 0 && w.base && w.base[s] != null) { const ang = wrap180(yawY(live.q) - w.base[s]); const inner = k === 'L' ? ang : -ang; if (inner < 10) return 'Turn further (inner wheel ' + inner.toFixed(1) + '°)'; if (inner > 35) return 'Too far (inner wheel ' + inner.toFixed(1) + '°)'; }
          return null;
        },
        onCapture: (cap, f, ctx) => {
          const w = ctx.work; const py = C.placementYaw(cap); if (w.face == null) w.face = py.faceUp; if (w.yawFwd == null) w.yawFwd = yawY(cap.qc);
          if (k === '0') (w.base = w.base || {})[s] = yawY(cap.qc);
          (w.pl = w.pl || []).push({ surf, side: sideOf(s), dir: 1, t: cap.t / 1000, yaw: py.yaw, frame: f.gaps });
        },
        sim: i === 0 && k === '0' ? { steer: 0, place: { kind: isG() ? 'gtoe' : 'toe', surf: s, dir: 1 } } : i === 0 && k !== '0' ? { steer: rack, place: { kind: isG() ? 'gtoe' : 'toe', surf: s, dir: 1 } } : { place: { kind: isG() ? 'gtoe' : 'toe', surf: s, dir: 1 } } });
    }));
    return {
      id: 'steering', name: 'Toe-out on turns (Ackermann)', blurb: 'Both front wheel angles at about 20° of lock, each way.', needsGyro: true, steps,
      finish(ctx) {
        const sol = C.solveTransfer(ctx.work.pl || [], { kappa: 0 }); if (!sol.ok) return { ok: false, msg: sol.msg };
        const Y = sol.Y, P = ctx.profile || {}; const wb = P.wheelbase || 2475, tr = P.trackF || 1465;
        // gyro scale measured by the gauge caster's full turn, when available
        const gs = ctx.kit && ctx.kit.gyroScale != null && Math.abs(ctx.kit.gyroScale) < 0.03 ? ctx.kit.gyroScale : 0;
        const dL = s => (Y[s + '@L'] - Y[s + '@0']) / (1 + gs), dR = s => (Y[s + '@R'] - Y[s + '@0']) / (1 + gs);
        const left = C.ackermann(dL('LF'), dL('RF'), wb, tr), right = C.ackermann(-dR('RF'), -dR('LF'), wb, tr);
        return { ok: true, steering: { left, right, rms: sol.rms, when: Date.now() } };
      },
    };
  }

  /* ---------- results across procedures ---------- */
  function results(S, P) {
    S = S || {}; P = P || {}; const fl = S.floor || {}, out = {}; const cs = ['LF', 'RF', 'LR', 'RR'];
    const roll = c => c[1] === 'F' ? (fl.rollF != null ? fl.rollF : fl.rollR) : (fl.rollR != null ? fl.rollR : fl.rollF);
    const pitch = c => c[0] === 'L' ? (fl.pitchL != null ? fl.pitchL : fl.pitchR) : (fl.pitchR != null ? fl.pitchR : fl.pitchL);
    let rep = S.toe && S.toe.report;
    if (S.toe && S.toe.placements && S.toe.placements.length && S.toe.placements[0].n && !S.toe.floorUsed && Object.keys(fl).length) {
      const r = toeSolve(S.toe.placements, S.toe.reversed ? null : S.toe.kappaIn, fl); if (r.ok) rep = r.report;
    }
    for (const c of cs) {
      const o = out[c] = {}; const sd = sideOf(c);
      if (S.camber && S.camber[c]) o.camber = C.floorCorrect(sd, roll(c), 0, { camber: S.camber[c].raw }).camber;
      if (rep) {
        if (rep.ind && rep.ind[c] != null) { o.toe = rep.ind[c]; o.toeRef = rep.ref; o.toeSd = rep.sd[c]; }
        else if (rep.vsThrust && rep.vsThrust[c] != null) { o.toe = rep.vsThrust[c]; o.toeRef = 'thrust'; }
      }
      if (S.caster && S.caster[c]) { const cc = C.floorCorrect(sd, roll(c), pitch(c), S.caster[c].raw); o.caster = cc.caster; o.sai = cc.sai; if (o.camber != null) o.included = o.sai + o.camber; }
    }
    const tot = {};
    if (rep) { tot.front = rep.frontTotal; tot.rear = rep.rearTotal; tot.thrust = rep.thrustAngle; tot.steerOffset = rep.steerOffset; tot.ref = rep.ref; tot.sd = rep.sd; }
    return { wheels: out, totals: tot, floorChecked: Object.keys(fl).length > 0 };
  }

  const AlignProc = { NAME, SHORT, ROUTES, sideOf, yawY, calibration, floor, camber, toe, toeSolve, caster, steering, results, setKit: k => { KIT = k === 'bare' ? 'bare' : k === 'carrier' ? 'carrier' : 'gauge'; }, getKit: () => KIT };
  if (typeof module !== 'undefined' && module.exports) module.exports = AlignProc;
  root.AlignProc = AlignProc;
})(typeof globalThis !== 'undefined' ? globalThis : this);
