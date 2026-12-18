# Third-party notices

The [MIT license](LICENSE) covers the original application code, procedural animations, documentation and logo. Third-party assets retain their own terms.

| Files or component | Source | Terms |
| --- | --- | --- |
| `public/models/*.glb` | MakeHuman HM08 mesh, rig, weights and body targets | CC0. Derivations and source links are in [model credits](docs/MODELS.md). |
| Wardrobe meshes and textures in `public/wardrobe/`, except `flat-dress.obj` | MakeHuman system assets and MargaretToigo's Dress 01, Shirts 01 and Pants 01 packs | CC0. Original author credits and modifications are in [garment credits](docs/GARMENTS.md). |
| `public/clo/competition_swimsuit.zprj`, `japanese_school_uniform.zprj`, `catsuit.zpac`, `flat-skirt.obj` | [tabjy/clo3d-patterns](https://github.com/tabjy/clo3d-patterns), by tabjy | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The ZPRJ files are unmodified, the catsuit is an extracted garment pack, and the flat skirt is an adapted set of uniform panels. Preserve attribution and share adapted garment data under the same license. See [detailed modifications](docs/GARMENTS.md). |
| `public/wardrobe/flat-dress.obj`, `tests/fixtures/cloth-test-dress.obj` | Original test garments | MIT |
| `public/indigo-motion.mp4` | Finished render made for this project with an earlier motion implementation | The wardrobe and body are CC0. The rendered motion uses Mixamo under Adobe's royalty-free project terms. This is a rendered video. No raw Mixamo animation or character files are included. See [Adobe's FAQ](https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html). |
| React, React DOM, Scheduler, Three.js, three-mesh-bvh, fflate | Their respective package authors | MIT, with the bundled copyright notices |
| meshoptimizer | Its package authors | MIT, with its bundled notice |
| Lucide icons | Lucide and Feather contributors | ISC and MIT, as specified in the package's bundled license |
| Manrope and Bodoni Moda | The font designers named in the Fontsource packages | SIL Open Font License 1.1 |

Builds bundle the full runtime package licenses in `public/THIRD_PARTY_LICENSES.txt`, served alongside the editor. Package versions are pinned by `package-lock.json`. Development dependencies retain the licenses delivered with their packages.

The code license does not relicense CLO example garments, fonts or other third-party material. Users importing their own garments retain responsibility for their rights to those files. This project is independent of CLO Virtual Fashion and Adobe.
