# Local paper figures prototype

- Add opt-in figure extraction to new literature-note creation.
- Render at 360 DPI by default and support explicit exports up to 600 DPI, preserving earlier image caches.
- Pass portable figure paths, captions and source pages to Handlebars templates.
- Render complete caption-associated vector/raster regions locally with PyMuPDF.
- Cache successful exports immutably and refuse edited cache replacements.
- Preserve existing literature notes, personal writing and annotations.
- Add independent HTML/Markdown previews and real-paper preservation reports.
- Cover missing/corrupt PDFs, following-page captions, literal process arguments, invalid output paths, repeat runs and concurrent note creation.
- Resolve output folders through symlinks and reject paths outside the vault before starting a process.
- Escape source captions as literal Markdown text and cap individual figure renders at 40 million pixels.
- Keep the desktop extractor in the platform layer and document the scoped security review.
- Pair highlights and personal comments in quote blocks, shorten the visible author line, and render abstracts as prose.
- Recognize legacy `[@citekey]` identifiers when note filenames switch to paper titles.
