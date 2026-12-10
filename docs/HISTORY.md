# Project history

PDF Light started with a practical design problem: make a Figma-exported report small enough to upload without flattening its typography and vector artwork. The initial work became [PDF Light for macOS](https://github.com/dkomov/pdf-light).

In November 2026, Daniil proposed bringing the same workflow closer to the source: select frames, choose image resolution and path precision, inspect size, export. The UI was designed in Figma with a light theme, a dark theme, and a selection-empty state. The original 300 dpi idea became 288/144/72 ppi to express three screen-oriented image resolutions. Vector choices became original, light and strong optimization.

The interface expanded to nine languages with English as the default. A compact language-code menu was chosen over flags because languages and countries are not interchangeable. Native language names make the menu recognizable without knowing English.

## Decisions in the first implementation

- Preserve Figma's native PDF as the input, rather than flattening each frame to a bitmap or reconstructing it through SVG.
- Optimize inside the iframe because Figma's PDF export API does not provide separate image-resolution/vector-precision settings.
- Compute size by actually preparing the file. Reuse those exact bytes for the download.
- Follow the Figma theme and retain local language preference.
- Keep unsupported encodings at their original quality and disclose this, rather than guessing.
- Start as an MIT-licensed developer preview, with public tests and a separate native acceptance checklist.

This repository is the Figma implementation. The macOS app's native rendering checks and compatibility repairs have not all been ported to the plugin.

## Importing PDFs — December 2026

The next request was to bring existing PDFs back into Figma for editing. This introduced a separate import engine rather than reversing the export optimizer. The first implementation adds local previews and page selection, translates supported PDF drawing operations into native layers, and keeps unsupported pages as images with an explicit report. Font substitution and layout reconstruction limits are exposed rather than hidden.
