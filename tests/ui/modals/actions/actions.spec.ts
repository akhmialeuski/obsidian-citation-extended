/** @jest-environment jsdom */
import { InsertCitationAction } from '../../../../src/application/actions/insert-citation.action';
import { InsertSubsequentCitationAction } from '../../../../src/application/actions/insert-subsequent-citation.action';
import { InsertMultiCitationAction } from '../../../../src/application/actions/insert-multi-citation.action';
import { InsertNoteContentAction } from '../../../../src/application/actions/insert-note-content.action';
import { InsertNoteLinkAction } from '../../../../src/application/actions/insert-note-link.action';
import { OpenNoteAction } from '../../../../src/application/actions/open-note.action';
import { OpenNoteAtCursorAction } from '../../../../src/application/actions/open-note-at-cursor.action';
import { BatchUpdateNotesAction } from '../../../../src/application/actions/batch-update.action';
import { UpdateCurrentNoteAction } from '../../../../src/application/actions/update-current-note.action';
import { ReplaceSelectionWithTemplateAction } from '../../../../src/application/actions/replace-selection-with-template.action';
import { TemplateSelectionDialog } from '../../../../src/application/template-selection-dialog';
import { ActionContext } from '../../../../src/application/actions/action.types';
import { HayagrivaAdapter } from '../../../../src/core';
import { LiteratureNoteNotFoundError } from '../../../../src/core/errors';
import type { IContentTemplateResolver } from '../../../../src/application/content-template-resolver';
import { normalizePathLikeObsidian } from '../../../helpers/normalize-path';

jest.mock(
  'obsidian',
  () => ({
    Notice: jest.fn(),
    MarkdownView: class {},
  }),
  { virtual: true },
);

jest.mock('../../../../src/application/citekey-extractor', () => ({
  extractCitekeyAtCursor: jest.fn(() => null),
}));

const { extractCitekeyAtCursor } = jest.requireMock(
  '../../../../src/application/citekey-extractor',
);

function makeMockEditor() {
  return {
    getCursor: jest.fn(() => ({ line: 0, ch: 0 })),
    getLine: jest.fn(() => ''),
    replaceRange: jest.fn(),
    replaceSelection: jest.fn(),
    setCursor: jest.fn(),
    getSelection: jest.fn(() => ''),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeCtx(): ActionContext & { _editor: any } {
  const editor = makeMockEditor();
  return {
    citationService: {
      getEntry: jest.fn(() => ({ ok: true, value: { id: 'test2024' } })),
      getTitleForCitekey: jest.fn(() => ({ ok: true, value: 'Title' })),
      getMarkdownCitation: jest.fn((citekey: string, alt: boolean) => ({
        ok: true,
        value: alt ? `@${citekey}` : `[@${citekey}]`,
      })),
      getInitialContentForCitekey: jest.fn(() =>
        Promise.resolve({ ok: true, value: 'rendered content' }),
      ),
    },
    platform: {
      workspace: {
        getActiveEditor: jest.fn(() => editor),
        getActiveFile: jest.fn(() => null),
        getConfig: jest.fn(() => null),
        fileToLinktext: jest.fn(() => 'link'),
        openUrl: jest.fn(),
      },
      normalizePath: normalizePathLikeObsidian,
      notifications: { show: jest.fn() },
    },
    noteService: {
      openLiteratureNote: jest.fn().mockResolvedValue(undefined),
      getOrCreateLiteratureNoteFile: jest
        .fn()
        .mockResolvedValue({ path: 'Title.md', name: 'Title.md' }),
      getPathForCitekey: jest.fn(() => 'Title.md'),
      findExistingLiteratureNoteFile: jest.fn(() => null),
    },
    libraryService: {
      library: { entries: { test2024: { id: 'test2024' } } },
    },
    templateService: {
      getTemplateVariables: jest.fn(() => ({})),
      render: jest.fn(() => ({ ok: true, value: '' })),
    },
    settings: {
      autoCreateNoteOnCitation: false,
      disableAutomaticNoteCreation: false,
      literatureNoteLinkDisplayTemplate: '',
      literatureNoteTitleTemplate: '{{title}}',
      noteUpdateMode: 'sync',
      updateConfirmation: 'conflicts',
    },
    _editor: editor,
  } as unknown as ActionContext & {
    _editor: ReturnType<typeof makeMockEditor>;
  };
}

function makeEntry(overrides: Record<string, unknown> = {}) {
  return {
    id: 'test2024',
    zoteroSelectURI: 'zotero://select/items/@test2024',
    files: ['/path/to/paper.pdf'],
    ...overrides,
  };
}

describe('InsertCitationAction', () => {
  let ctx: ReturnType<typeof makeCtx>;
  let action: InsertCitationAction;

  beforeEach(() => {
    ctx = makeCtx();
    action = new InsertCitationAction(ctx);
  });

  it('has the correct name', () => {
    expect(action.descriptor.name).toBe('Insert Markdown citation');
  });

  it('calls getMarkdownCitation with isAlternative=false on Enter', () => {
    const entry = makeEntry();
    const evt = new KeyboardEvent('keyup', { key: 'Enter' });

    action.selectedText = 'some text';
    action.onChoose(entry as never, evt);

    expect(ctx.citationService.getMarkdownCitation).toHaveBeenCalledWith(
      'test2024',
      false,
      'some text',
    );
    expect(ctx._editor.replaceRange).toHaveBeenCalledWith('[@test2024]', {
      line: 0,
      ch: 0,
    });
  });

  it('calls getMarkdownCitation with isAlternative=true on Shift+Enter', () => {
    const entry = makeEntry();
    const evt = new KeyboardEvent('keyup', { key: 'Enter', shiftKey: true });

    action.onChoose(entry as never, evt);

    expect(ctx.citationService.getMarkdownCitation).toHaveBeenCalledWith(
      'test2024',
      true,
      undefined,
    );
    expect(ctx._editor.replaceRange).toHaveBeenCalledWith('@test2024', {
      line: 0,
      ch: 0,
    });
  });

  it('passes isAlternative=false for MouseEvent', () => {
    const entry = makeEntry();
    const evt = new MouseEvent('click');

    action.onChoose(entry as never, evt);

    expect(ctx.citationService.getMarkdownCitation).toHaveBeenCalledWith(
      'test2024',
      false,
      undefined,
    );
  });

  it('shows notice when no active editor', () => {
    (ctx.platform.workspace.getActiveEditor as jest.Mock).mockReturnValue(null);
    const entry = makeEntry();
    const evt = new MouseEvent('click');

    action.onChoose(entry as never, evt);

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'No active editor found',
    );
  });

  it('auto-creates note when autoCreateNoteOnCitation is enabled', () => {
    (
      ctx.settings as { autoCreateNoteOnCitation: boolean }
    ).autoCreateNoteOnCitation = true;
    const entry = makeEntry();
    const evt = new MouseEvent('click');

    action.onChoose(entry as never, evt);

    expect(ctx.noteService.getOrCreateLiteratureNoteFile).toHaveBeenCalledWith(
      'test2024',
      ctx.libraryService.library,
      undefined,
    );
  });

  it('returns correct instructions', () => {
    const instructions = action.getInstructions();
    expect(instructions).toHaveLength(4);
    expect(instructions[0]).toEqual({ command: '↑↓', purpose: 'to navigate' });
    expect(instructions[1]).toEqual({
      command: '↵',
      purpose: 'to insert Markdown citation',
    });
    expect(instructions[2]).toEqual({
      command: 'shift ↵',
      purpose: 'to insert secondary Markdown citation',
    });
    expect(instructions[3]).toEqual({
      command: 'esc',
      purpose: 'to dismiss',
    });
  });
});

describe('InsertNoteContentAction', () => {
  let ctx: ReturnType<typeof makeCtx>;
  let action: InsertNoteContentAction;

  beforeEach(() => {
    ctx = makeCtx();
    action = new InsertNoteContentAction(ctx);
  });

  it('has the correct name', () => {
    expect(action.descriptor.name).toBe(
      'Insert literature note content in the current pane',
    );
  });

  it('calls getInitialContentForCitekey and writes to editor', async () => {
    const entry = makeEntry();
    action.selectedText = 'selected';

    await action.onChoose(entry as never);

    expect(
      ctx.citationService.getInitialContentForCitekey,
    ).toHaveBeenCalledWith('test2024', 'selected');
    expect(ctx._editor.replaceRange).toHaveBeenCalledWith('rendered content', {
      line: 0,
      ch: 0,
    });
  });

  it('calls getInitialContentForCitekey without selectedText', async () => {
    const entry = makeEntry();

    await action.onChoose(entry as never);

    expect(
      ctx.citationService.getInitialContentForCitekey,
    ).toHaveBeenCalledWith('test2024', undefined);
  });

  it('shows notice when no active editor', async () => {
    (ctx.platform.workspace.getActiveEditor as jest.Mock).mockReturnValue(null);
    const entry = makeEntry();

    await action.onChoose(entry as never);

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'No active editor found',
    );
  });

  it('returns correct instructions', () => {
    const instructions = action.getInstructions();
    expect(instructions).toHaveLength(3);
    expect(instructions[0]).toEqual({ command: '↑↓', purpose: 'to navigate' });
    expect(instructions[1]).toEqual({
      command: '↵',
      purpose: 'to insert literature note content in active pane',
    });
    expect(instructions[2]).toEqual({
      command: 'esc',
      purpose: 'to dismiss',
    });
  });
});

