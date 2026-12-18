# Garment-only imports

In **Import garment**, leave **Auto dress & simulate** enabled. Select the file or choose **Cloth only** next to a sample. The latter extracts the original ZPAC in memory and submits it to the ordinary importer. The project avatar never enters the body or solver. The app uses the current measured mannequin, pose rig and opaque base clothing. Select **Top** or **Bottom** if the automatic choice is wrong. The other piece stays on. A one-piece garment replaces both wardrobe slots.

The importer checks 847 candidate placements around the selected anchor, then runs the cloth solver. It keeps the garment's size. **Restore import position** returns to the imported transform. After changing body measurements, choose **Arrange & simulate** to search again. A held pose means the requested step failed contact checks. Inspect the openings and size before trusting the result.

**Update** — [Live WebGPU, automatic flat patterns and additional project tests](LIVE_GPU.md) covers the current runtime. The initial benchmarks below are historical CPU baselines.

## Tested compatibility

| Input | Result | Limits |
| --- | --- | --- |
| Uniform ZPRJ and extracted ZPAC | 31 saved panels read, 23 simulated | Eight unstitched decorative strips omitted. The sample uses a custom sleeve rotation. |
| Swimsuit ZPRJ and extracted ZPAC | 10 saved panels simulated | High strain on the 170 cm test forms. Use the maps to inspect the fit. |
| ZPRJ wrapper with just a garment pack | Tested with the swimsuit, no avatar | One pack per import. |
| Thin OBJ, GLB, glTF, ZIP | Geometry and local materials, with optional companion file | Export without a body. Explicitly named Avatar, Body and Mannequin nodes are filtered. Merged geometry requires a new export. |
| Flat mesh with explicit 3D coordinates | Tested on synthetic loose panels | Supply placements and seam pairs. Simple layouts can also be assembled automatically. Ambiguous flat layouts need author input. |
| Native 2D panel with a known triangulation | Synthetic PAC tests with and without explicit coordinates | Requires a recognized record layout. No automatic pattern drafting or grading. |
| Newer, encrypted or differently encoded projects | Unverified | Use a thin welded export if a native record is unreadable. |
| Multi-layer coats, wraps, long trains and complex trim | Unverified | Partial order and fold contact only. Inspect every pose. |

See [asset sources and exact sample hashes](GARMENTS.md). See the additional project results linked above for the latest coverage. No CLO version-wide compatibility is implied.

## Optional companion file

Use one file ending in `.fiton.json` alongside the mesh or native garment. The limit is 4 MB. A minimal companion can supply only a header and the properties you know. The values below illustrate syntax. They have no calibration claim.

```json
{
  "version": 1,
  "unit": "m",
  "up": "Y",
  "facing": "front",
  "anchor": "shoulders",
  "fabric": {
    "densityGsm": 180,
    "warp": 0.001,
    "weft": 0.00155,
    "shear": 0.008,
    "bend": 0.000035,
    "friction": 0.46,
    "thicknessMm": 3
  }
}
```

