/** @jest-environment jsdom */
import { NoteService } from '../../src/notes/note.service';
import { TemplateService } from '../../src/template/template.service';
import { CitationsPluginSettings } from '../../src/ui/settings/settings';
import { Entry, Library } from '../../src/core';
import { createMockPlatformAdapter } from '../helpers/mock-platform';
import type { FigureProvider } from '../../src/figures/figure.service';

jest.mock('obsidian', () => ({ normalizePath: (p: string) => p }), {
  virtual: true,
});

describe('automatic local figures', () => {
  const figure = {
    label: 'Figure 1',
    caption: 'A chart',
    page: 2,
    imagePath: '../Images/Zotero/key/fig-1.png',
  };
  const userText =
    '### Notes\nMy [[links]] and **personal writing**.\n### Annotations\nEdited quotation.\n';

  function setup(prepare = jest.fn().mockResolvedValue([figure])) {
    const platform = createMockPlatformAdapter();
    const settings = new CitationsPluginSettings();
    const templates = new TemplateService(settings);
    const entry = {
      id: 'key',
      toTemplateContext: () => ({ citekey: 'key', title: 'Paper' }),
    } as unknown as Entry;
    const library = new Library({ key: entry });
    const provider: FigureProvider = { prepare };
    const notes = new NoteService(
      platform,
      settings,
      templates,
      async () =>
        userText + '{{#each figures}}![{{label}}]({{imagePath}}){{/each}}',
      undefined,
    );
    notes.setFigureProvider(provider);
    return { platform, notes, library, prepare };
  }

  test('extracts figures before rendering a new note without replacing personal template text', async () => {
    const { platform, notes, library, prepare } = setup();
    await notes.getOrCreateLiteratureNoteFile('key', library);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(platform.vault.create).toHaveBeenCalledWith(
      expect.any(String),
      userText + '![Figure 1](../Images/Zotero/key/fig-1.png)',
    );
  });

  test('never extracts or writes when a literature note already exists', async () => {
    const { platform, notes, library, prepare } = setup();
    const file = { path: 'Reading notes/@key.md', name: '@key.md' };
    jest.spyOn(platform.vault, 'getAbstractFileByPath').mockReturnValue(file);
    expect(await notes.getOrCreateLiteratureNoteFile('key', library)).toEqual(
      file,
    );
    expect(prepare).not.toHaveBeenCalled();
    expect(platform.vault.create).not.toHaveBeenCalled();
    expect(platform.vault.modify).not.toHaveBeenCalled();
  });

  test('extractor failure still creates the ordinary note and warns', async () => {
    const { platform, notes, library } = setup(
      jest.fn().mockRejectedValue(new Error('Missing PDF')),
    );
    await notes.getOrCreateLiteratureNoteFile('key', library);
    expect(platform.vault.create).toHaveBeenCalledWith(
      expect.any(String),
      userText,
    );
    expect(platform.notifications.show).toHaveBeenCalledWith(
      expect.stringContaining('Missing PDF'),
    );
  });

  test('checks again after extraction to avoid overwriting a note created while waiting', async () => {
    const { platform, notes, library, prepare } = setup();
    const file = { path: 'Reading notes/@key.md', name: '@key.md' };
    prepare.mockImplementation(async () => {
      jest.spyOn(platform.vault, 'getAbstractFileByPath').mockReturnValue(file);
      return [figure];
    });
    expect(await notes.getOrCreateLiteratureNoteFile('key', library)).toEqual(
      file,
    );
    expect(platform.vault.create).not.toHaveBeenCalled();
    expect(platform.vault.modify).not.toHaveBeenCalled();
  });
});