describe('InsertNoteLinkAction', () => {
  let ctx: ReturnType<typeof makeCtx>;
  let action: InsertNoteLinkAction;

  beforeEach(() => {
    ctx = makeCtx();
    action = new InsertNoteLinkAction(ctx);
  });

  it('has the correct name', () => {
    expect(action.descriptor.name).toBe('Insert literature note link');
  });

  it('calls noteService.getOrCreateLiteratureNoteFile and writes link', async () => {
    const entry = makeEntry();

    await action.onChoose(entry as never);

    expect(ctx.citationService.getEntry).toHaveBeenCalledWith('test2024');
    expect(ctx.noteService.getOrCreateLiteratureNoteFile).toHaveBeenCalledWith(
      'test2024',
      ctx.libraryService.library,
    );
    expect(ctx._editor.replaceSelection).toHaveBeenCalled();
  });

  it('uses wiki-link format when useMarkdownLinks is falsy', async () => {
    const entry = makeEntry();

    await action.onChoose(entry as never);

    // With no display template and useMarkdownLinks=null, displays Title via wikilink
    expect(ctx._editor.replaceSelection).toHaveBeenCalledWith('[[link]]');
  });

  it('uses markdown link format when useMarkdownLinks is true', async () => {
    (ctx.platform.workspace.getConfig as jest.Mock).mockReturnValue(true);
    const entry = makeEntry();

    await action.onChoose(entry as never);

    // With useMarkdownLinks=true and no template, displayText = citekey
    expect(ctx._editor.replaceSelection).toHaveBeenCalledWith(
      '[test2024](link)',
    );
  });

  it('shows notice when no active editor', async () => {
    (ctx.platform.workspace.getActiveEditor as jest.Mock).mockReturnValue(null);
    const entry = makeEntry();

    await action.onChoose(entry as never);

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'No active editor found',
    );
  });

  it('returns correct instructions', () => {
    const instructions = action.getInstructions();
    expect(instructions).toHaveLength(3);
    expect(instructions[0]).toEqual({ command: '↑↓', purpose: 'to navigate' });
    expect(instructions[1]).toEqual({
      command: '↵',
      purpose: 'to insert literature note reference',
    });
    expect(instructions[2]).toEqual({
      command: 'esc',
      purpose: 'to dismiss',
    });
  });
});

describe('OpenNoteAction', () => {
  let ctx: ReturnType<typeof makeCtx>;
  let action: OpenNoteAction;
  beforeEach(() => {
    ctx = makeCtx();
    action = new OpenNoteAction(ctx);
    (ctx.platform.notifications.show as jest.Mock).mockClear();
    (ctx.platform.workspace.openUrl as jest.Mock).mockClear();
  });

  it('has the correct name', () => {
    expect(action.descriptor.name).toBe('Open literature note');
  });

  it('opens literature note on Enter key', async () => {
    const entry = makeEntry();
    const evt = new KeyboardEvent('keyup', { key: 'Enter' });

    action.selectedText = 'selected';
    await action.onChoose(entry as never, evt);

    expect(ctx.noteService.openLiteratureNote).toHaveBeenCalledWith(
      'test2024',
      ctx.libraryService.library,
      false,
      'selected',
    );
  });

  it('opens literature note in new pane on Ctrl+Enter', async () => {
    const entry = makeEntry();
    const evt = new KeyboardEvent('keyup', { key: 'Enter', ctrlKey: true });

    await action.onChoose(entry as never, evt);

    expect(ctx.noteService.openLiteratureNote).toHaveBeenCalledWith(
      'test2024',
      ctx.libraryService.library,
      true,
      undefined,
    );
  });

  it('opens literature note on MouseEvent', async () => {
    const entry = makeEntry();
    const evt = new MouseEvent('click');

    await action.onChoose(entry as never, evt);

    expect(ctx.noteService.openLiteratureNote).toHaveBeenCalledWith(
      'test2024',
      ctx.libraryService.library,
      false,
      undefined,
    );
  });

  it('opens Zotero on Tab (without shift)', async () => {
    const entry = makeEntry();
    const evt = new KeyboardEvent('keyup', { key: 'Tab' });

    await action.onChoose(entry as never, evt);

    expect(ctx.platform.workspace.openUrl).toHaveBeenCalledWith(
      'zotero://select/items/@test2024',
    );
    expect(ctx.noteService.openLiteratureNote).not.toHaveBeenCalled();
  });

  it('opens PDF on Shift+Tab when files available', async () => {
    const entry = makeEntry({ files: ['/path/to/paper.pdf'] });
    const evt = new KeyboardEvent('keyup', { key: 'Tab', shiftKey: true });

    await action.onChoose(entry as never, evt);

    expect(ctx.platform.workspace.openUrl).toHaveBeenCalledWith(
      'file:///path/to/paper.pdf',
    );
    expect(ctx.platform.notifications.show).not.toHaveBeenCalled();
  });

  it('shows Notice on Shift+Tab when no files available', async () => {
    const entry = makeEntry({ files: [] });
    const evt = new KeyboardEvent('keyup', { key: 'Tab', shiftKey: true });

    await action.onChoose(entry as never, evt);

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'This reference has no associated PDF files.',
    );
    expect(ctx.platform.workspace.openUrl).not.toHaveBeenCalled();
  });

  it('shows Notice on Shift+Tab when files is undefined', async () => {
    const entry = makeEntry({ files: undefined });
    const evt = new KeyboardEvent('keyup', { key: 'Tab', shiftKey: true });

    await action.onChoose(entry as never, evt);

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'This reference has no associated PDF files.',
    );
  });

  it('filters only PDF files on Shift+Tab', async () => {
    const entry = makeEntry({
      files: ['/path/to/doc.txt', '/path/to/paper.PDF'],
    });
    const evt = new KeyboardEvent('keyup', { key: 'Tab', shiftKey: true });

    await action.onChoose(entry as never, evt);

    expect(ctx.platform.workspace.openUrl).toHaveBeenCalledWith(
      'file:///path/to/paper.PDF',
    );
  });

  it('shows Notice when only non-PDF files exist', async () => {
    const entry = makeEntry({
      files: ['/path/to/doc.txt', '/path/to/notes.md'],
    });
    const evt = new KeyboardEvent('keyup', { key: 'Tab', shiftKey: true });

    await action.onChoose(entry as never, evt);

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'This reference has no associated PDF files.',
    );
  });

  it('does nothing for unhandled keys', async () => {
    const entry = makeEntry();
    const evt = new KeyboardEvent('keyup', { key: 'Escape' });

    await action.onChoose(entry as never, evt);

    expect(ctx.noteService.openLiteratureNote).not.toHaveBeenCalled();
    expect(ctx.platform.workspace.openUrl).not.toHaveBeenCalled();
    expect(ctx.platform.notifications.show).not.toHaveBeenCalled();
  });

  it('returns correct instructions', () => {
    const instructions = action.getInstructions();
    expect(instructions).toHaveLength(6);
    expect(instructions[0]).toEqual({ command: '↑↓', purpose: 'to navigate' });
    expect(instructions[1]).toEqual({
      command: '↵',
      purpose: 'to open literature note',
    });
    expect(instructions[2]).toEqual({
      command: 'ctrl ↵',
      purpose: 'to open literature note in a new pane',
    });
    expect(instructions[3]).toEqual({
      command: 'tab',
      purpose: 'open in Zotero',
    });
    expect(instructions[4]).toEqual({
      command: 'shift tab',
      purpose: 'open PDF',
    });
    expect(instructions[5]).toEqual({
      command: 'esc',
      purpose: 'to dismiss',
    });
  });
});

