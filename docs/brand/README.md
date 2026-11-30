# Lime accent exploration

Preview direction requested by Daniil on 2026-11-30. The accent is #CCFF00 with #202218 text on primary buttons. Light-theme text links use #445500 for contrast; dark-theme links use the lime accent. Selected options use quieter tinted surfaces to keep the primary export action distinct.

The plugin iframe no longer draws a duplicate title bar or close button. Figma supplies the host title bar. The title bars shown in `lime-preview.png` are preview representations of that host chrome; the content below is the bundled UI. Placeholder frame names are demonstration data and the size remains uncalculated.

Three editable SVG icon concepts, also exported at 512×512 pixels:

1. `icon-compress.svg`: a document with inward arrows, the preferred direction.
2. `icon-lightning.svg`: a document with a lightning bolt, emphasizing speed.
3. `icon-fold.svg`: a folding/narrowing document, a more abstract alternative.

These are proposals, not an assigned Figma Community icon. The development plugin's host icon is still controlled by Figma. All artwork is authored for PDF Light and covered by the project MIT license.

Run `npm run build` followed by `node scripts/preview-brand.mjs` to regenerate the comparison and PNG icon exports.
