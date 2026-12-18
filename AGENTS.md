# Cloth Fiton Online agent instructions

This repository contains a free browser garment editor built with React, TypeScript, Vite and Three.js. Read `README.md` and `docs/AI_AGENTS.md` for setup and instructions for users. Follow the user's requested scope and preserve unrelated work.

## Setup and verification

Use Node.js 24 and the committed npm lockfile.

```sh
npm ci
npm run dev
```

Report the actual URL printed by Vite. Local setup needs no account, API key, CLO installation or backend service. The editor opens directly at the local root.

For documentation-only changes, validate affected links, run `git diff --check` and `npm run check`. For application changes, also run `npm test` and `npm run build:pages`. Use focused existing tests while developing and complete the relevant full checks before proposing an application change. Report checks that could not be run and their concrete reason.

## Code map

| Area                               | Entry points                                                                |
| ---------------------------------- | --------------------------------------------------------------------------- |
| Editor controls and state          | `src/Editor.tsx`, `src/model.ts`                                            |
| Three.js scene and simulation loop | `src/ModelViewer.tsx`                                                       |
| Bundled asset URLs                 | `src/assets.ts`                                                             |
| OBJ, glTF, GLB and ZIP import      | `src/cloth/garmentImport.ts`                                                |
| Native CLO data                    | `src/cloth/clo.ts`, `src/cloth/projectArchive.ts`                           |
| Arrangement and flat panels        | `src/cloth/arrange.ts`, `src/cloth/flat.ts`, `src/cloth/construction.ts`    |
| CPU and GPU physics                | `src/cloth/solver.ts`, `src/cloth/drapeGPU.ts`, `src/cloth/placementGPU.ts` |
| Contacts and garment layers        | `src/cloth/surface.ts`, `src/cloth/bodyContact.ts`, `src/cloth/layers.ts`   |
| Original animations                | `src/cloth/motion.ts`                                                       |
| Android floor AR                   | `src/floorAR.ts`                                                            |
| Automated checks and deployment    | `tests/`, `.github/workflows/ci.yml`                                        |

## Implementation conventions

- Keep the single-editor experience and the Cloth Fiton Online name and red/black theme.
- Keep a complete top/bottom or one-piece outfit and opaque base coverage on the mannequin.
- Use `assetUrl()` for bundled assets so local hosting and the GitHub Pages project path both work.
- Preserve the CPU fallback and import validation when changing WebGPU paths or file loaders.
- Use the original procedural idle, walk and run animations. Keep raw third-party animation data out of the public source.
- Preserve local garment processing and explicit model saving. Do not add telemetry, remote uploads or authentication unless the user requests them.
- Describe the solver's measured behavior and actual compatibility. Universal CLO support, physically validated fit, zero clipping for every garment and CLO-equivalent simulation are not established.
- Use existing tests for body contact, layered outfits and both body forms when changing physics. Android AR claims require reporting whether a compatible physical device was actually checked.

## Assets and private files

Read `THIRD_PARTY_NOTICES.md`, `docs/GARMENTS.md` and `docs/MODELS.md` before adding or redistributing assets. Application code is MIT. The bundled CLO examples retain CC BY-SA 4.0 and the fonts and models retain their own terms.

Only publish assets the user has authorized and has rights to share. Keep personal garments, credentials, `.env` files, `.private-assets/`, `.cache/`, `node_modules/` and `dist/` out of commits. Do not inspect private folders or credential stores merely to understand the app. Use only local files the user identifies for a reproduction.

## GitHub workflow

The upstream repository is `jackharper123/cloth-fiton-online`, and `main` requires pull requests and the GitHub Actions `Checks` job. Force pushes and deletion are blocked. No additional reviewer is required for the sole maintainer to merge a passing pull request.

Use a feature branch. Contributors without write access should push to their own fork and open a pull request to upstream `main`. For branches created by Codex, use `codex/`. Create pull requests as drafts unless the user asks otherwise, then follow the user's publication and merge instructions. Do not weaken the repository rules to work around a failed check.
