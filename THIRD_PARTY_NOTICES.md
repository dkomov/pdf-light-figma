# Third-party notices

PDF Light is MIT-licensed. Runtime dependencies are bundled into `dist/ui.html`:

| Package                 | License                                  | Purpose                                                      |
| ----------------------- | ---------------------------------------- | ------------------------------------------------------------ |
| @noble/hashes           | MIT                                      | Local SHA-256 for ICC profile recognition                    |
| pdfjs-dist              | Apache-2.0 plus bundled resource notices | Local PDF parsing, rendering, fonts/CMaps and image decoders |
| pdf-lib                 | MIT                                      | PDF reading, writing and page copying                        |
| @pdf-lib/standard-fonts | MIT                                      | Standard-font metrics used by pdf-lib                        |
| @pdf-lib/upng           | MIT                                      | PNG support used by pdf-lib                                  |
| pako                    | MIT and Zlib                             | Deflate support used by pdf-lib                              |
| tslib                   | 0BSD                                     | TypeScript runtime helpers                                   |
| fflate                  | MIT                                      | ZIP output                                                   |

pdf-lib includes stream-decoder code originating from Mozilla PDF.js and XPDF under Apache-2.0; the source comments are retained in the bundled output. Package license/notice files are included in the release's `licenses/` directory. The lockfile records exact dependency versions.

Design icons and interface assets in `src/assets/` are part of this project's approved PDF Light design and are provided under the project license. No private report pages or third-party client artwork are included in the repository.

Development tools (TypeScript, esbuild, Playwright, tsx and Prettier) are not included as executable dependencies in the release archive. Their package distributions contain their respective licenses.

PDF.js includes standard fonts and image decoder resources with their own notices. The release includes the package license and the `cmaps`, `standard_fonts` and `wasm` license files under `licenses/pdfjs-dist/`. The test-only `@pdf-lib/fontkit` dependency generates embedded-font fixtures and is not shipped in the runtime bundle.
