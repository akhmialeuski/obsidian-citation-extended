import * as path from 'path';
import {
  Entry,
  Library,
  LiteratureNoteNotFoundError,
  LibraryNotReadyError,
  findFormulas,
  replaceMarkup,
} from '../../core';
import { titleTemplateMakesFolders } from '../../notes/note.service';
import type { IEditorProxy, IVaultFile } from '../../platform/platform-adapter';
import {
  SearchModalAction,
  ActionDescriptor,
  ActionInvocationContext,
} from './action.types';

const NOTE_EXTENSION = /\.md$/i;

/** A row of a Markdown table, also inside a quote or a callout. */
const TABLE_ROW = /^[\s>]*\|/;

/** A `|` with the backslashes before it and a letter after it. */
const BAR = /(\\*)\|([A-Za-z]?)/g;

/** Whether the cursor is in a table row, where a bare `|` ends the cell. */
function isInTableRow(editor: IEditorProxy): boolean {
  return TABLE_ROW.test(editor.getLine(editor.getCursor('from').line));
}

/**
 * Write every bare `|` as `write` says, given the letter that follows it. An odd
 * number of backslashes escapes a `|`, as in the TeX norm `\|x\|`, and such a
 * one stays as it is.
 */
function replaceBareBars(
  text: string,
  write: (next: string) => string,
): string {
  return text.replace(BAR, (bar, slashes: string, next: string) =>
    slashes.length % 2 === 1 ? bar : slashes + write(next),
  );
}

/**
 * Write every bare `|` in the formulas of `text` as `\vert`. Obsidian leaves the
 * backslash of a `\|` in the text of a link, and TeX would read that as a norm.
 */
function writeBarsAsMacros(text: string): string {
  return findFormulas(text).reduceRight(
    (result, { from, to }) =>
      result.slice(0, from) +
      replaceBareBars(result.slice(from, to), (next) =>
        next ? `\\vert ${next}` : '\\vert',
      ) +
      result.slice(to),
    text,
  );
}

/**
 * Whether `[[note|text]]` can hold `text`: a link ends at the first `]]`, and
 * Reading view refuses a link with a `[[` in it.
 */
function fitsInWikiLink(text: string): boolean {
  return !text.includes(']]') && !text.includes('[[');
}

/**
 * Creates or locates the literature note for a selected entry, then inserts
 * a Wiki-link (`[[...]]`) or Markdown link (`[...](...)`) into the editor.
 *
 * Link format follows the user's Obsidian config (`useMarkdownLinks`).
 * Display text can be customized via `literatureNoteLinkDisplayTemplate`.
 */
export class InsertNoteLinkAction extends SearchModalAction {
  readonly descriptor: ActionDescriptor = {
    id: 'insert-citation',
    name: 'Insert literature note link',
    showInCommandPalette: true,
    showInContextMenu: true,
    requiresEditor: true,
    usesCitekey: true,
  };

  /** Shown in the context menu only when the cursor is on a citekey. */
  isVisible(invocation: ActionInvocationContext): boolean {
    return invocation.citekey !== undefined;
  }

  onChoose = async (item: Entry) => {
    await this.insertLink(item.id);
  };

  async execute(invocation: ActionInvocationContext): Promise<void> {
    if (!invocation.citekey) return;
    await this.insertLink(invocation.citekey);
  }

  getInstructions() {
    return [
      { command: '↑↓', purpose: 'to navigate' },
      { command: '↵', purpose: 'to insert literature note reference' },
      { command: 'esc', purpose: 'to dismiss' },
    ];
  }

  private async insertLink(citekey: string): Promise<void> {
    const editor = this.ctx.platform.workspace.getActiveEditor();
    if (!editor) {
      this.ctx.platform.notifications.show('No active editor found');
      return;
    }

    const library = this.ctx.libraryService.library;
    if (!library) {
      this.ctx.platform.notifications.show(new LibraryNotReadyError().message);
      return;
    }

    const entryResult = this.ctx.citationService.getEntry(citekey);
    if (!entryResult.ok) {
      this.ctx.platform.notifications.show(entryResult.error.message);
      return;
    }

    try {
      let file;
      if (this.ctx.settings.disableAutomaticNoteCreation) {
        const existing = this.ctx.noteService.findExistingLiteratureNoteFile(
          citekey,
          library,
        );
        if (!existing) {
          this.ctx.platform.notifications.show(
            new LiteratureNoteNotFoundError(citekey).message,
          );
          return;
        }
        file = existing;
      } else {
        file = await this.ctx.noteService.getOrCreateLiteratureNoteFile(
          citekey,
          library,
        );
      }

      const titleResult = this.ctx.citationService.getTitleForCitekey(citekey);
      if (!titleResult.ok) {
        this.ctx.platform.notifications.show(titleResult.error.message);
        return;
      }

      const link = this.buildLink(
        file,
        entryResult.value,
        this.noteTitle(file, entryResult.value, titleResult.value, library),
        isInTableRow(editor),
      );
      editor.replaceSelection(link);
    } catch (error) {
      if (error instanceof LiteratureNoteNotFoundError) {
        this.ctx.platform.notifications.show(error.message);
      } else {
        console.error('Failed to insert literature note link:', error);
        this.ctx.platform.notifications.show(
          'Failed to insert literature note link',
        );
      }
    }
  }

