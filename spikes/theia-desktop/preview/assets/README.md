# Iron & Ember assets

The scene, three item icons and the bronze border were generated for Goblinator with the built-in ImageGen tool. FFmpeg prepared the images at their bundled sizes and converted the compass to a Windows icon. The border and item images retain transparent pixels.

| File | Use |
| --- | --- |
| `ember-pass.jpg` | Live View scene backdrop |
| `bronze-frame.png` | Resizable border for the preview frame |
| `compass.png` and `addon-studio.ico` | Workbench and Live View mark, plus the packaged Windows app icon |
| `parchment.png` | Workspace explorer icon |
| `crest.png` | Selected-frame inspector decal |
| `Cinzel.ttf` | Serif headings and preview frame labels |

Cinzel is by the Cinzel Project Authors under the SIL Open Font License 1.1. The font and license are bundled locally. [Upstream font](https://github.com/google/fonts/tree/main/ofl/cinzel) · [Bundled license](Cinzel-OFL.txt)

## ImageGen prompts

### Mountain pass

```text
Use case: illustration-story. Asset type: original fantasy landscape matte painting for a desktop IDE's live addon preview canvas, 3:2 landscape. Primary request: a dark hand-painted high-fantasy mountain passage with tall slate and blue rocks, a distant arched dwarf-built stone bridge and warm torch pinpoints, cloudy teal and indigo atmosphere, faint cyan magic in the far distance. It should feel like a rich classic fantasy game environment at twilight. Composition: sculpted dark rocks at left and right edges, distant architectural silhouettes below the horizon, soft atmospheric silhouette behind the central third to leave room for a separate UI overlay. Rendered as quality environment concept art with tangible rock texture and soft depth. Dark atmospheric low-key values with warm amber highlights, dusty copper and midnight blue. No text, no characters, no logos, no frames or GUI, original world and architecture.
```

### Item icon atlas

```text
Use case: stylized-concept. Asset type: one horizontal three-cell transparent raster sprite atlas for a dark fantasy development app. Three separate distinct centered 3D game-item inventory icons of equal scale in one row, on genuinely transparent background with wide clear gutters. Left cell: compact circular antique bronze compass emblem with a four-point icy blue crystal mounted in its middle. Middle cell: folded warm ivory parchment with tiny abstract lines and a blue wax seal, front view. Right cell: small shield-shaped sculpted bronze corner crest decorated by a diamond and symmetrical short flourishes. All have clean silhouette, crisp details, hand-painted old fantasy inventory art style, burnished aged brass edges, restrained cyan, honest transparent alpha, 3:1 composition, icon centers exactly at one-sixth, one-half, and five-sixths of image width, each entirely inside its third with abundant padding. No text, no letters, no logo, no black backdrop, no fake checkerboard, no UI panel or grid lines.
```

### Bronze border

```text
Use case: stylized-concept. Asset type: transparent UI border image for an original dark fantasy desktop interface, to be used as a nine-slice resizable picture frame. Square orthographic composition, perfectly axis-aligned and symmetric. Four slim straight mottled aged bronze rails, subtle embossed braided relief, soft brass highlights, diamond-shaped beveled small riveted corner ornaments. Rail runs edge-to-edge between corners. Outer edge within 12px of all edges and each ornament fits within the outer 13 percent from both edges. Large entirely transparent square center, at least 73 percent of the image width and height. Nothing inside frame. Match a hand-illustrated classic fantasy inventory window, not a painting frame, with dark brushed iron behind brass linework. No outside shadow, no dangling ornament, no hero crest on middle of rails, no lettering or logo, no background image, genuinely transparent alpha.
```