describe('InsertSubsequentCitationAction', () => {
  let ctx: ReturnType<typeof makeCtx>;
  let action: InsertSubsequentCitationAction;

  beforeEach(() => {
    ctx = makeCtx();
    action = new InsertSubsequentCitationAction(ctx);
  });

  it('has the correct name', () => {
    expect(action.descriptor.name).toBe('Insert subsequent citation');
  });

  it('inserts citation via citationService when cursor is not inside citation block', () => {
    const entry = makeEntry();
    action.onChoose(entry as never);

    expect(ctx.citationService.getMarkdownCitation).toHaveBeenCalledWith(
      'test2024',
      false,
    );
    expect(ctx._editor.replaceRange).toHaveBeenCalledWith('[@test2024]', {
      line: 0,
      ch: 0,
    });
  });

  it('appends to existing citation block when cursor is inside one', () => {
    ctx._editor.getCursor.mockReturnValue({ line: 0, ch: 5 });
    ctx._editor.getLine.mockReturnValue('Some [@existing] text');

    const entry = makeEntry({ id: 'newkey' });
    action.onChoose(entry as never);

    // Should insert "; @newkey" before the closing bracket
    expect(ctx._editor.replaceRange).toHaveBeenCalledWith('; @newkey', {
      line: 0,
      ch: 15,
    });
  });

  it('shows notice when no active editor', () => {
    (ctx.platform.workspace.getActiveEditor as jest.Mock).mockReturnValue(null);
    const entry = makeEntry();

    action.onChoose(entry as never);

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'No active editor found',
    );
  });

  it('returns correct instructions', () => {
    const instructions = action.getInstructions();
    expect(instructions).toHaveLength(3);
    expect(instructions[0]).toEqual({ command: '↑↓', purpose: 'to navigate' });
    expect(instructions[1]).toEqual({
      command: '↵',
      purpose: 'to append citation to existing',
    });
  });
});

describe('InsertMultiCitationAction', () => {
  let ctx: ReturnType<typeof makeCtx>;
  let action: InsertMultiCitationAction;

  beforeEach(() => {
    ctx = makeCtx();
    action = new InsertMultiCitationAction(ctx);
  });

  it('has the correct name', () => {
    expect(action.descriptor.name).toBe('Insert multiple citations');
  });

  it('has keepOpen=true by default', () => {
    expect(action.keepOpen).toBe(true);
  });

  it('collects citekeys on repeated onChoose calls', () => {
    const entry1 = makeEntry({ id: 'key1' });
    const entry2 = makeEntry({ id: 'key2' });
    const evt = new KeyboardEvent('keyup', { key: 'Enter' });

    action.onChoose(entry1 as never, evt);
    action.onChoose(entry2 as never, evt);

    // Keys are collected but not yet inserted -- trigger onClose
    action.onClose();

    expect(ctx._editor.replaceRange).toHaveBeenCalledWith('[@key1; @key2]', {
      line: 0,
      ch: 0,
    });
  });

  it('avoids duplicate citekeys', () => {
    const entry1 = makeEntry({ id: 'key1' });
    const evt = new KeyboardEvent('keyup', { key: 'Enter' });

    action.onChoose(entry1 as never, evt);
    action.onChoose(entry1 as never, evt);

    action.onClose();

    expect(ctx._editor.replaceRange).toHaveBeenCalledWith('[@key1]', {
      line: 0,
      ch: 0,
    });
  });

  it('inserts immediately on Shift+Enter and sets keepOpen=false', () => {
    const entry1 = makeEntry({ id: 'key1' });
    const evt = new KeyboardEvent('keyup', {
      key: 'Enter',
      shiftKey: true,
    });

    action.onChoose(entry1 as never, evt);

    expect(action.keepOpen).toBe(false);
    expect(ctx._editor.replaceRange).toHaveBeenCalledWith('[@key1]', {
      line: 0,
      ch: 0,
    });
  });

  it('onClose is a no-op when no keys collected', () => {
    action.onClose();

    expect(ctx._editor.replaceRange).not.toHaveBeenCalled();
  });

  it('shows notice when no active editor on insert', () => {
    (ctx.platform.workspace.getActiveEditor as jest.Mock).mockReturnValue(null);
    const entry1 = makeEntry({ id: 'key1' });
    const evt = new KeyboardEvent('keyup', { key: 'Enter' });

    action.onChoose(entry1 as never, evt);
    action.onClose();

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'No active editor found',
    );
  });

  it('resets keepOpen and collectedKeys after onClose (reuse across modal sessions)', () => {
    const entry1 = makeEntry({ id: 'key1' });
    const shiftEnter = new KeyboardEvent('keyup', {
      key: 'Enter',
      shiftKey: true,
    });

    // First session: Shift+Enter sets keepOpen=false
    action.onChoose(entry1 as never, shiftEnter);
    expect(action.keepOpen).toBe(false);

    // onClose resets state for next session
    action.onClose();
    expect(action.keepOpen).toBe(true);

    // Second session: keepOpen should be true again
    const entry2 = makeEntry({ id: 'key2' });
    const enter = new KeyboardEvent('keyup', { key: 'Enter' });
    action.onChoose(entry2 as never, enter);
    expect(action.keepOpen).toBe(true);
  });

  it('returns correct instructions', () => {
    const instructions = action.getInstructions();
    expect(instructions).toHaveLength(4);
    expect(instructions[2]).toEqual({
      command: 'shift ↵',
      purpose: 'to add and insert immediately',
    });
    expect(instructions[3]).toEqual({
      command: 'esc',
      purpose: 'to insert collected citations',
    });
  });
});

