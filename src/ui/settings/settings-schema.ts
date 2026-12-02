import { z } from 'zod';
import { DATABASE_FORMATS, DatabaseType } from '../../core/types/database';
import {
  NOTE_UPDATE_MODES,
  DEFAULT_NOTE_UPDATE_MODE,
  UPDATE_CONFIRMATION_MODES,
  DEFAULT_UPDATE_CONFIRMATION,
} from '../../core/sync/note-update-mode';

// The legacy single-database export settings describe a FILE export — the
// API-backed formats (Readwise, Zotero local API) are only meaningful inside
// `databases[]`. An out-of-range legacy value degrades to CSL JSON via
// `.catch` instead of failing the whole settings parse.
const FILE_DATABASE_FORMAT_ENUM = [
  DATABASE_FORMATS.CslJson,
  DATABASE_FORMATS.BibLaTeX,
  DATABASE_FORMATS.Hayagriva,
] as [DatabaseType, ...DatabaseType[]];

export const CITATION_STYLE_PRESET_OPTIONS = [
  'custom',
  'textcite',
  'parencite',
  'citekey',
] as const;

export type CitationStylePreset =
  (typeof CITATION_STYLE_PRESET_OPTIONS)[number];

/** Maps each non-custom preset to its primary and alternative templates. */
export const CITATION_STYLE_PRESETS: Record<
  Exclude<CitationStylePreset, 'custom'>,
  { primary: string; alternative: string }
> = {
  textcite: {
    primary: '{{authorString}} ({{year}})',
    alternative: '[@{{citekey}}]',
  },
  parencite: {
    primary: '({{authorString}}, {{year}})',
    alternative: '[@{{citekey}}]',
  },
  citekey: {
    primary: '[@{{citekey}}]',
    alternative: '@{{citekey}}',
  },
};

// `window.setInterval` overflows beyond ~2^31 ms (~24.8 days / ~35791 minutes),
// wrapping around to fire immediately. Cap the configurable interval well below
// that at one week. 0 disables periodic polling.
export const READWISE_SYNC_INTERVAL_MIN_MINUTES = 0;
export const READWISE_SYNC_INTERVAL_MAX_MINUTES = 60 * 24 * 7; // 10080 = 1 week
export const READWISE_SYNC_INTERVAL_DEFAULT_MINUTES = 30;

// Minimum allowed value for the per-database "minimum highlights" import filter.
export const READWISE_FILTER_MIN_HIGHLIGHTS = 0;

// Max seconds to wait for all databases to load + parse before aborting. Shared
// by the Zod schema (validation) and the settings UI (clamp + input bounds) so
// there is a single source of truth for the range.
export const LIBRARY_LOAD_TIMEOUT_MIN_SECONDS = 5;
export const LIBRARY_LOAD_TIMEOUT_MAX_SECONDS = 600;
export const LIBRARY_LOAD_TIMEOUT_DEFAULT_SECONDS = 30;

/**
 * Resolve the configured Readwise sync interval (minutes) to milliseconds for
 * `setInterval`, clamped to the valid range. Returns `undefined` when polling
 * is disabled (interval at/below the minimum). Single home for the bound + ms
 * conversion shared by main.ts (read time) and the settings UI.
 */
export function resolveSyncIntervalMs(minutes: number): number | undefined {
  if (minutes <= READWISE_SYNC_INTERVAL_MIN_MINUTES) return undefined;
  return Math.min(minutes, READWISE_SYNC_INTERVAL_MAX_MINUTES) * 60_000;
}

// Top-level enum fields carry `.catch(<default>)`: one stale or unknown value
// (older build, hand-edited data.json) must clamp to its default instead of
// failing the whole safeParse — which would discard EVERY other user setting.

/** One configured database (see {@link quarantineInvalidDatabases}). */
const DatabaseConfigSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  // `type` is a plain string, not the known-format enum: a database written by
  // a NEWER plugin build may carry a `type` this version does not recognize.
  // Rejecting it would drop the element (quarantine) and the next save would
  // persist the loss — permanently destroying the user's source config on a
  // downgrade. Kept verbatim so it round-trips; an unrecognized type simply
  // fails loudly at load time (reported as a source error) instead.
  type: z.string().min(1),
  path: z.string(),
  sourceType: z.string().optional(),
  // Per-source-kind remembered connection strings (see DatabaseConfig).
  sourcePaths: z.record(z.string(), z.string()).optional(),
  // Readwise-only client-side import filters (optional, backward-compat).
  readwiseFilters: z
    .object({
      categories: z.array(z.string()).optional(),
      tags: z.array(z.string()).optional(),
      minHighlights: z.number().min(READWISE_FILTER_MIN_HIGHLIGHTS).optional(),
      readerLocations: z.array(z.string()).optional(),
    })
    .optional(),
  // Zotero-only: include Zotero child notes in the pull export.
  zoteroExportNotes: z.boolean().optional(),
  // Zotero-only: fetch native PDF annotations via BBT JSON-RPC.
  zoteroImportAnnotations: z.boolean().optional(),
  // Zotero local API only: group library id ('' = personal library).
  zoteroApiGroupId: z.string().optional(),
  // Zotero local API only: collection key ('' = whole library).
  zoteroApiCollection: z.string().optional(),
});

