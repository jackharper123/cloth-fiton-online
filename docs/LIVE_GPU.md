# Live WebGPU and automatic garment fitting

## Try the samples

In the [fitting room](http://127.0.0.1:5174/), open **Import garment** and leave **Auto dress & simulate** on. Choose a sample or select a local file. No source avatar or CLO installation is required for supported inputs.

| Sample | Source geometry | What to inspect |
| --- | --- | --- |
| Try flat dress | Original two-panel A-line OBJ | Check the neck, shoulders, armholes and hem while switching between standing, walking and running. |
| Try flat skirt | Four flat patterns extracted from a [school uniform by tabjy](https://github.com/tabjy/clo3d-patterns) | Check the waistband, pleats and contact with the existing top. |
| Try catsuit | [Native garment pack by tabjy](https://github.com/tabjy/clo3d-patterns/tree/master/catsuit) | Check the sleeves, hips and legs on both body forms. |

The selected top stays on when a skirt is loaded. A one-piece dress takes both slots. The mannequin has opaque base clothing. Verify the suggested slot and units before interpreting fit. After changing measurements, choose **Arrange & simulate** again. The solver keeps garment dimensions when searching for placement. Excessive strain can indicate that the garment is too small even if it clears the body.

Under **Physics**, check **Live WebGPU**, start playback and open **Simulation report**. An increasing GPU frame count confirms live compute work. The initial drape check alone only verifies startup. Compare the reported frame times with Live WebGPU off for the same garment, pose, detail level and browser.

## Playback speed

New sessions start with **Live · original mesh** and **Fast · 2 substeps**. Desktop fold contact stays on. The original mesh avoids adding simulation particles, and the smaller shadow map reduces rendering work. For finer wrinkles, directional stretch and still-air drag, select **Fine** under **Physics → Mesh**. For more integration steps, choose **Balanced** or **Fine** under **Solver & pins → Quality**. Changing mesh detail rebuilds the drape. The dedicated drape studies still select Fine automatically.

The FPS counter under **Cloth simulation** measures accepted cloth updates over approximately two seconds. Time spent waiting for GPU readback, or rejecting a frame, reduces the displayed rate. Camera redraws do not count. A physics step advances 1/60 of a simulated second, so playback can still run slower than wall time. The report's GPU step includes transfers and host scheduling. Its contact pass count shows how many checks the latest contact solve needed.

Desktop browser spot checks with WebGPU, a 170 cm male form, Walk and the new defaults gave the following results. Each row is one session including startup and the transition to walking. FPS is a rolling sample during motion. Frame time uses the 95th percentile over the latest 240 updates or the available sample if shorter.

| Outfit | Particles | Walking FPS | Frame p95 | Frames observed | Retries / holds |
| --- | ---: | ---: | ---: | ---: | ---: |
| Two-panel dress | 2,613 | 42.3 | 55.3 ms | 388 | 0 / 0 |
| Oxford shirt and wool trousers | 2,785 | 32.4 | 61.1 ms | 433 | 0 / 0 |
| Fisherman knit and wool trousers | 3,498 | 29.6 | 62.7 ms | 363 | 0 / 0 |
| Fisherman knit and pleated skirt | 5,166 | 17.7 | 89.9 ms | 208 | 0 / 0 |

These results vary by garment, hardware and background load. Dense overlapping garments can still be slow. No Android benchmark was run. Earlier measurements below used different defaults and sampling durations.

Run `node scripts/profile-contact.mjs` to isolate the CPU side of GPU stepping. The script uses the same settled positions and small pose changes for each iteration. It omits compute dispatch and rendering. The mean CPU time in this check fell from 41.7 to 10.7 ms for the dress, 124.1 to 24.8 ms for the layered skirt and 46.4 to 19.2 ms for the original knit and trousers. Timings for individual functions can overlap.

The contact solver reuses triangle partitions and traversal storage. Each step starts with a full collision check. During retries within a fixed pose, both body and layer checks revisit regions affected by corrections. The layer solver uses the outer extent of intersecting triangles to clear folded edges. The viewer starts the next GPU step while updating render normals and reuses CPU staging arrays. The FPS counter, spatial queries and repair checks have focused tests in `tests/frame-rate.test.mjs`.

## What the importer infers

- The native reader recognizes saved triangulated PAC records inside supported ZPRJ and ZPAC archives. It can use 2D rest coordinates when saved 3D positions are missing or planar. It skips recognized inactive patterns and screens draped garments for detached drafting boards or swatches. The checks are heuristic. A differently encoded archive may need an export.
- For a flat OBJ or GLB, separate the pieces in the XY plane, orient them upright and check the detected units. The automatic path looks for an overall layout wider than 37 cm and taller than 22 cm with depth below 0.1 mm. Explicit panel or seam data takes precedence.
- The general flat path samples horizontal widths from the triangulated outlines and joins adjacent edges around the avatar. It accepts up to 12 simple panels of similar lengths. The shortest must reach 86% of the longest. Two panels with a recognized neckline can use shoulder joins and open armholes. Otherwise the preview uses a bust or waist anchor. Names such as “dress” and “skirt” help select the anchor.
- The circular skirt path recognizes two half rings and two waistband sections. It infers gathering and 20 folds. The original panel positions, UVs and seam instructions cannot be recovered from this inference. Flat mesh reconstruction creates new UVs and uses the first material.
- For some draped suits, the importer uses the filename or a recognized sample fingerprint to select limb fitting. It places sleeves and legs using the measured form. This initialization can change the starting shape. See the [sample credits and adaptations](GARMENTS.md).

Separate sleeves, liners, tiers, irregular cutouts, gloves, trouser legs and ambiguous pairs can require author input. A flat glove project was rejected during testing. For these cases use a thin, welded 3D export, or supply explicit placements and seams in a [companion file](GARMENT_ONLY.md). An inferred assembly needs visual inspection. The software cannot reconstruct every CLO design or validate real garment sizing.

## How a live step works

1. The CPU prepares per-particle air loads and local body contact planes. The viewer queues one live step at a time. Changes to the active garment or simulation invalidate stale results.
2. The WebGPU implementation in `src/cloth/drapeGPU.ts` reuses a compute pipeline and buffers. It uploads position history, inverse mass, friction, air loads and contact planes. Each substep integrates gravity and velocity, then solves batches of nonconflicting stretch, stitch and approximate bending constraints with local skin and floor projection.
3. The CPU reads back current and previous positions and edge multipliers. It rejects invalid values, large jumps and moved pins. It finishes posed anchors, dihedral bending, fold contact, optional swept checks, tethers and garment layers. Triangle bounding boxes skip disjoint pairs before detailed intersection tests.
4. The viewer retries detected penetrations and can hold the last clear pose. Check the retry and held-frame counters during motion. Device loss, a four-second timeout, unsupported mesh connectivity or invalid readback switches to the CPU solver. Pin editing and browsers without WebGPU also use CPU stepping.

This is a hybrid solver. Per-frame transfers and CPU collision checks still limit speed. The two paths use different constraint schedules, so their drapes can differ. Discrete contact tests can miss grazing, fast or very thin intersections. A clear body check cannot establish correct stitching, cloth self-contact, physical comfort or CLO accuracy.

## Reproduce the checks

Run from the repository root with a Node version supporting TypeScript type stripping.

```sh
npm test
npm run build
node --test tests/flat-live.test.mjs
node scripts/check-projects.mjs public/clo/catsuit.zpac public/clo/flat-skirt.obj public/wardrobe/flat-dress.obj
```

The project checker accepts additional local paths. The two external ZPRJ cases in the table were tested locally and are excluded from the distribution. The test uses each garment in isolation with a knit preset, self-contact enabled and both 170 cm body forms. Each case settles for six steps and then takes twelve steps toward one walk pose. The checker counts unresolved skin intersections after correction each step and independently tests the final render mesh against the posed body. It exits with a failure on unresolved contact or final overlap.

| File | Panels | Female / male retries | Female / male peak mean strain |
| --- | ---: | ---: | ---: |
| catsuit.zpac | 18 active of 22 | 0 / 0 | 10.95% / 12.11% |
| [3D Garment from Flat Sketch.zprj by MadTinker](https://github.com/MadTinker/clo3d-deep-dive) | 32 | 0 / 0 | 3.97% / 4.04% |
| [feat.zprj by tabjy](https://github.com/tabjy/clo3d-patterns/tree/master/feat) | 11 | 0 / 0 | 4.76% / 6.18% |
| flat-skirt.obj | 4 | 0 / 0 | 3.90% / 3.89% |
| flat-dress.obj | 2 | 0 / 0 | 4.50% / 4.72% |

The CPU checks recorded zero unresolved frames out of 180 and zero final body overlaps across the ten runs. Before filtering inactive panels and adjusting limb placement, the original catsuit project had unresolved body crossings on all 18 steps on each form. MadTinker’s file contains saved 3D geometry despite its title. The flat-only tests use a synthetic PAC without 3D positions, an original dress and four real 2D pattern records selected from the uniform. Use `node scripts/export-skirt.mjs` to reproduce the flat skirt OBJ.

In a desktop browser check before the playback optimizations, the flat dress completed 2,035 GPU frames across a 2,168-frame session that included CPU switching, with zero retries or held frames and a 69.5 ms 95th percentile frame time. A short skirt and sweater run recorded 39 GPU frames out of 41 and a 386 ms 95th percentile, down from 632 ms in an earlier short run. The layered outfit remains slow. These observations depend on the system and scene. They do not establish sustained 30 fps, physical fabric accuracy or Android WebXR performance.

### Original ZPRJ file fingerprints

| Project | SHA-256 |
| --- | --- |
| catsuit | `f4c0b91f3e281f097d1ba84f6478a95e16923e1bea7cdd29fded6ec37d964fa5` |
| feat | `334e857dd87d896d8fadee85b1443fb5ec154033d0ae9f33e6d35382685dc3d7` |
| 3D Garment from Flat Sketch | `736714d27436eb5eafa74c9494baf06710bd38294fcfcfe35593b84d84520501` |