describe('OpenNoteAtCursorAction', () => {
  let ctx: ReturnType<typeof makeCtx>;
  let action: OpenNoteAtCursorAction;

  beforeEach(() => {
    ctx = makeCtx();
    action = new OpenNoteAtCursorAction(ctx);
    extractCitekeyAtCursor.mockReset();
  });

  it('has the correct descriptor', () => {
    expect(action.descriptor.id).toBe('open-note-at-cursor');
    expect(action.descriptor.name).toBe(
      'Open literature note for citation at cursor',
    );
    expect(action.descriptor.showInCommandPalette).toBe(true);
    expect(action.descriptor.requiresEditor).toBe(true);
  });

  it('opens literature note when citekey is found at cursor', async () => {
    extractCitekeyAtCursor.mockReturnValue('smith2023');
    (ctx.citationService.getEntry as jest.Mock).mockReturnValue({
      ok: true,
      value: { id: 'smith2023' },
    });

    await action.execute({});

    expect(ctx.noteService.openLiteratureNote).toHaveBeenCalledWith(
      'smith2023',
      ctx.libraryService.library,
      false,
    );
  });

  it('shows notification when no active editor', async () => {
    (ctx.platform.workspace.getActiveEditor as jest.Mock).mockReturnValue(null);

    await action.execute({});

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'No active editor found',
    );
    expect(ctx.noteService.openLiteratureNote).not.toHaveBeenCalled();
  });

  it('shows notification when no citekey at cursor', async () => {
    extractCitekeyAtCursor.mockReturnValue(null);

    await action.execute({});

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'No citation found at cursor position.',
    );
    expect(ctx.noteService.openLiteratureNote).not.toHaveBeenCalled();
  });

  it('shows notification when library is not loaded', async () => {
    extractCitekeyAtCursor.mockReturnValue('smith2023');
    (ctx.libraryService as { library: null }).library = null;

    await action.execute({});

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citation library is still loading. Please wait.',
    );
  });

  it('shows notification when entry is not found', async () => {
    extractCitekeyAtCursor.mockReturnValue('unknown');
    (ctx.citationService.getEntry as jest.Mock).mockReturnValue({
      ok: false,
      error: new Error('Entry not found for citekey: unknown'),
    });

    await action.execute({});

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Entry not found for citekey: unknown',
    );
    expect(ctx.noteService.openLiteratureNote).not.toHaveBeenCalled();
  });

  it('shows notification when openLiteratureNote throws LiteratureNoteNotFoundError', async () => {
    extractCitekeyAtCursor.mockReturnValue('smith2023');
    (ctx.citationService.getEntry as jest.Mock).mockReturnValue({
      ok: true,
      value: { id: 'smith2023' },
    });
    (ctx.noteService.openLiteratureNote as jest.Mock).mockRejectedValue(
      new LiteratureNoteNotFoundError('smith2023'),
    );

    await action.execute({});

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      expect.stringContaining('smith2023'),
    );
  });

  it('shows generic error notification when openLiteratureNote throws unexpected error', async () => {
    extractCitekeyAtCursor.mockReturnValue('smith2023');
    (ctx.citationService.getEntry as jest.Mock).mockReturnValue({
      ok: true,
      value: { id: 'smith2023' },
    });
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation();
    (ctx.noteService.openLiteratureNote as jest.Mock).mockRejectedValue(
      new Error('disk failure'),
    );

    await action.execute({});

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Unable to open literature note. Please check that the literature note folder exists.',
    );
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});

describe('BatchUpdateNotesAction', () => {
  let ctx: ReturnType<typeof makeCtx>;
  let orchestrator: {
    preview: jest.Mock;
    execute: jest.Mock;
  };
  let resolver: { resolve: jest.Mock };
  let action: BatchUpdateNotesAction;

  const EMPTY = { updated: [], skipped: [], conflicts: [], errors: [] };

  beforeEach(() => {
    ctx = makeCtx();
    orchestrator = {
      preview: jest.fn(),
      execute: jest.fn(),
    };
    resolver = { resolve: jest.fn().mockResolvedValue('{{title}}') };
    action = new BatchUpdateNotesAction(
      ctx,
      orchestrator,
      resolver as unknown as IContentTemplateResolver,
    );
  });

  it('has the correct descriptor', () => {
    expect(action.descriptor.id).toBe('batch-update-notes');
    expect(action.descriptor.name).toBe('Update all literature notes');
    expect(action.descriptor.icon).toBe('refresh-cw');
  });

  it('passes mode and confirmation from settings to the orchestrator', async () => {
    orchestrator.execute.mockResolvedValue({ ...EMPTY });

    await action.execute({});

    expect(orchestrator.execute).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'sync', confirmation: 'conflicts' }),
      expect.any(Function),
    );
  });

  it('does a single execute pass (no separate preview scan)', async () => {
    orchestrator.execute.mockResolvedValue({ ...EMPTY });

    await action.execute({});

    expect(resolver.resolve).toHaveBeenCalled();
    expect(orchestrator.preview).not.toHaveBeenCalled();
    expect(orchestrator.execute).toHaveBeenCalledTimes(1);
  });

  it('shows "up to date" with a syncBlock hint when the template has none', async () => {
    // Default mode is 'sync' and the mocked template has no {{#syncBlock}}:
    // the notice must explain that bodies are never modified in this setup.
    orchestrator.execute.mockResolvedValue({ ...EMPTY });

    await action.execute({});

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citations: Updating literature notes…',
    );
    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      expect.stringContaining('All notes are already up to date. Note:'),
    );
  });

  it('shows the plain "up to date" notice when the template has syncBlocks', async () => {
    resolver.resolve.mockResolvedValue('{{#syncBlock "meta"}}x{{/syncBlock}}');
    orchestrator.execute.mockResolvedValue({ ...EMPTY });

    await action.execute({});

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citations: All notes are already up to date.',
    );
  });

  it('shows the completion summary when execute finds changes', async () => {
    orchestrator.execute.mockResolvedValue({
      ...EMPTY,
      updated: ['a', 'b', 'c'],
    });

    await action.execute({});

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citations: Updating literature notes…',
    );
    expect(orchestrator.execute).toHaveBeenCalled();
    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citations: Batch update complete. Updated: 3',
    );
  });

  it('reports a summary even when only conflicts were found', async () => {
    const debugSpy = jest.spyOn(console, 'debug').mockImplementation();
    orchestrator.execute.mockResolvedValue({
      ...EMPTY,
      conflicts: [{ citekey: 'a', conflictIds: ['meta'] }],
    });

    await action.execute({});

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citations: Batch update complete. Updated: 0 · Conflicts skipped: 1',
    );
    debugSpy.mockRestore();
  });

  it('reports conflicts, skips, and errors in the summary', async () => {
    const debugSpy = jest.spyOn(console, 'debug').mockImplementation();
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation();
    orchestrator.execute.mockResolvedValue({
      updated: ['a'],
      skipped: ['b'],
      conflicts: [{ citekey: 'c', conflictIds: ['meta'] }],
      errors: [{ citekey: 'd', error: 'fail' }],
    });

    await action.execute({});

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citations: Batch update complete. Updated: 1 · Conflicts skipped: 1 · Skipped: 1 · Errors: 1',
    );
    expect(warnSpy).toHaveBeenCalledWith(
      'Citations batch update errors:',
      expect.any(Array),
    );
    debugSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it('shows library-not-ready and stops', async () => {
    orchestrator.execute.mockResolvedValue({
      ...EMPTY,
      libraryNotReady: true,
    });

    await action.execute({});

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citations: Library is not loaded yet.',
    );
  });

  it('reports scan progress at milestones only', async () => {
    orchestrator.execute.mockImplementation(
      async (
        _req: unknown,
        onProgress: (p: { current: number; total: number }) => void,
      ) => {
        onProgress({ current: 3, total: 50 });
        onProgress({ current: 25, total: 50 });
        onProgress({ current: 50, total: 50 });
        return { ...EMPTY, updated: ['a'] };
      },
    );

    await action.execute({});

    const messages = (
      ctx.platform.notifications.show as jest.Mock
    ).mock.calls.map((c: string[]) => c[0]);
    expect(messages).toContain('Citations: Scanned 25/50 notes…');
    expect(messages).toContain('Citations: Scanned 50/50 notes…');
    expect(messages).not.toContain('Citations: Scanned 3/50 notes…');
  });
});

