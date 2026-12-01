{
const C = window.AlignCore, P = window.AlignProc, SIM = window.AlignSim;
const $ = s => document.querySelector(s);
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CORN = ['LF', 'RF', 'LR', 'RR'];
const NAME = P.NAME;
const cap1 = t => t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/* ---------------- storage ---------------- */
const tireOD = (w, ar, rim) => Math.round(rim * 25.4 + 2 * w * ar / 100);
const DEF_PROFILE = { name: '1993 Nissan 240SX (S13)', wheelbase: 2475, trackF: 1465, trackR: 1470, odF: tireOD(255, 35, 18), odR: tireOD(265, 35, 18), ratio: null, degPerTurnF: null };
const PRESETS = {
  mine: { name: 'My targets (starting point, edit)', t: { F: { camber: { v: -2.5, tol: 0.15 }, toe: { v: 0.0, tol: 0.03 }, caster: { v: 6.5, tol: 0.5 }, sai: null }, R: { camber: { v: -1.75, tol: 0.15 }, toe: { v: 0.08, tol: 0.03 } } } },
  factory: { name: 'Factory 240SX front (service manual)', t: { F: { camber: { v: -0.75, tol: 0.75 }, toe: { v: 0.06, tol: 0.046 }, caster: { v: 6.75, tol: 0.75 }, sai: { v: 13.25, tol: 0.75 } }, R: { camber: null, toe: null } } },
};
const blankMode = () => ({ cal: null, kit: {}, session: {} });
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
};
let store = LS.get('wheelAlign.v1', null);
if (!store || !store.profile) store = { profile: Object.assign({}, DEF_PROFILE), targets: JSON.parse(JSON.stringify(PRESETS.mine.t)), preset: 'mine', prefs: { angle: 'dec', toeUnit: 'deg', voice: true, kit: 'gauge', kitChosen: true }, real: blankMode(), practice: Object.assign(blankMode(), { seed: Math.floor(Math.random() * 1e9) }), history: [], hosted: '' };
if (!store.prefs.kit || !store.prefs.kitChosen) { store.prefs.kit = 'gauge'; store.prefs.kitChosen = true; }
P.setKit(store.prefs.kit);
const save = () => LS.set('wheelAlign.v1', store);
const isGauge = () => P.getKit() === 'gauge';
let mode = 'real';
const D = () => store[mode];
const S = () => D().session;

/* ---------------- formatting ---------------- */
const A = (x, d = 2) => x == null || !isFinite(x) ? '—' : (store.prefs.angle === 'dm' ? C.fmt.dm(x) : C.fmt.deg(x, d));
const toeLen = (deg, axle) => C.fmt.len(deg, axle === 'R' ? store.profile.odR : store.profile.odF, store.prefs.toeUnit === 'in' ? 'in' : 'mm');
const T = (x, axle) => x == null || !isFinite(x) ? '—' : (store.prefs.toeUnit === 'deg' ? A(x) : toeLen(x, axle));
const ago = ms => { const s = (Date.now() - ms) / 1000; if (s < 90) return 'just now'; if (s < 5400) return Math.round(s / 60) + ' min ago'; if (s < 129600) return Math.round(s / 3600) + ' h ago'; return Math.round(s / 86400) + ' days ago'; };
const tgt = (c, key) => { const t = store.targets[c[1] === 'F' ? 'F' : 'R']; return t && t[key] ? t[key] : null; };
const status = (val, t) => val == null || !t ? '' : (Math.abs(val - t.v) <= t.tol + 1e-9 ? 'ok' : 'out');

/* ---------------- feedback: voice, beep, wake lock ---------------- */
let audio = null, wake = null;
function unlockAudio() { try { if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch (e) { audio = null; } }
function beep(f = 880, ms = 90) { try { if (!audio) return; const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = f; g.gain.value = 0.12; o.connect(g); g.connect(audio.destination); o.start(); o.stop(audio.currentTime + ms / 1000); } catch (e) { /* no audio */ } if (navigator.vibrate) try { navigator.vibrate(60); } catch (e) { /* ignore */ } }
function speak(t) { if (!store.prefs.voice || !('speechSynthesis' in window)) return; try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.rate = 1.05; speechSynthesis.speak(u); } catch (e) { /* ignore */ } }
async function lockScreen() { try { if ('wakeLock' in navigator) wake = await navigator.wakeLock.request('screen'); } catch (e) { wake = null; } }
function unlockScreen() { try { if (wake) wake.release(); } catch (e) { /* ignore */ } wake = null; }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && runner && !wake) lockScreen(); });

/* ---------------- sensors: live phone or practice car ---------------- */
const sensor = { state: 'off', events: 0, fusion: null, rig: null, timer: null, t0: 0, listening: false, speed: 1, simBase: 0 };
function newFusion() {
  const guess = mode === 'practice' ? (sensor.rig && sensor.rig.platform === 'ios' ? -1 : 1) : (isIOS() ? -1 : 1);
  sensor.fusion = new C.Fusion(D().cal, { signGuess: guess });
}
function feed(s) {
  sensor.events++;
  if (sensor.state !== 'live' && sensor.state !== 'practice') { sensor.state = mode === 'practice' ? 'practice' : 'live'; renderChips(); renderNotice(); renderMeasure(); }
  sensor.fusion.push(s);
  if (runner) runnerSample(s);
  if (liveAdj) liveAdj.onSample();
}
function onMotion(e) {
  if (mode !== 'real') return;
  const a = e.accelerationIncludingGravity; if (!a || a.x == null || a.y == null || a.z == null) return;
  const r = e.rotationRate; const t = e.timeStamp > 0 ? e.timeStamp : performance.now();
  feed({ t, a: [a.x, a.y, a.z], w: r && r.alpha != null && r.beta != null && r.gamma != null ? [r.beta, r.gamma, r.alpha] : null });
}
function listen() { if (sensor.listening) return; window.addEventListener('devicemotion', onMotion); sensor.listening = true; }
async function startLive(fromClick) {
  if (typeof DeviceMotionEvent === 'undefined') { sensor.state = 'none'; renderAll(); return; }
  if (typeof DeviceMotionEvent.requestPermission === 'function') {
    if (!fromClick) { sensor.state = 'needPermission'; renderAll(); return; }
    try { const r = await DeviceMotionEvent.requestPermission(); if (r !== 'granted') { sensor.state = 'denied'; renderAll(); return; } } catch (e) { sensor.state = 'blocked'; renderAll(); return; }
    try { if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) await DeviceOrientationEvent.requestPermission(); } catch (e) { /* motion is enough */ }
  }
  listen(); const before = sensor.events; sensor.state = 'waiting'; renderAll();
  setTimeout(() => { if (mode === 'real' && sensor.events === before && sensor.state === 'waiting') { sensor.state = 'blocked'; renderAll(); } }, 2500);
}
function startPractice() {
  stopPractice();
  const P0 = store.practice; sensor.rig = new SIM.SimRig(P0.seed, { platform: 'ios' }); sensor.t0 = performance.now(); sensor.simBase = 0; sensor.state = 'practice';
  newFusion();
  sensor.timer = setInterval(() => { const smp = sensor.rig.advance(sensor.simBase + (performance.now() - sensor.t0) * sensor.speed); for (const s of smp) feed(s); }, 30);
}
function stopPractice() { if (sensor.timer) clearInterval(sensor.timer); sensor.timer = null; }
function setMode(m) {
  if (runner) closeRunner(); if (liveAdj) closeLive();
  mode = m; sensor.events = 0;
  if (m === 'practice') startPractice(); else { stopPractice(); sensor.rig = null; newFusion(); sensor.state = sensor.listening ? 'waiting' : 'off'; startLive(false); }
  renderAll();
}
const sensorsOk = () => sensor.state === 'live' || sensor.state === 'practice';

