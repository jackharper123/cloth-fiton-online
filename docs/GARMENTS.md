# Garment sources and validation

The wardrobe and the native project downloads are separate sets of assets. All are local files. The site sends no body measurements to these sources.

## Ten wardrobe styles

The [MakeHuman asset packs](https://static.makehumancommunity.org/assets/assetpacks.html) supply authored 3D garments. The two dresses come from MargaretToigo’s [Dress 01](https://static.makehumancommunity.org/assets/assetpacks/dress01.html). The Indigo set uses MargaretToigo’s [Shirts 01](https://static.makehumancommunity.org/assets/assetpacks/shirts01.html) and [Pants 01](https://static.makehumancommunity.org/assets/assetpacks/pants01.html) CC0 packs. The other six styles come from the system CC0 archive. See the [MakeHuman asset license, section C](https://github.com/makehumancommunity/makehuman/blob/master/LICENSE.md). Source headers credit Data Collection AB, Joel Palmius and Jonas Hauquier.

| Style          | Source in the CC0 packs              |
| -------------- | ------------------------------------ |
| Fisherman knit | toigo_fisherman_sweater              |
| Wool trousers  | toigo_wool_pants                     |
| Halter dress   | toigo_halter_dress_knee_length       |
| Cami dress     | toigo_camisole_dress_with_full_skirt |
| Crew T-shirt   | male_casualsuit06, upper garment     |
| Oxford shirt   | male_casualsuit03, upper garment     |
| Relaxed jeans  | male_casualsuit03, lower garment     |
| Blue jeans     | female_casualsuit01, lower garment   |
| Pencil skirt   | female_elegantsuit01, lower garment  |
| Denim shorts   | female_casualsuit02, lower garment   |

To reproduce the assets, place the [system archive](https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip) in `.cache/mh-cc0.zip` and [Dress 01 archive](https://files.makehumancommunity.org/asset_packs/dress01/dress01_cc0.zip) in `.cache/dress.zip`. Run `node scripts/prepare-wardrobe.mjs`. The script checks both SHA-256 hashes, separates connected garment pieces, aligns them to a 1.75 m reference body, removes the Oxford shirt's folded inner cuff wall and retains source UVs and image files. Some fabric graphics belong to the source outfits.

For the Indigo set, download the [shirt archive](https://files.makehumancommunity.org/asset_packs/shirts01/shirts01_cc0.zip) and [trouser archive](https://files.makehumancommunity.org/asset_packs/pants01/pants01_cc0.zip) to `.cache/shirts01.zip` and `.cache/pants01.zip`. With both avatar GLBs in place, run `node scripts/prepare-knit.mjs`. It checks the hashes and uses the source fitting weights on both reference bodies to prepare fixed rest meshes with eased hems and waistband. The preparation script restores a missing chest quad, removes a folded fly tab and closes the gap behind it. The tests verify that only the neckline, wrists, waist, hem and ankles remain open. Each piece retains its own UV layout.

The solver uses separate material properties above and below the waist. The untucked hem is kept outside the moving trouser surface with a 4 mm contact target and triangle overlap checks. The same ordered constraint applies to two-piece wardrobe and imported outfits, with the top outside the waistband. It does not handle arbitrary stacking or guarantee a minimum gap. The wardrobe tests run both bodies in live and fine modes, checking the body and garment surfaces through idle, walking, running and arm flexion.

The five sizes are estimated grades of one digital block per style. The size chart is a reference for comparing measurements. No manufacturer patterns, measured fabric specimens or physical fit trials were supplied.

## Native CLO examples

[tabjy’s CLO3D patterns](https://github.com/tabjy/clo3d-patterns/tree/22d0c8aedc5afed6ffc5469ff5ae38522c4765d5) are shared under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Both ZPRJ downloads under `public/clo` are unmodified. The corresponding simplified garment geometry and its draped derivatives are offered under the same license. Preserve attribution and note any further changes if sharing these derivatives.

| Project                                                                                                                                  | SHA-256                                                          | Browser conversion                                                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| [Competition swimsuit](https://github.com/tabjy/clo3d-patterns/tree/22d0c8aedc5afed6ffc5469ff5ae38522c4765d5/competition_swimsuit)       | 3da79d4a9662dcd020a88aaa1c441b21522262977dd61894494dd5d31a99620d | 10 saved panels recovered                                                                                              |
| [Japanese school uniform](https://github.com/tabjy/clo3d-patterns/tree/22d0c8aedc5afed6ffc5469ff5ae38522c4765d5/japanese_school_uniform) | 1653d06e91d0cffcac66515d9d2c1a7a2bf3169f0e01f5362f5a310c364278fa | 31 saved panels recovered. The studio adjusts the sleeves to its A-pose and omits eight unsupported decorative strips. |

The reader uses the saved drape, infers seam connections between nearby panel boundaries, reduces triangle count, centers the garment and applies a replacement material. Native stitches, trims, artwork, material parameters and layer ordering are approximate or omitted. The bundled projects are examples for compatibility testing.

## Verification

Run `npm test`. The wardrobe tests load the actual GLB avatars and OBJ clothes, check triangle crossings through pose changes and independently compare the rendered mesh against the posed avatar at the keyframes. The project tests import each bundled native file and simulate standing and stepping on the default female avatar. Additional cases cover 155 cm avatars, isolated ZPAC input and a dense OBJ export. Those checks cover specific poses and sizes. A clean frame does not certify correct sewing, pressure, comfort, absence of cloth self-intersections, or a physical fit.

## Additional garment samples

[The catsuit by tabjy](https://github.com/tabjy/clo3d-patterns/tree/master/catsuit) is offered under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The public catsuit.zpac is the original nested garment archive extracted from catsuit.zprj, without the outer project. The viewer omits inactive patterns, simplifies the mesh and adjusts the initial sleeve and leg placement. The archive SHA-256 is 354b5092f9fe1d105e68351a1315069700a3a4660d9b4e78da70b6e3b9d7ae0b.

The flat skirt OBJ uses four 2D pattern records from tabjy’s Japanese school uniform above. It retains the same CC BY-SA 4.0 license. Run `node scripts/export-skirt.mjs` to regenerate the separated and simplified XY patterns. The viewer infers joins, gathers and pleat spacing. The A-line flat dress OBJ is an original two-panel test garment created for this app.