describe('UpdateCurrentNoteAction', () => {
  let ctx: ReturnType<typeof makeCtx>;
  let orchestrator: { preview: jest.Mock; execute: jest.Mock };
  let resolver: { resolve: jest.Mock };
  let action: UpdateCurrentNoteAction;

  const EMPTY = { updated: [], skipped: [], conflicts: [], errors: [] };
  const activeFile = {
    path: 'Reading notes/@test2024.md',
    name: '@test2024.md',
  };

  beforeEach(() => {
    ctx = makeCtx();
    (ctx.platform.workspace.getActiveFile as jest.Mock).mockReturnValue(
      activeFile,
    );
    (
      ctx.noteService as unknown as Record<string, jest.Mock>
    ).findCitekeyForFile = jest.fn(() => 'test2024');
    orchestrator = { preview: jest.fn(), execute: jest.fn() };
    resolver = { resolve: jest.fn().mockResolvedValue('{{title}}') };
    action = new UpdateCurrentNoteAction(
      ctx,
      orchestrator,
      resolver as unknown as IContentTemplateResolver,
    );
  });

  it('has the correct descriptor', () => {
    expect(action.descriptor.id).toBe('update-current-note');
    expect(action.descriptor.name).toBe(
      'Update literature note for current file',
    );
  });

  it('notifies when there is no active file', async () => {
    (ctx.platform.workspace.getActiveFile as jest.Mock).mockReturnValue(null);

    await action.execute({});

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citations: No active file.',
    );
    expect(orchestrator.execute).not.toHaveBeenCalled();
  });

  it('notifies when the library is not loaded', async () => {
    (ctx.libraryService as { library: null }).library = null;

    await action.execute({});

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citations: Library is not loaded yet.',
    );
    expect(orchestrator.execute).not.toHaveBeenCalled();
  });

  it('notifies when the file matches no library entry', async () => {
    (
      ctx.noteService as unknown as Record<string, jest.Mock>
    ).findCitekeyForFile.mockReturnValue(null);

    await action.execute({});

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      expect.stringContaining('does not match any library entry'),
    );
    expect(orchestrator.execute).not.toHaveBeenCalled();
  });

  it('surfaces a thrown match error as a notice instead of rejecting', async () => {
    // findCitekeyForFile renders the title template for every entry; a broken
    // template throws. The command runs fire-and-forget, so it must not reject.
    (
      ctx.noteService as unknown as Record<string, jest.Mock>
    ).findCitekeyForFile.mockImplementation(() => {
      throw new Error('bad title template');
    });

    await expect(action.execute({})).resolves.toBeUndefined();

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      expect.stringContaining('bad title template'),
    );
    expect(orchestrator.execute).not.toHaveBeenCalled();
  });

  it('reports library-not-ready from the orchestrator result', async () => {
    orchestrator.execute.mockResolvedValue({ ...EMPTY, libraryNotReady: true });

    await action.execute({});

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citations: Library is not loaded yet.',
    );
  });

  it('updates the matched note with the configured mode and confirmation', async () => {
    orchestrator.execute.mockResolvedValue({ ...EMPTY, updated: ['test2024'] });

    await action.execute({});

    expect(orchestrator.execute).toHaveBeenCalledWith({
      citekeys: ['test2024'],
      templateStr: '{{title}}',
      dryRun: false,
      mode: 'sync',
      confirmation: 'conflicts',
      // The active file is pinned so the orchestrator cannot re-resolve the
      // citekey to a different file than the one on screen.
      files: { test2024: activeFile },
    });
    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citations: Updated note for "test2024".',
    );
  });

  it('reports unresolved conflicts', async () => {
    orchestrator.execute.mockResolvedValue({
      ...EMPTY,
      conflicts: [{ citekey: 'test2024', conflictIds: ['meta', 'title'] }],
    });

    await action.execute({});

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      expect.stringContaining('conflicts: meta, title'),
    );
  });

  it('reports errors from the orchestrator', async () => {
    orchestrator.execute.mockResolvedValue({
      ...EMPTY,
      errors: [{ citekey: 'test2024', error: 'boom' }],
    });

    await action.execute({});

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      expect.stringContaining('boom'),
    );
  });

  it('reports up-to-date when nothing changed', async () => {
    orchestrator.execute.mockResolvedValue({
      ...EMPTY,
      skipped: ['test2024'],
    });

    await action.execute({});

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citations: Note for "test2024" is already up to date.',
    );
  });
});

describe('InsertCitationAction (additional)', () => {
  let ctx: ReturnType<typeof makeCtx>;
  let action: InsertCitationAction;

  beforeEach(() => {
    ctx = makeCtx();
    action = new InsertCitationAction(ctx);
  });

  it('shows notification when getMarkdownCitation returns error', () => {
    (ctx.citationService.getMarkdownCitation as jest.Mock).mockReturnValue({
      ok: false,
      error: new Error('Template error'),
    });
    const entry = makeEntry();
    const evt = new MouseEvent('click');

    action.onChoose(entry as never, evt);

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Template error',
    );
    expect(ctx._editor.replaceRange).not.toHaveBeenCalled();
  });

  it('execute() is a no-op for modal-based action', async () => {
    await action.execute({});

    // No side effects expected
    expect(ctx.platform.notifications.show).not.toHaveBeenCalled();
    expect(ctx._editor.replaceRange).not.toHaveBeenCalled();
  });
});

describe('InsertNoteContentAction (additional)', () => {
  let ctx: ReturnType<typeof makeCtx>;
  let action: InsertNoteContentAction;

  beforeEach(() => {
    ctx = makeCtx();
    action = new InsertNoteContentAction(ctx);
  });

  it('shows notification when getInitialContentForCitekey returns error', async () => {
    (
      ctx.citationService.getInitialContentForCitekey as jest.Mock
    ).mockResolvedValue({
      ok: false,
      error: new Error('Render failed'),
    });
    const entry = makeEntry();

    await action.onChoose(entry as never);

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Render failed',
    );
    expect(ctx._editor.replaceRange).not.toHaveBeenCalled();
  });

  it('execute() is a no-op for modal-based action', async () => {
    await action.execute({});

    expect(ctx.platform.notifications.show).not.toHaveBeenCalled();
  });
});