/* ---------------- top chips + notice ---------------- */
function renderChips() {
  const st = sensor.state; const cal = D().cal;
  const sens = st === 'live' ? ['ok', 'Sensors live'] : st === 'practice' ? ['ok', 'Practice car'] : st === 'waiting' ? ['warn', 'Waiting for sensors'] : st === 'needPermission' ? ['warn', 'Sensors need permission'] : ['bad', 'No motion sensors here'];
  const calc = cal ? ((Date.now() - cal.when) > 7 * 864e5 ? ['warn', 'Calibrated ' + ago(cal.when)] : ['ok', 'Calibrated ' + ago(cal.when)]) : ['bad', 'Not calibrated'];
  $('#chips').innerHTML = `<span class="chip ${sens[0]}"><i></i>${esc(sens[1])}</span><span class="chip ${calc[0]}"><i></i>${esc(calc[1])}</span>
    <span class="seg" role="group" aria-label="Mode"><button id="mReal" aria-pressed="${mode === 'real'}">My car</button><button id="mPrac" aria-pressed="${mode === 'practice'}">Practice car</button></span>`;
  $('#mReal').onclick = () => { if (mode !== 'real') setMode('real'); };
  $('#mPrac').onclick = () => { if (mode !== 'practice') setMode('practice'); };
  $('#carline').textContent = store.profile.name + (mode === 'practice' ? ' · practice mode (simulated car and phone)' : '');
}
function renderNotice() {
  const el = $('#sensorNotice'); const st = sensor.state;
  if (mode === 'practice') { el.innerHTML = `<div class="notice calm"><b>Practice car</b>A simulated car and phone with realistic sensor and kit errors. Every step has a “Do this step” button. Your real readings are kept separately.</div>`; return; }
  if (st === 'live' || st === 'waiting') { el.innerHTML = ''; return; }
  if (st === 'needPermission') { el.innerHTML = `<div class="notice calm"><b>Allow motion sensors</b>This phone asks once before a page can read the accelerometer and gyroscope.<div class="actions" style="margin-top:10px"><button class="btn" id="btnPerm">Allow motion sensors</button></div></div>`; $('#btnPerm').onclick = () => { unlockAudio(); startLive(true); }; return; }
  const link = store.hosted && /^https:\/\//.test(store.hosted) ? `<a href="${esc(store.hosted)}" target="_blank" rel="noopener">Open my sensor copy</a>` : '';
  const why = st === 'denied' ? 'Motion access was declined. In iOS Settings › Safari, allow Motion & Orientation Access, then reload.' : 'This view can’t read the phone’s motion sensors (Claude’s viewer and desktop browsers block them). Open the standalone copy of this app in Safari or Chrome on your phone to measure.';
  el.innerHTML = `<div class="notice"><b>No motion sensors in this view</b>${esc(why)} ${link}
    <div class="form" style="margin-bottom:6px"><label>Link to your hosted copy<input id="hostIn" type="url" inputmode="url" placeholder="https://…/wheel-alignment.html" value="${esc(store.hosted || '')}"></label></div>
    <div class="actions"><button class="btn small" id="btnHost">Save link</button><button class="btn small ghost" id="btnRetry">Try sensors again</button><button class="btn small ghost" id="btnGoPrac">Use the practice car</button></div>
    <p class="small" style="margin-top:8px">Results, manual tools and history all work here.</p></div>`;
  $('#btnHost').onclick = () => { const v = $('#hostIn').value.trim(); store.hosted = /^https:\/\//.test(v) ? v : ''; save(); renderNotice(); };
  $('#btnRetry').onclick = () => { unlockAudio(); startLive(true); };
  $('#btnGoPrac').onclick = () => setMode('practice');
}

/* ---------------- the car readout ---------------- */
let results = null;
const SAMPLE = { wheels: { LF: { camber: -2.46, toe: 0.02, caster: 6.62, sai: 13.1, included: 10.64 }, RF: { camber: -2.71, toe: -0.04, caster: 6.31, sai: 13.4, included: 10.69 }, LR: { camber: -1.70, toe: 0.09 }, RR: { camber: -1.93, toe: 0.05 } }, totals: { front: -0.02, rear: 0.14, thrust: -0.02, ref: 'centerline' }, floorChecked: true };
function computeResults() { results = P.results(S(), store.profile); }
const hasAny = r => r && CORN.some(c => Object.keys(r.wheels[c]).length);
function drawCar() {
  const svg = $('#car'), box = $('#fig'); const W = box.clientWidth, H = box.clientHeight; if (!W || !H) return;
  const showSample = mode === 'real' && !hasAny(results); $('#sampleTag').hidden = !showSample;
  const R = showSample ? SAMPLE : results;
  const narrow = W < 520; const bw = Math.min(W * (narrow ? 0.32 : 0.3), 230), bh = H * 0.8, cx = W / 2, cy = H * 0.52;
  const fy = cy - bh * 0.3, ry = cy + bh * 0.31, ww = Math.max(14, bw * 0.17), wh = Math.max(36, bh * 0.15), ex = 8;
  const body = `M${cx - bw * 0.42},${cy - bh / 2 + 6} Q${cx},${cy - bh / 2 - 6} ${cx + bw * 0.42},${cy - bh / 2 + 6} Q${cx + bw / 2},${cy - bh / 2 + 10} ${cx + bw / 2},${cy - bh / 2 + 40} L${cx + bw / 2},${cy + bh / 2 - 26} Q${cx + bw / 2},${cy + bh / 2} ${cx + bw * 0.4},${cy + bh / 2} L${cx - bw * 0.4},${cy + bh / 2} Q${cx - bw / 2},${cy + bh / 2} ${cx - bw / 2},${cy + bh / 2 - 26} L${cx - bw / 2},${cy - bh / 2 + 40} Q${cx - bw / 2},${cy - bh / 2 + 10} ${cx - bw * 0.42},${cy - bh / 2 + 6}Z`;
  const glass = `M${cx - bw * 0.36},${cy - bh * 0.12} L${cx + bw * 0.36},${cy - bh * 0.12} L${cx + bw * 0.3},${cy - bh * 0.02} L${cx - bw * 0.3},${cy - bh * 0.02}Z M${cx - bw * 0.3},${cy + bh * 0.16} L${cx + bw * 0.3},${cy + bh * 0.16} L${cx + bw * 0.36},${cy + bh * 0.3} L${cx - bw * 0.36},${cy + bh * 0.3}Z`;
  const lamps = `<rect x="${cx - bw * 0.4}" y="${cy - bh / 2 + 16}" width="${bw * 0.22}" height="9" rx="3" fill="var(--line)"/><rect x="${cx + bw * 0.18}" y="${cy - bh / 2 + 16}" width="${bw * 0.22}" height="9" rx="3" fill="var(--line)"/>`;
  const fill = st => st === 'ok' ? 'var(--mint)' : st === 'out' ? 'var(--bad)' : 'var(--mute)';
  const ink = st => st === 'ok' ? 'var(--mintInk)' : st === 'out' ? 'var(--bad)' : 'var(--ink)';
  let out = `<line x1="${cx}" y1="${cy - bh / 2 - 4}" x2="${cx}" y2="${cy + bh / 2 + 4}" stroke="var(--line)" stroke-dasharray="2 5"/>`;
  out += `<path d="${body}" fill="var(--bg)" stroke="var(--ink)" stroke-width="1.5"/><path d="${glass}" fill="var(--line)"/>${lamps}`;
  const fs = narrow ? 13 : 14, big = narrow ? 19 : 22;
  for (const c of CORN) {
    const w = R.wheels[c] || {}; const left = c[0] === 'L', front = c[1] === 'F';
    const x = cx + (left ? -1 : 1) * (bw / 2), y = front ? fy : ry;
    const toe = w.toe; const st = status(toe, tgt(c, 'toe'));
    const rot = toe == null ? 0 : (left ? 1 : -1) * toe * ex; // toe-in: front of wheel turns inboard
    out += `<g transform="rotate(${rot.toFixed(2)} ${x} ${y})"><rect x="${x - ww / 2}" y="${y - wh / 2}" width="${ww}" height="${wh}" rx="${ww * 0.3}" fill="${toe == null ? 'var(--line)' : fill(st)}" stroke="var(--ink)" stroke-width="1.2"/><line x1="${x}" y1="${y - wh / 2 - 7}" x2="${x}" y2="${y - wh / 2 + 4}" stroke="var(--ink)" stroke-width="2"/></g>`;
    const tx = left ? x - ww / 2 - 12 : x + ww / 2 + 12, an = left ? 'end' : 'start';
    const camSt = status(w.camber, tgt(c, 'camber')), casSt = status(w.caster, tgt(c, 'caster'));
    out += `<text x="${tx}" y="${y - 22}" text-anchor="${an}" font-size="${fs - 1}" fill="var(--mute)">${esc(c)} toe${w.toeRef === 'thrust' ? ' (thrust)' : ''}</text>`;
    out += `<text x="${tx}" y="${y + 2}" text-anchor="${an}" font-size="${big}" font-weight="700" font-family="Space Grotesk,Inter,sans-serif" fill="${ink(st)}">${esc(T(toe, c[1]))}</text>`;
    out += `<text x="${tx}" y="${y + 24}" text-anchor="${an}" font-size="${fs}" fill="${ink(camSt)}">Camber ${esc(A(w.camber))}</text>`;
    if (front) out += `<text x="${tx}" y="${y + 44}" text-anchor="${an}" font-size="${fs}" fill="${ink(casSt)}">Caster ${esc(A(w.caster, 1))}</text>`;
  }
  const th = R.totals && R.totals.thrust;
  if (th != null && isFinite(th)) { const a = th * ex * Math.PI / 180, L = ry - fy + 30; out += `<line x1="${cx}" y1="${ry}" x2="${cx - Math.sin(a) * L}" y2="${ry - Math.cos(a) * L}" stroke="var(--ink)" stroke-width="2" stroke-dasharray="7 5"/><text x="${cx + 6}" y="${ry - 8}" font-size="${fs - 1}" fill="var(--mute)">thrust</text>`; }
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = out;
}
new ResizeObserver(() => drawCar()).observe($('#fig'));

function renderTotals() {
  const R = (mode === 'real' && !hasAny(results)) ? SAMPLE : results; const t = R.totals || {};
  const tf = store.targets.F && store.targets.F.toe ? { v: store.targets.F.toe.v * 2, tol: store.targets.F.toe.tol * 2 } : null;
  const tr = store.targets.R && store.targets.R.toe ? { v: store.targets.R.toe.v * 2, tol: store.targets.R.toe.tol * 2 } : null;
  const card = (label, v, st, axle) => `<div class="tot ${st}"><b>${esc(axle ? T(v, axle) : A(v))}</b><span>${esc(label)}</span></div>`;
  let h = card('Front total toe', t.front, status(t.front, tf), 'F') + card('Rear total toe', t.rear, status(t.rear, tr), 'R');
  const thTxt = t.thrust == null ? 'Thrust angle' : 'Thrust angle (' + (Math.abs(t.thrust) < 0.005 ? 'straight' : t.thrust > 0 ? 'points left' : 'points right') + ')';
  h += card(thTxt, t.thrust, t.thrust == null ? '' : (Math.abs(t.thrust) <= 0.05 ? 'ok' : 'out'));
  if (t.steerOffset != null) { const r = store.profile.ratio; h += `<div class="tot"><b>${esc(A(t.steerOffset))}</b><span>Front wheels vs thrust line${r ? ' (≈' + esc(A(t.steerOffset * r, 1)) + ' at the wheel)' : ''}</span></div>`; }
  $('#totals').innerHTML = h;
}

/* ---------------- measure list ---------------- */
const ui = { camSet: 'all', route: 'body', precise: true };
function renderMeasure() {
  const d = D(), s = d.session, needCal = !d.cal; const off = !sensorsOk();
  const age = x => x && x.when ? 'Done ' + ago(x.when) : '';
  const rows = [];
  rows.push(['cal', 'Phone calibration', d.cal ? 'Done ' + ago(d.cal.when) + (d.cal.gyroOk ? '' : ' · gyro check failed') : 'Needed once before measuring. About 1 minute on a table and a wall.', '']);
  rows.push(['floor', 'Floor level', s.floor ? Object.entries(s.floor).map(([k, v]) => ({ rollF: 'front roll', rollR: 'rear roll', pitchL: 'left pitch', pitchR: 'right pitch' }[k] + ' ' + A(v))).join(' · ') : 'Recommended. Corrects camber, caster and toe for a sloped floor.', '']);
  rows.push(['camber', 'Camber', s.camber ? 'Done ' + ago(Math.max(...Object.values(s.camber).map(v => v.when))) : (isGauge() ? 'Gauge upright on the rim lip, then upside down: two readings per wheel, four on the first.' : 'Two readings per wheel with the bar upright on the rim.'),
    `<span class="seg" role="group" aria-label="Wheels"><button data-cs="all" aria-pressed="${ui.camSet === 'all'}">All 4</button><button data-cs="F" aria-pressed="${ui.camSet === 'F'}">Fronts</button><button data-cs="R" aria-pressed="${ui.camSet === 'R'}">Rears</button></span>`]);
  rows.push(['toe', 'Toe and thrust', s.toe ? age(s.toe) + ' · ' + P.ROUTES[s.toe.route].name + (s.toe.reversed ? ', 2 laps' : '') : (isGauge() ? 'Gauge flat on top of each wheel, carried wheel to wheel pointing forward.' : 'Phone flat on the bar’s shelf, carried wheel to wheel pointing forward.'),
    `<span class="seg" role="group" aria-label="Route">${Object.entries(P.ROUTES).map(([k, r]) => `<button data-rt="${k}" aria-pressed="${ui.route === k}">${esc({ front: 'Front', rear: 'Rear', thrust: '4 wheels', body: '4 + body' }[k])}</button>`).join('')}</span>
     <span class="seg" role="group" aria-label="Laps"><button data-pr="1" aria-pressed="${ui.precise}">Precision (2 laps)</button><button data-pr="0" aria-pressed="${!ui.precise}">Quick</button></span>`]);
  rows.push(['caster', 'Caster and SAI', s.caster ? Object.entries(s.caster).map(([c, v]) => c + ' ' + ago(v.when)).join(' · ') : (isGauge() ? 'Wheel straight, then turned about 30° each way; the rear wheel is the reference.' : 'Steering sweep with the phone strapped to the wheel.'), `<button class="btn small" data-go="caster-LF" ${off || needCal ? 'disabled' : ''}>Left front</button><button class="btn small" data-go="caster-RF" ${off || needCal ? 'disabled' : ''}>Right front</button>`]);
  rows.push(['steering', 'Toe-out on turns', s.steering ? age(s.steering) : 'Both front wheels at about 20° of lock, each way. Ackermann check.', '']);
  rows.push(['live', 'Adjust live', 'Watch one wheel move while you turn the adjuster.', `<span class="small" style="align-self:center">Camber</span>${CORN.map(c => `<button class="btn small ghost" data-lc="${c}" ${off ? 'disabled' : ''}>${c}</button>`).join('')}<span class="small" style="align-self:center;margin-left:6px">Toe</span>${CORN.map(c => `<button class="btn small ghost" data-lt="${c}" ${off || !(results && results.wheels[c].toe != null) ? 'disabled' : ''}>${c}</button>`).join('')}`]);
  $('#measure').innerHTML = rows.map(([id, name, meta, opts]) => {
    const btn = id === 'caster' || id === 'live' ? '' : `<button class="btn" data-go="${id}" ${off || (needCal && id !== 'cal') ? 'disabled' : ''}>${id === 'cal' && d.cal ? 'Redo' : 'Start'}</button>`;
    return `<div class="row"><div><h3>${esc(name)}</h3><div class="meta">${esc(meta)}</div></div>${btn}${opts ? `<div class="opts">${opts}</div>` : ''}</div>`;
  }).join('') + (needCal && !off ? '<p class="small">Calibrate first: it unlocks the other measurements.</p>' : '');
  $('#measure').querySelectorAll('[data-cs]').forEach(b => b.onclick = () => { ui.camSet = b.dataset.cs; renderMeasure(); });
  $('#measure').querySelectorAll('[data-rt]').forEach(b => b.onclick = () => { ui.route = b.dataset.rt; renderMeasure(); });
  $('#measure').querySelectorAll('[data-pr]').forEach(b => b.onclick = () => { ui.precise = b.dataset.pr === '1'; renderMeasure(); });
  $('#measure').querySelectorAll('[data-go]').forEach(b => b.onclick = () => { unlockAudio(); go(b.dataset.go); });
  $('#measure').querySelectorAll('[data-lc]').forEach(b => b.onclick = () => { unlockAudio(); openLive('camber', b.dataset.lc); });
  $('#measure').querySelectorAll('[data-lt]').forEach(b => b.onclick = () => { unlockAudio(); openLive('toe', b.dataset.lt); });
}
function go(id) {
  let proc;
  if (id === 'cal') proc = P.calibration();
  else if (id === 'floor') proc = P.floor();
  else if (id === 'camber') proc = P.camber(ui.camSet === 'F' ? ['LF', 'RF'] : ui.camSet === 'R' ? ['LR', 'RR'] : CORN);
  else if (id === 'toe') proc = P.toe(ui.route, ui.precise);
  else if (id.startsWith('caster-')) proc = P.caster(id.slice(7));
  else if (id === 'steering') proc = P.steering();
  if (proc) openRunner(proc);
}

/* ---------------- results table ---------------- */
function renderResults() {
  const R = results, t = R.totals; const cols = [['camber', 'Camber'], ['toe', 'Toe'], ['caster', 'Caster'], ['sai', 'SAI'], ['included', 'Included']];
  let h = '<thead><tr><th>Wheel</th>' + cols.map(c => `<th>${c[1]}</th>`).join('') + '</tr></thead><tbody>';
  for (const c of CORN) {
    const w = R.wheels[c];
    h += `<tr><td>${esc(c)}</td>` + cols.map(([k]) => { const v = w[k]; if (v == null) return '<td class="num">—</td>'; const tt = k === 'included' ? null : tgt(c, k); const st = status(v, tt); return `<td class="num ${st}">${esc(k === 'toe' ? T(v, c[1]) : A(v, k === 'caster' || k === 'sai' || k === 'included' ? 1 : 2))}</td>`; }).join('') + '</tr>';
  }
  h += '</tbody>'; $('#restable').innerHTML = h;
  // guidance + notes
  const g = [];
  for (const c of CORN) {
    const w = R.wheels[c];
    for (const k of ['camber', 'toe', 'caster']) {
      const v = w[k], tt = tgt(c, k); if (v == null || !tt || status(v, tt) !== 'out') continue; const d = tt.v - v;
      if (k === 'camber') g.push(`${NAME[c]} camber ${A(v)} → ${A(tt.v)}: ${A(Math.abs(d)).replace('+', '')} more ${d < 0 ? 'negative' : 'positive'}.`);
      if (k === 'toe') { let s2 = `${NAME[c]} toe ${A(v)} → ${A(tt.v)}: ${A(Math.abs(d)).replace('+', '')} ${d > 0 ? 'more toe-in' : 'more toe-out'} (${toeLen(Math.abs(d), c[1])} at the tire)`; const dpt = store.profile.degPerTurnF; if (dpt && c[1] === 'F') s2 += `, about ${(Math.abs(d) / dpt).toFixed(2)} tie-rod turns`; g.push(s2 + '.'); }
      if (k === 'caster') g.push(`${NAME[c]} caster ${A(v, 1)} → ${A(tt.v, 1)}: ${A(Math.abs(d), 1).replace('+', '')} ${d > 0 ? 'more' : 'less'}.`);
    }
  }
  const n = [];
  if (t.ref === 'thrust') n.push('Front toe is per wheel against the rear thrust line; rear per-wheel toe needs the “4 + body” route.');
  if (t.ref === 'centerline') n.push('Toe per wheel is against the body centerline (left and right body references).');
  if (S().toe) { const tq = S().toe; n.push(`Toe consistency: ${tq.rms.toFixed(3)}° rms between readings${tq.maxResid > 0.05 ? ' — one reading disagreed by ' + tq.maxResid.toFixed(2) + '°, consider repeating' : ''}. Kit offset ${tq.kappaSource === 'measured' ? 'measured this run' : tq.kappaSource === 'kit' ? 'from your earlier 2-lap run' : 'not calibrated yet (do one Precision run)'}.`); }
  if (!R.floorChecked && hasAny(R)) n.push('Floor not checked: camber, caster and SAI assume a level floor.');
  if (S().caster && Object.values(S().caster).some(x => x.toeUsed)) n.push('Caster/SAI used the last toe reading to find straight ahead; redo the sweep if you moved the steering since.');
  $('#resnotes').innerHTML = (g.length ? '<p><b style="color:var(--ink)">To reach your targets</b><br>' + g.map(esc).join('<br>') + '</p>' : (hasAny(R) ? '<p>Everything measured is within your targets.</p>' : '<p>Nothing measured yet.</p>')) + n.map(x => `<p>${esc(x)}</p>`).join('');
  renderTruth();
}
function summaryText() {
  const R = results, t = R.totals; const L = [`${store.profile.name} — alignment ${new Date().toLocaleString()}${mode === 'practice' ? ' (PRACTICE CAR)' : ''}`];
  for (const c of CORN) { const w = R.wheels[c]; const parts = []; if (w.camber != null) parts.push('camber ' + C.fmt.deg(w.camber)); if (w.toe != null) parts.push('toe ' + C.fmt.deg(w.toe) + (w.toeRef ? ' vs ' + w.toeRef : '')); if (w.caster != null) parts.push('caster ' + C.fmt.deg(w.caster, 1)); if (w.sai != null) parts.push('SAI ' + C.fmt.deg(w.sai, 1)); L.push(`${c}: ${parts.join(', ') || '—'}`); }
  L.push(`Front total toe ${C.fmt.deg(t.front)}, rear total toe ${C.fmt.deg(t.rear)}, thrust angle ${C.fmt.deg(t.thrust)} (+ = points left)`);
  if (S().steering) { const s = S().steering; L.push(`Toe-out on turns: left turn inner ${C.fmt.deg(s.left.inner, 1)} outer ${C.fmt.deg(s.left.outer, 1)} (${s.left.pct.toFixed(0)}% Ackermann); right turn inner ${C.fmt.deg(s.right.inner, 1)} outer ${C.fmt.deg(s.right.outer, 1)} (${s.right.pct.toFixed(0)}%)`); }
  if (S().floor) L.push('Floor: ' + Object.entries(S().floor).map(([k, v]) => k + ' ' + C.fmt.deg(v)).join(', '));
  return L.join('\n');
}

/* ---------------- practice truth ---------------- */
let showTruth = false;
function renderTruth() {
  const box = $('#truthBox'); if (mode !== 'practice' || !sensor.rig) { box.innerHTML = ''; return; }
  if (!showTruth) { box.innerHTML = `<div class="actions" style="margin-top:12px"><button class="btn ghost" id="btnTruth">Reveal the practice car’s true alignment</button><button class="btn ghost" id="btnNewCar">New practice car</button></div>`; }
  else {
    const Tr = sensor.rig.truthReport(); const R = results; const row = (lab, m, t) => `<tr><td>${esc(lab)}</td><td class="num">${esc(A(m))}</td><td class="num">${esc(A(t))}</td><td class="num">${m == null ? '—' : esc(A(m - t, 3))}</td></tr>`;
    let h = '<h3 style="margin-top:16px">Measured vs true (practice car)</h3><div class="scroll"><table><thead><tr><th>Value</th><th>Measured</th><th>True</th><th>Error</th></tr></thead><tbody>';
    for (const c of CORN) { h += row(c + ' camber', R.wheels[c].camber, Tr.camber[c]); if (R.wheels[c].toe != null) h += row(c + ' toe' + (R.wheels[c].toeRef === 'thrust' ? ' (vs thrust)' : ''), R.wheels[c].toe, R.wheels[c].toeRef === 'thrust' ? Tr.vsThrust[c] : Tr.toe[c]); }
    for (const c of ['LF', 'RF']) { h += row(c + ' caster', R.wheels[c].caster, Tr.caster[c]); h += row(c + ' SAI', R.wheels[c].sai, Tr.sai[c]); }
    h += row('Front total toe', R.totals.front, Tr.frontTotal) + row('Rear total toe', R.totals.rear, Tr.rearTotal) + row('Thrust angle', R.totals.thrust, Tr.thrustAngle);
    if (S().floor) { h += row('Floor pitch (L)', S().floor.pitchL, Tr.pitch) + row('Floor roll (front)', S().floor.rollF, Tr.roll); }
    box.innerHTML = h + '</tbody></table></div><div class="actions" style="margin-top:10px"><button class="btn ghost" id="btnTruth">Hide</button><button class="btn ghost" id="btnNewCar">New practice car</button></div>';
  }
  $('#btnTruth').onclick = () => { showTruth = !showTruth; renderTruth(); };
  $('#btnNewCar').onclick = () => { store.practice = Object.assign(blankMode(), { seed: Math.floor(Math.random() * 1e9) }); save(); showTruth = false; setMode('practice'); };
}

/* ---------------- runner (guided procedure) ---------------- */
let runner = null, raf = 0;
function openRunner(proc) {
  if (liveAdj) closeLive();
  if (proc.needsGyro && sensor.fusion && sensor.events > 30 && !sensor.fusion.hasGyro) { alertBox('This phone or browser reports no gyroscope, which toe and caster need.'); return; }
  const d = D(), s = d.session;
  const toeFor = c => (results && results.wheels[c] && results.wheels[c].toe != null) ? results.wheels[c].toe : 0;
  runner = { proc, i: 0, ctx: { work: {}, kit: d.kit, floor: s.floor, profile: store.profile, cal: d.cal, toeFor }, cap: null, last: null, done: null, rejectSince: 0 };
  $('#ovName').textContent = proc.name; $('#ov').hidden = false; document.body.style.overflow = 'hidden';
  lockScreen(); startStep(0);
}
function startStep(i) {
  const st = runner.proc.steps[i]; runner.i = i; runner.last = null;
  if (st.onStart) st.onStart(runner.ctx);
  runner.cap = new C.Capturer({ window: st.window || 2, needMove: true }); // every reading waits for the phone to be moved into place, so a phone left lying still is never read by mistake
  renderRunner(true); speak(cap1(st.say)); beep(660, 60);
}
function closeRunner() { runner = null; $('#ov').hidden = true; document.body.style.overflow = ''; unlockScreen(); try { speechSynthesis.cancel(); } catch (e) { /* ignore */ } }
function runnerSample(s) {
  const r = runner; if (!r || r.done) return; const st = r.proc.steps[r.i];
  if (r.ctx.work.logging) r.ctx.work.log.push(s);
  const u = r.cap.update(sensor.fusion, (live, f) => st.accept(live, f, r.ctx)); r.last = u;
  if (u.state === 'collecting' && !r.beeped) { r.beeped = true; beep(990, 50); }
  if (u.state !== 'collecting') r.beeped = false;
  if (u.state === 'done') {
    try { st.onCapture(u.result, sensor.fusion, r.ctx); } catch (e) { r.err = e.message; }
    beep(1320, 120);
    if (r.i + 1 < r.proc.steps.length) startStep(r.i + 1); else finishRunner();
  }
  if (!raf) raf = requestAnimationFrame(() => { raf = 0; renderRunner(false); });
}
function finishRunner() {
  const r = runner; let res;
  try { res = r.proc.finish(r.ctx); } catch (e) { res = { ok: false, msg: 'Could not compute: ' + e.message }; }
  r.done = res;
  if (res.ok) {
    const d = D(), s = d.session; const id = r.proc.id;
    if (id === 'cal') { d.cal = res.cal; sensor.fusion.setCal(res.cal); }
    else if (id === 'floor') s.floor = Object.assign({}, s.floor || {}, res.floor);
    else if (id === 'camber') { s.camber = Object.assign({}, s.camber || {}, res.camber); if (res.camBias != null) d.kit = Object.assign({}, d.kit, { camBias: res.camBias, camBiasWhen: Date.now() }); }
    else if (id.startsWith('toe-')) { s.toe = res.toe; if (res.kit) d.kit = Object.assign({}, d.kit, res.kit); }
    else if (id.startsWith('caster-')) { s.caster = Object.assign({}, s.caster || {}); s.caster[res.caster.corner] = res.caster; if (res.caster.gyroScale != null) d.kit = Object.assign({}, d.kit, { gyroScale: res.caster.gyroScale }); }
    else if (id === 'steering') s.steering = res.steering;
    save(); computeResults(); renderAll();
    speak('Done.');
  } else speak('That did not work.');
  renderRunner(true);
}
const stepKind = (proc, st) => st && st.kind ? st.kind : proc.id === 'cal' ? 'cal' : proc.id === 'floor' ? 'flat' : proc.id === 'camber' ? 'upright' : proc.id.startsWith('caster') ? 'steer' : 'flat';
function renderRunner(full) {
  const r = runner; if (!r) return; const body = $('#ovBody'); const steps = r.proc.steps;
  $('#ovProg').textContent = r.done ? 'Finished' : `Step ${r.i + 1} of ${steps.length}`;
  if (r.done) { body.innerHTML = resultView(r.proc, r.done); body.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { const x = b.dataset.x; if (x === 'close') closeRunner(); if (x === 'again') { const p = r.proc; closeRunner(); openRunner(p); } }); return; }
  const st = steps[r.i]; const u = r.last; const live = u && u.live;
  if (full || !body.querySelector('#rDial')) {
    body.innerHTML = `<div class="dots">${steps.map((s, k) => `<i class="${k < r.i ? 'd' : k === r.i ? 'c' : ''}"></i>`).join('')}</div>
      <h2 class="steptitle" id="ovTitle">${esc(cap1(st.title))}</h2><p>${esc(cap1(st.say))}</p><p class="small">${esc(st.hint || '')}</p>
      <div class="dial" id="rDial"><svg id="rSvg"></svg></div>
      <div class="status" id="rStat"></div><div class="bar"><i id="rBar"></i></div><div class="small" id="rNums"></div>
      <div class="actions">${mode === 'practice' && st.sim ? '<button class="btn" id="rSim">Do this step</button>' : ''}<button class="btn ghost" id="rRetake">Retake this step</button>${st.optional ? '<button class="btn ghost" id="rSkip">Skip</button>' : ''}<button class="btn ghost" id="rRestart">Start over</button></div>`;
    const sim = $('#rSim'); if (sim) sim.onclick = () => { const a = st.sim; const rig = sensor.rig; if (!rig) return; if (a.tumble) rig.tumble(a.tumble); if (a.spin) rig.spin(a.spin); if (a.steer != null) rig.steer(a.steer, 3500); if (a.place) rig.place(a.place); };
    $('#rRetake').onclick = () => { r.cap.reset(); r.cap.moved = true; };
    const sk = $('#rSkip'); if (sk) sk.onclick = () => { const nxt = st.axis && st.dir > 0 ? r.i + 2 : r.i + 1; if (nxt < steps.length) startStep(nxt); else finishRunner(); };
    $('#rRestart').onclick = () => { const p = r.proc; closeRunner(); openRunner(p); };
  }
  // status line
  const stEl = $('#rStat'), bar = $('#rBar');
  let msg = 'Move the phone into place', cls = '';
  if (!sensorsOk()) { msg = 'No sensor data'; cls = 'bad'; }
  else if (u) {
    if (u.state === 'waiting') msg = 'Move the phone to this spot';
    else if (u.state === 'moving') msg = 'Moving… hold still when in place';
    else if (u.state === 'reject') { msg = live.reject; cls = 'bad'; }
    else if (u.state === 'settling') { msg = 'Hold still…'; cls = 'ok'; }
    else if (u.state === 'collecting') { msg = 'Reading… keep still'; cls = 'ok'; }
  }
  stEl.className = 'status ' + cls; stEl.textContent = msg; bar.style.width = (r.cap ? r.cap.progress * 100 : 0) + '%';
  // dial and numbers
  const svg = $('#rSvg'), dl = $('#rDial'); const W = dl.clientWidth, H = dl.clientHeight; if (!live || !W) { svg.innerHTML = ''; $('#rNums').textContent = ''; return; }
  const kind = stepKind(r.proc, st); const v = live.u; let nums = '', big = '';
  const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.38;
  let dx = 0, dy = 0, ring = '';
  if (kind === 'upright' || kind === 'steer') { dx = Math.max(-1, Math.min(1, -v[2] / 0.12)); dy = Math.max(-1, Math.min(1, v[0] / 0.2)); ring = 'Lean in/out ← →'; }
  else if (kind === 'gcam') { dx = Math.max(-1, Math.min(1, -C.asinD(v[2]) / 2.5)); dy = 0; ring = 'Plumb ← →  (keep within ±1.5°)'; }
  else { dx = Math.max(-1, Math.min(1, v[0] / 0.05)); dy = Math.max(-1, Math.min(1, -v[1] / 0.05)); ring = 'Level'; }
  if (kind === 'flat' && r.proc.id !== 'floor') { const el = C.asinD(v[1]); big = A(el, 1); nums = `${isGauge() ? 'Gauge' : 'Bar'} slope ${A(el, 1)} (keep within ±1°)`; }
  if (st.id === 'spin' && r.ctx.work.spinTrack) { const tt = Math.abs(r.ctx.work.spinTrack.total); nums = `Turned ${tt.toFixed(0)}° of 360°` + (tt >= 330 ? ' · now back on the same spot, level' : ''); }
  if (r.proc.id === 'floor') { big = A(C.asinD(v[1]), 2); nums = 'Floor slope along the phone ' + A(C.asinD(v[1]), 2); }
  if (kind === 'upright') { const cr = C.camberRaw(v); big = A(cr); nums = `This reading ${A(cr)} (the two readings are averaged)`; }
  if (kind === 'gcam' && st.corner) { const ori = st.ori || 'A'; const cr = C.camberRawGauge(v, P.sideOf(st.corner), ori === 'B' || ori === 'E'); big = A(cr); nums = `Plumb ${A(C.asinD(v[2]), 1)} · this reading ${A(cr)} (readings are averaged)`; }
  if (kind === 'steer') { const w = r.ctx.work; if (w.q0) { const rv = C.Q.toRotVec(C.Q.mul(C.Q.conj(w.q0), live.q)); const d = C.V.dot(rv, w.u0) * C.R2D; big = A(d, 1); nums = 'Steered ' + A(d, 1) + ' from straight'; } else { big = A(C.camberRaw(v)); nums = 'Camber reading ' + A(C.camberRaw(v)); } }
  if ((r.proc.id === 'steering' || r.proc.id.startsWith('caster')) && st.live === 'turn') { const w = r.ctx.work; const s0 = w.base && w.base[st.corner]; if (s0 != null) { const ang = C.wrap180(P.yawY(live.q) - s0); const inner = st.state === 'L' ? ang : -ang; big = A(inner, 1); nums = (r.proc.id === 'steering' ? 'Inner wheel turned ' : 'Wheel turned ') + A(inner, 1) + (st.state === 'L' ? ' left' : ' right'); } }
  if (kind === 'cal') { big = ''; nums = live.still ? 'Still' : 'Moving'; }
  const good = live.still && !live.reject;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = `<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="var(--line)" stroke-width="2"/><circle cx="${cx}" cy="${cy}" r="${R * 0.18}" fill="none" stroke="var(--line)" stroke-width="2"/>
    <line x1="${cx - R}" y1="${cy}" x2="${cx + R}" y2="${cy}" stroke="var(--line)"/><line x1="${cx}" y1="${cy - R}" x2="${cx}" y2="${cy + R}" stroke="var(--line)"/>
    <circle cx="${cx + dx * R * 0.85}" cy="${cy + dy * R * 0.85}" r="${R * 0.15}" fill="${good ? 'var(--mint)' : 'var(--mute)'}" stroke="var(--ink)" stroke-width="1.5"/>
    ${big ? `<text x="${W - 14}" y="${H - 16}" text-anchor="end" font-size="${Math.min(44, W / 7)}" font-weight="700" font-family="Space Grotesk,Inter,sans-serif" fill="var(--ink)">${esc(big)}</text>` : ''}
    <text x="14" y="26" font-size="13" fill="var(--mute)">${esc(ring)}</text>`;
  $('#rNums').textContent = nums;
}
function resultView(proc, res) {
  const head = `<h2 class="steptitle" id="ovTitle">${res.ok ? 'Done' : 'Not saved'}</h2>`;
  const btns = `<div class="actions"><button class="btn" data-x="close">Back to the car</button><button class="btn ghost" data-x="again">Run it again</button></div>`;
  if (!res.ok) return head + `<p class="badline">${esc(res.msg || 'Something went wrong.')}</p>` + btns;
  const id = proc.id; let h = ''; const box = (lab, v) => `<div class="tot"><b>${esc(v)}</b><span>${esc(lab)}</span></div>`;
  if (id === 'cal') { h = `<div class="resgrid">${box('Accel offset', A(res.biasDeg, 2))}${box('Scale x / y / z', res.cal.accelScale.map(s => s.toFixed(3)).join(' / '))}${box('Gyro', res.gyro && res.gyro.ok ? 'OK (' + res.gyro.err.toFixed(1) + '° fit)' : 'Check failed')}</div>`; if (res.warn) h += `<p class="warnline">${esc(res.warn)}</p>`; }
  if (id === 'floor') h = `<div class="resgrid">${Object.entries(res.floor).map(([k, v]) => box({ rollF: 'Front roll (right low +)', rollR: 'Rear roll (right low +)', pitchL: 'Left pitch (nose up +)', pitchR: 'Right pitch (nose up +)' }[k], A(v))).join('')}</div>`;
  if (id === 'camber') { const R = results.wheels; h = `<div class="resgrid">${Object.keys(res.camber).map(c => box(NAME[c] + ' camber', A(R[c].camber))).join('')}</div>`; const big = Object.entries(res.camber).filter(([, v]) => Math.abs(v.offset) > 1.5); if (big.length) h += `<p class="warnline">Upright and upside-down readings differed by ${A(2 * Math.abs(big[0][1].offset), 1).replace('+', '')} on ${esc(big[0][0])}. Averaging removes it, but check the ${isGauge() ? 'phone is snapped fully into the gauge' : 'phone sits flat on the bar'}.</p>`; if (res.offsetSpread > 0.1) h += `<p class="warnline">Front and rear wheels on one side disagree on the gauge offset by ${res.offsetSpread.toFixed(2)}°: one reading was probably not seated on the lip. Run camber again.</p>`; if (res.camBias != null) h += `<p class="small">Phone x-axis offset from the four readings on the first wheel: ${A(res.camBias, 3)}, applied to the other wheels.</p>`; if (res.biasMissing) h += '<p class="warnline">The four-reading wheel was not completed, so the phone offset could not be removed (up to ±0.15°). Run camber again with the first wheel included.</p>'; }
  if (id.startsWith('toe-')) { const t = res.toe, rp = t.report; h = `<div class="resgrid">${rp.frontTotal != null ? box('Front total toe', T(rp.frontTotal, 'F')) : ''}${rp.rearTotal != null ? box('Rear total toe', T(rp.rearTotal, 'R')) : ''}${rp.thrustAngle != null ? box('Thrust angle', A(rp.thrustAngle)) : ''}${CORN.filter(c => results.wheels[c].toe != null).map(c => box(c + ' toe', T(results.wheels[c].toe, c[1]))).join('')}</div>
      <p class="small">Consistency ${t.rms.toFixed(3)}° rms · kit offset ${t.kappaSource === 'measured' ? 'measured (' + A(t.kappa, 3) + ')' : t.kappaSource === 'kit' ? 'from earlier run' : 'not calibrated'} · ${t.driftModeled ? 'gyro drift removed' : 'no closing reading, drift not removed'}${t.floorUsed ? ' · floor-corrected' : ''}</p>`; if (t.maxResid > 0.05) h += `<p class="warnline">One reading disagreed by ${t.maxResid.toFixed(2)}°. Run it again before adjusting.</p>`; if (t.kappaSource === 'none') h += '<p class="warnline">Do one Precision (2-lap) run to calibrate your bar and phone. Until then totals can be off by a few hundredths.</p>'; }
  if (id.startsWith('caster-')) { const cr = res.caster, c = cr.corner, w = results.wheels[c]; const g = cr.method === 'gauge'; h = `<div class="resgrid">${box('Caster', A(w.caster, 2))}${box('SAI', A(w.sai, 2))}${w.included != null ? box('Included angle', A(w.included, 2)) : ''}${box('Steer swept', A(cr.span, 1))}</div><p class="small">${g ? `Steered ${A(cr.steer[1], 1)} / ${A(cr.steer[2], 1)} · gyro scale ${(cr.gyroScale * 100).toFixed(2).replace('-', '−')}% (measured by the full turn)${cr.sd && cr.sd.sai ? ` · expected spread ±${(2 * cr.sd.caster).toFixed(2)}° caster, ±${(2 * cr.sd.sai).toFixed(2)}° SAI` : ''}` : `Fit ${cr.rms.toFixed(3)}° rms`}${cr.toeUsed ? ' · straight ahead from your toe reading' : ''}</p>`; if (cr.span < (g ? 40 : 30)) h += `<p class="warnline">Small steering sweep. Turn closer to ${g ? '30' : '20'}° each way for best accuracy${g ? ', SAI especially' : ''}.</p>`; }
  if (id === 'steering') { const s = res.steering; h = `<div class="resgrid">${box('Left turn: inner / outer', A(s.left.inner, 1) + ' / ' + A(s.left.outer, 1))}${box('Toe-out on left turn', A(s.left.toot, 2))}${box('Ackermann (left)', s.left.pct.toFixed(0) + '%')}${box('Right turn: inner / outer', A(s.right.inner, 1) + ' / ' + A(s.right.outer, 1))}${box('Toe-out on right turn', A(s.right.toot, 2))}${box('Ackermann (right)', s.right.pct.toFixed(0) + '%')}</div><p class="small">100% = ideal Ackermann for your wheelbase and track at this inner angle; 0% = parallel steer; negative = anti-Ackermann.</p>`; }
  return head + h + btns;
}
$('#ovClose').onclick = () => closeRunner();
function alertBox(m) { const el = $('#sensorNotice'); el.innerHTML = `<div class="notice"><b>Can’t start</b>${esc(m)}</div>`; }

