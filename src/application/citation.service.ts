import type { ILibraryService, ITemplateService } from '../container';
import type { IContentTemplateResolver } from './content-template-resolver';
import {
  Entry,
  Result,
  ok,
  err,
  CitationError,
  LibraryNotReadyError,
  EntryNotFoundError,
} from '../core';

/**
 * Application-level service encapsulating all citation business logic.
 *
 * Depends only on service interfaces — never on Obsidian or the plugin class.
 * This is the single source of truth for entry lookup, title rendering,
 * content generation, and citation formatting.
 */
export interface ICitationService {
  getEntry(citekey: string): Result<Entry, CitationError>;

  /** The note title as written. A file name made from it may differ. */
  getTitleForCitekey(citekey: string): Result<string, CitationError>;

  getInitialContentForCitekey(
    citekey: string,
    selectedText?: string,
  ): Promise<Result<string, CitationError>>;

  getMarkdownCitation(
    citekey: string,
    alternative?: boolean,
    selectedText?: string,
  ): Result<string, CitationError>;
}

export class CitationService implements ICitationService {
  constructor(
    private libraryService: ILibraryService,
    private templateService: ITemplateService,
    private contentTemplateResolver: IContentTemplateResolver,
  ) {}

  getEntry(citekey: string): Result<Entry, CitationError> {
    const library = this.libraryService.library;
    if (this.libraryService.isLibraryLoading || !library) {
      return err(new LibraryNotReadyError());
    }

    const entry = library.entries[citekey];
    if (!entry) {
      return err(new EntryNotFoundError(citekey));
    }

    return ok(entry);
  }

  getTitleForCitekey(citekey: string): Result<string, CitationError> {
    const entryResult = this.getEntry(citekey);
    if (!entryResult.ok) return entryResult;

    const variables = this.templateService.getTemplateVariables(
      entryResult.value,
    );
    return this.templateService.getTitle(variables);
  }

  async getInitialContentForCitekey(
    citekey: string,
    selectedText?: string,
  ): Promise<Result<string, CitationError>> {
    const entryResult = this.getEntry(citekey);
    if (!entryResult.ok) return entryResult;

    const variables = this.templateService.getTemplateVariables(
      entryResult.value,
      { selectedText },
    );
    const templateStr = await this.contentTemplateResolver.resolve();
    return this.templateService.render(templateStr, variables);
  }

  getMarkdownCitation(
    citekey: string,
    alternative = false,
    selectedText?: string,
  ): Result<string, CitationError> {
    const entryResult = this.getEntry(citekey);
    if (!entryResult.ok) return entryResult;

    const variables = this.templateService.getTemplateVariables(
      entryResult.value,
      { selectedText },
    );
    return this.templateService.getMarkdownCitation(variables, alternative);
  }
}