describe('InsertNoteLinkAction (additional)', () => {
  let ctx: ReturnType<typeof makeCtx>;
  let action: InsertNoteLinkAction;

  beforeEach(() => {
    ctx = makeCtx();
    action = new InsertNoteLinkAction(ctx);
  });

  it('uses existing file when disableAutomaticNoteCreation=true and file exists', async () => {
    const existingFile = { path: 'existing.md', name: 'existing.md' };
    (
      ctx.settings as { disableAutomaticNoteCreation: boolean }
    ).disableAutomaticNoteCreation = true;
    (
      ctx.noteService.findExistingLiteratureNoteFile as jest.Mock
    ).mockReturnValue(existingFile);
    const entry = makeEntry();

    await action.onChoose(entry as never);

    expect(ctx.noteService.findExistingLiteratureNoteFile).toHaveBeenCalledWith(
      'test2024',
      ctx.libraryService.library,
    );
    expect(
      ctx.noteService.getOrCreateLiteratureNoteFile,
    ).not.toHaveBeenCalled();
    expect(ctx._editor.replaceSelection).toHaveBeenCalled();
  });

  it('shows notification when disableAutomaticNoteCreation=true and no file exists', async () => {
    (
      ctx.settings as { disableAutomaticNoteCreation: boolean }
    ).disableAutomaticNoteCreation = true;
    (
      ctx.noteService.findExistingLiteratureNoteFile as jest.Mock
    ).mockReturnValue(null);
    const entry = makeEntry();

    await action.onChoose(entry as never);

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      expect.stringContaining('test2024'),
    );
    expect(ctx._editor.replaceSelection).not.toHaveBeenCalled();
  });

  it('renders display text from template when literatureNoteLinkDisplayTemplate is set', async () => {
    (
      ctx.settings as { literatureNoteLinkDisplayTemplate: string }
    ).literatureNoteLinkDisplayTemplate = '{{title}}';
    (ctx.templateService.render as jest.Mock).mockReturnValue({
      ok: true,
      value: 'Custom Title',
    });
    const entry = makeEntry();

    await action.onChoose(entry as never);

    expect(ctx.templateService.getTemplateVariables).toHaveBeenCalled();
    expect(ctx.templateService.render).toHaveBeenCalledWith(
      '{{title}}',
      expect.any(Object),
    );
    // Wiki link with custom display text differs from title "Title" -> shows alias
    expect(ctx._editor.replaceSelection).toHaveBeenCalledWith(
      '[[link|Custom Title]]',
    );
  });

  it('falls back to citekey when display template render fails', async () => {
    (
      ctx.settings as { literatureNoteLinkDisplayTemplate: string }
    ).literatureNoteLinkDisplayTemplate = '{{bad}}';
    (ctx.templateService.render as jest.Mock).mockReturnValue({
      ok: false,
      error: new Error('template error'),
    });
    const entry = makeEntry();

    await action.onChoose(entry as never);

    // Fallback displayText = citekey = "test2024", which differs from title "Title"
    expect(ctx._editor.replaceSelection).toHaveBeenCalledWith(
      '[[link|test2024]]',
    );
  });

  it('uses markdown link with display template', async () => {
    (ctx.platform.workspace.getConfig as jest.Mock).mockReturnValue(true);
    (
      ctx.settings as { literatureNoteLinkDisplayTemplate: string }
    ).literatureNoteLinkDisplayTemplate = '{{title}}';
    (ctx.templateService.render as jest.Mock).mockReturnValue({
      ok: true,
      value: 'Rendered',
    });
    const entry = makeEntry();

    await action.onChoose(entry as never);

    expect(ctx._editor.replaceSelection).toHaveBeenCalledWith(
      '[Rendered](link)',
    );
  });

  it('shows notification when library is not loaded', async () => {
    (ctx.libraryService as { library: null }).library = null;
    const entry = makeEntry();

    await action.onChoose(entry as never);

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citation library is still loading. Please wait.',
    );
  });

  it('shows notification when getEntry returns error', async () => {
    (ctx.citationService.getEntry as jest.Mock).mockReturnValue({
      ok: false,
      error: new Error('Not found'),
    });
    const entry = makeEntry();

    await action.onChoose(entry as never);

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith('Not found');
  });

  it('shows notification when getTitleForCitekey returns error', async () => {
    (ctx.citationService.getTitleForCitekey as jest.Mock).mockReturnValue({
      ok: false,
      error: new Error('No title'),
    });
    const entry = makeEntry();

    await action.onChoose(entry as never);

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith('No title');
    expect(ctx._editor.replaceSelection).not.toHaveBeenCalled();
  });

  it('shows notification when getOrCreateLiteratureNoteFile throws LiteratureNoteNotFoundError', async () => {
    (
      ctx.noteService.getOrCreateLiteratureNoteFile as jest.Mock
    ).mockRejectedValue(new LiteratureNoteNotFoundError('test2024'));
    const entry = makeEntry();

    await action.onChoose(entry as never);

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      expect.stringContaining('test2024'),
    );
  });

  it('shows generic error when getOrCreateLiteratureNoteFile throws unexpected error', async () => {
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation();
    (
      ctx.noteService.getOrCreateLiteratureNoteFile as jest.Mock
    ).mockRejectedValue(new Error('unexpected'));
    const entry = makeEntry();

    await action.onChoose(entry as never);

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Failed to insert literature note link',
    );
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it('execute() delegates to insertLink when citekey is provided', async () => {
    await action.execute({ citekey: 'test2024' });

    expect(ctx.citationService.getEntry).toHaveBeenCalledWith('test2024');
    expect(ctx._editor.replaceSelection).toHaveBeenCalled();
  });

  it('execute() is a no-op when no citekey is provided', async () => {
    await action.execute({});

    expect(ctx.citationService.getEntry).not.toHaveBeenCalled();
  });

  it('wiki link without alias when the note is named after the title', async () => {
    const entry = makeEntry();

    await action.onChoose(entry as never);

    expect(ctx._editor.replaceSelection).toHaveBeenCalledWith('[[link]]');
  });

  describe('the title as the alias of a wiki link', () => {
    /**
     * The title of the entry, the name the plugin makes from it, and the name
     * of the note in the vault, which differs once the user renamed it.
     */
    function useTitle(
      title: string,
      fileName: string,
      nameInVault = fileName,
    ): void {
      (ctx.citationService.getTitleForCitekey as jest.Mock).mockReturnValue({
        ok: true,
        value: title,
      });

      (ctx.noteService.getPathForCitekey as jest.Mock).mockReturnValue(
        `Reading notes/${fileName}.md`,
      );
      (
        ctx.noteService.getOrCreateLiteratureNoteFile as jest.Mock
      ).mockResolvedValue({
        path: `Reading notes/${nameInVault}.md`,
        name: `${nameInVault}.md`,
      });
    }

    // A file name cannot hold a backslash, so without the alias the link shows
    // `$_psi$`, which is no formula any more.
    it('shows the title of a note whose name lost its formula', async () => {
      useTitle('$\\psi(2S)$ Suppression', '$_psi(2S)$ Suppression');
      (ctx.citationService.getEntry as jest.Mock).mockReturnValue({
        ok: true,
        value: makeEntry({ hasTexTitle: () => true }),
      });

      await action.onChoose(makeEntry() as never);

      expect(ctx._editor.replaceSelection).toHaveBeenCalledWith(
        '[[link|$\\psi(2S)$ Suppression]]',
      );
    });

    // Only an alias is rendered, so a formula needs one even when it fits into
    // the file name as it is. Prices are no formula.
    it.each([
      [
        'adds the alias for a formula',
        'Observation of $CP$ violation in $B_s$ decays',
        '[[link|Observation of $CP$ violation in $B_s$ decays]]',
      ],
      ['adds no alias for prices', 'Between $5 and $10', '[[link]]'],
    ])(
      '%s in a title that is the file name',
      async (_name, title, expected) => {
        useTitle(title, title);
        (ctx.citationService.getEntry as jest.Mock).mockReturnValue({
          ok: true,
          value: makeEntry({ hasTexTitle: () => true }),
        });

        await action.onChoose(makeEntry() as never);

        expect(ctx._editor.replaceSelection).toHaveBeenCalledWith(expected);
      },
    );

    it('puts a title with a line break on one line', async () => {
      useTitle('Deep learning:\na review ', 'Deep learning_ a review');

      await action.onChoose(makeEntry() as never);

      expect(ctx._editor.replaceSelection).toHaveBeenCalledWith(
        '[[link|Deep learning: a review]]',
      );
    });

    // Obsidian makes a plain space of a non-breaking one in a file name, and
    // composes accents. The link already reads like the title then.
    it.each([
      ['a non-breaking space', 'A boson at 125\u00a0GeV', 'A boson at 125 GeV'],
      ['a decomposed accent', 'Poincare\u0301 maps', 'Poincar\u00e9 maps'],
    ])('adds no alias for %s', async (_name, title, fileName) => {
      useTitle(title, fileName);

      await action.onChoose(makeEntry() as never);

      expect(ctx._editor.replaceSelection).toHaveBeenCalledWith('[[link]]');
    });

    // Obsidian prints an alias as plain text, so a tag would be read as such.
    it.each([
      [
        'without the tags of Zotero',
        'Role of <i>TP53</i> in H<sub>2</sub>O',
        'Role of TP53 in H2O',
      ],
      [
        'with a tag that is not one of them',
        '<span class="nocase">Der <span lang="de">Berg</span></span> & <x>',
        'Der <span lang="de">Berg</span> & <x>',
      ],
    ])('shows a title %s', async (_name, title, alias) => {
      useTitle(title, 'Name');

      await action.onChoose(makeEntry() as never);

      expect(ctx._editor.replaceSelection).toHaveBeenCalledWith(
        `[[link|${alias}]]`,
      );
    });

    // A link ends at its first `]]`, and Reading view refuses a `[[` in it.
    it.each(['An end ]] inside', 'Synthesis of [[Cp]2Ru] here'])(
      'leaves out a title the link syntax cannot hold: %s',
      async (title) => {
        useTitle(title, 'Name');

        await action.onChoose(makeEntry() as never);

        expect(ctx._editor.replaceSelection).toHaveBeenCalledWith('[[link]]');
      },
    );

    // Obsidian trims both parts of a link, so the space is not shown. Without it
    // the last bracket would become a part of the closing `]]`.
    it('keeps the bracket at the end of a title inside the link', async () => {
      useTitle('What is: [this]', 'What is_ [this]');

      await action.onChoose(makeEntry() as never);

      expect(ctx._editor.replaceSelection).toHaveBeenCalledWith(
        '[[link|What is: [this] ]]',
      );
    });

    it('keeps the bracket at the end of the display template', async () => {
      (
        ctx.settings as { literatureNoteLinkDisplayTemplate: string }
      ).literatureNoteLinkDisplayTemplate = '[{{authorString}}, {{year}}]';
      (ctx.templateService.render as jest.Mock).mockReturnValue({
        ok: true,
        value: '[Smith, 2023]',
      });

      await action.onChoose(makeEntry() as never);

      expect(ctx._editor.replaceSelection).toHaveBeenCalledWith(
        '[[link|[Smith, 2023] ]]',
      );
    });

    it('keeps the bracket at the end of a note name inside the link', async () => {
      useTitle('[Treatment of asthma]', '[Treatment of asthma]');
      (ctx.platform.workspace.fileToLinktext as jest.Mock).mockReturnValue(
        '[Treatment of asthma]',
      );

      await action.onChoose(makeEntry() as never);

      expect(ctx._editor.replaceSelection).toHaveBeenCalledWith(
        '[[[Treatment of asthma] ]]',
      );
    });

    // An alias is typeset as TeX, and Hayagriva writes math in Typst syntax.
    it.each([
      ['leaves out', 'Maps $f : A -> B$', 'Maps $f _ A -_ B$', '[[link]]'],
      ['shows', 'Maps: a review', 'Maps_ a review', '[[link|Maps: a review]]'],
    ])(
      '%s the Hayagriva title %s',
      async (_verb, title, fileName, expected) => {
        useTitle(title, fileName);
        const entry = new HayagrivaAdapter({
          id: 'maps2024',
          type: 'article',
          title,
        });
        (ctx.citationService.getEntry as jest.Mock).mockReturnValue({
          ok: true,
          value: entry,
        });

        await action.onChoose(entry);

        expect(ctx._editor.replaceSelection).toHaveBeenCalledWith(expected);
      },
    );

    // A `|` ends the cell of a table, so the link would be torn in two.
    it.each(['| one | two |', '> | one | two |'])(
      'escapes the bar of the alias in the table row %s',
      async (row) => {
        ctx._editor.getLine.mockReturnValue(row);
        useTitle('Deep learning: a review', 'Deep learning_ a review');

        await action.onChoose(makeEntry() as never);

        expect(ctx._editor.replaceSelection).toHaveBeenCalledWith(
          '[[link\\|Deep learning: a review]]',
        );
      },
    );

    // Obsidian leaves the backslash of a `\|` in the link, and TeX reads that as
    // a norm. An absolute value is therefore written with a macro, while a norm
    // is right as it is. A second backslash would end the cell.
    it.each([
      [
        'an absolute value',
        'Bounds: $|u|$ and $|V_{cb}|$',
        'Bounds: $\\vert u\\vert$ and $\\vert V_{cb}\\vert$',
      ],
      ['a norm', 'Bounds: $\\|u\\|$', 'Bounds: $\\|u\\|$'],
      [
        'a bar after a line break',
        'Bounds: $a\\\\|b$',
        'Bounds: $a\\\\\\vert b$',
      ],
      ['a bar outside a formula', 'Bounds: P(A|B)', 'Bounds: P(A\\|B)'],
    ])('keeps %s in a table row', async (_name, title, alias) => {
      ctx._editor.getLine.mockReturnValue('| one | two |');
      useTitle(title, 'Bounds');
      (ctx.citationService.getEntry as jest.Mock).mockReturnValue({
        ok: true,
        value: makeEntry({ hasTexTitle: () => true }),
      });

      await action.onChoose(makeEntry() as never);

      expect(ctx._editor.replaceSelection).toHaveBeenCalledWith(
        `[[link\\|${alias}]]`,
      );
    });

    it('writes an absolute value as it is outside a table', async () => {
      useTitle('Bounds: $|u|$', 'Bounds');
      (ctx.citationService.getEntry as jest.Mock).mockReturnValue({
        ok: true,
        value: makeEntry({ hasTexTitle: () => true }),
      });

      await action.onChoose(makeEntry() as never);

      expect(ctx._editor.replaceSelection).toHaveBeenCalledWith(
        '[[link|Bounds: $|u|$]]',
      );
    });

    it.each([
      ['A | B', 'A \\| B'],
      ['Bounds for $|u|$', 'Bounds for $\\vert u\\vert$'],
    ])(
      'keeps the text %s of a Markdown link in a table row',
      async (text, written) => {
        ctx._editor.getLine.mockReturnValue('| one | two |');
        (ctx.platform.workspace.getConfig as jest.Mock).mockReturnValue(true);
        (
          ctx.settings as { literatureNoteLinkDisplayTemplate: string }
        ).literatureNoteLinkDisplayTemplate = '{{title}}';
        (ctx.templateService.render as jest.Mock).mockReturnValue({
          ok: true,
          value: text,
        });

        await action.onChoose(makeEntry() as never);

        expect(ctx._editor.replaceSelection).toHaveBeenCalledWith(
          `[${written}](link)`,
        );
      },
    );

    // The user chose the name, so the link shows it. The title would hide it,
    // which with the default title template means behind the citekey.
    it.each([
      ['the default title template', '@smith2023', '@smith2023'],
      ['a formula in the title', 'On $\\psi$ decays', 'On $_psi$ decays'],
    ])(
      'keeps the name of a note the user renamed, with %s',
      async (_name, title, fileName) => {
        useTitle(title, fileName, 'My favorite paper');
        (ctx.citationService.getEntry as jest.Mock).mockReturnValue({
          ok: true,
          value: makeEntry({ hasTexTitle: () => true }),
        });

        await action.onChoose(makeEntry() as never);

        expect(ctx._editor.replaceSelection).toHaveBeenCalledWith('[[link]]');
      },
    );

    // The note is found without regard to case, so this is no new name.
    it('shows the title of a note whose name differs only in case', async () => {
      useTitle(
        'Deep Learning: A Review',
        'Deep Learning_ A Review',
        'deep learning_ a review',
      );

      await action.onChoose(makeEntry() as never);

      expect(ctx._editor.replaceSelection).toHaveBeenCalledWith(
        '[[link|Deep Learning: A Review]]',
      );
    });

    it('uses the display template for a renamed note as well', async () => {
      useTitle('@smith2023', '@smith2023', 'My favorite paper');
      (
        ctx.settings as { literatureNoteLinkDisplayTemplate: string }
      ).literatureNoteLinkDisplayTemplate = '{{authorString}} ({{year}})';
      (ctx.templateService.render as jest.Mock).mockReturnValue({
        ok: true,
        value: 'Smith (2023)',
      });

      await action.onChoose(makeEntry() as never);

      expect(ctx._editor.replaceSelection).toHaveBeenCalledWith(
        '[[link|Smith (2023)]]',
      );
    });

    it('keeps the note name when the title template makes folders', async () => {
      (
        ctx.settings as { literatureNoteTitleTemplate: string }
      ).literatureNoteTitleTemplate = '{{type}}/{{title}}';
      useTitle('article/A: B', 'A_ B');

      await action.onChoose(makeEntry() as never);

      expect(ctx._editor.replaceSelection).toHaveBeenCalledWith('[[link]]');
    });
  });
});

