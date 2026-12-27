import { Entry, TemplateContext, Result, TemplateRenderError } from './core';
import type { FormulaForm } from './core';
import { Library } from './core';
import { LibraryState } from './library/library-state';
import type { LibraryLoadOptions } from './library/library.service';
import type { ReferenceListSortOrder } from './library/sort-entries';
import type { IVaultFile } from './platform/platform-adapter';
import type { NoteLookupIndex } from './notes/note-lookup-index';
import { SearchService } from './search/search.service';
import {
  IntrospectionService,
  VariableDefinition,
} from './template/introspection.service';
import { StoreSubscriber } from './library/library-store';

/** Read-only store contract exposed to consumers that need reactive library state. */
export interface ILibraryStore {
  subscribe(fn: StoreSubscriber<LibraryState>): () => void;
  getState(): LibraryState;
}

/** Handlebars-based template compilation, rendering, and validation. */
export interface ITemplateService {
  getTemplateVariables(
    entry: Entry,
    extras?: { selectedText?: string },
    form?: FormulaForm,
  ): TemplateContext;
  /** Render a whole note: TeX in its text, plain characters in its properties. */
  renderNote(
    templateStr: string,
    entry: Entry,
    extras?: { selectedText?: string },
  ): Result<string, TemplateRenderError>;
  render(
    templateStr: string,
    variables: TemplateContext,
  ): Result<string, TemplateRenderError>;
  getTitle(variables: TemplateContext): Result<string, TemplateRenderError>;
  getMarkdownCitation(
    variables: TemplateContext,
    alternative?: boolean,
  ): Result<string, TemplateRenderError>;
  validate(templateStr: string): Result<void, TemplateRenderError>;
}

/** Literature note CRUD — path resolution, lookup, creation, and opening. */
export interface INoteService {
  getPathForCitekey(citekey: string, library: Library): string;
  /** Shared lookup index for repeated findExistingLiteratureNoteFile calls. */
  createNoteLookupIndex(): NoteLookupIndex;
  findExistingLiteratureNoteFile(
    citekey: string,
    library: Library,
    index?: NoteLookupIndex,
  ): IVaultFile | null;
  findCitekeyForFile(file: IVaultFile, library: Library): string | null;
  /** Whether the note has a name the plugin gives it, now or in the past. */
  hasGeneratedName(
    file: IVaultFile,
    citekey: string,
    library: Library,
  ): boolean;
  getOrCreateLiteratureNoteFile(
    citekey: string,
    library: Library,
    selectedText?: string,
  ): Promise<IVaultFile>;
  openLiteratureNote(
    citekey: string,
    library: Library,
    newPane: boolean,
    selectedText?: string,
  ): Promise<void>;
}

/** Orchestrates bibliography loading, data-source management, and search indexing. */
export interface ILibraryService {
  readonly library: Library | null;
  readonly state: LibraryState;
  readonly isLibraryLoading: boolean;
  readonly searchService: SearchService;
  readonly introspectionService: IntrospectionService;
  readonly store: ILibraryStore;

  load(
    isRetry?: boolean,
    options?: LibraryLoadOptions,
  ): Promise<Library | null>;
  dispose(): void;
  resolveLibraryPath(rawPath: string): string;
  getTemplateVariables(): VariableDefinition[];
  getSortedEntries(order: ReferenceListSortOrder): readonly Entry[];
  initWatcher(): void;
}

/** Manages Obsidian commands, hotkeys, and status-bar widgets for the plugin. */
export interface IUIService {
  init(): void;
  dispose(): void;
}

export type {
  IPlatformAdapter,
  IFileSystem,
  IVaultAccess,
  IVaultFile,
  IWorkspaceAccess,
  IEditorProxy,
  IEditorPosition,
  INotificationService,
  IStatusBarItem,
} from './platform/platform-adapter';

export type { ICitationService } from './application/citation.service';
export type { IContentTemplateResolver } from './application/content-template-resolver';

export type { IDataSourceRegistry } from './sources/data-source-registry';

export type {
  IBatchNoteOrchestrator,
  BatchUpdateRequest,
  BatchUpdateResult,
  BatchUpdateProgress,
} from './notes/batch/batch-update.types';
