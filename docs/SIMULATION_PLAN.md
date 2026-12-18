# CLO garment fitting development plan

The goal is to dress the measured avatar in a supplied garment, inspect contact and strain during motion, then place that same model at physical scale in Android AR. A file opening successfully says nothing about fit accuracy. Track import fidelity, drape accuracy and frame time separately.

## Implementation status

See [test results, file support and reproducible checks](GARMENT_ONLY.md). All five stages have development work in place. The following release criteria remain open.

| Stage | Working implementation | Remaining work |
| --- | --- | --- |
| 1 | Automatic placement on the measured mannequin, garment-only demos, CPU and WebGPU scoring, manual reset | More garment classes and measurement extremes |
| 2 | Automatic assembly for simple flat panels and circular skirts, native rest data, active panel filtering, explicit fabric overrides and seam constraints | Verified native sewing, textiles and multi-version coverage |
| 3 | Paired limb opening rotation, adaptive swept fold checks, ordered contact and recovery of rejected steps | Complete collision handling for arbitrarily layered clothing and extreme motion |
| 4 | [Live GPU stepping](LIVE_GPU.md) with persistent buffers, colored stretch, stitches, approximate bending and local contact planes | GPU broad phase, reducing readbacks and 30 fps on target hardware |
| 5 | Browser reports, headless checks and a reference mesh comparison tool | Real garment calibration, matching CLO reference drapes and physical Android AR trials |

## 1. Position an exported garment on a measured body

- Keep the imported rest mesh, its selected units, user scale, facing and materials intact. Offer shoulders for dresses and tops, waist for skirts and trousers. Offer automatic placement by default and keep the saved transform available for restoration.
- Build a coarse collision field from the current neutral avatar. Rank nearby translations on WebGPU when available and fall back to the same calculation on CPU. Keep the existing triangle checks and XPBD solver responsible for the final drape.
- Show size, source limitations, computing backend and contact outcome. Provide a return to the initial placement. Start with one sewn, upright, dressed mesh. Keep manual controls for uncertain cases.
- Check translated and rotated metre, centimetre and millimetre meshes, both body forms, the included OBJ and GLB samples, and both native sample projects. Require matching CPU and GPU scores for a known fixture, preserved dimensions, a stable CPU fallback and a working production build.

## 2. Recover construction and materials

- Represent each pattern with identifiers, 2D rest coordinates, 3D placement, grain direction, material and layer order. Keep units and provenance for each property. Distinguish authored values from estimates.
- Collect versioned CLO exports with companion sewing and physical metadata, plus reference measurements and drapes. Decode only verified fields. Support a documented sidecar for missing values. Keep compatible saved ZPRJ/ZPAC geometry as an experimental path.
- Stitch paired boundary curves by arc length, preserving ease and unequal vertex counts. Preview unmatched edges and require explicit pairing for ambiguous panels. Add seam and hem tests before enabling loose patterns.

## 3. Improve dressing and contact

- Match neckline, waist, armholes, cuffs and leg openings to rig landmarks. Move sleeves and legs into pose using temporary constraints without changing rest lengths. Handle Z-up and reversed facing explicitly.
- Add swept vertex–triangle and edge–edge collision tests with friction, fabric thickness and a shorter time step on high-speed motion. Generalize the Indigo outfit's two-piece contact to ordered layers, including linings and open jackets.
- Test long skirts, pleats, wraps, coats and multi-piece gowns independently. Measure body, self and layer intersections and record rejected frames during walk, run and flex. Treat unresolved contact as a failed fit.

## 4. Move time stepping to WebGPU

- Profile the CPU reference by phase and device. Separate render geometry from simulation particles and preserve seams and UVs on the detailed surface.
- Implement batched integration, colored stretch and seam constraints, bending, collision broad phase and contact projection in stages. Keep state resident on the GPU between steps. Compare each stage with the CPU implementation before enabling it for users.
- Require pinned-point stability, finite state, bounded strain error, device-loss recovery and no additional penetrations on the benchmark set. Measure median and 95th percentile frame time, memory and particle counts on desktop and Android. Target 30 fps at a declared quality level, subject to device tests.

## 5. Validate fit and release per garment class

- Compare simulated landmarks, hem height, silhouette, drape and strain against matching CLO references and measured physical garments across sizes. Calibrate density, warp, weft, shear, bend and friction from sample data. Keep pressure and comfort claims out of the UI until separately validated.
- Repeat the verified scenes on physical Android devices in WebXR. Check floor scale, tracking loss, thermal slowdown, pause and exit. Publish a compatibility matrix by export version, garment class and device, including known failures.

Use `npm test` and `npm run build` after each milestone. Keep licensed reference files local unless redistribution is permitted. No stage assumes that all native files, arbitrary layered garments or every body shape will work.