describe('OpenNoteAction (additional)', () => {
  let ctx: ReturnType<typeof makeCtx>;
  let action: OpenNoteAction;

  beforeEach(() => {
    ctx = makeCtx();
    action = new OpenNoteAction(ctx);
    (ctx.platform.notifications.show as jest.Mock).mockClear();
  });

  it('execute() opens note for provided citekey', async () => {
    await action.execute({ citekey: 'test2024' });

    expect(ctx.noteService.openLiteratureNote).toHaveBeenCalledWith(
      'test2024',
      ctx.libraryService.library,
      false,
      undefined,
    );
  });

  it('execute() is a no-op when no citekey provided', async () => {
    await action.execute({});

    expect(ctx.noteService.openLiteratureNote).not.toHaveBeenCalled();
  });

  it('shows notification when library is null', async () => {
    (ctx.libraryService as { library: null }).library = null;
    const entry = makeEntry();
    const evt = new KeyboardEvent('keyup', { key: 'Enter' });

    await action.onChoose(entry as never, evt);

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citation library is still loading. Please wait.',
    );
  });

  it('shows notification when entry not found', async () => {
    (ctx.citationService.getEntry as jest.Mock).mockReturnValue({
      ok: false,
      error: new Error('Entry not found'),
    });
    const entry = makeEntry();
    const evt = new KeyboardEvent('keyup', { key: 'Enter' });

    await action.onChoose(entry as never, evt);

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Entry not found',
    );
  });

  it('shows notification when openLiteratureNote throws LiteratureNoteNotFoundError', async () => {
    (ctx.noteService.openLiteratureNote as jest.Mock).mockRejectedValue(
      new LiteratureNoteNotFoundError('test2024'),
    );
    const entry = makeEntry();
    const evt = new KeyboardEvent('keyup', { key: 'Enter' });

    await action.onChoose(entry as never, evt);

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      expect.stringContaining('test2024'),
    );
  });

  it('shows generic error when openLiteratureNote throws unexpected error', async () => {
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation();
    (ctx.noteService.openLiteratureNote as jest.Mock).mockRejectedValue(
      new Error('unknown'),
    );
    const entry = makeEntry();
    const evt = new KeyboardEvent('keyup', { key: 'Enter' });

    await action.onChoose(entry as never, evt);

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Unable to open literature note. Please check that the literature note folder exists.',
    );
    consoleSpy.mockRestore();
  });
});

