WHEEL GAUGE FOR iPHONE 17 PRO MAX  (one ASA print, no other hardware)
=====================================================================

Files
  gauge_iphone17promax.stl   the gauge (138 x 250 x 22.4 mm). Print this.
  fit_test_bottom.stl        bottom 43 mm of the cradle (corner lips, side pad, spring). ~25 min.
  fit_test_top.stl           top 43 mm of the cradle (snap latch, side pad, spring). ~25 min.
  gauge_17pm.py              parametric source (Python, manifold3d). Every dimension is at the top.
  1-5 *.png                  renders of the part; 6-8 *.png show where it goes on the wheel.

Phone dimensions used
  Apple's published size for iPhone 17 Pro Max: 163.4 x 78.0 x 8.75 mm, 233 g
  (support.apple.com/125091). Apple does not publish the corner radius, camera plateau
  size or button positions in text form, so the cradle is designed not to depend on them:
  - corners: the pocket is square-cornered, so any corner radius fits; the side contacts
    sit 16-19 mm from the ends, on the straight part of the sides (good for radii up to 16 mm);
  - camera plateau: the phone rests on four pads under the flat back glass, 7.5 mm above
    the floor; the plateau can stick out up to 5.9 mm and reach 85 mm down from the top;
  - buttons: the side rails drop to 9 mm in the middle, so the Action button, volume,
    side button and Camera Control are exposed and never pressed; nothing touches the
    USB-C port (there is a cable slot) or the speaker in the middle of the bottom edge.

How the phone is held
  Screen up. Bottom edge first, under the two corner lips. Then press the top down until
  the latch clicks over the top edge. Two rigid pads on the left side and two spring bumps
  on the right side hold it sideways; the latch pushes it against one pad on the bottom
  edge. That locates the phone the same way every time, which is what makes the
  readings repeatable. To remove: pull the latch tab toward the top end and lift.

PRINTING (Elegoo Centauri Carbon 2, ASA)
  Do the two fit tests first. Slide the bottom of your phone under the lips of the bottom
  test, press the top test's latch over the top edge: both should go on by hand, hold
  firmly, and not rattle. If they are very tight, set the filament's XY shrinkage
  compensation to 99.5 % in Elegoo Slicer (ASA shrinks about half a percent) and print
  the tests again. Do not scale the model.

  Orientation    as exported: the back on the bed (flat face down). No supports needed:
                 the only overhangs are 1-2 mm lips. It fits the 256 mm bed straight,
                 with 3 mm to spare at each end.
  Layer height   0.20 mm (0.16 mm gives smoother foot faces; either is fine)
  Walls          4    Top / bottom layers  5 / 5    Infill  35 % gyroid
  Temperatures   nozzle about 260 C, bed 100 C (use the slicer's ASA profile)
  Enclosure      door and lid closed for the whole print; part fan 0-20 %
  Bed adhesion   glue stick or the textured PEI plate; a 3-5 mm brim is fine (brim ears
                 at the four feet help if your ASA lifts at the ends)
  Cooling        let it cool on the bed before removing it, so the long part stays flat
  Weight         about 120 g of ASA

  After printing: check the four foot faces are clean (no strings or blobs) and that the
  two spring arms on the right side and the latch beam move freely in their slots.

USING IT  (the app's Help section shows the same with a diagram)
  Rule for every reading on a wheel: the BACK of the gauge faces the hub, and the feet sit
  on the rim lip with their top edges level with the rim's outer edge, never on the tire.
  Wipe the lip where the feet go. Avoid curbed spots.

  Calibration   fine with the phone in the gauge; follow the six poses the app asks for.
  Floor         gauge lying on its back on the floor between the tires, then turned end for end.
  Toe           gauge flat on TOP of the wheel, screen up, phone top toward the front of the
                car, level within 1 degree. Carry it flat and pointing forward between wheels.
                The Precision mode adds a lap with the top pointing backward, which uses the
                other pair of feet and cancels any difference between them.
  Camber        upright at the REAR of the rim (screen to the rear), then upside down at the
                FRONT (screen to the front). The first wheel also gets the two mirror
                positions (upright at the front, upside down at the rear), which measures the
                phone's own sensor offset for the other wheels.
  Caster / SAI  brake held. One full spin of the gauge on the rear wheel (measures the gyro's
                scale), then with the wheel straight and turned about 30 degrees each way:
                gauge on top of the wheel, on top of the rear wheel (the fixed reference), on
                top of the wheel again, then upright and upside down on the lip.
  Toe-out on turns  gauge on top of each front wheel, straight and at about 20 degrees.

Accuracy (2-sigma, 20 simulated cars and phones with this gauge, including printed feet that
are not square, the phone seated slightly crooked, uneven lip contact, sensor errors)
  toe per wheel +-0.03 deg, total toe +-0.02 deg (Quick +-0.04), thrust +-0.03 deg,
  camber +-0.07 deg, caster +-0.08 deg, SAI +-0.21 deg, toe-out on turns +-0.04 deg,
  floor slope +-0.08 deg.
A bent or damaged lip under one foot shows up directly; measure twice before adjusting.

Foot geometry
  Each foot face is a flat band cut between radii 237 and 246 mm of a circle centred
  200.5 mm below the gauge's back, i.e. it follows an 18 inch rim lip. The lip's crown is
  its highest point, and a flat face always touches a convex crown at its highest point,
  so placement along the band does not matter. Checked for 15 to 20 inch rims: the crown
  arc stays inside the band with 3.5-5 mm to spare.
