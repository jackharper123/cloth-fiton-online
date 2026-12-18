# Fitting model sources

## Forms

The two local GLBs are derived from the [MakeHuman HM08 mesh](https://github.com/makehumancommunity/makehuman/tree/master/makehuman/data/3dobjs), [default rig and weights](https://github.com/makehumancommunity/makehuman/tree/master/makehuman/data/rigs) and [adult male and female macro targets](https://github.com/makehumancommunity/makehuman/tree/master/makehuman/data/targets/macrodetails). The data files identify these assets as CC0. See the [MakeHuman asset license](https://github.com/makehumancommunity/makehuman/blob/master/makehuman/license.txt).

The conversion script `scripts/build-forms.mjs` takes `base.obj`, `default.mhskel` as `rig.json`, `default_weights.mhw` as `weights.json`, and the two `caucasian-{female,male}-young.target` files as `female.target` and `male.target` under `.cache/`. It selects the body faces, removes helpers, aligns limbs to the garment block, groups skinning weights onto a simplified rig and exports two 1.75 m forms. Base mesh SHA-256 is `8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c`.

The viewer scales the upright form to the entered height. Other measurements drive smooth changes in body proportions. Circumferences are approximations. The two forms and the size chart have no physical calibration.

## Motion

Idle, Walk and Run use original procedural joint curves in `src/cloth/motion.ts`, covered by the application's MIT license. Alternating leg and arm cycles, knee lift, ankle compensation and torso counter-rotation are calculated directly. These motions contain no sampled Mixamo clips or other third-party animation tracks.

The motions play in place, blend transitions and keep the lowest foot at floor height. Sleeve Flex is a separate inspection pose. They are illustrative gait cycles rather than motion capture. Raw Mixamo assets and animation samples are excluded from this public project.

The optional `public/indigo-motion.mp4` is a previously rendered demonstration using the earlier motion implementation. It is a finished video, not an animation asset. Adobe permits rendered film projects under its [Mixamo FAQ](https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html). Live playback uses the original procedural motions described above. Rebuild the video with `scripts/record-indigo.mjs` and `scripts/render-indigo.py` to use the current motions.

## Typography

Manrope and Bodoni Moda are supplied by the Fontsource packages in `package.json`. Each package includes its own font license.