describe('InsertSubsequentCitationAction (additional)', () => {
  let ctx: ReturnType<typeof makeCtx>;
  let action: InsertSubsequentCitationAction;

  beforeEach(() => {
    ctx = makeCtx();
    action = new InsertSubsequentCitationAction(ctx);
  });

  it('shows notification when getMarkdownCitation returns error (non-block path)', () => {
    (ctx.citationService.getMarkdownCitation as jest.Mock).mockReturnValue({
      ok: false,
      error: new Error('Citation format error'),
    });
    const entry = makeEntry();

    action.onChoose(entry as never);

    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citation format error',
    );
    expect(ctx._editor.replaceRange).not.toHaveBeenCalled();
  });

  it('execute() is a no-op for modal-based action', async () => {
    await action.execute({});

    expect(ctx.platform.notifications.show).not.toHaveBeenCalled();
  });
});

describe('citekey-only context menu actions', () => {
  it('OpenNoteAction and InsertNoteLinkAction are visible only on a citekey', () => {
    const ctx = makeCtx();
    for (const action of [
      new OpenNoteAction(ctx),
      new InsertNoteLinkAction(ctx),
    ]) {
      expect(action.isVisible({ citekey: 'test2024' })).toBe(true);
      expect(action.isVisible({ selectedText: 'text' })).toBe(false);
    }
  });
});

describe('ReplaceSelectionWithTemplateAction', () => {
  let ctx: ReturnType<typeof makeCtx>;
  let presenter: { open: jest.Mock };
  let action: ReplaceSelectionWithTemplateAction;

  beforeEach(() => {
    ctx = makeCtx();
    ctx._editor.getSelection.mockReturnValue('PDF: [PDF](zotero://x)');
    (ctx.platform.workspace.getActiveFile as jest.Mock).mockReturnValue({
      path: 'Reading notes/@test2024.md',
      name: '@test2024.md',
    });
    (
      ctx.noteService as unknown as Record<string, jest.Mock>
    ).findCitekeyForFile = jest.fn(() => 'test2024');
    presenter = { open: jest.fn() };
    action = new ReplaceSelectionWithTemplateAction(
      ctx,
      {
        listTemplateSources: jest.fn(),
        readTemplate: jest.fn(),
      } as unknown as IContentTemplateResolver,
      jest.fn(() => Promise.resolve()),
      presenter,
    );
  });

  it('is an editor command shown in the palette and the context menu', () => {
    expect(action.descriptor).toMatchObject({
      id: 'replace-selection-with-template',
      name: 'Insert or replace with template output',
      showInCommandPalette: true,
      showInContextMenu: true,
      requiresEditor: true,
    });
  });

  it('is visible only when text is selected', () => {
    expect(action.isVisible({ selectedText: 'x' })).toBe(true);
    expect(action.isVisible({ selectedText: '' })).toBe(false);
    expect(action.isVisible({ citekey: 'test2024' })).toBe(false);
  });

  it('opens the dialog for the selection of the matched note', async () => {
    await action.execute({});
    expect(presenter.open).toHaveBeenCalledTimes(1);
    const dialog = presenter.open.mock.calls[0][0] as TemplateSelectionDialog;
    expect(dialog).toBeInstanceOf(TemplateSelectionDialog);
    expect(dialog.selection).toEqual({
      citekey: 'test2024',
      filePath: 'Reading notes/@test2024.md',
      text: 'PDF: [PDF](zotero://x)',
    });
    expect(ctx.templateService.getTemplateVariables).toHaveBeenCalledWith({
      id: 'test2024',
    });
  });

  // Issue #93: links must be insertable where the note has no such text yet.
  it('opens the dialog to insert at the cursor when nothing is selected', async () => {
    ctx._editor.getSelection.mockReturnValue('');
    await action.execute({});
    expect(presenter.open).toHaveBeenCalledTimes(1);
    const dialog = presenter.open.mock.calls[0][0] as TemplateSelectionDialog;
    expect(dialog.inserts).toBe(true);
  });

  it('asks for the note in the editor when there is no editor', async () => {
    (ctx.platform.workspace.getActiveEditor as jest.Mock).mockReturnValue(null);
    await action.execute({});
    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citations: Open the literature note in the editor first.',
    );
    expect(presenter.open).not.toHaveBeenCalled();
  });

  it('stops when the note matches no entry', async () => {
    (
      ctx.noteService as unknown as Record<string, jest.Mock>
    ).findCitekeyForFile.mockReturnValue(null);
    await action.execute({});
    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citations: "@test2024.md" does not match any library entry.',
    );
    expect(presenter.open).not.toHaveBeenCalled();
  });

  it('reports a note that cannot be matched because a template fails', async () => {
    (
      ctx.noteService as unknown as Record<string, jest.Mock>
    ).findCitekeyForFile.mockImplementation(() => {
      throw new Error('Template render failed');
    });
    await action.execute({});
    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citations: Could not match "@test2024.md" — Template render failed',
    );
    expect(presenter.open).not.toHaveBeenCalled();
  });

  it('stops when the library is not loaded', async () => {
    (ctx.libraryService as unknown as { library: unknown }).library = null;
    await action.execute({});
    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citations: Library is not loaded yet.',
    );
  });

  it('stops when there is no active file', async () => {
    (ctx.platform.workspace.getActiveFile as jest.Mock).mockReturnValue(null);
    await action.execute({});
    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citations: No active file.',
    );
  });

  it('reports an entry that cannot be read', async () => {
    (ctx.citationService.getEntry as jest.Mock).mockReturnValue({
      ok: false,
      error: new Error('Entry not found'),
    });
    await action.execute({});
    expect(ctx.platform.notifications.show).toHaveBeenCalledWith(
      'Citations: Entry not found',
    );
    expect(presenter.open).not.toHaveBeenCalled();
  });
});