/**
 * Build a preprocessor that drops invalid elements of a settings array before
 * the array parse, instead of letting ONE bad element (an unknown `type` from a
 * newer build, a hand-edit) fail the whole settings parse — the caller would
 * then fall back to raw, unvalidated settings, losing every schema protection
 * for every field.
 */
function quarantineInvalidElements(
  key: string,
  elementSchema: z.ZodType,
): (value: unknown) => unknown {
  return (value) => {
    if (value === undefined) return value; // let `.default([])` apply
    if (!Array.isArray(value)) {
      console.warn(
        `Citations: settings key "${key}" is not an array — ignoring it.`,
      );
      return [];
    }
    const elements: unknown[] = value;
    return elements.filter((element, index) => {
      const result = elementSchema.safeParse(element);
      if (!result.success) {
        console.warn(
          `Citations: dropping invalid "${key}" element at index ${index}:`,
          result.error.issues[0]?.message ?? 'unknown issue',
        );
      }
      return result.success;
    });
  };
}

/** One saved fragment profile, see `src/domain/fragment-profile.ts`. */
const FragmentProfileSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  template: z.string(),
});

export const SettingsSchema = z.object({
  citationExportPath: z.string(),
  citationExportFormat: z
    .enum(FILE_DATABASE_FORMAT_ENUM)
    .catch(DATABASE_FORMATS.CslJson),
  literatureNoteTitleTemplate: z.string().min(1),
  literatureNoteFolder: z.string(),
  // Legacy: kept for migration. New installs use only the path field.
  literatureNoteContentTemplate: z.string().optional().default(''),
  literatureNoteContentTemplatePath: z.string().default(''),
  citationStylePreset: z
    .enum(CITATION_STYLE_PRESET_OPTIONS)
    .default('custom')
    .catch('custom'),
  markdownCitationTemplate: z.string().min(1),
  alternativeMarkdownCitationTemplate: z.string().min(1),
  // Reference list sorting
  referenceListSortOrder: z
    .enum(['default', 'year-desc', 'year-asc', 'author-asc'])
    .default('default')
    .catch('default'),
  // Character used to replace disallowed filename characters during sanitization.
  // Must not itself contain any disallowed filename characters or forward slashes.
  filenameSanitizationReplacement: z
    .string()
    .max(5)
    .refine((s) => !/[*"\\/<>:|?]/.test(s), {
      message:
        'Replacement must not contain illegal filename characters (* " \\ / < > : | ?)',
    })
    .default('_'),
  autoCreateNoteOnCitation: z.boolean().default(false),
  // How "Update literature note(s)" treats existing notes: smart sync
  // (callout blocks + 3-way merge), frontmatter-only, or full overwrite.
  // `.catch` also migrates the pre-release `preserve` mode (persist-marker
  // model) to its successor `sync`, which is the default.
  noteUpdateMode: z
    .enum(NOTE_UPDATE_MODES)
    .default(DEFAULT_NOTE_UPDATE_MODE)
    .catch(DEFAULT_NOTE_UPDATE_MODE),
  // When the diff review dialog is required before writing an update.
  updateConfirmation: z
    .enum(UPDATE_CONFIRMATION_MODES)
    .default(DEFAULT_UPDATE_CONFIRMATION)
    .catch(DEFAULT_UPDATE_CONFIRMATION),
  literatureNoteLinkDisplayTemplate: z.string().default(''),
  // Inline editor autocomplete: when enabled, typing `@`/`[@` shows a citekey
  // suggestion popover backed by the same search index as the search modal.
  enableInlineSuggestions: z.boolean().default(true),
  // Handlebars template used to render each reference in the "References"
  // sidebar view for the active note.
  bibliographyEntryTemplate: z
    .string()
    .default('{{authorString}}{{#if year}} ({{year}}){{/if}}. {{title}}.'),
  // Multi-source configuration. Invalid elements are quarantined (dropped
  // with a warning) rather than failing the whole settings parse.
  databases: z.preprocess(
    quarantineInvalidElements('databases', DatabaseConfigSchema),
    z.array(DatabaseConfigSchema).default([]),
  ),
  disableAutomaticNoteCreation: z.boolean().default(false),
  // Template profiles for type-specific note templates
  templateProfiles: z
    .array(
      z.object({
        id: z.string(),
        noteKind: z.string(),
        entryTypes: z.array(z.string()),
        titleTemplate: z.string(),
        contentTemplatePath: z.string(),
      }),
    )
    .default([]),
  // Fragment profiles for the "Insert or replace with template output" dialog.
  // Invalid elements are quarantined like `databases`.
  fragmentProfiles: z.preprocess(
    quarantineInvalidElements('fragmentProfiles', FragmentProfileSchema),
    z.array(FragmentProfileSchema).default([]),
  ),
  // Note identifier (frontmatter-based lookup).
  // When set, the plugin scans vault notes for a matching frontmatter field
  // as a last-resort fallback when filename-based lookup fails.
  noteIdentifierField: z.string().default(''),
  readwiseLastSyncDate: z.string().default(''),
  readwiseSyncIntervalMinutes: z
    .number()
    .min(READWISE_SYNC_INTERVAL_MIN_MINUTES)
    .max(READWISE_SYNC_INTERVAL_MAX_MINUTES)
    .default(READWISE_SYNC_INTERVAL_DEFAULT_MINUTES),
  // Periodic re-fetch interval for Zotero (Better BibTeX) sources, in minutes.
  // 0 disables polling (the default — refresh manually). Shares the Readwise
  // bounds since both feed `setInterval`.
  zoteroSyncIntervalMinutes: z
    .number()
    .min(READWISE_SYNC_INTERVAL_MIN_MINUTES)
    .max(READWISE_SYNC_INTERVAL_MAX_MINUTES)
    .default(0),
  // Max seconds to wait for all databases to load + parse before aborting.
  // Large or LaTeX-escaped (e.g. Cyrillic \cyrchar) BibTeX libraries can take
  // longer than the old fixed 10s; raise this if you see
  // "Timeout loading citation database".
  libraryLoadTimeoutSeconds: z
    .number()
    .min(LIBRARY_LOAD_TIMEOUT_MIN_SECONDS)
    .max(LIBRARY_LOAD_TIMEOUT_MAX_SECONDS)
    .default(LIBRARY_LOAD_TIMEOUT_DEFAULT_SECONDS),
  figureExtractionEnabled: z.boolean().default(false),
  figurePythonPath: z.string().default(''),
  figureScriptPath: z.string().default(''),
  figureOutputFolder: z.string().default('Images/Zotero'),
});