  /** The user's display template, or null when none is set. */
  private renderDisplayTemplate(entry: Entry): string | null {
    const template = this.ctx.settings.literatureNoteLinkDisplayTemplate;
    if (!template) return null;

    const variables = this.ctx.templateService.getTemplateVariables(entry);
    const result = this.ctx.templateService.render(template, variables);
    return result.ok ? result.value : entry.id;
  }

  /** The link in the format of the user, written so that a table row keeps it. */
  private buildLink(
    file: IVaultFile,
    entry: Entry,
    title: string | null,
    isTableRow: boolean,
  ): string {
    const link = this.ctx.platform.workspace.getConfig('useMarkdownLinks')
      ? this.markdownLink(file, entry, isTableRow)
      : this.wikiLink(file, entry, title, isTableRow);

    // Obsidian escapes the `|` of its own links in a table in the same way.
    return isTableRow ? replaceBareBars(link, (next) => `\\|${next}`) : link;
  }

  private markdownLink(
    file: IVaultFile,
    entry: Entry,
    isTableRow: boolean,
  ): string {
    const text = this.renderDisplayTemplate(entry) ?? entry.id;
    const target = this.ctx.platform.workspace.fileToLinktext(file, '', false);

    return `[${isTableRow ? writeBarsAsMacros(text) : text}](${encodeURI(target)})`;
  }

  /**
   * A wiki link shows the file name, where the characters a file system refuses
   * are replaced and no formula is rendered. The alias brings back the title when
   * the two differ or the title has a formula. Obsidian trims both parts of a
   * link, so a space keeps a last `]` from closing the link too early.
   */
  private wikiLink(
    file: IVaultFile,
    entry: Entry,
    title: string | null,
    isTableRow: boolean,
  ): string {
    const target = this.ctx.platform.workspace.fileToLinktext(file, '', true);
    const text = (this.renderDisplayTemplate(entry) ?? title)
      ?.replace(/[\r\n]+/g, ' ')
      .trim();

    const noteName = file.name.replace(NOTE_EXTENSION, '');
    let content = target;
    if (text && this.needsAlias(text, noteName)) {
      content += `|${isTableRow ? writeBarsAsMacros(text) : text}`;
    }

    return content.endsWith(']') ? `[[${content} ]]` : `[[${content}]]`;
  }

  /**
   * Whether a link to the note has to carry `text`, and can. Obsidian normalizes
   * a file name, so the text is compared in the same form: a non-breaking space
   * alone makes no difference a reader could see. A formula needs the alias even
   * without a difference, because it is rendered only there.
   */
  private needsAlias(text: string, noteName: string): boolean {
    const isDifferent = this.ctx.platform.normalizePath(text) !== noteName;
    const hasFormula = findFormulas(text).length > 0;

    return (isDifferent || hasFormula) && fitsInWikiLink(text);
  }

  /** Whether the note has another name than the one the plugin gives it. */
  private isRenamed(file: IVaultFile, entry: Entry, library: Library): boolean {
    const notePath = this.ctx.noteService.getPathForCitekey(entry.id, library);
    const ownName = path.posix.basename(
      this.ctx.platform.normalizePath(notePath),
    );

    return file.name.toLowerCase() !== ownName.toLowerCase();
  }

  /**
   * The title as the text of a link, or null when it cannot be one. A name the
   * user gave the note is shown instead of the title. When the title template
   * makes folders, the rendered title holds their names as well. Formulas that
   * are not TeX would be typeset wrongly in an alias, and the tags of Zotero
   * would be shown as text.
   */
  private noteTitle(
    file: IVaultFile,
    entry: Entry,
    title: string,
    library: Library,
  ): string | null {
    if (this.isRenamed(file, entry, library)) return null;

    const { literatureNoteTitleTemplate } = this.ctx.settings;
    if (titleTemplateMakesFolders(literatureNoteTitleTemplate)) return null;

    const hasForeignMath = title.includes('$') && !entry.hasTexTitle();
    if (hasForeignMath) return null;

    return replaceMarkup(title, (match, isZoteroTag) =>
      isZoteroTag ? '' : match,
    );
  }
}
