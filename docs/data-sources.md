# Data Sources

The plugin supports loading bibliography data from multiple sources and formats.

## Supported Formats

| Format              | Extension        | Description                                                                                                                                 |
| ------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **Better CSL JSON** | `.json`          | Standard citation format, fast loading                                                                                                      |
| **Better BibTeX**   | `.bib`           | Rich format with PDF paths, keywords, notes. Slower to parse but more data available                                                        |
| **Hayagriva**       | `.yml` / `.yaml` | YAML-based bibliography format used by [Typst](https://typst.app). Supports basic fields: title, author, date, DOI, URL, parent (container) |
| **Readwise**        | API              | Highlights and documents from Readwise (v2 Export + v3 Reader APIs, loaded together)                                                        |
| **Zotero (Better BibTeX)** | API      | Pulls a Better BibTeX export from a running Zotero, with optional notes and PDF annotations. See [Zotero (Better BibTeX) live connection](#zotero-better-bibtex-live-connection) |
| **Zotero (local API)** | API           | Reads a running Zotero (7+) directly via its built-in local HTTP API (no Better BibTeX, no export file). See [Zotero (local API)](#zotero-local-api-without-better-bibtex) |

### Choosing a Format

**Use CSL-JSON** if you want the fastest load times and don't need PDF file paths or detailed keyword/note data from your reference manager. Most reference managers export this format natively:

- **Zotero:** File → Export Library → CSL JSON
- **Mendeley:** Tools → Export as → CSL-JSON (or use the Mendeley API)
- **Paperpile:** Export → JSON

**Use BibLaTeX** if you need access to richer metadata such as PDF file paths (`file` field), keywords, or annotation notes. This is especially useful if you use Zotero with the [Better BibTeX](https://retorque.re/zotero-better-bibtex/) plugin, which auto-exports a `.bib` file whenever your library changes:

- **Zotero + Better BibTeX:** Right-click collection → Export → Better BibLaTeX → check "Keep updated"
- The exported `.bib` file updates automatically when you add or modify references
- BibLaTeX parsing is slower than CSL-JSON (noticeable on libraries with 5000+ entries)
- A citation key cannot contain `(`, `)`, `%`, `=` or `\`, which Biber does not accept either. An entry with such a key is left out or gets a shortened key, so rename the key in your reference manager. Better BibTeX avoids these characters by default
- Fields must be separated by commas, as BibTeX requires. An entry with a missing comma is left out and reported as a [parse warning](features.md#parse-warnings)

## Source Types

### Local File (default)

Reads from the filesystem using an absolute path or a path relative to the vault root. Uses `chokidar` for file watching on desktop: when the file changes on disk, the library reloads automatically.

**When to use:** Desktop only. Best for auto-exported files from Zotero/Better BibTeX that live outside the vault.

**Example path values:**
- Absolute: `/home/user/Zotero/library.json`
- Windows absolute: `C:\Users\me\Zotero\library.bib`
- Relative to vault: `references/library.json`

### Vault File

Reads from a file inside the Obsidian vault using the Vault API. Uses Obsidian's vault events for change detection.

**When to use:** Mobile (iOS/Android) or when your bibliography file is synced into the vault (e.g. via Obsidian Sync, iCloud, or Dropbox). Also useful if you don't want to rely on filesystem paths.

### Readwise API

Loads highlights and documents directly from the Readwise API. No file export needed -- the plugin fetches data over the network.

**When to use:** If you use Readwise to collect highlights from books, articles, podcasts, or other sources, and want those highlights available as citable entries in Obsidian.

The plugin loads data from both Readwise APIs in parallel and merges the results into a single database:

| API           | What it loads                                              | Citekey format |
| ------------- | ---------------------------------------------------------- | -------------- |
| **v2 Export** | Books with nested highlights from Kindle, Instapaper, etc. | `rw-{id}`      |
| **v3 Reader** | Documents, articles, PDFs saved in Readwise Reader         | `rd-{id}`      |

**Setup:**
1. Go to **Settings** > **Citation Extended** > **Citation databases**
2. Click **Add database**
3. Change the **Database source** dropdown to **Readwise**
4. Enter your API token (get it from [readwise.io/access_token](https://readwise.io/access_token))
5. Click **Validate token** to confirm it works
6. Click **Sync now** to load data

**How it works:**
- Readwise is a regular database source -- you add it the same way you add a BibLaTeX or CSL-JSON database
- Data is fetched on each sync (manual "Sync now", plugin reload, or automatic periodic sync)
- By default, the plugin automatically syncs Readwise data every 30 minutes. You can change the interval in the **Auto-sync interval (minutes)** field on the database card, or set it to `0` to disable automatic sync. Interval changes take effect on the next sync cycle
- The automatic sync timer starts when the plugin loads and stops when the plugin unloads
- Readwise entries appear in the search modal alongside your other databases
- All standard features work: citation insertion, literature note creation, templates

**Resilience:** API requests handle the failure modes the Readwise API documents, without user intervention:

- **Rate limits (HTTP 429):** the plugin waits the server-supplied `Retry-After` interval (both the seconds and HTTP-date forms) and retries automatically, up to 3 times per request.
- **Transient failures (HTTP 5xx, dropped connections):** retried automatically with exponential backoff (1s, 2s, 4s). Client errors such as an invalid token are *not* retried and surface immediately.
- **Pagination:** cursor-paginated responses are followed to the last page, with guards against repeated or malformed cursors, so large libraries load completely.

**Incremental sync:** After the first full download, periodic and manual syncs fetch only the entries updated since the last successful sync (using the Readwise `updatedAfter` API cursor) and merge them into the locally cached set. This makes background syncs fast and cheap even for large libraries. Two consequences to be aware of:

- **Deletions are not detected incrementally.** If you delete a book or document in Readwise, it stays in the library until the next full re-fetch. Run **Citation Extended: Refresh citation database** from the command palette to force a full re-download.
- The sync cursor is stored inside the offline cache file. Deleting the cache file simply causes the next sync to be a full download.

**Field mapping:**

| Readwise field                | Entry field                | Notes                                                      |
| ----------------------------- | -------------------------- | ---------------------------------------------------------- |
| `title`                       | `title`                    |                                                            |
| `readable_title`              | `titleShort`               | Cleaned title (v2 Export books only)                       |
| `author`                      | `authorString`, `author[]` | Parsed into structured authors                             |
| `category`                    | `type`                     | Mapped: books→book, articles→article, tweets→webpage, etc. |
| `source`                      | `source`                   | e.g. `kindle`, `instapaper`, Reader source                 |
| `source_url`                  | `URL`                      | Original source URL                                        |
| `readwise_url` / `unique_url` | `zoteroSelectURI`          | Opens in Readwise Reader app (see note below)              |
| `summary`                     | `abstract`                 |                                                            |
| `asin`                        | `asin`                     | Amazon ASIN (v2 Export books only), not mapped to ISBN     |
| `site_name`                   | `containerTitle`           | Reader (v3), e.g. "The New Yorker"                         |
| `book_tags` / `tags`          | `keywords[]`               |                                                            |
| `document_note` / `notes`     | `documentNote`             | Document-level note (distinct from highlights)             |
| `word_count`                  | `wordCount`                | Reader (v3) entries only                                   |
| `reading_progress`            | `readingProgress`          | Reader (v3), fraction 0..1                                 |
| `location`                    | `readerLocation`           | Reader (v3), new/later/shortlist/archive/feed              |
| `highlights[].text`           | `note`                     | Aggregated with `---` separator (backward-compatible)      |
| `highlights[]`                | `highlights[]`             | Structured per-highlight metadata (see below)              |
| `published_date`              | `issuedDate`               | Reader (v3) entries only                                   |

**Structured highlights:** In addition to the aggregated `note` string, Readwise highlights are exposed through the source-agnostic `annotations` template interface (shared with Zotero PDF annotations): each item has `text`, `comment`, `page`, `pageLabel`, `colorName`, `tags`, `openURI`, and `source: "readwise"`. Iterate with `{{#each annotations}}`. The aggregated `{{note}}` string is still available for backward compatibility.

**Reader child documents:** Highlights and notes you create inside Readwise Reader are stored as child documents. The plugin merges them into their parent document's `highlights` array (rather than discarding them). A child whose parent is outside the synced set is kept as a standalone entry.

**Readwise Reader URLs:** The `zoteroSelectURI` field (used by the "Open in Readwise" action) points to the Readwise Reader app. For v2 Export books, the plugin uses the `unique_url` field (e.g., `https://read.readwise.io/read/01abc123`) when available, falling back to the legacy `readwise_url`. For v3 Reader documents, the URL already points to the Reader app. This means the "Open in Readwise" action opens the item directly in Readwise Reader.

**Searching highlights:** Full-text search indexes the highlight/note text (truncated per entry), so a query that appears only inside a highlight will still find the entry. Title and author matches always rank above highlight-only matches.

**Offline cache:** After each successful sync, Readwise data is cached locally at `.obsidian/plugins/citation-extended/readwise-cache-<id>.json`, one file per Readwise database, keyed by its stable id, so multiple Readwise databases never collide. If the API is unavailable on the next plugin load, the cached data is used as a fallback and a warning is shown. The cache stores the full unfiltered data plus the incremental-sync cursor (`lastSyncAt`) and is overwritten only after a fully successful sync (every Readwise API responds). A partial outage leaves the previous cache intact. Import filters are re-applied when the cache is read, so changing filters always takes effect. Caches written by older plugin versions (a bare entry array) are still readable. The first sync after upgrading is a full download that rewrites the cache in the new format.

### Zotero (Better BibTeX) live connection

Loads the bibliography **directly from a running Zotero** via the [Better BibTeX](https://retorque.re/zotero-better-bibtex/) pull-export endpoint. No manual file export is needed. The plugin fetches the library over the local loopback connection and parses it through the same pipeline as a file source.

**When to use:** You run Zotero with Better BibTeX on the same machine as Obsidian and want the library to stay current without re-exporting a file.

**Requirements:** Zotero must be running with the Better BibTeX extension installed. The connection is local-only (`127.0.0.1`). Nothing leaves your machine.

**Setup:**
1. In Zotero, right-click a library or collection → **Download Better BibTeX export…** and copy the URL. Choose the **Better CSL JSON** (`.json`) or **BibLaTeX** (`.bib`) variant.
2. In plugin settings, add a database and set its **Database source** to **Zotero (Better BibTeX)**.
3. Pick the **Export format** that matches the URL (Better CSL JSON or Better BibTeX), paste the URL into **Better BibTeX export URL**, and click **Test connection** to confirm Zotero answers (it reports the Zotero and BBT versions).

![Database card with the Zotero (Better BibTeX) source](images/settings-zotero-better-bibtex.png)

**Notes:** Enable **Import notes** to append `&exportNotes=true` to the export, so Zotero child notes are included and surfaced via the `{{note}}` template variable.

**PDF annotations:** Enable **Import PDF annotations** to additionally fetch the **native Zotero PDF annotations** (highlights, underlines, comments, image annotations) for every entry via the Better BibTeX JSON-RPC API. Annotations arrive as structured data: text, comment, hex color + palette name, page number, tags, and a `zotero://open-pdf/...?page=N&annotation=KEY` deep link that opens the PDF in Zotero **at the exact annotation**. They are exposed to templates as `{{annotations}}`, `{{attachments}}`, and `{{annotationCount}}` (see [Template Variables](templates/variables.md#annotations-source-agnostic)). The fetch is batched (one JSON-RPC request per 50 entries) and best-effort: if it fails, the library still loads and a warning is reported.

**Auto-sync:** There is no file to watch, so the source can poll Zotero on a configurable **Auto-sync interval (minutes)** (0 = manual only, the default). Use **Sync now** or the **Refresh citation database** command for an immediate fetch.

**Offline cache:** The last successful export, including the annotation payload, is cached at `.obsidian/plugins/citation-extended/zotero-cache-<id>.json`. If Zotero is closed or unreachable on a later load, the cached export is used so the library stays usable (with a warning).

### Zotero (local API) without Better BibTeX

Loads the bibliography from the **native local HTTP API built into Zotero 7 and later** (`http://127.0.0.1:23119/api/`). No Better BibTeX and no file export, just Zotero itself. Because the connection uses only APIs shipped with Zotero, it is the most update-resilient way to connect: nothing breaks when an extension lags behind a new Zotero release.

**When to use:**
- You don't use Better BibTeX (or don't want to depend on it).
- You want a connection that keeps working across Zotero major updates.
- You want group libraries or a single collection without configuring exports.

**Requirements:** Zotero 7 or later running on the same machine, with **Settings → Advanced → "Allow other applications on this computer to communicate with Zotero"** enabled (one checkbox, off by default). The connection is local-only (`127.0.0.1`). Nothing leaves your machine.

**Setup:**
1. In plugin settings, add a database and set its **Database source** to **Zotero (local API)**.
2. Leave the **Zotero API base URL** empty (default `http://127.0.0.1:23119`), or point it at a non-standard port.
3. Optionally set a **Group library ID** (numeric Zotero group id) and/or a **Collection key** to restrict the import.
4. Click **Test connection**. It reports how many items are visible.

![Database card with the Zotero (local API) source](images/settings-zotero-local-api.png)

**Citation keys** resolve in this order:
1. Zotero's **native Citation Key field** (Zotero 7.0.31+, with Better BibTeX keys migrated into it automatically in Zotero 8+). Your existing citekeys keep working.
2. A legacy `Citation Key: xxx` line in the item's **Extra** field (the old Better BibTeX pinning convention).
3. A generated `lastnameYear` fallback (e.g. `smith2023`, deduplicated as `smith2023a`, `smith2023b`, …) for items with no pinned key.

**What you get:** bibliographic metadata, tags (`{{keywords}}`/`{{tags}}`), collection names (`{{collections}}`), attachment paths compatible with the `pdfLink`/`zoteroPdfURI` template helpers, and `{{entry.zotero.key}}` / `{{entry.zotero.dateAdded}}` / `{{entry.zotero.dateModified}}` extras. Enable **Import PDF annotations** to expose structured annotations through `{{annotations}}`, `{{attachments}}`, and `{{annotationCount}}` on Zotero 7+.

**Incremental sync** is available on Zotero 10+ for whole personal and group libraries. A normal sync asks Zotero for items, attachments, and enabled annotations changed since the last successful sync. The plugin reuses unchanged records and uses Zotero's ordered key lists to detect deletions and preserve order. If a key reappears without a corresponding record, for example after restoring a trashed parent, the plugin falls back to a full fetch. Local changes are picked up before they sync to zotero.org. Zotero 7–9 and collection-scoped sources use full fetches.

**Sync controls.** Use **Sync now** for an immediate normal reload of all configured sources. Eligible Zotero libraries use incremental sync. **Refresh citation database** forces a full fetch. Automatic polling uses **Auto-sync interval (minutes)**, with `0` disabling polling.

**Offline cache** uses the last successful compatible snapshot at `.obsidian/plugins/citation-extended/zotero-api-cache-<id>.json` when Zotero is unavailable and reports a warning. An older V2 cache remains usable offline with matching settings at the default API URL. Its endpoint and Zotero instance cannot be verified. The first successful online full fetch upgrades it to V3. A custom API URL requires that online fetch before offline use.

**Better BibTeX vs local API: which live connection?**

| | Better BibTeX live connection | Zotero local API |
|---|---|---|
| Extensions required | Better BibTeX | none |
| Zotero version | 6/7 with BBT | 7+ |
| Citekeys | BBT-managed | native field → Extra → generated |
| Custom BBT citekey formulas | yes | only via native/pinned keys |
| Zotero notes (`{{note}}`) | yes (exportNotes) | no |
| PDF annotation import | optional, via Better BibTeX | optional, via the Local API on Zotero 7+ |
| Collections / group libraries | via export URL | built-in fields |
| Survives Zotero major updates | depends on BBT | yes (built-in API) |

## Multiple Databases

You can configure up to 20 databases in settings. All entries are loaded and merged into a single searchable library.

### Duplicate Handling

Every search result shows the name of its database before the citekey, for example `Personal Library:smith2023`. When the same citekey appears in multiple databases:

- Both entries are preserved in the library, and the search modal lists each of them with its own database prefix
- Internally, each duplicate receives a **composite citekey** in the format `citekey@<database-id>`, where `<database-id>` is a stable auto-generated identifier (e.g. `smith2023@db-1711234567-a1b2`). This composite citekey is used for literature note filenames and wiki-links
- Because the composite citekey uses the internal database id (not the display name), **renaming a database does not break existing literature notes or links**

> **Upgrading from an earlier version:** If you previously used multiple databases with overlapping citekeys, the composite citekey format has changed from `citekey@DatabaseName` to `citekey@<database-id>`. Literature note filenames and wiki-links that used the old format need to be updated manually. **Single-database setups are not affected.** Multi-database setups without overlapping citekeys are also not affected.

No entry overrides another. The note you open or the citation you insert comes from the entry you pick in the search modal, so the database prefix is how you choose between the two copies.

![Search modal listing two references that exist in both the Library and the Lab databases](images/search-modal-duplicates.png)

### Hayagriva (YAML)

YAML-based bibliography format designed for [Typst](https://typst.app). Each top-level key is a citekey, with fields indented below it.

**Example `.yml` file:**
```yaml
smith2023:
  type: article
  title: Attention Is All You Need
  author:
    - John Smith
    - Jane Doe
  date: 2023-06-15
  url: https://example.com
  doi: 10.1234/test
  parent:
    title: Nature
    publisher: Springer

jones2022:
  type: book
  title: Machine Learning Basics
  author:
    - Bob Jones
  date: 2022
```

**When to use:** If you use Typst as your typesetting system and already maintain a Hayagriva bibliography. The plugin uses a built-in YAML parser for common Hayagriva fields. Complex nested structures may need a dedicated YAML library in future versions.

## Coming Soon

- **Generic HTTP/Network sources**: fetch a bibliography from an arbitrary URL (the Zotero/Better BibTeX live connection above already covers the local-Zotero case)
