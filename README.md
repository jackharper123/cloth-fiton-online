# Cloth Fiton Online · Free 3D Cloth Simulation

**A free, open-source virtual fitting room and garment simulation editor that runs in your browser.**

[Launch the free editor](https://jackharper123.github.io/cloth-fiton-online/) · [Set up with an AI agent](docs/AI_AGENTS.md) · [CLO 3D import guide](docs/CLO_IMPORT.md) · [Report a bug](https://github.com/jackharper123/cloth-fiton-online/issues/new/choose) · [Contribute](CONTRIBUTING.md)

[![Build and tests](https://github.com/jackharper123/cloth-fiton-online/actions/workflows/ci.yml/badge.svg)](https://github.com/jackharper123/cloth-fiton-online/actions/workflows/ci.yml)
[![Code license MIT](https://img.shields.io/badge/code_license-MIT-red.svg)](LICENSE)

Import compatible **CLO 3D ZPRJ/ZPAC projects**, OBJ, GLB, glTF or ZIP garment exports. Adjust a male or female model using body measurements, simulate the cloth, inspect fit and tension, and place the dressed model on a real floor using Android WebXR AR.

The editor combines React, TypeScript, Three.js, an XPBD cloth solver and optional WebGPU acceleration. It opens directly into the workspace and requires no account. Imported garments stay in browser memory. Measurements are saved locally only when you choose **Save model**.

| Capability        | Included                                                                                  |
| ----------------- | ----------------------------------------------------------------------------------------- |
| Garment import    | Compatible saved CLO 3D panels, garment-only projects, OBJ, GLB, glTF and ZIP exports     |
| Virtual fitting   | Eight body measurements, two body forms and complete top/bottom or one-piece outfits      |
| Cloth simulation  | Gravity, stretch, bending, wind, pins and body contact, with GPU support and CPU fallback |
| Fit inspection    | Body clearance, tension and stretch views, plus a fit report                              |
| Animation         | Original idle, walk and run cycles, plus standing and sleeve inspection                   |
| Augmented reality | Life-size floor placement in compatible Android WebXR browsers                            |
| Local export      | Saved model JSON and simulated garment OBJ                                                |

**Compatibility has limits.** This is a browser fitting preview with approximate body shapes, materials and collisions. Arbitrary CLO projects and flat-pattern reconstruction are not universally supported. It has no demonstrated parity with CLO's simulation engine or physical fit validation. See [supported inputs and limits](docs/CLO_IMPORT.md).

## Run

```sh
git clone https://github.com/jackharper123/cloth-fiton-online.git
cd cloth-fiton-online
npm ci
npm run dev
```

Use **Node.js 24**. Open the local URL printed by Vite. `/` opens the garment editor directly. Body measurements, appearance, wardrobe, CLO imports, simulation, fit inspection and AR are all available in this workspace. Old page URLs open the same editor and keep any query parameters.

```sh
npm run build
npm run check
npm test
npm run preview
```

## Use your AI coding agent

Open your coding agent in the directory where you want the project. It needs access to your terminal and project files. Give it this prompt.

```text
Get Cloth Fiton Online running locally for me.
The source is https://github.com/jackharper123/cloth-fiton-online.
Clone the repository, or reuse my existing checkout without overwriting my work.
Read README.md and AGENTS.md. Check that Git, Node.js 24 and npm are available.
Run npm ci, then npm run dev. Verify that the garment editor loads,
and show me the actual local URL. Keep my garments and measurements local.
Local setup does not require a GitHub login, CLO installation or API key.
Do not publish files or create cloud resources as part of local setup.
```

The [AI agent guide](docs/AI_AGENTS.md) includes prompts for making changes and diagnosing garment imports, a map of the code, verification commands and the fork/pull-request workflow. The root [AGENTS.md](AGENTS.md) gives coding agents project-specific instructions. Ask your agent to read it explicitly if your tool does not load it automatically.

## Project layout

- `src/` contains the editor, garment importer, cloth solver and AR controls.
- `public/` contains the models, wardrobe, CLO examples and assets used by the editor.
- `tests/` contains the automated checks and their fixtures.
- `scripts/` contains optional asset preparation and simulation validation tools.
- `docs/` contains import instructions, technical notes and asset credits.

The editor runs using the bundled assets. Optional preparation tools use `.cache/` for downloaded source archives and temporary output. Create that directory when rebuilding assets. Temporary files, build output and development attachments are excluded from version control.

## Free hosting and contributions

GitHub Actions checks pull requests and deploys successful `main` builds to [GitHub Pages](https://jackharper123.github.io/cloth-fiton-online/). Run `npm run build:pages` to build for the repository's `/cloth-fiton-online/` path. For another repository name or a custom domain, update `vite.config.ts` and the canonical URLs in `index.html`, `public/sitemap.xml` and `public/robots.txt`.

The repository uses pull requests, required CI checks, blocked force pushes and protected branch deletion for `main`. Asset licensing and publication checks also run in CI. See [contribution instructions](CONTRIBUTING.md) and [the security policy](SECURITY.md).

## Complete outfits

The fitting room opens with a knit top and wool trousers. **Top + bottom** keeps both garments selected. A **One piece** dress covers both areas by itself. Changing tops preserves the bottom and vice versa. The model has an opaque fitted base layer over its torso and hips in every view. Saved single garments from older sessions receive a matching wardrobe piece automatically.

Under **Import garment**, use **Import as** to specify a top, bottom or one-piece outfit before choosing files. For two imports, load each garment separately. **Edit top** and **Edit bottom** switch between the placement controls. Restoring an imported piece brings back its wardrobe replacement. Saving the model keeps built-in choices and measurements. Uploaded files only live in the current session.

## Automatic placement

Open [the fitting room](http://127.0.0.1:5174/), select **Import garment**, then **Cloth only** next to either free project. The app extracts the garment pack without the avatar, searches for a placement on your measured mannequin and starts simulation. Choose **Try flat dress** for a two-piece pattern, **Try flat skirt** for curved panels or **Try catsuit** for a native garment without an avatar. WebGPU runs live integration, stretch, seam and local contact steps on supported browsers. The CPU checks body and layer intersections and provides a full fallback. See [garment-only imports, companion format and measured performance](docs/GARMENT_ONLY.md), the [import guide](docs/CLO_IMPORT.md#automatic-placement) and the [development plan](docs/SIMULATION_PLAN.md).

## Indigo outfit demo

Open `/?look=indigo` to inspect the sweater and trousers on a white form or `/?demo=indigo` to start the motion loop. You can also choose **Play demo** in the wardrobe. Choose **Stand** to inspect the drape, drag to orbit and use the fit and strain views to inspect contact and stretch. The loop follows simulation time, so it takes longer on slower devices.

**Watch recording** opens a [six-second MP4](public/indigo-motion.mp4) that plays at 30 fps. This previously rendered Blender video uses the earlier motion implementation on the default 170 cm female form at size M. Live playback now uses original procedural motion. Rebuild the simulation cache with `node scripts/record-indigo.mjs`, then use `blender -b --factory-startup --python-exit-code 1 --python scripts/render-indigo.py` (Blender 5.1). The video contains every second 60 Hz physics frame. Live controls always run a fresh simulation.

The two pieces run together in one solver. Try changing the knit and trouser fabric independently. Their approximate properties and the five size grades are for visual comparisons. See [garment sources and limits](docs/GARMENTS.md).

## Included

- A single garment editor at `/`, with body and garment controls alongside the live 3D view.
- A custom wordmark and local webfonts.
- Eight body measurements, metric/imperial controls, body type and skin tone.
- Two rigged bodies with measurement morphs, ten wardrobe styles, size grading, color overrides, moving poses and fit maps.
- Actual time-stepped cloth dynamics: gravity, compliant edge stretch and bending, aerodynamic wind, body/ground contact, optional point-to-triangle fold contact, editable pins, pause and reset.
- OBJ, GLB, glTF and ZIP garment import. OBJ supports local MTL/textures; GLB keeps its embedded appearance. The experimental native reader also loads compatible saved 3D panels from ZPRJ and ZPAC files.
- Cloth placement and units, five approximate fabric presets, live strain visualization, simulation timings, and exported simulated OBJ snapshots in metres.
- Save/restore in local storage, JSON export, and reset.
- Responsive mobile controls and keyboard-accessible forms.

## Body fit and tension

In the [fitting room](http://127.0.0.1:5174/), choose **Body fit** for estimated clearance, **Tension** for pulling force per mesh edge or **Stretch** for percentage extension. Tap the garment to follow a point, or open **Fit report** for area averages. **Fabric** restores the material. For imports, leave Auto dress & simulate enabled to measure loads. See [measurement definitions and limits](docs/CLO_IMPORT.md#reading-the-fit-report).

## Android AR

In the fitting room choose **View in AR**, aim at the floor, then choose **Place model**. The regular garment studio, motion controls and local cloth solver share the AR scene. The selected height sets the standing model scale. Walk and Run play in place. New sessions use Live mesh detail and two substeps. The FPS counter under Cloth simulation measures accepted updates. Fine detail and additional substeps remain available in Physics. See [playback settings and benchmark results](docs/LIVE_GPU.md#playback-speed).

See the [Android connection and test guide](docs/ANDROID_AR.md) for HTTPS, local USB forwarding, device requirements and limitations.

## Inspecting folds

Open **Drape studies** in the fitting room. **Gather** contracts three elastic rows on a halter dress. **Sleeves** pushes up the Oxford shirt cuffs and bends both elbows. **Flow** starts a walk in a lightweight dress with a breeze. Each loads a garment and resets the current simulation. Use **Arm**, **Waist**, **Skirt** and **Full** to change the view without changing the garment.

Under **Physics**, choose **Fine** for directional stretch and a denser mesh, or **Live** for the original simulation mesh. Changing detail clears custom pins. Adjust **Waist gather**, **Push up cuffs** on the Oxford shirt, **Bend stiffness**, wind and fold contact. Fine mode takes more time per frame. The studies and physics controls are temporary, even if you save body measurements and garment selection.

## CLO exports and cloth simulation

Open `/`, find **Bring your own garment**, and choose the garment export plus any local material/texture files. Imports start paused so you can adjust units, scale and placement before pressing **Simulate**. **Try halter OBJ** exercises the complete importer with an authored example.

Use CLO's **Thin**, welded, triangulated garment export with the avatar excluded. Prefer metres and Y-up. The import budget is **6,000 welded particles**, 60,000 faces and 50 MB of selected/expanded mesh assets. Large ZPRJ projects can load a single embedded garment pack of up to 64 MB directly, skipping the avatar. Compatible posed top-and-trouser sets import as two layers with **Detect from shape**. Coarse exports are much faster. Imported geometry keeps its dimensions when body measurements change; it is not automatically resized to the avatar.

See [CLO import guide and solver details](docs/CLO_IMPORT.md). Open **Import garment → Free CLO projects** to simulate the uniform and swimsuit or download the original files. See [garment credits, changes and verification](docs/GARMENTS.md).

Imported files remain in browser memory and must be selected again after reloading. Model measurements still persist through **Save model**. **Export simulated OBJ** saves the current draped geometry, not sewing instructions, textures or a CLO project.

## Scope

The fitting room uses two MakeHuman-based forms shaped from the entered measurements and a custom browser cloth solver.

The solver estimates cloth deformation and edge strain. Its body shapes, fabric presets and collisions are approximate. Fit predictions have no physical validation or demonstrated parity with CLO. Full CLO project round-tripping, general sewing inference for arbitrary flat patterns, CLO material metadata and calibrated anisotropic fabric behavior are not implemented.

See [model and motion sources](docs/MODELS.md) for the mannequin, motion and font credits.

## License and credits

Original application code and procedural animations are available under the [MIT license](LICENSE), including personal and commercial use with the license notice preserved. The bundled CLO examples remain **CC BY-SA 4.0**, and the MakeHuman assets and fonts retain their original terms. Read [third-party notices](THIRD_PARTY_NOTICES.md) before redistributing assets.

This independent project is not affiliated with CLO Virtual Fashion or Adobe. If the editor helps your work, a GitHub star, a useful bug report or a contribution helps others discover and improve it.