export type CitationsPluginSettingsType = z.infer<typeof SettingsSchema>;

/** Default content template written to a file during migration. */
export const DEFAULT_CONTENT_TEMPLATE =
  '---\n' +
  'title: {{quote title}}\n' +
  'authors: {{quote authorString}}\n' +
  'year: {{year}}\n' +
  '---\n\n';

export const DEFAULT_SETTINGS: CitationsPluginSettingsType = {
  citationExportPath: '',
  citationExportFormat: DATABASE_FORMATS.CslJson,
  literatureNoteTitleTemplate: '@{{citekey}}',
  literatureNoteFolder: 'Reading notes',
  literatureNoteContentTemplate: '',
  literatureNoteContentTemplatePath: '',
  citationStylePreset: 'custom',
  markdownCitationTemplate: '[@{{citekey}}]',
  alternativeMarkdownCitationTemplate: '@{{citekey}}',
  referenceListSortOrder: 'default',
  filenameSanitizationReplacement: '_',
  autoCreateNoteOnCitation: false,
  noteUpdateMode: DEFAULT_NOTE_UPDATE_MODE,
  updateConfirmation: DEFAULT_UPDATE_CONFIRMATION,
  literatureNoteLinkDisplayTemplate: '',
  enableInlineSuggestions: true,
  bibliographyEntryTemplate:
    '{{authorString}}{{#if year}} ({{year}}){{/if}}. {{title}}.',
  databases: [],
  disableAutomaticNoteCreation: false,
  templateProfiles: [],
  fragmentProfiles: [],
  // Note identifier
  noteIdentifierField: '',
  // Readwise defaults
  readwiseLastSyncDate: '',
  readwiseSyncIntervalMinutes: READWISE_SYNC_INTERVAL_DEFAULT_MINUTES,
  // Zotero defaults
  zoteroSyncIntervalMinutes: 0,
  // Performance
  libraryLoadTimeoutSeconds: LIBRARY_LOAD_TIMEOUT_DEFAULT_SECONDS,
  figureExtractionEnabled: false,
  figurePythonPath: '',
  figureScriptPath: '',
  figureOutputFolder: 'Images/Zotero',
};

export function validateSettings(settings: unknown) {
  // Per-field resilience lives in the schema itself (`.catch` on every
  // top-level enum), so no pre-normalization pass is needed: a stale value —
  // including the pre-release `preserve` note update mode — clamps to the
  // field's default instead of failing the whole parse.
  return SettingsSchema.safeParse(settings);
}