- Use m, cm or mm, Y or Z up, front or back facing, and shoulders, waist or bust. The axis conversion applies to the input mesh. Any explicit placement coordinates are already Y-up metres.
- Density is in g/m². Warp, weft and shear are effective XPBD edge compliance coefficients. Bend uses the solver's hinge stiffness convention. Friction sets the sliding coefficient and thickness controls fold separation. Body contact uses a separate 5 mm allowance. Presets supply unspecified values. Fabric overrides apply to the entire imported piece.
- For exported meshes, open **Pattern & seam map → Download vertex map**. The reference arrays contain welded points in metres, zero-based triangle indices and unpaired boundary edges. The reference block is ignored on import. Use an unreduced mesh when authoring vertex references. A mesh this dense must fit the 6,000-particle budget before adding explicit pattern data.
- Add a `panels` array to the companion. Each entry has a unique string `id`, a list of `vertices`, a matching list of `restMm` pairs and optional `placementM` triples. Set `grainDegrees` relative to the vertical pattern axis and `layer` to an integer from −100 to 100. The wearer is at the origin, standing on the Y=0 floor. Higher layers get outward preference during fold contact.
- Add `"seams": [[[0,1],[3,4,5]]]` to pair two sample boundary chains. Replace these indices with your own. List both chains in matching start-to-end order. Each edge must appear only once. Unequal sampling uses normalized arc length on both sides. Unpaired edges stay open. Hems and cuffs are normally open. The red overlay marks explicit pairs. Leave a small initial gap between vertices to be stitched.
- In recognized native PAC records, `nativePlacementM` can map `pattern-1`, `pattern-2` and so on to arrays of XYZ triples in the original panel vertex order. Numbering follows the recognized triangulated records before simplification. The value count must match the saved pattern. This advanced path needs a known correspondence from the pattern author. The final welded vertex map has different indices.
- Native 2D rest data supplies edge lengths and estimated grain orientation where endpoints share a panel. Simplification across folds can create chords. The solver falls back to the 3D rest length outside a 0.70–1.35 pattern-to-mesh ratio. It records layer and thickness fields where identifiable. The saved thickness is descriptive and separate from the contact setting. The parser does not decode proprietary sewing, complete textile properties or original garment textures.

## Initial CPU validation results

The headless placement tests use the measured 170 cm female and male forms. Each ZPAC case settles for five updates, runs the CPU equivalent of the GPU batch and continues for 36 Fine updates. The test checks all later frames for remaining body crossings, finite positions and the final rendered surface against the body BVH.

| Garment pack | Form | Contact retries | Final mean positive edge strain |
| --- | --- | ---: | ---: |
| Uniform | Female | 0 | 2.48% |
| Uniform | Male | 0 | 2.53% |
| Swimsuit | Female | 0 | 12.81% |
| Swimsuit | Male | 2 | 13.20% |

On the local desktop browser, Fine mode with the 170 cm male form and walking enabled for part of each run yielded the following samples. The optional swept pass was off. Performance depends on hardware and other running work.

| Pack | Frames | Held | Retries | Frame p95 | Initial CPU/GPU maximum coordinate difference |
| --- | ---: | ---: | ---: | ---: | ---: |
| Uniform | 147 | 0 | 0 | 139.0 ms | 0.001 mm |
| Swimsuit | 161 | 0 | 1 | 205.4 ms | 0.000 mm rounded |

These runs missed the 33.3 ms frame budget for 30 fps. The comparison measures agreement between two implementations of the initial batch. It cannot establish agreement with CLO or a physical garment. Report timing percentiles use the last 240 running frames, with counters since the last rebuild or AR transition. Typed array bytes cover direct solver and topology arrays only. The reported lowest point includes all active pieces.

## Reproduce and compare

Run `node --test tests/construction.test.mjs tests/placement.test.mjs` for focused checks, then `npm test` and `npm run build`. Under **Physics → Simulation report**, download the JSON and export the simulated OBJ. To compare with a matching CLO or scanned reference, use both garment meshes in the same floor frame, pose, facing and metres. The exported OBJ includes the viewer root rotation. Register the reference before running the command.

```sh
node scripts/compare-drape.mjs simulated.obj reference.obj report.json measurements.json
```

The last two arguments are optional. Use `{"hemM":0.53,"meanStrain":0.035}` as a format example for measurements. The tool reports sampled point-to-surface distances in both directions, width and depth differences in 5 cm horizontal bands, and lowest-point and strain differences where supplied. Only use the lowest point as a hem measurement for an isolated garment whose hem is its lowest point. Vertex samples are sensitive to tessellation. An identity check on the halter OBJ returned zero error for all 11,808 samples in each direction.

No paired physical reference or Android WebXR device was available for this run. For device qualification use a secure origin on an AR-capable Android device. Place the model on a measured floor, compare the standing height with a marked reference, check a walking sequence, interrupt tracking, pause, resume and exit. Collect the report and thermal/frame observations for each device. No device or fabric calibration is certified here.