/* ---------------- live adjust ---------------- */
let liveAdj = null;
function openLive(kind, c) {
  if (runner) closeRunner();
  liveAdj = { kind, c, base: null, avg: [], cap: kind === 'toe' ? new C.Capturer({ window: 5 }) : null, t0: 0 };
  liveAdj.onSample = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; renderLive(); }); };
  $('#ovName').textContent = (kind === 'camber' ? 'Live camber: ' : 'Live toe: ') + NAME[c]; $('#ovProg').textContent = 'Adjust while you watch';
  $('#ov').hidden = false; document.body.style.overflow = 'hidden'; lockScreen(); renderLive(true);
  speak(isGauge() ? (kind === 'camber' ? 'Gauge upright at the rear of the rim, screen facing the back of the car.' : 'Gauge flat on top of the wheel, top toward the front. Hold it still to set the starting point.') : (kind === 'camber' ? 'Phone upright on the bar, back flat against it.' : 'Phone flat on the shelf, top toward the front. Hold still to set the starting point.'));
}
function closeLive() { liveAdj = null; $('#ov').hidden = true; document.body.style.overflow = ''; unlockScreen(); }
function renderLive(full) {
  const L = liveAdj; if (!L) return; const body = $('#ovBody'); const f = sensor.fusion; const c = L.c;
  if (full || !body.querySelector('#lBig')) {
    body.innerHTML = `<h2 class="steptitle" id="ovTitle">${esc(cap1(NAME[c]))}</h2><p class="small" id="lHint"></p><div class="big" id="lBig">—</div><div id="lTarget" class="small"></div>
      <div class="dial" style="height:120px"><svg id="lSvg"></svg></div><div class="actions"><button class="btn" id="lDone">Done</button>${L.kind === 'toe' ? '<button class="btn ghost" id="lZero">Set starting point again</button>' : ''}${mode === 'practice' ? '<button class="btn ghost" id="lSim">Put phone on this wheel</button>' : ''}</div>`;
    $('#lDone').onclick = () => closeLive();
    const z = $('#lZero'); if (z) z.onclick = () => { L.base = null; L.cap = new C.Capturer({ window: 5 }); };
    const sm = $('#lSim'); if (sm) sm.onclick = () => sensor.rig.place(L.kind === 'toe' ? { kind: isGauge() ? 'gtoe' : 'toe', surf: c, dir: 1 } : (isGauge() ? { kind: 'gcam', surf: c, ori: 'A' } : { kind: 'camber', surf: c, ori: 'A' }));
  }
  if (!f || !f.hist.length) return;
  const win = C.windowOf(f.hist, f.t - 1000, f.t); const st = C.stats(win); if (!st) return;
  const t = tgt(c, L.kind); let val = null, hint = '';
  const sd = P.sideOf(c), fl = S().floor || {}; const roll = c[1] === 'F' ? (fl.rollF ?? fl.rollR ?? 0) : (fl.rollR ?? fl.rollF ?? 0);
  if (L.kind === 'camber') {
    const sc = S().camber && S().camber[c] && !!S().camber[c].gauge === isGauge() ? S().camber[c] : null;
    if (isGauge()) {
      if (st.u[1] < 0.9 || Math.abs(st.u[0]) > 0.25) hint = 'Gauge upright at the rear of the rim, screen facing the back of the car, feet on the lip';
      else if (Math.abs(C.asinD(st.u[2])) > 1.5) hint = 'Plumb it: tilt the top ' + (st.u[2] > 0 ? 'toward you' : 'away from you') + ' (' + Math.abs(C.asinD(st.u[2])).toFixed(1) + '°)';
      else { val = C.floorCorrect(sd, roll, 0, { camber: C.camberRawGauge(st.u, sd) - (sc ? sc.offset : 0) - C.gaugeBiasFor(sd, D().kit && D().kit.camBias) }).camber; hint = sc ? 'Corrected with this wheel’s last camber run. Put the gauge aside while you wrench, then back on to read.' : 'Single position: run Camber once on this wheel for the gauge offset'; }
    } else if (st.u[1] < 0.9 || Math.abs(st.u[2]) > 0.2) hint = 'Hold the phone upright, back flat on the bar';
    else { const off = sc ? sc.offset : 0; val = C.floorCorrect(sd, roll, 0, { camber: C.camberRaw(st.u) - off }).camber; hint = sc ? 'Corrected with this wheel’s last two-position reading' : 'Single position: run Camber once on this wheel for the phone/bar offset'; }
  } else {
    const w0 = results.wheels[c].toe;
    if (!L.base) {
      const u = L.cap.update(f, live => Math.abs(live.u[2]) < 0.97 ? (isGauge() ? 'Hold the gauge flat on top of the wheel' : 'Lay the phone flat on the shelf') : Math.abs(C.asinD(live.u[1])) > 1 ? (isGauge() ? 'Level the gauge (within ±1°)' : 'Level the bar (within ±1°)') : null);
      hint = u.state === 'collecting' ? (isGauge() ? 'Setting the starting point… hold it still for 5 s' : 'Setting the starting point… hands off for 5 s') : (u.live && u.live.reject) || (isGauge() ? 'Gauge flat on top of the wheel, top to the front, then hold still' : 'Phone flat on the shelf, top to the front, then hold still');
      if (u.state === 'done') {
        // the phone rests untouched on the shelf while the baseline is read, so its mean rotation about vertical is gyro drift
        let wm = [0, 0, 0], n = 0; for (const h of C.windowOf(f.hist, u.result.t0, u.result.t1)) if (h.w) { wm = C.V.add(wm, h.w); n++; }
        const rate = n ? C.V.dot(C.V.mul(wm, 1 / n), u.result.u) * C.R2D : 0;
        L.base = { yaw: C.placementYaw(u.result).yaw, t: u.result.t, toe: w0, rate }; beep(1320, 100); speak('Ready. Adjust now.');
      }
    } else {
      const sm = C.summarize(f.hist, f.t - 500, f.t); const y = C.placementYaw(sm).yaw;
      const el = (f.t - L.base.t) / 1000;
      const dY = C.wrap180(y - L.base.yaw) - L.base.rate * el;
      val = L.base.toe + (sd === 'L' ? -dY : dY);
      if (isGauge() && (Math.abs(st.u[2]) < 0.97 || Math.abs(C.asinD(st.u[1])) > 1.5)) val = null; // only while the gauge sits on the wheel
      hint = Math.abs(st.u[2]) < 0.97 ? (isGauge() ? 'Put the gauge back flat on top of the wheel to read' : 'Phone not flat: put it back on the shelf') : `Live for ${Math.round(el)} s.${isGauge() ? ' Between readings keep the gauge flat and pointing forward, no spinning.' : ''} Gyro drift grows with time: make the change within a minute, then confirm with a toe run.`;
    }
  }
  $('#lHint').textContent = hint;
  $('#lBig').textContent = val == null ? '—' : (L.kind === 'toe' ? T(val, c[1]) : A(val));
  $('#lBig').style.color = val == null || !t ? 'var(--ink)' : status(val, t) === 'ok' ? 'var(--mintInk)' : 'var(--bad)';
  $('#lTarget').textContent = t ? `Target ${L.kind === 'toe' ? T(t.v, c[1]) : A(t.v)} ± ${(L.kind === 'toe' ? T(t.tol, c[1]) : A(t.tol)).replace('+', '')}` + (val != null ? ` · ${A(Math.abs(t.v - val)).replace('+', '')} to go ${L.kind === 'camber' ? (t.v < val ? '(more negative)' : '(more positive)') : (t.v > val ? '(more toe-in)' : '(more toe-out)')}` : '') : 'No target set';
  const svg = $('#lSvg'), W = svg.parentNode.clientWidth, H = 120; if (!W) return; svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  if (!t || val == null) { svg.innerHTML = ''; return; }
  const span = Math.max(t.tol * 6, Math.abs(val - t.v) * 1.3, 0.2); const X = v => 20 + (W - 40) * ((v - (t.v - span)) / (2 * span));
  svg.innerHTML = `<rect x="${X(t.v - t.tol)}" y="30" width="${X(t.v + t.tol) - X(t.v - t.tol)}" height="50" fill="var(--mint)"/><line x1="20" y1="55" x2="${W - 20}" y2="55" stroke="var(--line)" stroke-width="2"/><line x1="${X(t.v)}" y1="24" x2="${X(t.v)}" y2="86" stroke="var(--mintInk)" stroke-width="2"/><circle cx="${Math.max(20, Math.min(W - 20, X(val)))}" cy="55" r="11" fill="var(--ink)"/>`;
}

