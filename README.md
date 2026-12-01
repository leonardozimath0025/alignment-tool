# alignment-tool

Wheel alignment at home with a phone's motion sensors, built for a 1993 Nissan 240SX (S13): camber, toe per wheel, thrust angle, caster, SAI and toe-out on turns, plus live readouts while you adjust. The default kit is a one-piece 3D-printed gauge for the iPhone 17 Pro Max whose feet sit on the rim lip, so no other hardware is needed.

**Open the app:** `https://leonardozimath0025.github.io/alignment-tool/` (after GitHub Pages is turned on, see below). It has to be opened over https in Safari or Chrome on the phone, because browsers only give motion-sensor access to secure pages. Tap "Allow motion sensors" once. Settings, calibration and results stay in the phone's browser storage; Export and Import move them between devices.

## What's here

| Path | What it is |
|---|---|
| `index.html` | The whole app in one file (what GitHub Pages serves). Built from `app/`. |
| `app/` | Source: `core.js` (sensor fusion and solvers), `sim.js` (simulated car and phone), `proc.js` (guided procedures), `app.js` / `app.css` / `app.body.html` (UI), `build.cjs` (writes `index.html`), `test.cjs` and `e2e.cjs` (validation). |
| `print/iphone17promax-gauge/` | The hardware-free gauge: STL, two fit-test coupons, parametric source, renders, README with ASA print settings. |
| `print/bar-carrier-kit/` | The older kit: phone carrier for an aluminium angle bar, rim feet, side shims (needs M4 screws). |

## Turn on GitHub Pages

Repository **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main`, folder `/ (root)` → Save.** The site appears at the address above within a minute or two. The repository is public, so the page is too.

## Using the gauge

The phone snaps in screen up: bottom edge under the two corner lips, then press the top down until the latch clicks (pull the latch tab toward the top to release). For every reading on a wheel the back of the gauge faces the hub, and the feet sit on the rim lip with their top edges level with the rim's outer edge, never on the tire.

- **Toe:** gauge flat on top of each wheel, screen up, phone top toward the front, level within 1°. Precision mode adds a lap with the phone reversed.
- **Camber:** upright at the rear of the rim, then upside down at the front. The first wheel gets two extra positions that measure the phone's own sensor offset.
- **Caster / SAI:** brake held; one full spin of the gauge on the rear wheel (gyro scale), then the wheel straight and turned about 30° each way.

Order: calibrate the phone, floor check, camber, toe, caster, toe-out on turns. The app's Help section has a diagram and the full method.

## Accuracy

Checked against 40 simulated cars and phones (20 per kit) with accelerometer offset, scale and cross-axis errors, gyro scale, drift and noise, iPhone and Android sensor conventions, imperfect prints and uneven floors. Typical 2σ error with the gauge: toe per wheel ±0.03°, total toe ±0.02°, thrust ±0.03°, camber ±0.07°, caster ±0.08°, SAI ±0.21°, toe-out on turns ±0.04°.

```
cd app
node test.cjs 40      # Monte Carlo validation, prints the error table
node build.cjs        # rebuilds ../index.html after editing the source
node e2e.cjs          # browser test (needs Playwright)
```

Original work; not affiliated with or derived from any commercial alignment app.
