# Local figure extraction prototype

The prototype adds optional local figure extraction to **new literature note creation**. It reads the PDF attachment path, renders caption-associated vector/raster figure regions, and supplies `figures` to the Handlebars template. There is no cloud service, document upload, OCR model, or background whole-library scan.

## Behaviour and preservation

- Existing literature notes are returned unchanged, before extraction starts.
- A second existing-note check runs after extraction to protect a note created while the extractor was working.
- Extraction failure creates the normal literature note and reports a warning.
- Output is content-addressed using the PDF hash, extractor version, rendering library version and resolution.
- Repeated extraction verifies and reuses images without rewriting them.
- Edited or incomplete caches are refused instead of overwritten.
- The preview tool reads the original note and writes an independent preview. Edited previews are preserved under their existing filename; a new filename is selected.
- Nothing is installed into the user's live vault by building or testing this checkout.

## Setup in a separate test vault

1. Run `pixi install`, `npm ci --ignore-scripts`, then `node tools/build-figure-prototype.mjs` in this checkout. The build helper uses the upstream Rollup configuration, closes the bundle and exits after the one-shot build finishes.
2. Copy `dist/main.js`, `dist/manifest.json` and `dist/styles.css` into the Citation Extended plugin folder in a **test vault**. Keep the Python helper in a permanent location outside the vault, such as this checkout.
3. Enable **Automatically extract paper figures (prototype)** in Citation Extended's Literature notes settings.
4. Set **Figure extractor Python path** to `<checkout>/.pixi/envs/default/bin/python` and **Figure extractor script path** to `<checkout>/tools/figures/extract_figures.py`.
5. Keep **Figure image folder** at `Images/Zotero`.
6. Add the following section at the end of a COPY of the literature-note template:

```handlebars
{{#if figures}}
### Figures

{{#each figures}}
#### {{this.label}}

![{{this.label}}]({{this.imagePath}})

{{this.caption}}

Source PDF page {{this.page}}.

{{/each}}
{{/if}}
```

Creating a new literature note runs extraction automatically. Merely reopening an existing note never changes it. Existing pages can be reviewed using the independent preview command below; the prototype intentionally provides no existing-note overwrite command.

Figures render at 360 DPI by default to retain small labels and vector detail. The helper also accepts `--dpi` from 72 to 600 for explicit exports. Resolution is part of the cache identity, so HD imports create separate images without replacing previous exports or changing existing note links. Raster panels remain limited by the source PDF's embedded image quality; higher DPI cannot recover missing source detail. HD exports use more disk space.

## Local real-paper verification

Create a local JSON cases file (not committed) with records shaped like:

```json
[{"id":"paper-key","pdf":"/absolute/paper.pdf","note":"/absolute/personal-note.md","expectedLabels":["Figure 1"]}]
```

Run:

```sh
pixi run pytest
pixi run ruff
pixi run mypy
FIGURE_CASES=output/figure-prototype/cases.json npm test -- --runInBand tests/figures
pixi run python tools/figures/preview.py --cases output/figure-prototype/cases.json
node tools/build-figure-prototype.mjs
npm run lint
```

The preview creates a local HTML gallery, PNG figures, separate Markdown note previews and a verification report with before/after source-note hashes. No source PDF or note is copied into the repository history.

## Prototype limits

The extractor uses caption text and page geometry. It handles the tested single-column preprints, vector plots, multi-panel figures, supplementary figures, multiple vertically stacked figures, and following-page captions. It does **not** promise complete recognition in arbitrary PDFs. Missing text layers, uncaptioned figures, unusual layouts, multiple side-by-side figures, and captions split into separate text blocks require further work. Unmatched candidates are reported; the helper never invents captions.

The local Python environment is a one-time prerequisite. Packaging it behind an installer is future work. No model download is needed. The current Pixi manifest targets Apple Silicon macOS; other platforms need an additional supported platform and verification.

The original plugin and its MIT licence remain intact. PyMuPDF is a separate local dependency with its own licence; it is not bundled into the plugin build.

## Presentation and security review

The sample template groups each highlight with its personal comment and source-page link, keeps short selections intact, shortens the displayed author line and uses a prose abstract. Set the literature-note title template to `{{title}}` and the note identifier field to `Cite Key` to name new notes after their paper. Existing `[@citekey]` frontmatter identifiers remain discoverable; configuring this does not rename or rewrite existing notes.

The desktop adapter lives in `src/platform/local-figure-extractor.ts`, with the provider contract separate from the notes service. It resolves output paths through existing symlinks, escapes caption Markdown, bounds process output/time and caps individual figure renders at 40 million pixels. See [the scoped security review](security-review.md) for evidence and remaining limits.