/* ---------------- manual tools ---------------- */
function fld(id, label, val, extra = '') { return `<label>${esc(label)}<input id="${id}" type="number" inputmode="decimal" step="any" value="${val ?? ''}" ${extra}></label>`; }
function renderTools() {
  $('#strForm').innerHTML = CORN.map(c => fld('sf' + c, c + ' front gap (mm)', '') + fld('sr' + c, c + ' rear gap (mm)', '')).join('') + fld('sdF', 'Front rim: distance between measuring points (mm)', 470) + fld('sdR', 'Rear rim: distance between measuring points (mm)', 470);
  $('#strForm').oninput = () => {
    const g = id => parseFloat($('#' + id).value); const out = {};
    for (const c of CORN) { const f = g('sf' + c), r = g('sr' + c), dd = g(c[1] === 'F' ? 'sdF' : 'sdR'); if (isFinite(f) && isFinite(r) && dd > 0) out[c] = Math.atan((f - r) / dd) * C.R2D; }
    const L2 = []; for (const c of CORN) if (out[c] != null) L2.push(`${c} ${A(out[c])} (${toeLen(out[c], c[1])})`);
    if (out.LF != null && out.RF != null) L2.push('Front total ' + A(out.LF + out.RF)); if (out.LR != null && out.RR != null) { L2.push('Rear total ' + A(out.LR + out.RR)); L2.push('Thrust angle ' + A((out.RR - out.LR) / 2) + ' (+ = points left)'); }
    $('#strOut').innerHTML = L2.length ? '<p class="num">' + L2.map(esc).join('<br>') + '</p><p class="small">Toe-in positive. Assumes the strings are parallel to the car’s centerline.</p>' : '<p class="small">Enter both gaps for a wheel.</p>';
  };
  $('#strForm').oninput();
  $('#gForm').innerHTML = `<label>Wheel<select id="gSide"><option value="L">Left front</option><option value="R">Right front</option></select></label>` + fld('gDel', 'Turn each way (°)', 20) + fld('gIn', 'Camber, turned to the inside (°)', '') + fld('gOut', 'Camber, turned to the outside (°)', '') + fld('gPin', 'Fore-aft reading, inside (°, optional)', '') + fld('gPout', 'Fore-aft reading, outside (°, optional)', '') + fld('gK', 'SAI to assume if no fore-aft readings (°)', 13);
  $('#gForm').oninput = $('#gForm').onchange = () => {
    const g = id => parseFloat($('#' + id).value); const o = { side: $('#gSide').value, delta: g('gDel'), camIn: g('gIn'), camOut: g('gOut') };
    if (isFinite(g('gPin')) && isFinite(g('gPout'))) { o.pitchIn = g('gPin'); o.pitchOut = g('gPout'); } o.saiGuess = isFinite(g('gK')) ? g('gK') : 13;
    if (!(o.delta > 3 && isFinite(o.camIn) && isFinite(o.camOut))) { $('#gOut').innerHTML = '<p class="small">Enter both camber readings.</p>'; return; }
    const r = C.manualSweep(o); $('#gOut').innerHTML = `<p class="num">Caster ${esc(A(r.caster, 2))}${r.sai != null ? ' · SAI ' + esc(A(r.sai, 2)) : ' (SAI assumed ' + esc(A(r.saiAssumed, 1)) + ')'} · camber straight ≈ ${esc(A(r.camber))}</p><p class="small">Exact 3-D solve, not the 1.5× rule of thumb. Gauge readings are against gravity: correct for floor pitch if the floor slopes.</p>`;
  };
  $('#gForm').oninput();
  $('#cvForm').innerHTML = fld('cvDeg', 'Toe angle (°)', 0.1) + fld('cvDia', 'Measured across (mm)', store.profile.odF);
  $('#cvForm').oninput = () => { const d = parseFloat($('#cvDeg').value), dia = parseFloat($('#cvDia').value); $('#cvOut').innerHTML = isFinite(d) && dia > 0 ? `<p class="num">${esc(C.fmt.len(d, dia, 'mm'))} · ${esc(C.fmt.len(d, dia, 'in'))} · ${esc(C.fmt.dm(d))}</p>` : ''; };
  $('#cvForm').oninput();
}

