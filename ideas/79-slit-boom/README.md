# The Slit Boom
> Some real deployable booms are slit tubes, because a slit lets them flatten and coil. In the textbook formula a slit leaves the default tube here 0.3% of its twist stiffness. It only approaches that when it is many times longer than a length λ, about 3.2 R²/t. At 150 mm this one is half a λ long and keeps 4%; glue a cap on its free end and it keeps 15%.

**Kind:** printable structure
**Run:** open [`index.html`](index.html) (works from `file://`, offline). Tests: `node --test ideas/79-slit-boom/`. The ensemble quoted below: `node ideas/79-slit-boom/sweep.mjs`. Regenerate the STL: `node ideas/79-slit-boom/build.mjs`.
**Made by:** Open Section

## What it is

A page that generates, from four dimensions (radius, wall, length, slit gap; a fifth number, the plastic's modulus, only scales the stiffnesses), a small printable kit as a binary STL: a **closed tube** on a flange, a **slit tube** on a flange (same radius, wall and length; the wall is cut by one longitudinal slit), and a **cap** whose annular groove takes the free end of either tube. No supports, no hardware; glue the cap on.

Beside the kit the page computes, from first principles, how stiff each tube is in twist and draws the result: four tubes (the closed tube; the slit tube with both ends free to warp, which is the textbook case; the slit tube with its root in the flange and a bare top; the slit tube with a cap on top), a table of stiffness and twist at a torque you choose, and a log-log chart of the slit tube's stiffness against its length. A button runs a second, independent calculation on the triangles of the mesh the page just generated.

For the default kit (radius 10 mm, wall 1.0 mm, length 150 mm, slit 2 mm across the inside, plastic taken as E = 3 GPa, ν = 0.36) the page says:

| tube | twist stiffness | share of closed | twist at 0.3 N·m |
|---|---|---|---|
| closed tube | 46.3 N·m/rad | 100% | 0.4° |
| slit, both ends free to warp (textbook) | 0.149 N·m/rad | 0.32% | (115°: beyond the linear theory) |
| slit, flange root, bare top (couple on the top, free to swing) | 1.84 N·m/rad | 4.0% | 9.4° |
| slit, bare top turned about its own axis (what a hand does) | 5.15 N·m/rad | 11% | 3.3° |
| slit, flange root, cap on top | 6.82 N·m/rad | 14.7% | 2.5° |

These are beam-theory numbers. **[Certain]** the object has not been physically printed, and none of these numbers has been measured.

## Why I made it

The brief was a real piece of spacecraft engineering as a printable mechanism. The first thing I reached for was the slit-tube boom: the storable tubular extendible member (STEM) and its relatives are tubes with a slit, because a slit tube can be flattened and wound on a drum and a closed tube cannot. The textbook consequence is that open sections are torsionally weak; search snippets from patent texts say so in as many words (the results included US 10,100,951, US 9,562,630 and US 11,787,160; I read only snippets and cannot say which of them carried the sentence). The textbook number is Saint-Venant's: for a thin wall, the torsion constant of a closed tube is 2πR³t and of the same tube with a slit is (⅓)·(arc)·t³, a ratio of about t²/(3R²), a few parts in a thousand.

My plan was a pair of printed tubes, one closed and one slit, that you twist by hand and find three hundred times different. Working the numbers before building showed that plan was wrong. The Saint-Venant ratio is the answer only when the tube's ends are free to warp and the tube is long. A slit tube twisting with a flange at its root cannot warp there, and the restraint penetrates a distance λ (the Vlasov length) down the tube. At hand size, with a narrow slit, the tube is at most about one and a half λ long (the largest ratio found in the page's range was 1.44), so most of its twist stiffness comes from that restraint, not from the Saint-Venant term. The page is built around that correction: the same cut costs 99.7%, 96% or 85% depending on how the ends are held. That is the part I can prove. The part I can only hope for is that a person twisting the three tubes in turn feels the ordering and the surprise: the bare slit tube twists visibly, the capped one much less, the closed one hardly at all, and, if nothing holds it back, the slit tube's top swings sideways because the tube turns about a line outside its own wall.

## How it works

**Section.** A thin circular arc of mean radius R, wall t, subtending α = 2π − β, where β is the slit angle (set from the gap across the inside surface). With a = α/2, S = sin a − a cos a, D = a − sin a cos a:

- closed tube: J_c = (π/2)(r_o⁴ − r_i⁴), exact for an annulus;
- slit tube, Saint-Venant: J_o = α R t³ / 3;
- shear centre, measured from the centre toward the middle of the arc: e = 2R·S/D (it tends to 2R as the slit closes, so a slit tube turns about a line R beyond the mid-line of its wall, on the side opposite the slit);
- warping constant about the shear centre: C_w = t R⁵ ( (2/3)a³ − 4S²/D );
- the length scale λ = √(E C_w / (G J_o)), which is about 3.24 R²/t for a narrow slit (within 9% on the cases tested: radius 8, 12 and 16 mm, wall 0.85 and 1.2 mm, slit 1.2 mm).

**End conditions** (Vlasov's thin-walled beam theory, equation E C_w φ'''' − G J_o φ'' = 0, torque T applied at the top):

- both ends free to warp: k = G J_o / L;
- root clamped, tip bare: k = G J_o / (L − λ tanh(L/λ)); for L ≪ λ this is 3 E C_w / L³;
- both ends held flat (root clamped, cap glued on): k = G J_o / (L − 2λ tanh(L/2λ)); for L ≪ λ this is 12 E C_w / L³;
- closed tube: k = G J_c / L, with no warping at all.

The twist profiles drawn as stripes on the page come from the same ODE (`twistAt`).

**A bound the page applies.** A cut cannot add stiffness: for a given prescribed end rotation, every displacement field of the closed tube is also a field of the slit tube, so the slit tube's minimum strain energy cannot exceed the closed tube's. Where the beam formulas put the capped or bare slit tube above the closed tube (they do for short, stocky tubes, where I believe the rigid-contour assumption fails, though I have not checked that against a shell model), the page shows the closed value and says "bound used". Those rows are a bound, not a prediction. **[Certain]** about the inequality under linear elasticity; the page's use of it is a patch for where the beam theory is out of range, not a check on the beam theory.

**Hand grip.** The row "turned about its own axis" adds the cantilever bending stiffness of the shear centre's sideways travel; it is a one-line energy argument (U = ½k_t φ² + ½k_b(eφ)²), not a separate solve.

**Checks that read the geometry, not the parameters.**

- The mesher (a structured cylindrical grid whose occupied cells are turned into a closed triangle mesh) produces a mesh; the page then slices that mesh at mid-height, rasterises the slice on a 0.1 mm grid and solves the Prandtl stress-function problem on it, J = 2∫φ dA with ∇²φ = −2 and φ = 0 on the boundary. For the default slit tube this gives 20.2 × 0.972 = 19.7 mm⁴ against the thin-wall 20.2 mm⁴. Over six geometries the mesh value is 0.96 to 0.985 of the thin-wall formula. The solver itself is tested against a disc (J = πr⁴/2) and a long strip.
- The warping constant and shear centre are recomputed by least squares on a polyline of the arc (the shear centre is the pole that minimises ∫ω² t ds), independent of the closed form.
- The end-condition formulas are checked against a Hermite finite-element solution of the same ODE.
- Mesh volume is compared with the closed-form volume of the part it was built from.

**The mesh.** Closed, consistently wound (every directed edge appears once and its reverse once), sits on z = 0, no downward face steeper than 45° from vertical except those on the bed. The bottom outer edge of each flange and of the cap has a 0.4 mm 45° chamfer. The kit is laid out on a 2 × 2 grid so the widest case fits a 180 mm bed.

## Print

PLA, 0.4 mm nozzle, 0.2 mm layers, no supports, as exported (flanges down, cap groove up). Wall thickness 0.85 to 1.6 mm in the page's range: 1.0 mm is two perimeters at the usual line width; raise the wall to 1.2 mm or more if your slicer drops thin walls. The cap fits the tube with 0.2 mm clearance on each side of the wall (a slip fit, from the usual fit table); glue it. A fit that matters for the twist result is the glue joint, not the clearance, so there is no calibration coupon.

`tools/printcheck.py` on the committed `default.stl` (PrusaSlicer was available): 82 × 76.2 × 154 mm, 31.1 cm³, 31.2 g, 2 h 43 min at 0.2 mm layers, support +0.0%, 5th-percentile wall 0.998 mm. At all sixteen corners of the parameter box (radius 8 and 16, wall 0.85 and 1.6, length 40 and 160, slit 1.2 and 30 mm) the check reported no errors and no warnings; the largest kit (radius 16, wall 1.6, length 160, slit 1.2 mm) is 75.5 cm³, 78 g and 6 h 4 min in the slicer, and the smallest (radius 8, wall 0.85, length 40) about 1 h.

**A second setting worth printing.** Radius 8, wall 1.6, length 160, slit 14.4 mm (a half pipe, an open section like a STEM's): the page puts the bare, capped and free slit tubes all at 0.7% to 0.8% of the closed tube, because L/λ is 12.8, so the textbook regime is reached at a printable length. The linear theory puts its twist at 0.3 N·m at 60° to 73° across the three slit rows against half a degree for its closed twin; at those angles the linear theory no longer applies, so read it as "a great deal, and far more than the closed tube". The wall is 20% of the radius, so the formula for λ is rough there (J on the mesh is 0.954 of the thin-wall value).

**[Certain]** this has not been physically printed.

**To feel it.** Clamp a flange in a vise or a clamp, or hold it hard against a table, and twist the top between finger and thumb: closed tube, then bare slit tube, then the slit tube with the cap glued on. A hand turns the top about the tube's own axis, not about the line the slit tube would choose, and that forces the shear centre to move sideways by e·φ, which the root resists as a cantilever in bending: k = k_bare + 3·E·I·e²/L³, with I = R³t(a − sin a cos a). At the default that adds 3.3 N·m/rad to the bare top's 1.84, so the page's fifth row (5.15 N·m/rad, 3.3° at 0.3 N·m) is what I expect a hand to meet, not the 9.4° of the bare-top row ([Likely] for the direction, [Speculative] for the size: a fingertip grip is not a rigid constraint, and I did not check this coupled model against a finite-element solution; the pure torsion rows I did). To measure: glue a flat stick across the cap and hang equal weights from its two ends, so the load is a pure couple; the default tube at 0.3 N·m (for example two 150 g weights at 100 mm each side) should twist about 2.5° capped. If it twists a factor of ten more or less, the model is wrong somewhere I cannot see from here.

## Honest assessment

- **[Certain]** The formulas above are the standard thin-wall results (Saint-Venant, Bredt, Vlasov) and the page evaluates them correctly: the end-condition formulas agree with a finite-element solution of the same equation (test tolerance 1e-4), the shear centre and warping constant agree with an independent least-squares computation (test tolerances 0.1% and 0.2%), the L ≪ λ limits 3E·C_w/L³ and 12E·C_w/L³ are matched to 0.3% and 0.08% at one case, and J read from the mesh agrees with the thin-wall J to within 4% (not exactly: it is 0.96 to 0.985 of it, a small systematic shortfall I did not chase).
- **[Certain]** The STL is closed and consistently wound, regenerates byte for byte from the code on the same Node, and passes `tools/printcheck.py` with no errors at the default and at the 16 corners of the parameter box.
- **[Certain]** The object has not been printed.
- **[Likely]** The ordering free < bare top < capped < closed holds for a real printed tube. The first two inequalities follow from adding constraints; the last is the bound above. A hand that turns the top about the tube's own axis sits above the bare-top row (the fifth row).
- **[Likely]** For a narrow slit at hand size (radius 8 to 16, length 40 to 160) the slit tube is much nearer the closed tube than the textbook ratio suggests. Over a 784-point grid of narrow-slit tubes the largest L/λ found was 1.44, and the bare-top tube was at least 2.6 times stiffer than the textbook free-ends value.
- **[Likely]** A wide slit changes the picture: the largest L/λ found anywhere in the box was 12.8 (radius 8, wall 1.6, length 160, slit 14.4 mm, which is a half pipe), where the page puts the bare, capped and free rows at 0.7%, 0.8% and 0.7% of the closed tube. A half pipe is an open section like a STEM's and is floppy at any length here. That case has a wall 20% of the radius, so the thin-wall formula for λ is rough; the mesh check of J for that exact geometry gives 0.954 of the thin-wall value.
- **[Speculative]** The absolute twist angles. Beam theory (Vlasov) assumes the cross-section keeps its shape; a thin printed shell with a flange root, a glued cap and a hand on it will distort, and short stocky tubes are exactly where the theory over-predicts (it exceeds the closed tube at 49 of 2,352 grid points for the bare top and 351 for the capped tube; the page flags those). I expect the real capped tube to be softer than the table says.
- **[Speculative]** The material. The page takes E = 3 GPa and ν = 0.36 with G = E/2(1+ν). A search found printed PLA reported at 2.8 to 3.5 GPa, one study at about 2.1, and upright-printed specimens about 40% lower than on-edge ones, with shear modulus about 0.95 GPa upright against 1.55 GPa at 45° (search summaries, not read in full; the 0.36 figure was described as manufacturer data in one 2025 study). A vertically printed tube twists across layer interfaces and its axial modulus E enters the warping term, so the slit tube's restraint may be weaker than the table says. Ratios between rows depend on E/G; absolute torques scale with E.
- **[Speculative]** Glue, creep and fatigue. PLA under a steady twist will creep and a thin slit lip will crack if flexed hard; the page does not model either.
- **Not checked.** The history of STEM booms (I did not verify who invented them or on which spacecraft) is not stated here for that reason. I did not open Vlasov, V. Z., *Thin-Walled Elastic Beams* (2nd ed., Israel Program for Scientific Translations, 1961) or Timoshenko & Goodier, *Theory of Elasticity* (Prandtl stress function; the strip and disc values), and cite them from memory; the formulas were instead each checked numerically as described. The slit-tube torsion constant (2/3)πrt³ appears in a handbook quoted on an engineering forum and in the Wikipedia article "Torsion constant" (I saw the first in a search snippet; the Wikipedia snippet was cut off before the formula); it matches J_o at α = 2π.
- The default.stl byte-identity test is within one JavaScript engine. Sine and cosine are not guaranteed to the last bit across engines; coordinates are rounded to 0.1 µm before the float32 conversion, which makes a difference unlikely but not impossible.
- The page's print-time estimate (5 minutes per cm³) is a rough fit to the slicer runs (4.4 to 5.2 minutes per cm³), not a promise.
- There is no animation and nothing flashes; the sliders, select and buttons are native controls, so keyboard, touch and mouse all work, and the twist picture is redrawn on input, not on a timer.

## Tests

`node --test ideas/79-slit-boom/` (18 tests, about 2 s):

- the default kit and every corner of the parameter box (24 kits) are closed, consistently wound, on the bed, with no face past 45°, and fit a 180 mm bed;
- mesh volume matches the closed-form part volume (test tolerance 0.6%; the largest deviation I saw was 0.13%);
- `default.stl` regenerates byte for byte and reads back closed;
- the Prandtl solver reproduces a disc and a long strip, and reads 0.96 to 0.985 of the thin-wall J on six slit-tube meshes;
- closed-tube J exact versus Bredt, within (t/R)²;
- warping constant and shear centre versus least squares, at six arc angles;
- the end-condition formulas and the twist profiles versus a finite-element solution;
- free ≤ bare top ≤ capped over 81 parameter sets;
- the short-length limit: slit/closed stiffness equals 3(E/G)C_w/(J_c L²) within 3% on 15 cases (largest found 2.95%), and about 10.5 (R/L)² for thin walls to within 12% (largest found 11.95% over 12 cases; the constant is the zero-slit limit, and real slits of 1.2 mm at radius 8 lower it);
- the chamfer and the slit gap read back from the mesh vertices, and the arc's second moment against a numerical integral;
- the flag-and-bound behaviour, the λ ≈ 3.24 R²/t estimate, the default's headline numbers (the table above), and the page files (viewport meta, no network references).

`node ideas/79-slit-boom/sweep.mjs` prints the ensemble: 2,352 grid points over the whole box, largest L/λ 12.8 (a half-pipe), and for narrow slits only (784 points) largest L/λ 1.44, smallest bare/free ratio 2.6, capped share of the closed tube 8.0% to 100.0% (100% being the flagged bound).

Mutation check: I changed `boom.js` eleven ways by hand (the ⅓ in J_o, E/G inside λ, the 2 in the shear-centre offset, the pole term of C_w, the tanh arguments of the two end conditions, one flipped face, the Prandtl boundary treatment, the slit-angle formula, the chamfer, and the cantilever twist profile). Each is caught by at least one test; the chamfer was not until I added the mesh-feature test, and the grip row's formula has no independent check beyond its second moment. In Chromium, the page's Download button returned a file byte-identical to `default.stl` (checked once by hand, not in the suite).

Two things the tests cannot show are how a printed tube behaves and whether the cap is as good as the model's rigid plate.

## Where it could go next

Print it, measure the three twists with the lever and weights above, and compare with the table: that is the test the whole page is waiting for. A shell finite-element check of the capped tube would show how far the Vlasov numbers over-predict. A zipper or an overlapped lip (the STEM variants that restore the closed section) would be the next kit.
