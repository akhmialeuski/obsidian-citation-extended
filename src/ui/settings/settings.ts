import { DatabaseConfig } from '../../core';
import type { NoteUpdateMode, UpdateConfirmationMode } from '../../core';
import type { TemplateProfile } from '../../domain/template-profile';
import type { FragmentProfile } from '../../domain/fragment-profile';
import {
  DEFAULT_SETTINGS,
  CitationStylePreset,
  CITATION_STYLE_PRESETS,
} from './settings-schema';
import { DatabaseType } from '../../core';
import { ReferenceListSortOrder } from '../../library/sort-entries';

export class CitationsPluginSettings {
  public citationExportPath: string = DEFAULT_SETTINGS.citationExportPath;
  public citationExportFormat: DatabaseType =
    DEFAULT_SETTINGS.citationExportFormat;

  public literatureNoteTitleTemplate: string =
    DEFAULT_SETTINGS.literatureNoteTitleTemplate;
  public literatureNoteFolder: string = DEFAULT_SETTINGS.literatureNoteFolder;
  public literatureNoteContentTemplate: string =
    DEFAULT_SETTINGS.literatureNoteContentTemplate;
  public literatureNoteContentTemplatePath: string =
    DEFAULT_SETTINGS.literatureNoteContentTemplatePath;

  public citationStylePreset: CitationStylePreset =
    DEFAULT_SETTINGS.citationStylePreset;
  public markdownCitationTemplate: string =
    DEFAULT_SETTINGS.markdownCitationTemplate;
  public alternativeMarkdownCitationTemplate: string =
    DEFAULT_SETTINGS.alternativeMarkdownCitationTemplate;
  public autoCreateNoteOnCitation: boolean =
    DEFAULT_SETTINGS.autoCreateNoteOnCitation;
  public noteUpdateMode: NoteUpdateMode = DEFAULT_SETTINGS.noteUpdateMode;
  public updateConfirmation: UpdateConfirmationMode =
    DEFAULT_SETTINGS.updateConfirmation;
  public literatureNoteLinkDisplayTemplate: string =
    DEFAULT_SETTINGS.literatureNoteLinkDisplayTemplate;

  public enableInlineSuggestions: boolean =
    DEFAULT_SETTINGS.enableInlineSuggestions;
  public bibliographyEntryTemplate: string =
    DEFAULT_SETTINGS.bibliographyEntryTemplate;

  public referenceListSortOrder: ReferenceListSortOrder =
    DEFAULT_SETTINGS.referenceListSortOrder;

  public filenameSanitizationReplacement: string =
    DEFAULT_SETTINGS.filenameSanitizationReplacement;

  public databases: DatabaseConfig[] = DEFAULT_SETTINGS.databases;
  public disableAutomaticNoteCreation: boolean =
    DEFAULT_SETTINGS.disableAutomaticNoteCreation;
  public templateProfiles: TemplateProfile[] =
    DEFAULT_SETTINGS.templateProfiles;
  public fragmentProfiles: FragmentProfile[] =
    DEFAULT_SETTINGS.fragmentProfiles;

  // Note identifier (frontmatter-based lookup)
  public noteIdentifierField: string = DEFAULT_SETTINGS.noteIdentifierField;

  // Readwise integration
  public readwiseLastSyncDate: string = DEFAULT_SETTINGS.readwiseLastSyncDate;
  public readwiseSyncIntervalMinutes: number =
    DEFAULT_SETTINGS.readwiseSyncIntervalMinutes;

  // Zotero integration
  public zoteroSyncIntervalMinutes: number =
    DEFAULT_SETTINGS.zoteroSyncIntervalMinutes;
  public figureExtractionEnabled: boolean =
    DEFAULT_SETTINGS.figureExtractionEnabled;
  public figurePythonPath: string = DEFAULT_SETTINGS.figurePythonPath;
  public figureScriptPath: string = DEFAULT_SETTINGS.figureScriptPath;
  public figureOutputFolder: string = DEFAULT_SETTINGS.figureOutputFolder;

  // Performance
  public libraryLoadTimeoutSeconds: number =
    DEFAULT_SETTINGS.libraryLoadTimeoutSeconds;

  /**
   * Returns the effective primary citation template, taking the active
   * preset into account.  When the preset is not 'custom', the preset
   * value overrides the user-defined field.
   */
  getEffectiveMarkdownCitationTemplate(): string {
    if (this.citationStylePreset !== 'custom') {
      return CITATION_STYLE_PRESETS[this.citationStylePreset].primary;
    }
    return this.markdownCitationTemplate;
  }

  /**
   * Returns the effective alternative citation template, taking the active
   * preset into account.
   */
  getEffectiveAlternativeMarkdownCitationTemplate(): string {
    if (this.citationStylePreset !== 'custom') {
      return CITATION_STYLE_PRESETS[this.citationStylePreset].alternative;
    }
    return this.alternativeMarkdownCitationTemplate;
  }
}