/* ---------------- history + export ---------------- */
let armed = null;
function renderHistory() {
  const h = store.history;
  $('#hist').innerHTML = h.length ? `<div class="scroll"><table><thead><tr><th>When</th><th>Front total</th><th>Rear total</th><th>Camber LF / RF</th><th>Caster LF / RF</th><th></th></tr></thead><tbody>${h.map((e, i) => { const R = e.results; return `<tr><td>${esc(new Date(e.when).toLocaleDateString())}${e.mode === 'practice' ? ' (practice)' : ''}</td><td class="num">${esc(A(R.totals.front))}</td><td class="num">${esc(A(R.totals.rear))}</td><td class="num">${esc(A(R.wheels.LF.camber))} / ${esc(A(R.wheels.RF.camber))}</td><td class="num">${esc(A(R.wheels.LF.caster, 1))} / ${esc(A(R.wheels.RF.caster, 1))}</td><td><button class="btn small ghost" data-del="${i}">${armed === i ? 'Tap again to delete' : 'Delete'}</button></td></tr>`; }).join('')}</tbody></table></div>` : '<p class="small">Saved alignments appear here.</p>';
  $('#hist').querySelectorAll('[data-del]').forEach(b => b.onclick = () => { const i = +b.dataset.del; if (armed === i) { store.history.splice(i, 1); armed = null; save(); } else armed = i; renderHistory(); });
}
$('#btnSave').onclick = () => { if (!hasAny(results)) { $('#copyMsg').textContent = 'Nothing measured yet.'; return; } store.history.unshift({ when: Date.now(), mode, results: JSON.parse(JSON.stringify(results)), session: JSON.parse(JSON.stringify(S())) }); store.history = store.history.slice(0, 60); save(); renderHistory(); $('#copyMsg').textContent = 'Saved.'; };
$('#btnCopy').onclick = async () => { const t = summaryText(); try { await navigator.clipboard.writeText(t); $('#copyMsg').textContent = 'Copied.'; } catch (e) { $('#ioText').value = t; $('#dHist').open = true; $('#copyMsg').textContent = 'Copy blocked here: the text is in the History box.'; } };
let clearArmed = false;
$('#btnClear').onclick = () => { if (!clearArmed) { clearArmed = true; $('#btnClear').textContent = 'Tap again to clear'; setTimeout(() => { clearArmed = false; $('#btnClear').textContent = 'Clear readings'; }, 4000); return; } D().session = {}; clearArmed = false; save(); computeResults(); renderAll(); $('#btnClear').textContent = 'Clear readings'; };
$('#btnExport').onclick = () => { $('#ioText').value = JSON.stringify(store); };
$('#btnCopyExport').onclick = async () => { try { await navigator.clipboard.writeText($('#ioText').value || JSON.stringify(store)); $('#ioMsg').textContent = 'Copied.'; } catch (e) { $('#ioMsg').textContent = 'Copy blocked here; select the text and copy it.'; } };
$('#btnImport').onclick = () => {
  let o; try { o = JSON.parse($('#ioText').value); } catch (e) { $('#ioMsg').textContent = 'That is not valid export text.'; return; }
  if (!o || !o.profile || !o.real) { $('#ioMsg').textContent = 'That is not valid export text.'; return; }
  store = Object.assign(store, { profile: o.profile, targets: o.targets || store.targets, preset: o.preset || store.preset, prefs: Object.assign(store.prefs, o.prefs || {}), real: o.real, history: Array.isArray(o.history) ? o.history : store.history, hosted: o.hosted || store.hosted });
  save(); newFusion(); computeResults(); renderAll(); $('#ioMsg').textContent = 'Imported.';
};

