# Importing and simulating CLO garment exports

The garment studio at `/` now runs an actual local cloth solver. Imported meshes are the cloth surface; changing body measurements updates the avatar and its collision geometry without scaling the imported garment to match.

**No project avatar is required.** Choose **Import garment → Cloth only** to run an extracted garment pack on the current mannequin. See [garment-only compatibility, measurements and companion file format](GARMENT_ONLY.md).

## Export from CLO

1. For a mesh export, preserve the intended 3D garment shape. The avatar can be omitted.
2. Export only garment patterns. Exclude avatars, lights, environments and rigid trims.
3. Choose a **Thin**, welded, triangulated mesh. Keep the garment's dressed position.
4. Prefer metres and Y-up. The importer provides unit, scale, translation and rotation controls if needed.
5. Use **OBJ** plus MTL/textures, or **GLB** with embedded resources. Select all sidecar files together, or place the export in a ZIP.
6. Use a coarse mesh with at most 6,000 distinct simulation vertices. Export a coarser particle distance if the importer reports too many vertices.

CLO documents garment-object selection, thin/thick geometry, embedded glTF resources and separate metadata containing pattern, physical and sewing data in its [glTF export guide](https://support.clo3d.com/hc/en-us/articles/360051525034-glTF-2-0-GLTF-GLB-File). This importer reads the exported mesh and appearance, not the separate sewing or fabric metadata.

## Automatic placement

1. Open **Import garment** and use **Try halter OBJ**, **Try uniform**, or your own export. Start with a thin, already sewn, Y-up garment in its dressed shape. The importer suggests an anchor from geometry and position. The search starts automatically unless you turn off Auto dress & simulate.
2. Check the bounding dimensions in centimetres. Correct the units and facing under **Garment placement**. Use **Shoulders** for a sleeved or strapped dress, **Bust** for a strapless dress and **Waist** for a skirt or trousers.
3. To repeat placement manually, choose **Arrange & simulate**. This moves the whole garment to the neutral body, resets the pose and pins, then starts the cloth solver. The selected scale, rotation and rest dimensions stay unchanged. If you edit body measurements, run placement again to update the starting position.
4. Look for **Body clear** once the simulation settles. Inspect the sleeves, neckline, waistband and hem visually. Use **Restore import position** to pause and return to the initial units, position, scale and facing.

The search ranks 847 translations (27 for a recovered two-piece pose) around the chosen anchor on an 8 mm grid. It estimates penetration from the neutral body's front and back surfaces and penalizes drifting away from the anchor. WebGPU computes candidate costs when available. The CPU checks sample scores and the winning score. Missing WebGPU support, a failed dispatch, a four-second timeout or a failed comparison triggers CPU scoring. The browser reports the backend used for placement.

The initial WebGPU batch uses four substeps with CPU comparison. Live WebGPU runs integration and colored XPBD constraints. Final contact checks and specialized constraints run on the CPU. See [live simulation and flat patterns](LIVE_GPU.md). The coarse search can miss contact and cannot thread sleeves, attach loose panels or separate layered skirts. A clear body check describes the current frame only. It does not verify sewing, layer order, self-contact or size suitability. Flat layouts outside the supported classes require explicit panel placement and sewing. Closed meshes need manual placement. For the included native examples, the initial pose includes project-specific adjustments.

## In the browser

- Choose **Bring your own garment** or drop the files into its drop area.
- Review import warnings. Disconnected panels are reported; this application does not infer sewing lines.
- Verify units and placement while paused. Coordinates are measured in metres after unit conversion.
- Choose cotton, silk, denim, stretch knit or woven wool. These presets use estimated material properties.
- Press **Simulate**. Use wind, gravity and quality controls under **Solver & pins**.
- The uppermost band of each connected component is anchored by default. Release all pins for a free fall, or pause and enable **Edit pins on garment** to attach/release a vertex by clicking the cloth.
- Select **Body fit**, **Tension** or **Stretch** above the 3D model. Tap the garment to follow the nearest mesh vertex. Switch to **Fabric** to restore materials.
- Use **Export simulated OBJ** for the current garment shape in metre coordinates.

Imported files are processed locally. External resource URLs are blocked. Local materials should reference the selected sidecar files; embedded GLB is the most portable choice. Draco and Meshopt compressed files need an uncompressed re-export.

## Reading the fit report

- **Body fit** shows signed clearance in millimetres to the padded simulation body. Each garment point queries the closest triangle of the posed skin in world coordinates. A 5 mm allowance is subtracted. A zero gap means contact with this envelope. Red indicates overlap, amber indicates contact, and blue indicates extra space. Gray marks points beyond 25 cm or outside the available body regions.
- **Tension** estimates tensile force per edge in newtons from the final XPBD substep. For each distance constraint the estimate is max(0, −λ) / h², with h in seconds. Compressive multipliers contribute zero. Edge loads vary with mesh density, material preset, solver settings and pins. The color scale saturates at 0.12 N, and numeric values remain uncapped.
- **Stretch** shows positive edge extension as a percentage of rest length. The color scale saturates at 15%. A mesh without pattern data uses its exported state as the stretch reference.
- Vertex readings average incident edges. The table groups vertices by the nearest body region and weights them by their share of rest triangle area. Peak pull is the highest vertex average. Contact and inside are fractions of total garment area estimated at vertices. Contact spans −1 to +2 mm and deeper overlap counts as inside. The report describes the nearest surface, so a skirt may report thigh or calf values without touching the legs.
- Pause to inspect a frame. Repositioning or resizing rebuilds the garment. Run the solver again to see loads. Switching maps preserves the drape. Wardrobe size advice uses the size chart separately. These values cannot establish skin pressure, comfort or real-world fit.

## Native CLO projects

Under **Import garment → Free CLO projects**, choose **Try uniform** or **Try swimsuit**. Both start the solver directly from local ZPRJ data. The download links provide the original files. See [sources and modifications](GARMENTS.md).

The experimental reader supports one garment pack with accessible 3D position and triangle fields. It finds the ZIP directory after the CLO preview, reads ZPAC inside ZPRJ and extracts the saved PAC panels. It can also open compatible ZPAC files directly. The reader estimates seams by matching boundary positions across panels within 3 mm, or 6 mm for the bundled uniform. It skips unsupported records. If the project has no usable draped panels, the importer tries to assemble compatible flat patterns. Native files can therefore import only partially. Some saved pattern coordinates, layers and thickness fields are retained. Compatible single-print garments can use an embedded baked PNG. Seam construction, rigid trim, physical material settings and playback of native animations remain approximate or unavailable. Older or different formats may require a welded export. ZIP archives with an exported mesh and sidecars remain supported.

For a top and trousers saved together, leave **Detect from shape** and **Auto dress & simulate** enabled. If the project contains a recognized saved skeleton and two distinct connected garment surfaces, the reader uses the saved joints to return the sleeves and legs to a neutral pose. The fitting room places each piece separately and uses the measured model for contact. Choose **Top** or **Bottom** to import only that part and keep your other selection. The two-piece preview uses estimated solid colours and adjustable fabric presets. Check the warning for detached details omitted from the reduced mesh.

Ordinary selected files must total 50 MB or less. Larger native ZPRJ files can open if the project has a standard ZIP directory and a single embedded ZPAC garment pack of at most 64 MB. The browser reads that entry directly, skipping the embedded avatar. Encrypted and ZIP64 projects require an export. Native panel data has a 64 MB expansion limit per container and a 250,000-point input limit. The importer attempts to reduce dense meshes for the 6,000 particle solver budget while retaining UVs on exports. Simplification can alter hems and small details. A complex mesh may still need a coarser export.

## Solver implementation

- Fixed 1/60 second simulation steps (wall-clock playback can slow down on dense meshes) with 2, 4 or 6 substeps and five constraint iterations per substep.
- Position-based dynamics with compliant stretch constraints on mesh edges and signed dihedral bending constraints across shared edges.
- Triangle-area-weighted particle masses derived from the selected fabric's surface density.
- Fine mesh mode subdivides long edges toward 15 mm, subject to three passes and a 6,400-particle cap. Shared edges split together across UV and material boundaries. Live mode skips subdivision. Imports with construction data retain their vertex numbering in both modes.
- Fine mode estimates grain by projecting vertical onto the local rest surface. Edge compliance varies with angle to the grain using preset warp, weft and bias ratios. A horizontal panel uses a neutral bias estimate. Explicit grain and fabric overrides are available through the companion file.
- Gravity, damping and air pressure from relative velocity normal to each triangle. Fine mode also applies drag in still air.
- Waist gathering draws three rows of vertices together around the estimated waist. The Oxford shirt cuff control moves the end of each sleeve along its forearm bone. Garment vertices between the constraints remain free to buckle. An imported garment needs cloth near the estimated waist for gathering to work.
- Closest-triangle contact and friction against the morphed, animated avatar. A second triangle intersection pass corrects residual crossings. Long-range constraints limit excessive stretch from anchors.
- Fold contact uses a spatial grid to test particles against nearby nonadjacent faces, distributing friction and separation across the triangle. Close rest seams and hems are exempt. The optional Swept contact control also checks moving edges and faces and adjusts the time step. It uses bounded work and sign changes, so grazing contacts or multiple crossings in one step can still be missed.
- Coincident position welding keeps UV seams together while retaining the render mesh's UVs and materials.
- Pinned particles can follow the avatar's transform; newly added pins capture their current draped location.
- Suitable shared 2D pattern edges supply rest lengths. Other edges use the exported 3D mesh and include any pre-existing stretch.

Contact checks run at discrete frames. If correction fails, the viewer holds the previous clear body and garment pose, slows the next pose change and blocks OBJ export. Without a valid pose, the viewer shows only the garment with a warning. Thin features, coarse faces, fast motion, layered garments and extreme shapes can still intersect. The bending model and fabric presets are not calibrated to CLO's warp/weft, shear, friction or sewing engine. The body uses approximate morph mappings rather than a validated scan or exact circumference reconstruction. These are material limits of the current browser preview.

## Verification

`npm test` covers topology welding, import validation, OBJ/GLB/ZIP parsing, native-file fallback, gravity, aerodynamic deformation, pins, pause/reset and ground/capsule contact. Synthetic parser fixtures live under `tests/fixtures/`. The wardrobe tests use both skinned avatars and all ten garments, plus two real CLO projects from `public/clo/`. Fine-mode studies check waist compression, cuff travel, moving skirt clearance and strain on both bodies. Unit tests cover directional compliance, fold contact and refinement across UV seams.
