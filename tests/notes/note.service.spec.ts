/** @jest-environment jsdom */
import { NoteService } from '../../src/notes/note.service';
import { TemplateService } from '../../src/template/template.service';
import { CitationsPluginSettings } from '../../src/ui/settings/settings';
import { Library, Entry, TemplateContext } from '../../src/core';
import {
  TemplateRenderError,
  LiteratureNoteNotFoundError,
  EntryNotFoundError,
} from '../../src/core/errors';
import {
  createMockPlatformAdapter,
  IPlatformAdapter,
  IVaultFile,
} from '../helpers/mock-platform';

jest.mock(
  'obsidian',
  () => ({
    App: class {},
    TFile: class {},
    TFolder: class {},
    normalizePath: (path: string) => path,
    PluginSettingTab: class {},
    Setting: class {},
  }),
  { virtual: true },
);

describe('NoteService', () => {
  let noteService: NoteService;
  let platform: IPlatformAdapter;
  let settings: CitationsPluginSettings;
  let templateService: TemplateService;
  let library: Library;

  beforeEach(() => {
    platform = createMockPlatformAdapter();
    settings = new CitationsPluginSettings();
    settings.literatureNoteFolder = 'Reading notes';

    templateService = new TemplateService(settings);
    // Mock templateService methods to avoid complex setup
    jest
      .spyOn(templateService, 'getTemplateVariables')
      .mockReturnValue({} as unknown as TemplateContext);
    jest
      .spyOn(templateService, 'getTitle')
      .mockReturnValue({ ok: true, value: 'My Title' });
    jest
      .spyOn(templateService, 'render')
      .mockReturnValue({ ok: true, value: 'My Content' });

    noteService = new NoteService(platform, settings, templateService);

    library = new Library({
      citekey1: { id: 'citekey1' } as Entry,
    });
  });

  test('getPathForCitekey returns correct path', () => {
    const result = noteService.getPathForCitekey('citekey1', library);
    // Normalize separators for cross-platform compatibility
    const normalized = result.replace(/\\/g, '/');
    expect(normalized).toBe('Reading notes/My Title.md');
  });

  test('getPathForCitekey truncates long filenames', () => {
    const longTitle = 'A'.repeat(250);
    jest
      .spyOn(templateService, 'getTitle')
      .mockReturnValue({ ok: true, value: longTitle });

    const result = noteService.getPathForCitekey('citekey1', library);
    const normalized = result.replace(/\\/g, '/');
    const filename = normalized.split('/').pop()!;
    // 200 chars max + .md = 203 total
    expect(filename.length).toBeLessThanOrEqual(203);
  });

  test('getPathForCitekey replaces disallowed filename characters', () => {
    jest
      .spyOn(templateService, 'getTitle')
      .mockReturnValue({ ok: true, value: 'Title: with * special < chars >' });

    const result = noteService.getPathForCitekey('citekey1', library);
    expect(result).not.toContain(':');
    expect(result).not.toContain('*');
    expect(result).not.toContain('<');
    expect(result).not.toContain('>');
  });

  test('getPathForCitekey collapses newlines from a multi-line title render', () => {
    // A block helper (or multi-line variable) misused in the TITLE template
    // must not smuggle line breaks into the path — that would break lookups
    // and create duplicate notes on every sync.
    jest.spyOn(templateService, 'getTitle').mockReturnValue({
      ok: true,
      value: 'Line one\nLine two\r\nLine three',
    });

    const result = noteService.getPathForCitekey('citekey1', library);
    expect(result).not.toContain('\n');
    expect(result).not.toContain('\r');
    expect(result.replace(/\\/g, '/')).toBe(
      'Reading notes/Line one Line two Line three.md',
    );
  });

  test('getPathForCitekey throws EntryNotFoundError for unknown citekey', () => {
    expect(() => noteService.getPathForCitekey('nonexistent', library)).toThrow(
      EntryNotFoundError,
    );
  });

  describe('getPathForCitekey memoization', () => {
    // Path resolution renders the title template — the hot inner step of
    // reverse lookups and batch scans (O(entries × renders) unmemoized).

    test('renders the title once per citekey and library', () => {
      noteService.getPathForCitekey('citekey1', library);
      noteService.getPathForCitekey('citekey1', library);
      noteService.getPathForCitekey('citekey1', library);

      expect(templateService.getTitle).toHaveBeenCalledTimes(1);
    });

    test('re-renders when a path-relevant setting changes', () => {
      const first = noteService.getPathForCitekey('citekey1', library);
      settings.literatureNoteFolder = 'Elsewhere';
      const second = noteService.getPathForCitekey('citekey1', library);

      expect(first.replace(/\\/g, '/')).toBe('Reading notes/My Title.md');
      expect(second.replace(/\\/g, '/')).toBe('Elsewhere/My Title.md');
    });

    test('re-renders for a fresh library object (reload)', () => {
      noteService.getPathForCitekey('citekey1', library);
      const reloaded = new Library({ citekey1: { id: 'citekey1' } as Entry });
      noteService.getPathForCitekey('citekey1', reloaded);

      expect(templateService.getTitle).toHaveBeenCalledTimes(2);
    });
  });

  describe('shared note lookup index', () => {
    test('scans the vault once across many lookups with a shared index', () => {
      // Both lookups miss every strategy, which exercises all fallback scans.
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([]);
      const twoEntries = new Library({
        citekey1: { id: 'citekey1' } as Entry,
        citekey2: { id: 'citekey2' } as Entry,
      });

      const index = noteService.createNoteLookupIndex();
      noteService.findExistingLiteratureNoteFile('citekey1', twoEntries, index);
      noteService.findExistingLiteratureNoteFile('citekey2', twoEntries, index);

      // One vault snapshot serves every fallback of every lookup — this was
      // O(citekeys × files) with per-call scans.
      expect(platform.vault.getMarkdownFiles).toHaveBeenCalledTimes(1);
    });

    test('shared index still finds a note moved into a subfolder', () => {
      const moved = {
        path: 'Reading notes/archive/My Title.md',
        name: 'My Title.md',
      } as IVaultFile;
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([moved]);

      const index = noteService.createNoteLookupIndex();
      const found = noteService.findExistingLiteratureNoteFile(
        'citekey1',
        library,
        index,
      );

      expect(found).toBe(moved);
    });
  });

  test('getPathForCitekey throws TemplateRenderError on bad template', () => {
    jest.spyOn(templateService, 'getTitle').mockReturnValue({
      ok: false,
      error: new TemplateRenderError('bad template'),
    });

    expect(() => noteService.getPathForCitekey('citekey1', library)).toThrow(
      TemplateRenderError,
    );
  });

  describe('subfolder support in title template', () => {
    // The new sanitizeTitlePath(rendered, hasPathSegments) approach requires
    // the template to contain a literal `/` outside of {{...}} for subfolder
    // mode. We set literatureNoteTitleTemplate accordingly in each test.

    it('produces correct path when template has a literal slash', () => {
      settings.literatureNoteTitleTemplate = '{{type}}/{{citekey}}';
      jest
        .spyOn(templateService, 'getTitle')
        .mockReturnValue({ ok: true, value: 'article/smith2023' });

      const result = noteService.getPathForCitekey('citekey1', library);
      const normalized = result.replace(/\\/g, '/');
      expect(normalized).toBe('Reading notes/article/smith2023.md');
    });

    it('produces correct path with multiple subfolder levels', () => {
      settings.literatureNoteTitleTemplate = '{{type}}/{{year}}/{{citekey}}';
      jest
        .spyOn(templateService, 'getTitle')
        .mockReturnValue({ ok: true, value: 'journal/2024/smith2023' });

      const result = noteService.getPathForCitekey('citekey1', library);
      const normalized = result.replace(/\\/g, '/');
      expect(normalized).toBe('Reading notes/journal/2024/smith2023.md');
    });

    it('strips empty segments caused by consecutive slashes', () => {
      settings.literatureNoteTitleTemplate = '{{type}}//{{citekey}}';
      jest
        .spyOn(templateService, 'getTitle')
        .mockReturnValue({ ok: true, value: 'article//smith2023' });

      const result = noteService.getPathForCitekey('citekey1', library);
      const normalized = result.replace(/\\/g, '/');
      expect(normalized).toBe('Reading notes/article/smith2023.md');
    });

    it('strips whitespace-only segments', () => {
      settings.literatureNoteTitleTemplate = '{{type}}/ /{{citekey}}';
      jest
        .spyOn(templateService, 'getTitle')
        .mockReturnValue({ ok: true, value: 'article/ /smith2023' });

      const result = noteService.getPathForCitekey('citekey1', library);
      const normalized = result.replace(/\\/g, '/');
      expect(normalized).toBe('Reading notes/article/smith2023.md');
    });

    it('sanitizes disallowed characters independently in each segment', () => {
      settings.literatureNoteTitleTemplate = '{{type}}/{{citekey}}';
      jest
        .spyOn(templateService, 'getTitle')
        .mockReturnValue({ ok: true, value: 'Art:icle/smi*th2023' });

      const result = noteService.getPathForCitekey('citekey1', library);
      const normalized = result.replace(/\\/g, '/');
      expect(normalized).toBe('Reading notes/Art_icle/smi_th2023.md');
    });

    it('truncates each segment independently to MAX_FILENAME_LENGTH', () => {
      settings.literatureNoteTitleTemplate = '{{type}}/{{citekey}}';
      const longSegment = 'B'.repeat(250);
      jest
        .spyOn(templateService, 'getTitle')
        .mockReturnValue({ ok: true, value: `${longSegment}/citekey` });

      const result = noteService.getPathForCitekey('citekey1', library);
      const normalized = result.replace(/\\/g, '/');
      const parts = normalized.split('/');
      // parts: ["Reading notes", <truncated>, "citekey.md"]
      expect(parts[1].length).toBeLessThanOrEqual(200);
      expect(parts[2]).toBe('citekey.md');
    });
  });

  describe('getOrCreateLiteratureNoteFile', () => {
    it('calls templateService.render when creating a new file', async () => {
      const mockFile: IVaultFile = {
        path: 'Reading notes/My Title.md',
        name: 'My Title.md',
      };

      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([]);
      (platform.vault.createFolder as jest.Mock).mockResolvedValue(undefined);
      (platform.vault.create as jest.Mock).mockResolvedValue(mockFile);

      const renderSpy = jest.spyOn(templateService, 'render');

      await noteService.getOrCreateLiteratureNoteFile('citekey1', library);

      expect(renderSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({}),
      );
      expect(platform.vault.create).toHaveBeenCalledWith(
        expect.stringContaining('My Title.md'),
        'My Content',
      );
    });

    it('throws TemplateRenderError when render fails on new file', async () => {
      jest.spyOn(templateService, 'render').mockReturnValue({
        ok: false,
        error: new TemplateRenderError('bad render'),
      });

      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([]);
      (platform.vault.createFolder as jest.Mock).mockResolvedValue(undefined);

      await expect(
        noteService.getOrCreateLiteratureNoteFile('citekey1', library),
      ).rejects.toThrow(TemplateRenderError);
    });

    it('finds a note moved to a subfolder via recursive search', async () => {
      // The note was moved from "Reading notes/My Title.md"
      // to "Reading notes/archive/My Title.md"
      const movedFile: IVaultFile = {
        path: 'Reading notes/archive/My Title.md',
        name: 'My Title.md',
      };

      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
      (platform.vault.isFile as jest.Mock).mockReturnValue(false);
      // But the file exists under a subfolder
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([
        movedFile,
      ]);

      const result = await noteService.getOrCreateLiteratureNoteFile(
        'citekey1',
        library,
      );

      expect(result).toBe(movedFile);
      // Should NOT have created a new file
      expect(platform.vault.create).not.toHaveBeenCalled();
    });

    it('creates note in correct subfolder when title template includes path separators', async () => {
      jest
        .spyOn(templateService, 'getTitle')
        .mockReturnValue({ ok: true, value: 'article/smith2023' });

      const mockFile: IVaultFile = {
        path: 'Reading notes/article/smith2023.md',
        name: 'smith2023.md',
      };

      (platform.vault.getAbstractFileByPath as jest.Mock)
        // First call: exact path lookup for the note — not found
        .mockReturnValueOnce(null)
        // findExistingLiteratureNoteFile second path (isFile check) — not applicable
        // ensureFolderExists checks "Reading notes" parent
        .mockReturnValueOnce(null) // isFolder check
        .mockReturnValueOnce({ path: 'Reading notes' }) // ensureFolderExists parent
        .mockReturnValueOnce(null); // ensureFolderExists child
      (platform.vault.isFile as jest.Mock).mockReturnValue(false);
      (platform.vault.isFolder as jest.Mock).mockReturnValue(false);
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([]);
      (platform.vault.createFolder as jest.Mock).mockResolvedValue(undefined);
      (platform.vault.create as jest.Mock).mockResolvedValue(mockFile);

      const result = await noteService.getOrCreateLiteratureNoteFile(
        'citekey1',
        library,
      );

      expect(result).toBe(mockFile);
      expect(platform.vault.create).toHaveBeenCalledWith(
        expect.stringContaining('article'),
        'My Content',
      );
    });

    it('finds notes outside the literature note folder via vault-wide search (#256)', async () => {
      // A file with the same name exists outside the literature note folder
      const outsideFile: IVaultFile = {
        path: 'Other folder/My Title.md',
        name: 'My Title.md',
      };

      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
      (platform.vault.isFile as jest.Mock).mockReturnValue(false);
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([
        outsideFile,
      ]);

      const result = await noteService.getOrCreateLiteratureNoteFile(
        'citekey1',
        library,
      );

      // Vault-wide fallback should find the moved note without creating a duplicate
      expect(result).toBe(outsideFile);
      expect(platform.vault.create).not.toHaveBeenCalled();
    });

    it.each(['', '/'])(
      'finds a note in a subfolder when the note folder is the vault root (%p)',
      async (noteFolder) => {
        // The same root-spelling trap as #256 on the folder-scoped pass:
        // normalizePath maps both '' and '/' to '/', which is a prefix of no
        // vault-relative path, so the scoped basename search matched nothing.
        settings.literatureNoteFolder = noteFolder;
        const nested: IVaultFile = {
          path: 'Subfolder/My Title.md',
          name: 'My Title.md',
        };

        (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(
          null,
        );
        (platform.vault.isFile as jest.Mock).mockReturnValue(false);
        (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([
          nested,
        ]);

        const result = await noteService.getOrCreateLiteratureNoteFile(
          'citekey1',
          library,
        );

        expect(result).toBe(nested);
        expect(platform.vault.create).not.toHaveBeenCalled();
      },
    );
  });

  describe('findExistingLiteratureNoteFile', () => {
    it('returns IVaultFile when found by exact path', () => {
      const mockFile: IVaultFile = {
        path: 'Reading notes/My Title.md',
        name: 'My Title.md',
      };

      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(
        mockFile,
      );
      (platform.vault.isFile as jest.Mock).mockReturnValue(true);

      const result = noteService.findExistingLiteratureNoteFile(
        'citekey1',
        library,
      );
      expect(result).toBe(mockFile);
    });

    it('returns IVaultFile when found by case-insensitive match', () => {
      const mockFile: IVaultFile = {
        path: 'reading notes/my title.md',
        name: 'my title.md',
      };

      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([
        mockFile,
      ]);

      const result = noteService.findExistingLiteratureNoteFile(
        'citekey1',
        library,
      );
      expect(result).toBe(mockFile);
    });

    it('returns null when note does not exist', () => {
      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([]);

      const result = noteService.findExistingLiteratureNoteFile(
        'citekey1',
        library,
      );
      expect(result).toBeNull();
    });

    it('does not match a sibling folder that merely shares the name prefix', () => {
      // 'Reading notes archive' must not be treated as inside 'Reading notes'.
      const sibling: IVaultFile = {
        path: 'Reading notes archive/My Title.md',
        name: 'My Title.md',
      };

      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
      (platform.vault.isFile as jest.Mock).mockReturnValue(false);
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([sibling]);

      // Found only by the vault-wide pass, never by the folder-scoped one —
      // observable through the warning that pass logs.
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        expect(
          noteService.findExistingLiteratureNoteFile('citekey1', library),
        ).toBe(sibling);
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining('outside the literature note folder'),
        );
      } finally {
        warn.mockRestore();
      }
    });

    it('scopes the folder search to the folder setting verbatim', () => {
      // The folder setting builds the note path as typed, so a setting with
      // stray whitespace stores notes under that exact name. Normalizing it
      // differently for the search would push every lookup into the
      // vault-wide pass, which reaches notes the user never designated.
      settings.literatureNoteFolder = '  Reading notes';
      const nested: IVaultFile = {
        path: '  Reading notes/archive/My Title.md',
        name: 'My Title.md',
      };

      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
      (platform.vault.isFile as jest.Mock).mockReturnValue(false);
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([nested]);

      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        expect(
          noteService.findExistingLiteratureNoteFile('citekey1', library),
        ).toBe(nested);
        expect(warn).not.toHaveBeenCalled();
      } finally {
        warn.mockRestore();
      }
    });

    it('leaves an ambiguous vault-wide basename match unused', () => {
      // Two unrelated notes share the rendered basename and neither sits in
      // the literature note folder. Adopting either is a coin flip, and a
      // batch update writes to whichever was adopted.
      const moved: IVaultFile = {
        path: 'Projects/My Title.md',
        name: 'My Title.md',
      };
      const unrelated: IVaultFile = {
        path: 'Archive/My Title.md',
        name: 'My Title.md',
      };

      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
      (platform.vault.isFile as jest.Mock).mockReturnValue(false);
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([
        moved,
        unrelated,
      ]);

      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        expect(
          noteService.findExistingLiteratureNoteFile('citekey1', library),
        ).toBeNull();
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining('none was used'),
        );
      } finally {
        warn.mockRestore();
      }
    });

    it('resolves an ambiguous basename through the frontmatter identifier', () => {
      // The identifier field names the note exactly, so an ambiguous basename
      // must fall through to it instead of short-circuiting on a guess.
      settings.noteIdentifierField = 'citekey';
      const decoy: IVaultFile = {
        path: 'Projects/My Title.md',
        name: 'My Title.md',
      };
      const tagged: IVaultFile = {
        path: 'Archive/My Title.md',
        name: 'My Title.md',
      };

      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
      (platform.vault.isFile as jest.Mock).mockReturnValue(false);
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([
        decoy,
        tagged,
      ]);
      (platform.vault.getFrontmatter as jest.Mock).mockImplementation(
        (file: IVaultFile) =>
          file === tagged ? { citekey: 'citekey1' } : null,
      );

      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        expect(
          noteService.findExistingLiteratureNoteFile('citekey1', library),
        ).toBe(tagged);
      } finally {
        warn.mockRestore();
      }
    });

    it('returns null when path matches a non-file abstract file', () => {
      const notAFile: IVaultFile = {
        path: 'Reading notes/My Title.md',
        name: 'My Title.md',
      };

      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(
        notAFile,
      );
      // isFile returns false — simulates a folder or other abstract file
      (platform.vault.isFile as jest.Mock).mockReturnValue(false);
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([]);

      const result = noteService.findExistingLiteratureNoteFile(
        'citekey1',
        library,
      );
      expect(result).toBeNull();
    });
  });

  describe('openLiteratureNote', () => {
    it('propagates errors from getOrCreateLiteratureNoteFile', async () => {
      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([]);
      (platform.vault.createFolder as jest.Mock).mockRejectedValue(
        new Error('Disk full'),
      );
      (platform.vault.create as jest.Mock).mockRejectedValue(
        new Error('Disk full'),
      );

      await expect(
        noteService.openLiteratureNote('citekey1', library, false),
      ).rejects.toThrow();
    });

    it('opens the file in the requested pane on success', async () => {
      const mockFile: IVaultFile = {
        path: 'Reading notes/My Title.md',
        name: 'My Title.md',
      };

      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(
        mockFile,
      );
      (platform.vault.isFile as jest.Mock).mockReturnValue(true);

      await noteService.openLiteratureNote('citekey1', library, true);

      expect(platform.workspace.openFile).toHaveBeenCalledWith(mockFile, true);
    });

    describe('with disableAutomaticNoteCreation enabled', () => {
      beforeEach(() => {
        settings.disableAutomaticNoteCreation = true;
      });

      it('opens existing note without creating a new one', async () => {
        const mockFile: IVaultFile = {
          path: 'Reading notes/My Title.md',
          name: 'My Title.md',
        };

        (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(
          mockFile,
        );
        (platform.vault.isFile as jest.Mock).mockReturnValue(true);

        await noteService.openLiteratureNote('citekey1', library, false);

        expect(platform.workspace.openFile).toHaveBeenCalledWith(
          mockFile,
          false,
        );
        expect(platform.vault.create).not.toHaveBeenCalled();
      });

      it('throws LiteratureNoteNotFoundError when note does not exist', async () => {
        (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(
          null,
        );
        (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([]);

        await expect(
          noteService.openLiteratureNote('citekey1', library, false),
        ).rejects.toThrow(LiteratureNoteNotFoundError);
      });
    });

    describe('with disableAutomaticNoteCreation disabled (default)', () => {
      it('creates note when it does not exist', async () => {
        const mockFile: IVaultFile = {
          path: 'Reading notes/My Title.md',
          name: 'My Title.md',
        };

        (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(
          null,
        );
        (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([]);
        (platform.vault.createFolder as jest.Mock).mockResolvedValue(undefined);
        (platform.vault.create as jest.Mock).mockResolvedValue(mockFile);

        await noteService.openLiteratureNote('citekey1', library, false);

        expect(platform.vault.create).toHaveBeenCalled();
        expect(platform.workspace.openFile).toHaveBeenCalledWith(
          mockFile,
          false,
        );
      });
    });
  });

  describe('frontmatter-based note lookup (#53)', () => {
    it('finds a renamed note via frontmatter citekey field', () => {
      settings.noteIdentifierField = 'citekey';

      const renamedFile: IVaultFile = {
        path: 'Reading notes/Smithson - 2020 Paper.md',
        name: 'Smithson - 2020 Paper.md',
      };

      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([
        renamedFile,
      ]);
      (platform.vault.getFrontmatter as jest.Mock).mockReturnValue({
        citekey: 'citekey1',
      });

      const result = noteService.findExistingLiteratureNoteFile(
        'citekey1',
        library,
      );
      expect(result).toBe(renamedFile);
    });

    it('returns null when frontmatter field does not match', () => {
      settings.noteIdentifierField = 'citekey';

      const otherFile: IVaultFile = {
        path: 'Reading notes/Other Note.md',
        name: 'Other Note.md',
      };

      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([
        otherFile,
      ]);
      (platform.vault.getFrontmatter as jest.Mock).mockReturnValue({
        citekey: 'different_key',
      });

      const result = noteService.findExistingLiteratureNoteFile(
        'citekey1',
        library,
      );
      expect(result).toBeNull();
    });

    it('skips frontmatter lookup when noteIdentifierField is empty', () => {
      settings.noteIdentifierField = '';

      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([]);

      const result = noteService.findExistingLiteratureNoteFile(
        'citekey1',
        library,
      );
      expect(result).toBeNull();
      expect(platform.vault.getFrontmatter).not.toHaveBeenCalled();
    });

    it('handles files with no frontmatter gracefully', () => {
      settings.noteIdentifierField = 'citekey';

      const fileNoFm: IVaultFile = {
        path: 'Reading notes/No Frontmatter.md',
        name: 'No Frontmatter.md',
      };

      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([
        fileNoFm,
      ]);
      (platform.vault.getFrontmatter as jest.Mock).mockReturnValue(null);

      const result = noteService.findExistingLiteratureNoteFile(
        'citekey1',
        library,
      );
      expect(result).toBeNull();
    });

    it('works with a custom identifier field name', () => {
      settings.noteIdentifierField = 'zotero_id';

      const renamedFile: IVaultFile = {
        path: 'Reading notes/Custom Note.md',
        name: 'Custom Note.md',
      };

      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([
        renamedFile,
      ]);
      (platform.vault.getFrontmatter as jest.Mock).mockReturnValue({
        zotero_id: 'citekey1',
      });

      const result = noteService.findExistingLiteratureNoteFile(
        'citekey1',
        library,
      );
      expect(result).toBe(renamedFile);
    });

    it('coerces numeric frontmatter values to string for comparison', () => {
      settings.noteIdentifierField = 'id';

      // Library has an entry whose citekey is the string "citekey1".
      // The frontmatter stores a numeric value that, when coerced to
      // string, equals the citekey we are searching for.
      library = new Library({
        '42': { id: '42' } as Entry,
      });

      const file: IVaultFile = {
        path: 'Reading notes/Numeric ID.md',
        name: 'Numeric ID.md',
      };

      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([file]);
      (platform.vault.getFrontmatter as jest.Mock).mockReturnValue({
        id: 42,
      });

      const result = noteService.findExistingLiteratureNoteFile('42', library);
      expect(result).toBe(file);
    });

    it('prefers filename match over frontmatter match', () => {
      settings.noteIdentifierField = 'citekey';

      const filenameMatch: IVaultFile = {
        path: 'reading notes/my title.md',
        name: 'my title.md',
      };
      const frontmatterMatch: IVaultFile = {
        path: 'Reading notes/Renamed Note.md',
        name: 'Renamed Note.md',
      };

      (platform.vault.getAbstractFileByPath as jest.Mock).mockReturnValue(null);
      (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue([
        filenameMatch,
        frontmatterMatch,
      ]);
      (platform.vault.getFrontmatter as jest.Mock).mockReturnValue({
        citekey: 'citekey1',
      });

      const result = noteService.findExistingLiteratureNoteFile(
        'citekey1',
        library,
      );
      // Case-insensitive path match (level 2) should win over frontmatter (level 5)
      expect(result).toBe(filenameMatch);
    });
  });

  describe('filenameSanitizationReplacement setting (#59)', () => {
    it('replaces disallowed characters with space when configured', () => {
      settings.filenameSanitizationReplacement = ' ';
      jest
        .spyOn(templateService, 'getTitle')
        .mockReturnValue({ ok: true, value: 'Title: Subtitle' });

      const result = noteService.getPathForCitekey('citekey1', library);
      const normalized = result.replace(/\\/g, '/');
      expect(normalized).toBe('Reading notes/Title  Subtitle.md');
    });

    it('replaces disallowed characters with dash when configured', () => {
      settings.filenameSanitizationReplacement = '-';
      jest
        .spyOn(templateService, 'getTitle')
        .mockReturnValue({ ok: true, value: 'Title: Subtitle' });

      const result = noteService.getPathForCitekey('citekey1', library);
      const normalized = result.replace(/\\/g, '/');
      expect(normalized).toBe('Reading notes/Title- Subtitle.md');
    });

    it('removes disallowed characters when replacement is empty string', () => {
      settings.filenameSanitizationReplacement = '';
      jest
        .spyOn(templateService, 'getTitle')
        .mockReturnValue({ ok: true, value: 'Title: Subtitle' });

      const result = noteService.getPathForCitekey('citekey1', library);
      const normalized = result.replace(/\\/g, '/');
      expect(normalized).toBe('Reading notes/Title Subtitle.md');
    });

    it('defaults to underscore replacement', () => {
      jest
        .spyOn(templateService, 'getTitle')
        .mockReturnValue({ ok: true, value: 'Title: Subtitle' });

      const result = noteService.getPathForCitekey('citekey1', library);
      const normalized = result.replace(/\\/g, '/');
      expect(normalized).toBe('Reading notes/Title_ Subtitle.md');
    });

    it('applies replacement in subfolder path segments', () => {
      settings.filenameSanitizationReplacement = ' ';
      settings.literatureNoteTitleTemplate = '{{type}}/{{citekey}}';
      jest
        .spyOn(templateService, 'getTitle')
        .mockReturnValue({ ok: true, value: 'Art:icle/smi*th' });

      const result = noteService.getPathForCitekey('citekey1', library);
      const normalized = result.replace(/\\/g, '/');
      expect(normalized).toBe('Reading notes/Art icle/smi th.md');
    });

    it('uses replacement for slash in variable values', () => {
      settings.filenameSanitizationReplacement = '-';
      settings.literatureNoteTitleTemplate = '{{title}}';

      jest
        .spyOn(templateService, 'getTemplateVariables')
        .mockReturnValue({ title: 'Author A / Author B' } as never);
      jest
        .spyOn(templateService, 'getTitle')
        .mockReturnValue({ ok: true, value: 'Author A - Author B' });

      const result = noteService.getPathForCitekey('citekey1', library);
      const normalized = result.replace(/\\/g, '/');
      expect(normalized).toBe('Reading notes/Author A - Author B.md');
    });

    it('handles multiple disallowed characters with custom replacement', () => {
      settings.filenameSanitizationReplacement = '';
      jest
        .spyOn(templateService, 'getTitle')
        .mockReturnValue({ ok: true, value: 'A*B"C\\D<E>F:G|H?I' });

      const result = noteService.getPathForCitekey('citekey1', library);
      expect(result).not.toMatch(/[*"\\<>:|?]/);
      const filename = result.replace(/\\/g, '/').split('/').pop()!;
      expect(filename).toBe('ABCDEFGHI.md');
    });

    it('uses multi-character replacement string', () => {
      settings.filenameSanitizationReplacement = ' - ';
      jest
        .spyOn(templateService, 'getTitle')
        .mockReturnValue({ ok: true, value: 'Title: Subtitle' });

      const result = noteService.getPathForCitekey('citekey1', library);
      const normalized = result.replace(/\\/g, '/');
      // `:` replaced with ` - `, original space after colon preserved
      expect(normalized).toBe('Reading notes/Title -  Subtitle.md');
    });
  });

  describe('slash handling in note titles — comprehensive scenarios', () => {
    // These tests exercise all combinations of template slash presence
    // and data slash presence to verify correct sanitization behavior.

    describe('template WITHOUT `/`, title WITHOUT `/`', () => {
      it('should produce a simple filename from a simple title', () => {
        settings.literatureNoteTitleTemplate = '{{title}}';
        jest
          .spyOn(templateService, 'getTitle')
          .mockReturnValue({ ok: true, value: 'My Book' });

        const result = noteService.getPathForCitekey('citekey1', library);
        const normalized = result.replace(/\\/g, '/');
        expect(normalized).toBe('Reading notes/My Book.md');
      });

      it('should produce a filename with @ prefix from default template', () => {
        settings.literatureNoteTitleTemplate = '@{{citekey}}';
        jest
          .spyOn(templateService, 'getTitle')
          .mockReturnValue({ ok: true, value: '@smith2024' });

        const result = noteService.getPathForCitekey('citekey1', library);
        const normalized = result.replace(/\\/g, '/');
        expect(normalized).toBe('Reading notes/@smith2024.md');
      });
    });

    describe('template WITHOUT `/`, title WITH `/`', () => {
      it('should replace slash with underscore when title has a single slash', () => {
        settings.literatureNoteTitleTemplate = '{{title}}';
        // sanitizeVariablesForPath replaces `/` in data BEFORE getTitle is called,
        // so getTitle receives already-sanitized variables and returns sanitized output
        jest
          .spyOn(templateService, 'getTitle')
          .mockReturnValue({ ok: true, value: 'Author A _ Author B' });

        const result = noteService.getPathForCitekey('citekey1', library);
        const normalized = result.replace(/\\/g, '/');
        expect(normalized).toBe('Reading notes/Author A _ Author B.md');
      });

      it('should replace multiple slashes with underscores', () => {
        settings.literatureNoteTitleTemplate = '{{title}}';
        // After sanitizeVariablesForPath, all `/` in data are `_`
        jest
          .spyOn(templateService, 'getTitle')
          .mockReturnValue({ ok: true, value: 'A_B_C' });

        const result = noteService.getPathForCitekey('citekey1', library);
        const normalized = result.replace(/\\/g, '/');
        expect(normalized).toBe('Reading notes/A_B_C.md');
      });

      it('should not affect citekey prefix when title has a slash', () => {
        settings.literatureNoteTitleTemplate = '@{{citekey}}';
        jest
          .spyOn(templateService, 'getTitle')
          .mockReturnValue({ ok: true, value: '@rw-123' });

        const result = noteService.getPathForCitekey('citekey1', library);
        const normalized = result.replace(/\\/g, '/');
        // citekey without slashes is unaffected even though the DISALLOWED_FILENAME regex applies
        expect(normalized).toBe('Reading notes/@rw-123.md');
      });
    });

    describe('template WITH `/`, title WITHOUT `/`', () => {
      it('should create subdirectory from type/citekey template', () => {
        settings.literatureNoteTitleTemplate = '{{type}}/{{citekey}}';
        jest
          .spyOn(templateService, 'getTitle')
          .mockReturnValue({ ok: true, value: 'book/smith2024' });

        const result = noteService.getPathForCitekey('citekey1', library);
        const normalized = result.replace(/\\/g, '/');
        expect(normalized).toBe('Reading notes/book/smith2024.md');
      });

      it('should create subdirectory from containerTitle/citekey template', () => {
        settings.literatureNoteTitleTemplate = '{{containerTitle}}/{{citekey}}';
        jest
          .spyOn(templateService, 'getTitle')
          .mockReturnValue({ ok: true, value: 'Nature/smith2024' });

        const result = noteService.getPathForCitekey('citekey1', library);
        const normalized = result.replace(/\\/g, '/');
        expect(normalized).toBe('Reading notes/Nature/smith2024.md');
      });

      it('should create subdirectory from year/title template', () => {
        settings.literatureNoteTitleTemplate = '{{year}}/{{title}}';
        jest
          .spyOn(templateService, 'getTitle')
          .mockReturnValue({ ok: true, value: '2024/My Book' });

        const result = noteService.getPathForCitekey('citekey1', library);
        const normalized = result.replace(/\\/g, '/');
        expect(normalized).toBe('Reading notes/2024/My Book.md');
      });
    });

    describe('template WITH `/`, title WITH `/` — known defect', () => {
      /**
       * KNOWN DEFECT: When the template contains a literal `/` for
       * subdirectory organisation AND the rendered variable values also
       * contain `/`, the current implementation cannot distinguish
       * between template-originated and data-originated slashes in the
       * rendered string.
       *
       * Example: template = `{{type}}/{{title}}`
       *   type = "article", title = "A / B"
       *   rendered = "article/A / B"
       *   split('/') => ["article", "A ", " B"]  — creates 2 subdirs instead of 1
       *
       * The old `sanitizeVariablesForPath` approach (which replaced `/`
       * in variable values BEFORE rendering) handled this correctly.
       * The developer should restore pre-render variable sanitization
       * for this combined case.
       *
       * Marking test as `.failing()` to document the expected correct
       * behavior. Once the code is fixed, this test will start passing
       * and the `.failing()` should be removed.
       *
       * NOTE: The expected output uses the default replacement character
       * (`_`). Since filenameSanitizationReplacement is configurable
       * (#59), the actual replacement depends on the setting value.
       * The beforeEach block resets settings to defaults (`_`) each run.
       */
      it.failing(
        'should replace data slashes while preserving template slashes',
        () => {
          settings.literatureNoteTitleTemplate = '{{type}}/{{title}}';
          // Rendered: "article/A / B" — after split: ["article", "A ", " B"]
          // Expected: "article/A _ B" — template slash creates dir, data slash is sanitized
          jest
            .spyOn(templateService, 'getTitle')
            .mockReturnValue({ ok: true, value: 'article/A / B' });

          const result = noteService.getPathForCitekey('citekey1', library);
          const normalized = result.replace(/\\/g, '/');
          expect(normalized).toBe('Reading notes/article/A _ B.md');
        },
      );
    });

    describe('LITERAL_SLASH_RE edge cases', () => {
      it('should detect slash after closing }} in template', () => {
        settings.literatureNoteTitleTemplate = '{{type}}/{{citekey}}';
        jest
          .spyOn(templateService, 'getTitle')
          .mockReturnValue({ ok: true, value: 'book/smith2024' });

        const result = noteService.getPathForCitekey('citekey1', library);
        const normalized = result.replace(/\\/g, '/');
        // Slash between }} and {{ is a literal path separator
        expect(normalized).toBe('Reading notes/book/smith2024.md');
      });

      it('should detect slash at the beginning of template', () => {
        settings.literatureNoteTitleTemplate = 'prefix/{{citekey}}';
        jest
          .spyOn(templateService, 'getTitle')
          .mockReturnValue({ ok: true, value: 'prefix/smith2024' });

        const result = noteService.getPathForCitekey('citekey1', library);
        const normalized = result.replace(/\\/g, '/');
        expect(normalized).toBe('Reading notes/prefix/smith2024.md');
      });

      it('should detect slash at the end of template', () => {
        settings.literatureNoteTitleTemplate = '{{type}}/suffix';
        jest
          .spyOn(templateService, 'getTitle')
          .mockReturnValue({ ok: true, value: 'article/suffix' });

        const result = noteService.getPathForCitekey('citekey1', library);
        const normalized = result.replace(/\\/g, '/');
        expect(normalized).toBe('Reading notes/article/suffix.md');
      });

      it('should NOT treat slash inside {{...}} as a path separator', () => {
        // Template with no literal slash — only inside Handlebars expression
        settings.literatureNoteTitleTemplate = '{{title}}';
        // sanitizeVariablesForPath already replaced `/` before getTitle
        jest
          .spyOn(templateService, 'getTitle')
          .mockReturnValue({ ok: true, value: 'A_B' });

        const result = noteService.getPathForCitekey('citekey1', library);
        const normalized = result.replace(/\\/g, '/');
        expect(normalized).toBe('Reading notes/A_B.md');
      });

      it('should treat only literal text slashes as path separators', () => {
        // Template: literal text "notes" / then handlebars
        settings.literatureNoteTitleTemplate = 'notes/{{citekey}}';
        jest
          .spyOn(templateService, 'getTitle')
          .mockReturnValue({ ok: true, value: 'notes/smith2024' });

        const result = noteService.getPathForCitekey('citekey1', library);
        const normalized = result.replace(/\\/g, '/');
        expect(normalized).toBe('Reading notes/notes/smith2024.md');
      });
    });

    describe('sanitization edge cases in both modes', () => {
      it('should trim leading and trailing whitespace in filename mode', () => {
        settings.literatureNoteTitleTemplate = '{{title}}';
        jest
          .spyOn(templateService, 'getTitle')
          .mockReturnValue({ ok: true, value: '  My Title  ' });

        const result = noteService.getPathForCitekey('citekey1', library);
        const normalized = result.replace(/\\/g, '/');
        expect(normalized).toBe('Reading notes/My Title.md');
      });

      it('should trim whitespace in each segment in path mode', () => {
        settings.literatureNoteTitleTemplate = '{{type}}/{{citekey}}';
        jest
          .spyOn(templateService, 'getTitle')
          .mockReturnValue({ ok: true, value: '  article  /  smith2024  ' });

        const result = noteService.getPathForCitekey('citekey1', library);
        const normalized = result.replace(/\\/g, '/');
        expect(normalized).toBe('Reading notes/article/smith2024.md');
      });

      it('should replace all disallowed characters in filename mode', () => {
        settings.literatureNoteTitleTemplate = '{{title}}';
        jest
          .spyOn(templateService, 'getTitle')
          .mockReturnValue({ ok: true, value: 'A*B"C\\D<E>F:G|H?I' });

        const result = noteService.getPathForCitekey('citekey1', library);
        // None of the disallowed filename characters should remain
        expect(result).not.toMatch(/[*"\\<>:|?]/);
      });

      it('should replace disallowed segment characters in path mode', () => {
        settings.literatureNoteTitleTemplate = '{{type}}/{{title}}';
        jest
          .spyOn(templateService, 'getTitle')
          .mockReturnValue({ ok: true, value: 'book/A*B"C\\D<E>F:G|H?I' });

        const result = noteService.getPathForCitekey('citekey1', library);
        const parts = result.replace(/\\/g, '/').split('/');
        const lastPart = parts[parts.length - 1].replace('.md', '');
        // None of the disallowed segment characters should remain
        expect(lastPart).not.toMatch(/[*"\\<>:|?]/);
      });

      it('should handle empty rendered title gracefully in filename mode', () => {
        settings.literatureNoteTitleTemplate = '{{title}}';
        jest
          .spyOn(templateService, 'getTitle')
          .mockReturnValue({ ok: true, value: '' });

        const result = noteService.getPathForCitekey('citekey1', library);
        const normalized = result.replace(/\\/g, '/');
        // Empty title should still produce a valid path with .md extension
        expect(normalized).toBe('Reading notes/.md');
      });
    });
  });
});

describe('NoteService.findCitekeyForFile', () => {
  let noteService: NoteService;
  let platform: IPlatformAdapter;
  let settings: CitationsPluginSettings;
  let templateService: TemplateService;
  let library: Library;

  beforeEach(() => {
    platform = createMockPlatformAdapter();
    settings = new CitationsPluginSettings();
    settings.literatureNoteFolder = 'Reading notes';

    templateService = new TemplateService(settings);
    jest
      .spyOn(templateService, 'getTemplateVariables')
      .mockImplementation(
        (entry: Entry) => ({ citekey: entry.id }) as unknown as TemplateContext,
      );
    jest.spyOn(templateService, 'getTitle').mockImplementation((vars) => ({
      ok: true,
      value: `@${(vars as { citekey: string }).citekey}`,
    }));

    noteService = new NoteService(platform, settings, templateService);

    library = new Library({
      smith2020: { id: 'smith2020' } as Entry,
      jones2021: { id: 'jones2021' } as Entry,
    });
  });

  function file(path: string): IVaultFile {
    return { path, name: path.split('/').pop()! };
  }

  it('matches a file by its exact rendered path', () => {
    expect(
      noteService.findCitekeyForFile(
        file('Reading notes/@smith2020.md'),
        library,
      ),
    ).toBe('smith2020');
  });

  it('matches case-insensitively', () => {
    expect(
      noteService.findCitekeyForFile(
        file('reading Notes/@Smith2020.MD'),
        library,
      ),
    ).toBe('smith2020');
  });

  it('matches by basename when the note was moved to another folder', () => {
    expect(
      noteService.findCitekeyForFile(file('Archive/@jones2021.md'), library),
    ).toBe('jones2021');
  });

  it('returns null when no entry matches', () => {
    expect(
      noteService.findCitekeyForFile(
        file('Reading notes/unrelated.md'),
        library,
      ),
    ).toBeNull();
  });

  it('returns null for an ambiguous basename match', () => {
    jest
      .spyOn(templateService, 'getTitle')
      .mockReturnValue({ ok: true, value: '@same' });

    expect(
      noteService.findCitekeyForFile(file('Archive/@same.md'), library),
    ).toBeNull();
  });

  it('prefers the frontmatter identifier field when configured', () => {
    settings.noteIdentifierField = 'citekey';
    (platform.vault.getFrontmatter as jest.Mock).mockReturnValue({
      citekey: 'jones2021',
    });

    expect(
      noteService.findCitekeyForFile(file('Anywhere/renamed.md'), library),
    ).toBe('jones2021');
  });

  it('falls back to path matching when the frontmatter value is unknown', () => {
    settings.noteIdentifierField = 'citekey';
    (platform.vault.getFrontmatter as jest.Mock).mockReturnValue({
      citekey: 'not-in-library',
    });

    expect(
      noteService.findCitekeyForFile(
        file('Reading notes/@smith2020.md'),
        library,
      ),
    ).toBe('smith2020');
  });

  it('recognizes a legacy wrapped identifier after the filename template changes', () => {
    settings.noteIdentifierField = 'Cite Key';
    (platform.vault.getFrontmatter as jest.Mock).mockReturnValue({
      'Cite Key': '[@jones2021]',
    });
    expect(
      noteService.findCitekeyForFile(file('Anywhere/old-name.md'), library),
    ).toBe('jones2021');
  });
});

describe('NoteService baseline recording on creation', () => {
  it('records the rendered content as the sync baseline', async () => {
    const platform = createMockPlatformAdapter();
    const settings = new CitationsPluginSettings();
    settings.literatureNoteFolder = 'Reading notes';

    const templateService = new TemplateService(settings);
    jest
      .spyOn(templateService, 'getTemplateVariables')
      .mockReturnValue({} as unknown as TemplateContext);
    jest
      .spyOn(templateService, 'getTitle')
      .mockReturnValue({ ok: true, value: '@smith2020' });
    jest
      .spyOn(templateService, 'render')
      .mockReturnValue({ ok: true, value: 'rendered note body' });

    const baselineStore = {
      recordFromRender: jest.fn().mockResolvedValue(undefined),
      flush: jest.fn().mockResolvedValue(undefined),
    };
    const noteService = new NoteService(
      platform,
      settings,
      templateService,
      () => Promise.resolve('tpl'),
      baselineStore as never,
    );
    const library = new Library({ smith2020: { id: 'smith2020' } as Entry });

    await noteService.getOrCreateLiteratureNoteFile('smith2020', library);

    expect(baselineStore.recordFromRender).toHaveBeenCalledWith(
      'smith2020',
      'rendered note body',
      // The created file's path is stamped so a later rename / template
      // change cannot merge that other file against this baseline.
      expect.any(String),
    );
    // recordFromRender only mutates memory; note creation must flush it so the
    // first sync has a baseline on disk.
    expect(baselineStore.flush).toHaveBeenCalledTimes(1);
  });

  it('creation survives a failing baseline store', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation();
    const platform = createMockPlatformAdapter();
    const settings = new CitationsPluginSettings();
    const templateService = new TemplateService(settings);
    jest
      .spyOn(templateService, 'getTemplateVariables')
      .mockReturnValue({} as unknown as TemplateContext);
    jest
      .spyOn(templateService, 'getTitle')
      .mockReturnValue({ ok: true, value: '@smith2020' });
    jest
      .spyOn(templateService, 'render')
      .mockReturnValue({ ok: true, value: 'body' });

    const baselineStore = {
      recordFromRender: jest.fn().mockRejectedValue(new Error('disk full')),
    };
    const noteService = new NoteService(
      platform,
      settings,
      templateService,
      () => Promise.resolve('tpl'),
      baselineStore as never,
    );
    const library = new Library({ smith2020: { id: 'smith2020' } as Entry });

    const created = await noteService.getOrCreateLiteratureNoteFile(
      'smith2020',
      library,
    );

    expect(created).toBeDefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