/* ---------------- settings ---------------- */
function renderSettings() {
  const p = store.profile, t = store.targets, pr = store.prefs;
  const tf = (ax, k, lab) => { const x = t[ax][k]; return `<label>${esc(lab)}<input data-t="${ax}.${k}.v" type="number" step="any" inputmode="decimal" value="${x ? x.v : ''}" placeholder="none"></label><label>± tolerance<input data-t="${ax}.${k}.tol" type="number" step="any" inputmode="decimal" value="${x ? x.tol : ''}"></label>`; };
  $('#settings').innerHTML = `<h3>Car</h3><div class="form">
      <label>Name<input id="pName" value="${esc(p.name)}"></label>${fld('pWb', 'Wheelbase (mm)', p.wheelbase)}${fld('pTf', 'Front track (mm)', p.trackF)}${fld('pTr', 'Rear track (mm)', p.trackR)}
      ${fld('pOdF', 'Front tire diameter (mm)', p.odF)}${fld('pOdR', 'Rear tire diameter (mm)', p.odR)}${fld('pRatio', 'Steering ratio (optional)', p.ratio ?? '')}${fld('pDpt', 'Front toe per tie-rod turn, ° per wheel (optional)', p.degPerTurnF ?? '')}</div>
    <p class="small">Defaults: stock S13 wheelbase and track, tire diameters from 255/35R18 front and 265/35R18 rear. Edit to match your car.</p>
    <h3 style="margin-top:12px">Targets</h3>
    <label style="max-width:360px">Preset<select id="tPreset">${Object.entries(PRESETS).map(([k, v]) => `<option value="${k}" ${store.preset === k ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}<option value="custom" ${store.preset === 'custom' ? 'selected' : ''}>Custom</option></select></label>
    <div class="form">${tf('F', 'camber', 'Front camber (°)')}${tf('F', 'toe', 'Front toe per wheel (°, in +)')}${tf('F', 'caster', 'Caster (°)')}${tf('F', 'sai', 'SAI (°)')}${tf('R', 'camber', 'Rear camber (°)')}${tf('R', 'toe', 'Rear toe per wheel (°, in +)')}</div>
    <p class="small">Factory preset: 240SX front values from the service manual (camber −1.5 to 0, caster +6 to +7.5, kingpin 12.5–14, total toe +0.012 to +0.091 in, converted at the stock 24.7 in tire). It lists no rear values.</p>
    <h3 style="margin-top:12px">Display and sound</h3>
    <div class="actions"><span class="seg"><button data-pf="angle:dec" aria-pressed="${pr.angle === 'dec'}">Decimal °</button><button data-pf="angle:dm" aria-pressed="${pr.angle === 'dm'}">° and ′</button></span>
      <span class="seg"><button data-pf="toeUnit:deg" aria-pressed="${pr.toeUnit === 'deg'}">Toe in °</button><button data-pf="toeUnit:mm" aria-pressed="${pr.toeUnit === 'mm'}">mm</button><button data-pf="toeUnit:in" aria-pressed="${pr.toeUnit === 'in'}">in</button></span>
      <span class="seg"><button data-pf="voice:1" aria-pressed="${pr.voice}">Voice on</button><button data-pf="voice:0" aria-pressed="${!pr.voice}">Voice off</button></span>
</div>
    <h3 style="margin-top:12px">Measuring kit</h3>
    <div class="actions"><span class="seg" role="group" aria-label="Kit"><button data-pf="kit:gauge" aria-pressed="${pr.kit === 'gauge'}">Phone gauge (iPhone 17 Pro Max print)</button><button data-pf="kit:carrier" aria-pressed="${pr.kit === 'carrier'}">Bar + carrier</button><button data-pf="kit:bare" aria-pressed="${pr.kit === 'bare'}">Bar, bare phone</button></span></div>
    <p class="small">${pr.kit === 'gauge' ? 'One printed part, no other hardware: the phone snaps in and the gauge’s feet sit on the rim lip.' : 'Aluminium angle across the rim lips' + (pr.kit === 'carrier' ? ', phone in the printed carrier.' : ', phone on its shelf.')}</p>
    <h3 style="margin-top:16px">Calibration and kit (${mode === 'practice' ? 'practice car' : 'this phone'})</h3>
    <p class="small">${D().cal ? 'Phone calibrated ' + esc(ago(D().cal.when)) + '. ' : 'Phone not calibrated. '}${D().kit && D().kit.kappa != null ? 'Toe kit offset ' + esc(A(D().kit.kappa, 3)) + ' (from ' + esc(ago(D().kit.when)) + ', phone ' + (D().kit.face ? 'screen up' : 'screen down') + ').' : 'Toe kit offset not measured yet.'}${D().kit && D().kit.camBias != null ? ' Phone x-axis offset ' + esc(A(D().kit.camBias, 3)) + '.' : ''}${D().kit && D().kit.gyroScale != null ? ' Gyro scale ' + (D().kit.gyroScale * 100).toFixed(2).replace('-', '−') + '%.' : ''}</p>
    <div class="actions"><button class="btn small ghost" id="rsKit">Forget kit offset</button><button class="btn small ghost" id="rsCal">Forget calibration</button></div>
    <h3 style="margin-top:16px">Hosted copy</h3><div class="form"><label>Link to your hosted copy<input id="hostIn2" type="url" value="${esc(store.hosted || '')}" placeholder="https://…"></label></div>`;
  const num = id => { const v = parseFloat($('#' + id).value); return isFinite(v) ? v : null; };
  $('#settings').oninput = e => {
    const id = e.target.id; if (!id && !e.target.dataset.t) return;
    if (e.target.dataset.t) { const [ax, k, f] = e.target.dataset.t.split('.'); const v = parseFloat(e.target.value); if (!isFinite(v) && f === 'v') t[ax][k] = null; else { t[ax][k] = t[ax][k] || { v: 0, tol: 0.1 }; if (isFinite(v)) t[ax][k][f] = f === 'tol' ? Math.abs(v) : v; } store.preset = 'custom'; $('#tPreset').value = 'custom'; }
    else if (id === 'pName') p.name = e.target.value.slice(0, 80);
    else if (id === 'hostIn2') { const v = e.target.value.trim(); store.hosted = /^https:\/\//.test(v) ? v : ''; }
    else { const map = { pWb: 'wheelbase', pTf: 'trackF', pTr: 'trackR', pOdF: 'odF', pOdR: 'odR', pRatio: 'ratio', pDpt: 'degPerTurnF' }; if (map[id]) p[map[id]] = num(id); }
    save(); renderChips(); computeResults(); drawCar(); renderTotals(); renderResults();
  };
  $('#tPreset').onchange = e => { const k = e.target.value; if (PRESETS[k]) { store.targets = JSON.parse(JSON.stringify(PRESETS[k].t)); store.preset = k; save(); renderSettings(); computeResults(); renderAll(); } };
  $('#settings').querySelectorAll('[data-pf]').forEach(b => b.onclick = () => { const [k, v] = b.dataset.pf.split(':'); store.prefs[k] = k === 'voice' ? v === '1' : v; if (k === 'kit') { P.setKit(v); store.prefs.kitChosen = true; D().kit = {}; renderHelp(); } save(); renderSettings(); renderAll(); });
  $('#rsKit').onclick = () => { D().kit = {}; save(); renderSettings(); renderMeasure(); };
  $('#rsCal').onclick = () => { D().cal = null; save(); newFusion(); renderSettings(); renderAll(); };
}

/* ---------------- help ---------------- */
function gaugeDiagram() {
  // left wheel seen from the outside, car's front to the right; the gauge sticks out toward you
  const cx = 180, cy = 112, bar = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#e0782a" stroke-width="8" stroke-linecap="round"/>`;
  const lab = (x, y, t, anc) => `<text x="${x}" y="${y}" font-size="11.5" fill="var(--ink)" text-anchor="${anc || 'middle'}">${t}</text>`;
  return `<svg viewBox="0 0 360 222" role="img" aria-label="Where the gauge goes on the wheel" style="width:100%;max-width:440px;display:block;margin:6px 0 10px">
    <circle cx="${cx}" cy="${cy}" r="80" fill="var(--ink)" opacity=".85"/><circle cx="${cx}" cy="${cy}" r="60" fill="var(--bg)" stroke="var(--mute)" stroke-width="3"/><circle cx="${cx}" cy="${cy}" r="12" fill="var(--mute)" opacity=".5"/>
    ${bar(cx - 28, cy - 52, cx + 28, cy - 52)}${bar(cx - 52, cy - 28, cx - 52, cy + 28)}${bar(cx + 52, cy - 28, cx + 52, cy + 28)}
    ${lab(cx, 16, 'Toe and caster: flat on top, screen up')}
    ${lab(92, cy - 10, 'A upright', 'end')}${lab(92, cy + 5, 'E upside down', 'end')}${lab(92, cy + 20, 'screen to rear', 'end')}
    ${lab(268, cy - 10, 'D upside down', 'start')}${lab(268, cy + 5, 'B upright', 'start')}${lab(268, cy + 20, 'screen to front', 'start')}
    ${lab(cx, 214, 'Back of the gauge always toward the hub · car’s front →')}</svg>`;
}
function renderHelp() {
  const g = isGauge();
  const kit = g ? `<h3>Kit: the phone gauge</h3><p>One ASA print, nothing else. The iPhone 17 Pro Max snaps in screen up: bottom edge first under the two corner lips, then press the top down until the latch clicks. To remove it, pull the latch tab toward the top and lift. Four feet, two on each long edge, sit on the rim lip; their faces are flat bands, so the lip’s crown always lands on a flat face on 16 to 20 inch wheels. The back of the gauge always faces the hub.</p>
  <p>Place the feet so their top edges are level with the rim’s outer edge, never on the tire. Wipe the lip where the feet go. For caster and toe-out on turns you also need something to hold the brake pedal down and, ideally, two squares of vinyl tile with grease between them under each front tire.</p>
  ${gaugeDiagram()}
  <h3>Printing it</h3><p>ASA, print with the back on the bed (as the file is oriented), no supports. 0.2 mm layers, 4 walls, 5 top and bottom layers, 30–40% gyroid infill, nozzle about 260 °C, bed 100 °C, door closed, part fan 0–20%. Print the two small fit-test pieces first if you want to check the snap before the full part. If the phone is very tight, set XY shrinkage compensation (ASA shrinks about 0.5%) rather than scaling the model.</p>`
    : `<h3>Kit</h3><p>A straight aluminium angle about 24 in (600 mm) long, 1.5 × 1.5 × 1/8 in. Stand it on one leg: that upright leg is the measuring edge. Two bungee cords, something to hold the brake pedal down, and for caster and turns two squares of vinyl tile with grease between them under each front tire.</p>
  <h3>Printed carrier</h3><p>The phone lies in the carrier, held by two rubber bands over the posts and a side shim if needed. The carrier has a bar slot along each long edge with two M4×16 clamp screws (nuts drop into the slots from the top). Seat it on the upright leg’s top edge, slot nearest the wheel, and snug the screws. The two rim feet clamp near the bar ends; their noses touch the rim lips so the bar clears the tire. For camber, put the carrier’s flat bottom against the bar. Print the carrier bottom-down (that face is the datum), the feet standing on their back face with the nose up. ASA or PETG, 4 walls, 20% infill. Keep the same face up and the same parts for a whole session; switching kits forgets the stored kit offset.</p>`;
  const camber = g ? `<h3>Camber</h3><p>Gauge standing on the rim lip, back toward the hub. Upright at the rear of the rim (screen to the rear), then upside down at the front (screen to the front); their average cancels the gauge and phone offsets. The first wheel also gets the two mirror positions (upright at the front, upside down at the rear), which measures the phone’s own sensor offset for the other wheels. Keep it plumb within 1.5°.</p>`
    : `<h3>Camber</h3><p>Bar upright across the rim lips (12 and 6 o’clock, never the tire). Phone (or carrier bottom) flat on the bar, centered at hub height. One reading upright, one upside down: their average cancels the phone’s sensor tilt, the case and the camera bump.</p>`;
  const toe = g ? `<h3>Toe</h3><p>Gauge flat on top of the wheel, screen up, feet on the lip, phone top toward the front, level within 1°. Carry it to the next wheel flat and pointing the same way, no spinning. Each lap ends back at the first wheel so gyro drift can be removed. The Precision mode adds a lap with the phone pointing backward, which uses the other pair of feet and cancels any difference between them; later Quick runs reuse that offset.</p>`
    : `<h3>Toe</h3><p>Bar level across the rim lips at hub height. With the carrier: seat it on the bar’s top edge, slot nearest the wheel. Without: phone flat on the angle’s shelf, pushed against the upright leg. Phone top toward the front. Carry it to the next wheel flat and pointing the same way, no spinning. Each lap ends back at the first wheel so gyro drift can be removed. The Precision mode adds a lap with the phone pointing backward, which measures and cancels the bar and carrier errors; later Quick runs reuse that kit offset as long as you keep the same face up.</p>`;
  const caster = g ? `<h3>Caster and SAI</h3><p>Nothing is strapped to the wheel. Brake held. The app first has you spin the gauge one full turn on the rear wheel, which measures the gyro’s scale. Then, with the wheel straight and turned about 30° each way, it reads the wheel’s heading (gauge on top, against the rear wheel, which does not steer) and its camber (gauge upright and upside down on the lip). Caster and SAI come from an exact fit of the wheel turning about a tilted axis. Run toe first so straight ahead is known exactly. SAI is the less precise of the two; turning further helps it.</p>`
    : `<h3>Caster and SAI</h3><p>With the carrier: bungee the bar level across the rim lips and clamp the carrier on it, phone top forward. Without: bungee the bar upright and the phone to it. Hold the brake. Steer about 20° left, 20° right, back to center; the app tells you when. The gyro measures the steering angle and the gravity change gives the steering axis. Run toe first so straight ahead is known exactly.</p>`;
  const acc = g ? [['Toe per wheel, Precision', '±0.03°'], ['Total toe, Precision', '±0.02°'], ['Total toe, Quick', '±0.04°'], ['Thrust angle', '±0.03°'], ['Camber (with floor check)', '±0.07°'], ['Caster', '±0.08°'], ['SAI', '±0.21°'], ['Floor slope', '±0.08°'], ['Toe-out on turns', '±0.04°']]
    : [['Toe per wheel, Precision', '±0.03°'], ['Total toe, Precision', '±0.04°'], ['Total toe, Quick', '±0.05°'], ['Thrust angle', '±0.03°'], ['Camber (with floor check)', '±0.06°'], ['Caster', '±0.17°'], ['SAI', '±0.13°'], ['Floor slope', '±0.04°'], ['Toe-out on turns', '±0.04°']];
  $('#help').innerHTML = `<div class="cols"><div>${kit}
  <h3>Order</h3><p>Calibrate the phone, check the floor, then camber, toe, caster. Bounce the car and roll it a little before measuring so the suspension settles. Steering wheel centered and left alone during toe.</p>
  ${camber}${toe}
  <h3>Body references</h3><p>Pick one straight, symmetric surface on each side (rocker panel or pinch weld, same spot both sides). Their average direction is the body centerline used for each wheel’s individual toe and the thrust angle.</p>
  ${caster}
  </div><div>
  <h3>Accuracy (${g ? 'phone gauge' : 'bar kit'})</h3><p>Checked against 40 simulated cars and phones (20 with each kit) with realistic errors: accelerometer offsets, scale and cross-axis errors, gyro scale, drift and noise, both iPhone and Android sensor conventions, ${g ? 'printed feet that are not perfectly square, the phone seated slightly crooked, uneven contact on the lip,' : 'bars that are not square, phone edges that are not parallel, camera bumps,'} uneven floors. Typical (2σ) error:</p>
  <div class="scroll"><table><tbody>${acc.map(([k, v]) => `<tr><td>${k}</td><td class="num">${v}</td></tr>`).join('')}</tbody></table></div>
  <p class="small">Real phones and wheels differ: a bent or curbed lip under a foot shows up directly. Measure twice before adjusting; readings that agree within these numbers are trustworthy.</p>
  <h3>Why a separate copy for measuring</h3><p>Claude’s artifact viewer runs pages in a sandbox that blocks motion sensors. The same file opened directly in Safari or Chrome over https can read them. Results can move between the two with Export and Import.</p>
  <h3>Tips</h3><p>Same phone face up for every reading in a session. Re-run calibration if the phone has been in the sun or cold. Use Live adjust for the actual wrenching, then re-run the full check.</p>
  </div></div>`;
}

/* ---------------- boot ---------------- */
function renderAll() { renderChips(); renderNotice(); renderMeasure(); drawCar(); renderTotals(); renderResults(); }
computeResults(); newFusion(); renderTools(); renderHistory(); renderSettings(); renderHelp(); renderAll();
startLive(false);
window.__wa = { store: () => store, setMode, sensor, go, results: () => results, runner: () => runner, setSpeed: x => { if (sensor.rig) { sensor.simBase = sensor.rig.t; sensor.t0 = performance.now(); } sensor.speed = x; } };
}
