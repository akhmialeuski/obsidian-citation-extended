# Scoped security and code review

Reviewed on 2026-12-02 against upstream `68d1113370017898951f7b646101b5a08fc1aed0`. This is a source review and regression/dependency check of the figure prototype, not a penetration test or a guarantee about every dependency or every existing plugin feature.

## Data flow and privacy

New-note creation supplies the local PDF attachment path to a separate Python process. That process reads the PDF, finds caption-associated regions, renders PNGs and writes a manifest to a content-addressed vault folder. The adapter validates that manifest and exposes portable image links to Handlebars. It returns existing notes before extraction and checks again before creating a new file.

The added runtime code contains no networking, upload, telemetry, model API or credential-reading calls. The preview's `urllib.parse` import only encodes local link paths. The runtime helper receives the selected PDF path and output path, not the Zotero database, plugin settings or personal note bodies. The independent preview tool reads explicitly supplied notes to create separate local previews.

Images and captions become vault content. Existing vault sync, backups or sharing may therefore copy them according to the user's configuration. Local manifests include an absolute output-directory path; they should be treated as local diagnostic files. Real PDFs, notes, settings, machine paths and generated previews are excluded from the published source changes.

## Protections and hardening

- Execute a configured Python binary and script through `execFile`, with argument arrays and no shell. Shell punctuation in PDF paths stays literal.
- Resolve existing symlink ancestors and reject output paths outside the canonical vault before starting extraction. Validate returned directories and PNG filenames.
- Escape caption Markdown so a PDF caption cannot become an automatic remote image or raw HTML embed through the sample template.
- Limit process runtime to 120 seconds, captured output to 8 MiB, manifest figures to 2,000, and each newly rendered image to 40 million pixels.
- Hash source PDFs and cached PNGs. Refuse edited or incomplete image caches. Stage output before renaming it into place.
- Preserve existing note content. Find legacy `[@citekey]` identifiers when note filename templates change; prefer exact identifiers before wrapped fallbacks.

The adapter now lives in `src/platform/`, matching the repository's host-boundary layout. The notes layer receives a typed provider interface from the composition root and remains independent of Python/process APIs. Settings use the existing Zod schema; rendering uses the existing Handlebars service; the manifest has a runtime Zod check. No npm production dependency or upstream lockfile was changed.

## Dependency checks

- `npm audit --omit=dev --json`: zero reported production vulnerabilities.
- Full `npm audit --json`: 12 reported findings in development dependencies, comprising 11 moderate and one critical. The critical finding concerns `cross-spawn` and Windows batch-file command injection (`GHSA-ghv9-86vm-4v8m`). These upstream development dependencies were unchanged by the prototype. They still need separate maintenance; a clean runtime audit does not remove them.
- OSV query for PyMuPDF 1.28.2: zero reported package vulnerabilities. Only the package name/version was sent for this check. This does not constitute an audit of the bundled native MuPDF code or cover future advisories.

## Remaining limits

The Python process has the user's ordinary filesystem and network permissions. Its isolated dependency environment is not an OS security boundary, and its executable/script paths are trusted configuration. A compromised plugin, replaced helper or native PDF-parser vulnerability can exceed the intended workflow. The path checks do not defend against a malicious local process racing filesystem changes after validation.

The timeout and pixel guard reduce resource risk, but do not bound all native parser memory, total disk usage or aggregate simultaneous extractions. A force-killed process can leave a lock/staging directory requiring inspection before retrying. Caption geometry is heuristic, with two real-paper layouts verified; it is not complete recognition for arbitrary PDFs. Existing annotation/template Markdown remains user-authored rich text and can include links or embeds. PyMuPDF also has its own licence, separate from the plugin's MIT licence.

The appropriate status remains a desktop prototype for local papers, with broader platform/layout testing, dependency maintenance and packaging review needed before a production release.

## Verification

`FIGURE_CASES=output/figure-prototype/cases.json npm test -- --runInBand --silent` covers all existing tests plus real-paper imports, note preservation, concurrent note creation, literal process arguments, symlink escapes, inert captions, legacy note identifiers and template multiline grouping. `pixi run pytest -q` covers image caching, corrupt inputs, HD resolution, edited-asset preservation and oversized-render rejection. `npm run lint`, `npx tsc --noEmit`, `pixi run ruff`, `pixi run mypy` and the one-shot prototype build complete the checks. Local diagnostic outputs are intentionally ignored by git.
