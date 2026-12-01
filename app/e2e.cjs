// End-to-end: drive the real page in Chrome. Practice car for every procedure, then the real-sensor path with synthetic DeviceMotion events.
let pw; try { pw = require('playwright'); } catch (e) { pw = require('/opt/npm-tools/node_modules/playwright'); }
const { chromium } = pw;
const path = require('path'), fs = require('fs');
const OUT = process.env.SHOTS || '/tmp/claude-0/shots'; fs.mkdirSync(OUT, { recursive: true });
const FILE = 'file://' + path.resolve(process.argv[2] || '../index.html');
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch(fs.existsSync('/usr/bin/google-chrome') ? { executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] } : {});
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'light' });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message)); page.on('console', m => { if (m.type() === 'error' && !/fonts\.g|ERR_|net::/.test(m.text())) errors.push('console: ' + m.text()); });
  await page.goto(FILE); await sleep(1500);
  if (process.env.KIT) { await page.evaluate(k => { const s = window.__wa.store(); s.prefs.kit = k; s.prefs.kitChosen = true; localStorage.setItem('wheelAlign.v1', JSON.stringify(s)); }, process.env.KIT); await page.reload(); }
  await sleep(1700); console.log('kit:', await page.evaluate(() => AlignProc.getKit()));
  await page.screenshot({ path: OUT + '/01-home-real.png', fullPage: false });
  const notice = await page.textContent('#sensorNotice'); console.log('real-mode notice:', notice.trim().slice(0, 80));

  // practice mode, fast clock
  await page.click('#mPrac'); await sleep(300); await page.evaluate(() => window.__wa.setSpeed(5));
  async function runProc(sel, label, shotAt) {
    await page.click(sel); let last = -1, n = 0, simClicks = 0;
    for (let k = 0; k < 900; k++) {
      const prog = await page.textContent('#ovProg');
      if (prog === 'Finished') break;
      const m = /Step (\d+) of (\d+)/.exec(prog); const i = m ? +m[1] : 0;
      if (i !== last) { last = i; n = 0; await page.click('#rSim'); simClicks++; if (shotAt && i === shotAt) { await sleep(900); await page.screenshot({ path: OUT + `/02-runner-${label}.png` }); } }
      else if (++n % 60 === 0) { const st = await page.textContent('#rStat'); if (/Level|Lay|Turn|Point|Keep|Hold the|Spin|Plumb|Put both|Stand the|Screen must|That was/.test(st)) await page.click('#rSim'); }
      await sleep(100);
    }
    const prog = await page.textContent('#ovProg'); const res = await page.textContent('#ovBody');
    if (prog !== 'Finished') throw new Error(label + ' did not finish: ' + prog + ' / ' + (await page.textContent('#rStat')));
    if (/Not saved/.test(res)) throw new Error(label + ' failed: ' + res.slice(0, 200));
    console.log(label.padEnd(10), 'ok —', res.replace(/\s+/g, ' ').slice(0, 150));
    return res;
  }
  await runProc('[data-go="cal"]', 'calibrate', 3); await page.screenshot({ path: OUT + '/03-result-cal.png' }); await page.click('[data-x="close"]');
  await runProc('[data-go="floor"]', 'floor'); await page.click('[data-x="close"]');
  await runProc('[data-go="camber"]', 'camber', 2); await page.click('[data-x="close"]');
  await runProc('[data-go="toe"]', 'toe', 4); await page.screenshot({ path: OUT + '/04-result-toe.png' }); await page.click('[data-x="close"]');
  await runProc('[data-go="caster-LF"]', 'casterLF', 2); await page.click('[data-x="close"]');
  await runProc('[data-go="caster-RF"]', 'casterRF'); await page.click('[data-x="close"]');
  await runProc('[data-go="steering"]', 'steering', 4); await page.screenshot({ path: OUT + '/05-result-steer.png' }); await page.click('[data-x="close"]');
  await sleep(400); await page.screenshot({ path: OUT + '/06-home-practice.png' }); await page.screenshot({ path: OUT + '/07-home-practice-full.png', fullPage: true });

  // compare against the practice car's truth
  const cmp = await page.evaluate(() => {
    const R = window.__wa.results(), T = window.__wa.sensor.rig.truthReport(), o = [];
    for (const c of ['LF', 'RF', 'LR', 'RR']) { o.push(['camber ' + c, R.wheels[c].camber, T.camber[c]]); o.push(['toe ' + c, R.wheels[c].toe, T.toe[c]]); }
    for (const c of ['LF', 'RF']) { o.push(['caster ' + c, R.wheels[c].caster, T.caster[c]]); o.push(['sai ' + c, R.wheels[c].sai, T.sai[c]]); }
    o.push(['front total', R.totals.front, T.frontTotal], ['rear total', R.totals.rear, T.rearTotal], ['thrust', R.totals.thrust, T.thrustAngle]);
    return o;
  });
  const lim = { camber: 0.1, toe: 0.07, caster: 0.3, sai: 0.3, front: 0.07, rear: 0.07, thrust: 0.04 }; let bad = 0;
  for (const [k, m, t] of cmp) { const e = m - t, l = lim[k.split(' ')[0]]; const ok = Math.abs(e) <= l; if (!ok) bad++; console.log((ok ? '  ' : '! ') + k.padEnd(12), m.toFixed(3).padStart(8), t.toFixed(3).padStart(8), 'err', e.toFixed(3)); }

  // live adjust view
  await page.click('[data-lc="LF"]'); await page.click('#lSim'); await sleep(2500); await page.screenshot({ path: OUT + '/08-live-camber.png' }); await page.click('#lDone');
  await page.click('[data-lt="RF"]'); await page.click('#lSim'); await sleep(3500); const liveTxt = await page.textContent('#lBig'); await page.screenshot({ path: OUT + '/09-live-toe.png' }); await page.click('#lDone');
  console.log('live toe RF shows', liveTxt, 'vs solved', await page.evaluate(() => window.__wa.results().wheels.RF.toe.toFixed(3)));
  // reveal truth + open sections
  await page.click('#btnTruth'); await page.evaluate(() => { document.querySelectorAll('details').forEach(d => d.open = true); });
  await sleep(300); await page.screenshot({ path: OUT + '/10-full-open.png', fullPage: true });
  // manual tools quick check
  await page.fill('#sfLF', '3'); await page.fill('#srLF', '2'); const so = await page.textContent('#strOut'); console.log('string tool:', so.replace(/\s+/g, ' ').slice(0, 80));
  await page.fill('#gIn', '-1.9'); await page.fill('#gOut', '-3.6'); const go = await page.textContent('#gOut'); console.log('gauge tool:', go.replace(/\s+/g, ' ').slice(0, 90));

  // dark + wide layouts
  for (const [w, h, scheme, name] of [[390, 844, 'dark', '11-dark-phone'], [720, 900, 'light', '12-pane-720'], [1280, 900, 'dark', '13-laptop-dark']]) {
    await page.setViewportSize({ width: w, height: h }); await page.emulateMedia({ colorScheme: scheme }); await page.evaluate(() => { document.querySelectorAll('details').forEach(d => d.open = false); window.scrollTo(0, 0); }); await sleep(400);
    await page.screenshot({ path: OUT + `/${name}.png` });
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); if (ov > 0) { bad++; console.log('! horizontal overflow at', w, ov); }
  }

  // real-sensor path: synthetic DeviceMotion events from a simulated iPhone (inverted accel sign, deg/s gyro)
  await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ colorScheme: 'light' });
  await page.evaluate(() => { window.__wa.setMode('real'); const rig = new AlignSim.SimRig(4242, { platform: 'ios', sens: { permuted: true } }); window.__rig = rig; const t0 = performance.now();
    window.__pump = setInterval(() => { for (const s of rig.advance(performance.now() - t0)) { const e = new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x: s.a[0], y: s.a[1], z: s.a[2] }, rotationRate: { alpha: s.w[2], beta: s.w[0], gamma: s.w[1] }, interval: 16 }); window.dispatchEvent(e); } }, 16); });
  await sleep(500); if (await page.$('#btnPerm')) { await page.click('#btnPerm'); console.log('clicked Allow motion sensors'); }
  await sleep(1500); const st = await page.evaluate(() => window.__wa.sensor.state); console.log('real mode with synthetic events:', st);
  // calibrate in real mode by moving the simulated phone ourselves
  await page.click('[data-go="cal"]'); let last = -1;
  for (let k = 0; k < 1200; k++) {
    const prog = await page.textContent('#ovProg'); if (prog === 'Finished') break; const m = /Step (\d+)/.exec(prog); const i = m ? +m[1] : 0;
    if (i !== last) { last = i; await page.evaluate(i => { const s = window.__wa.runner().proc.steps[i - 1].sim; if (s.tumble) window.__rig.tumble(s.tumble); if (s.place) window.__rig.place(s.place); }, i); }
    await sleep(100);
  }
  const calRes = await page.textContent('#ovBody'); console.log('real-mode calibration:', calRes.replace(/\s+/g, ' ').slice(0, 120));
  const cal = await page.evaluate(() => window.__wa.store().real.cal); if (!cal || cal.accelSign !== -1 || !cal.gyroOk || cal.gyroPerm.join() !== '2,0,1') { bad++; console.log('! real-mode calibration wrong', JSON.stringify(cal)); }
  await page.click('[data-x="close"]'); await page.evaluate(() => clearInterval(window.__pump));

  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
  console.log(bad ? `${bad} CHECKS FAILED` : 'E2E PASS');
  await browser.close(); process.exit(bad || errors.length ? 1 : 0);
})().catch(e => { console.error('E2E crash:', e.message); process.exit(2); });
