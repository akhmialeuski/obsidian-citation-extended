# Local paper figures prototype

- Add opt-in figure extraction to new literature-note creation.
- Render at 360 DPI by default and support explicit exports up to 600 DPI, preserving earlier image caches.
- Pass portable figure paths, captions and source pages to Handlebars templates.
- Render complete caption-associated vector/raster regions locally with PyMuPDF.
- Cache successful exports immutably and refuse edited cache replacements.
- Preserve existing literature notes, personal writing and annotations.
- Add independent HTML/Markdown previews and real-paper preservation reports.
- Cover missing/corrupt PDFs, following-page captions, literal process arguments, invalid output paths, repeat runs and concurrent note creation.
