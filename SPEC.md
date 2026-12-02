# Local paper figures prototype

## Goal
Automatically extract complete PDF figures when creating a Citation Extended literature note, save portable local images, and expose them to the note template. Verify against local RFD4-Proteina and ProteinMPNN PDFs without changing existing literature notes. Keep real-paper PDFs, personal notes and generated previews out of repository history.

## Out of scope
- Cloud processing, PDF uploads, language-model APIs, and whole-library conversion.
- Distributing a production release or an automatic dependency installer.
- Replacing, reformatting, or refreshing user-written Notes or Annotations.
- Claims of universal figure recognition based only on two test papers.

## Interface
- NEW `src/figures/figure.service.ts`: local extraction/cache interface and template figure records.
- NEW `src/platform/local-figure-extractor.ts`: desktop child-process adapter with argument arrays, timeout, bounded output, canonical output paths, inert Markdown captions, and no shell.
- NEW `src/core/types/figure.ts`: portable figure template records.
- NEW `tools/figures/extract_figures.py`: local PDF input and output directory, JSON manifest on stdout.
- NEW `tools/figures/preview.py`: extract into a staging vault and create a separate preview note; never write input notes.
- NEW `tools/build-figure-prototype.mjs`: repeatable one-shot Rollup build.
- NEW `templates/literature-with-figures.md`: template matching the existing note layout plus a Figures section.
- NEW `pixi.toml`, `pixi.lock`: isolated Python dependencies and verification tasks.
- Extend `src/notes/note.service.ts` with an optional figure preparation dependency; leave existing-note return behaviour intact.
- Extend `src/main.ts` and settings files with opt-in prototype configuration.
- Extend `eslint.config.mjs` and `.gitignore` to exclude the local Pixi environment and generated previews.
- NEW tests under `tests/figures/` and `tests/python/`.
- NEW `docs/figure-prototype.md` and `CHANGELOG.prototype.md`.
- Extend `src/notes/note-lookup-index.ts` and NEW `tests/notes/note-lookup-index.spec.ts` with exact-first lookup of legacy `[@citekey]` identifiers, preserving old notes when filename templates change.
- Extend `tests/figures/local-figure-extractor.spec.ts`, `tests/figures/real-papers.spec.ts` and `tests/python/test_figures.py` for symlink boundaries, inert captions, and render-size limits.
- NEW `tests/figures/literature-template.spec.ts` and extend `tests/notes/note.service.spec.ts` to verify multiline annotation grouping and reverse lookup of wrapped legacy identifiers.
- NEW `docs/security-review.md`: scope, evidence, dependency findings and remaining security limits.
- NEW `output/figure-prototype/`: manifests, images, visual inspection sheets, and independent note previews.

## Behaviour
1. Figure extraction is disabled unless the local extractor is configured.
2. On new-note creation, resolve the first PDF attachment (fall back to exported PDF paths).
3. Extract figures locally, including vector drawing content, with source page and caption where confidently matched.
4. Save images and manifest in a content-addressed directory; reuse a successful cache on repeat runs.
5. Provide `figures` to the template; render ordinary Markdown image links beneath a Figures heading.
6. Preserve the current template when the option is disabled. Extractor failures show a notice and do not prevent ordinary note creation.
7. Existing notes are returned unchanged. An explicit preview command produces a NEW output file and never overwrites the source note.
8. A failed extraction must not replace a previous successful manifest or modify any note.
9. Resolve output paths through existing symlink ancestors before extraction; reject paths outside the canonical vault root. Escape figure captions as Markdown text and reject figure renders above 40 million pixels.
10. Improve the sample and configured template with compact authors, prose abstracts and quote blocks pairing highlights with comments. Use full paper titles for new filenames; find existing `[@citekey]` frontmatter identifiers without renaming or rewriting their notes.

| Edge case | Behaviour |
|---|---|
| Missing/unreadable/encrypted PDF | Clear warning; leave source and notes unchanged |
| No figures | Empty figures list, no broken embeds |
| Caption on following page | Match to preceding figure page if layout supports it |
| Multi-panel/vector figure | Render the complete figure region, not raster fragments |
| Ambiguous layout | Report warning and source page; do not invent a caption |
| Existing output filename | Reuse verified cache or choose a new immutable version |
| Personal text in note | Preserve byte-for-byte; no existing-note rewrite |
| Concurrent edit or extraction | Fail safely or reuse completed cache |

## Verification
- `pixi run pytest`: synthetic vector figures, following-page captions, false figure references, rerun caching, failure isolation, and source-note preservation.
- `npm test -- --runInBand tests/figures tests/notes/note.service.spec.ts`: plugin integration and disabled/failure behaviour.
- `node tools/build-figure-prototype.mjs` and `npm run lint`: compile and repository checks.
- `pixi run python tools/figures/preview.py --cases output/figure-prototype/cases.json`: both real PDFs, local PNGs and separate preview notes.
- Inspect contact sheets and representative full-size figures for both papers.
- Hash both live source notes before/after; hashes must match. Repeat extraction must not duplicate figures or rewrite personal notes.

## Open questions
- Prototype uses caption geometry and PyMuPDF rendering; unfamiliar layouts need additional validation before a production release.
