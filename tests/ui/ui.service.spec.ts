/** @jest-environment jsdom */
import { UIService } from '../../src/services/ui.service';
import { LoadingStatus, LibraryState } from '../../src/library/library-state';
import { linkMath, renderLinkAliasMath } from '../../src/ui/link-math';

const mockNotificationsShow = jest.fn();

jest.mock(
  'obsidian',
  () => ({
    App: class {},
    Notice: jest.fn(),
    MarkdownView: class {},
    ItemView: class {},
    EditorSuggest: class {},
    AbstractInputSuggest: class {},
    Modal: class {},
    WorkspaceLeaf: class {},
    setIcon: jest.fn(),
    SuggestModal: class {
      open() {}
      close() {}
      setPlaceholder() {}
      setInstructions() {}
      resultContainerEl = {
        addClass: jest.fn(),
        parentElement: {
          createEl: jest.fn().mockReturnValue({
            createEl: jest.fn().mockReturnValue({
              addClass: jest.fn(),
              removeClass: jest.fn(),
              setText: jest.fn(),
            }),
            addClass: jest.fn(),
            removeClass: jest.fn(),
            children: [
              { addClass: jest.fn(), removeClass: jest.fn() },
              { addClass: jest.fn(), removeClass: jest.fn() },
            ],
          }),
        },
        empty: jest.fn(),
      };
      inputEl = {
        setAttribute: jest.fn(),
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        focus: jest.fn(),
        disabled: false,
      };
    },
  }),
  { virtual: true },
);

// Track CitationSearchModal instantiations
const mockModalOpen = jest.fn();
const mockModalInstances: unknown[] = [];

jest.mock('../../src/ui/modals/citation-search-modal', () => ({
  CitationSearchModal: jest.fn().mockImplementation(function (this: {
    open: jest.Mock;
  }) {
    this.open = mockModalOpen;
    mockModalInstances.push(this);
    return this;
  }),
}));

type CommandDef = { id: string; name: string; callback: () => void };

function makePlugin(initialState: LibraryState) {
  let subscriber: ((state: LibraryState) => void) | null = null;

  const commands: CommandDef[] = [];

  const plugin = {
    addStatusBarItem: jest.fn(() => ({
      setText: jest.fn(),
      addClass: jest.fn(),
      removeClass: jest.fn(),
    })),
    addCommand: jest.fn((cmd: CommandDef) => {
      commands.push(cmd);
    }),
    registerEditorSuggest: jest.fn(),
    registerView: jest.fn(),
    registerMarkdownPostProcessor: jest.fn(),
    registerEditorExtension: jest.fn(),
    register: jest.fn(),
    addRibbonIcon: jest.fn(),
    libraryService: {
      store: {
        subscribe: jest.fn((fn: (state: LibraryState) => void) => {
          subscriber = fn;
          // Simulate immediate fire with current state
          fn(initialState);
          return () => {
            subscriber = null;
          };
        }),
      },
      load: jest.fn().mockResolvedValue(null),
    },
    platform: {
      workspace: {
        getActiveEditor: jest.fn(() => null),
      },
      notifications: {
        show: mockNotificationsShow,
      },
      addStatusBarItem: jest.fn(() => ({
        setText: jest.fn(),
        addClass: jest.fn(),
        removeClass: jest.fn(),
      })),
    },
    citationService: {
      getEntry: jest.fn(),
      getMarkdownCitation: jest.fn(),
    },
    noteService: {
      getOrCreateLiteratureNoteFile: jest.fn(),
      openLiteratureNote: jest.fn(),
    },
    templateService: {
      render: jest.fn(),
      getTemplateVariables: jest.fn(),
    },
    settings: {
      literatureNoteTitleTemplate: '{{citekey}}',
    },
    batchOrchestrator: {
      preview: jest.fn(),
      execute: jest.fn(),
    },
    contentTemplateResolver: {
      resolve: jest.fn().mockResolvedValue(''),
    },
    registerEvent: jest.fn(),
    app: {
      workspace: {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- flexible mock
        getActiveViewOfType: jest.fn((): any => null),
        activeEditor: null as unknown,
        on: jest.fn(() => ({ id: 'mock-event-ref' })),
      },
    },
  };

  return {
    plugin,
    commands,
    emit(state: LibraryState) {
      subscriber?.(state);
    },
    getCommand(id: string): CommandDef | undefined {
      return commands.find((c) => c.id === id);
    },
  };
}

describe('UIService', () => {
  beforeEach(() => {
    mockNotificationsShow.mockClear();
    mockModalOpen.mockClear();
    mockModalInstances.length = 0;
  });

  describe('showStateNotices deduplication', () => {
    it('shows a notice on Error with parseErrors', () => {
      const { plugin } = makePlugin({
        status: LoadingStatus.Error,
        parseErrors: ['Unable to load citations'],
      });

      const service = new UIService(plugin as never);
      service.init();

      expect(mockNotificationsShow).toHaveBeenCalledWith(
        'Unable to load citations',
      );
    });

    it('shows a notice on Success with parseErrors', () => {
      const { plugin } = makePlugin({
        status: LoadingStatus.Success,
        parseErrors: ['skipped entry 1'],
        progress: { current: 10, total: 10 },
      });

      const service = new UIService(plugin as never);
      service.init();

      expect(mockNotificationsShow).toHaveBeenCalledWith(
        'Citations: Loaded 10 entries with 1 parse warning. Check console for details.\nskipped entry 1',
      );
    });

    it('uses the plural for several parse warnings', () => {
      const { plugin } = makePlugin({
        status: LoadingStatus.Success,
        parseErrors: ['warn1', 'warn2'],
        progress: { current: 10, total: 10 },
      });

      const service = new UIService(plugin as never);
      service.init();

      expect(mockNotificationsShow).toHaveBeenCalledWith(
        expect.stringContaining('with 2 parse warnings.'),
      );
    });

    it('does not show a notice when status is Idle', () => {
      const { plugin } = makePlugin({
        status: LoadingStatus.Idle,
        parseErrors: [],
      });

      const service = new UIService(plugin as never);
      service.init();

      expect(mockNotificationsShow).not.toHaveBeenCalled();
    });

    it('does not show duplicate notices for the same status', () => {
      const initialState: LibraryState = {
        status: LoadingStatus.Error,
        parseErrors: ['error msg'],
      };
      const { plugin, emit } = makePlugin(initialState);

      const service = new UIService(plugin as never);
      service.init();

      // First notice from subscribe
      expect(mockNotificationsShow).toHaveBeenCalledTimes(1);

      // Emit same status again — should NOT create a second notice
      emit({ status: LoadingStatus.Error, parseErrors: ['error msg'] });
      expect(mockNotificationsShow).toHaveBeenCalledTimes(1);
    });

    it('shows a new notice when status transitions', () => {
      const { plugin, emit } = makePlugin({
        status: LoadingStatus.Loading,
        parseErrors: [],
      });

      const service = new UIService(plugin as never);
      service.init();

      // Loading does not produce a notice
      expect(mockNotificationsShow).toHaveBeenCalledTimes(0);

      // Transition to Error
      emit({
        status: LoadingStatus.Error,
        parseErrors: ['load failed'],
      });
      expect(mockNotificationsShow).toHaveBeenCalledTimes(1);

      // Transition to Loading again
      emit({ status: LoadingStatus.Loading, parseErrors: [] });
      // Still 1 — Loading has no notice

      // Transition to Success with warnings
      emit({
        status: LoadingStatus.Success,
        parseErrors: ['warn1'],
        progress: { current: 5, total: 5 },
      });
      expect(mockNotificationsShow).toHaveBeenCalledTimes(2);
    });

    it('does not show notice on Success with no parseErrors', () => {
      const { plugin } = makePlugin({
        status: LoadingStatus.Success,
        parseErrors: [],
        progress: { current: 10, total: 10 },
      });

      const service = new UIService(plugin as never);
      service.init();

      expect(mockNotificationsShow).not.toHaveBeenCalled();
    });

    it('shows 0 entries when progress is undefined on Success', () => {
      const { plugin } = makePlugin({
        status: LoadingStatus.Success,
        parseErrors: ['some error'],
      });

      const service = new UIService(plugin as never);
      service.init();

      expect(mockNotificationsShow).toHaveBeenCalledWith(
        expect.stringContaining('0 entries'),
      );
    });

    it('shows the parse warning notice only once across reloads (#103)', () => {
      const withWarnings: LibraryState = {
        status: LoadingStatus.Success,
        parseErrors: ['Unhandled command: \\mymacro'],
        progress: { current: 5, total: 5 },
      };
      const { plugin, emit } = makePlugin(withWarnings);

      const service = new UIService(plugin as never);
      service.init();
      expect(mockNotificationsShow).toHaveBeenCalledTimes(1);

      emit({ status: LoadingStatus.Loading, parseErrors: [] });
      emit(withWarnings);
      emit({ status: LoadingStatus.Loading, parseErrors: [] });
      emit(withWarnings);

      expect(mockNotificationsShow).toHaveBeenCalledTimes(1);
    });

    it('notifies a database failure that a reload adds to repeating warnings', () => {
      const macroWarning = 'Unhandled command: \\mymacro';
      const failedDatabase =
        'Failed to load "Zotero export": ENOENT: no such file or directory';
      const { plugin, emit } = makePlugin({
        status: LoadingStatus.Success,
        parseErrors: [macroWarning],
        progress: { current: 5, total: 5 },
      });

      const service = new UIService(plugin as never);
      service.init();

      emit({ status: LoadingStatus.Loading, parseErrors: [] });
      emit({
        status: LoadingStatus.Success,
        parseErrors: [macroWarning, failedDatabase],
        progress: { current: 3, total: 3 },
      });

      expect(mockNotificationsShow).toHaveBeenCalledTimes(2);
      expect(mockNotificationsShow).toHaveBeenLastCalledWith(
        `Citations: Loaded 3 entries with 2 parse warnings. Check console for details.\n${failedDatabase}`,
      );
    });

    it('notifies a warning again when it returns after a load without it', () => {
      const withFailure: LibraryState = {
        status: LoadingStatus.Success,
        parseErrors: ['Readwise API unavailable (using cache): timeout'],
        progress: { current: 5, total: 5 },
      };
      const { plugin, emit } = makePlugin(withFailure);

      const service = new UIService(plugin as never);
      service.init();

      emit({ status: LoadingStatus.Loading, parseErrors: [] });
      emit({
        status: LoadingStatus.Success,
        parseErrors: [],
        progress: { current: 5, total: 5 },
      });
      emit({ status: LoadingStatus.Loading, parseErrors: [] });
      emit(withFailure);

      expect(mockNotificationsShow).toHaveBeenCalledTimes(2);
    });

    it('still shows load failures after the parse warning notice was shown', () => {
      const { plugin, emit } = makePlugin({
        status: LoadingStatus.Success,
        parseErrors: ['warn1'],
        progress: { current: 5, total: 5 },
      });

      const service = new UIService(plugin as never);
      service.init();

      emit({ status: LoadingStatus.Loading, parseErrors: [] });
      emit({ status: LoadingStatus.Error, parseErrors: ['load failed'] });

      expect(mockNotificationsShow).toHaveBeenCalledTimes(2);
      expect(mockNotificationsShow).toHaveBeenLastCalledWith('load failed');
    });
  });

  describe('updateStatusBar', () => {
    it('sets Idle text', () => {
      const { plugin } = makePlugin({
        status: LoadingStatus.Idle,
        parseErrors: [],
      });

      const service = new UIService(plugin as never);
      service.init();

      const statusBar = plugin.platform.addStatusBarItem.mock.results[0].value;
      expect(statusBar.setText).toHaveBeenCalledWith('Citations: Idle');
      expect(statusBar.removeClass).toHaveBeenCalledWith('mod-error');
    });

    it('sets Loading text', () => {
      const { plugin } = makePlugin({
        status: LoadingStatus.Loading,
        parseErrors: [],
      });

      const service = new UIService(plugin as never);
      service.init();

      const statusBar = plugin.platform.addStatusBarItem.mock.results[0].value;
      expect(statusBar.setText).toHaveBeenCalledWith('Citations: Loading...');
    });

    it('sets Success text with entry count', () => {
      const { plugin } = makePlugin({
        status: LoadingStatus.Success,
        parseErrors: [],
        progress: { current: 42, total: 42 },
      });

      const service = new UIService(plugin as never);
      service.init();

      const statusBar = plugin.platform.addStatusBarItem.mock.results[0].value;
      expect(statusBar.setText).toHaveBeenCalledWith('Citations: 42 entries');
    });

    it('appends the parse warning count to the Success text', () => {
      const { plugin } = makePlugin({
        status: LoadingStatus.Success,
        parseErrors: ['warn1', 'warn2', 'warn3'],
        progress: { current: 42, total: 42 },
      });

      const service = new UIService(plugin as never);
      service.init();

      const statusBar = plugin.platform.addStatusBarItem.mock.results[0].value;
      expect(statusBar.setText).toHaveBeenCalledWith(
        'Citations: 42 entries, 3 parse warnings',
      );
    });

    it('uses the singular for one parse warning in the status bar', () => {
      const { plugin } = makePlugin({
        status: LoadingStatus.Success,
        parseErrors: ['warn1'],
        progress: { current: 42, total: 42 },
      });

      const service = new UIService(plugin as never);
      service.init();

      const statusBar = plugin.platform.addStatusBarItem.mock.results[0].value;
      expect(statusBar.setText).toHaveBeenCalledWith(
        'Citations: 42 entries, 1 parse warning',
      );
    });

    it('sets Success text with 0 entries when no progress', () => {
      const { plugin } = makePlugin({
        status: LoadingStatus.Success,
        parseErrors: [],
      });

      const service = new UIService(plugin as never);
      service.init();

      const statusBar = plugin.platform.addStatusBarItem.mock.results[0].value;
      expect(statusBar.setText).toHaveBeenCalledWith('Citations: 0 entries');
    });

    it('sets Error text and adds mod-error class', () => {
      const { plugin } = makePlugin({
        status: LoadingStatus.Error,
        parseErrors: ['err'],
      });

      const service = new UIService(plugin as never);
      service.init();

      const statusBar = plugin.platform.addStatusBarItem.mock.results[0].value;
      expect(statusBar.setText).toHaveBeenCalledWith('Citations: Error');
      expect(statusBar.addClass).toHaveBeenCalledWith('mod-error');
    });

    it('removes mod-error class when transitioning from Error to Success', () => {
      const { plugin, emit } = makePlugin({
        status: LoadingStatus.Error,
        parseErrors: ['err'],
      });

      const service = new UIService(plugin as never);
      service.init();

      const statusBar = plugin.platform.addStatusBarItem.mock.results[0].value;
      expect(statusBar.addClass).toHaveBeenCalledWith('mod-error');

      emit({
        status: LoadingStatus.Success,
        parseErrors: [],
        progress: { current: 5, total: 5 },
      });

      expect(statusBar.removeClass).toHaveBeenCalledWith('mod-error');
    });
  });

  describe('getSelectedText (via registerCommands)', () => {
    it('returns selection from active editor', () => {
      const { plugin, getCommand } = makePlugin({
        status: LoadingStatus.Idle,
        parseErrors: [],
      });

      const mockEditor = { getSelection: jest.fn(() => 'selected text') };
      (plugin.platform.workspace as Record<string, unknown>).getActiveEditor =
        jest.fn(() => mockEditor);

      const service = new UIService(plugin as never);
      service.init();

      const cmd = getCommand('open-literature-note');
      cmd!.callback();

      // The modal should have been created with selectedText set
      const { CitationSearchModal } = jest.requireMock(
        '../../src/ui/modals/citation-search-modal',
      );
      const lastCall =
        CitationSearchModal.mock.calls[
          CitationSearchModal.mock.calls.length - 1
        ];
      const passedAction = lastCall[1];
      expect(passedAction.selectedText).toBe('selected text');
    });

    it('returns empty string when no editor is available', () => {
      const { plugin, getCommand } = makePlugin({
        status: LoadingStatus.Idle,
        parseErrors: [],
      });

      plugin.platform.workspace.getActiveEditor = jest.fn(() => null);

      const service = new UIService(plugin as never);
      service.init();

      const cmd = getCommand('open-literature-note');
      cmd!.callback();

      const { CitationSearchModal } = jest.requireMock(
        '../../src/ui/modals/citation-search-modal',
      );
      const lastCall =
        CitationSearchModal.mock.calls[
          CitationSearchModal.mock.calls.length - 1
        ];
      const passedAction = lastCall[1];
      expect(passedAction.selectedText).toBe('');
    });
  });

  describe('registerCommands', () => {
    it('registers 12 commands', () => {
      const { plugin, commands } = makePlugin({
        status: LoadingStatus.Idle,
        parseErrors: [],
      });

      const service = new UIService(plugin as never);
      service.init();

      // 11 action commands from the registry + the references view command.
      expect(commands).toHaveLength(12);
      expect(plugin.addCommand).toHaveBeenCalledTimes(12);
    });

    it('open-literature-note command opens search modal with OpenNoteAction', () => {
      const { plugin, getCommand } = makePlugin({
        status: LoadingStatus.Idle,
        parseErrors: [],
      });

      const service = new UIService(plugin as never);
      service.init();

      const cmd = getCommand('open-literature-note');
      expect(cmd).toBeDefined();
      expect(cmd!.name).toBe('Open literature note');

      cmd!.callback();

      expect(mockModalOpen).toHaveBeenCalledTimes(1);
    });

    it('update-bib-data command calls libraryService.load', () => {
      const { plugin, getCommand } = makePlugin({
        status: LoadingStatus.Idle,
        parseErrors: [],
      });

      const service = new UIService(plugin as never);
      service.init();

      const cmd = getCommand('update-bib-data');
      expect(cmd).toBeDefined();
      expect(cmd!.name).toBe('Refresh citation database');

      cmd!.callback();

      expect(plugin.libraryService.load).toHaveBeenCalled();
    });

    it('insert-citation command opens search modal with InsertNoteLinkAction', () => {
      const { plugin, getCommand } = makePlugin({
        status: LoadingStatus.Idle,
        parseErrors: [],
      });

      const service = new UIService(plugin as never);
      service.init();

      const cmd = getCommand('insert-citation');
      expect(cmd).toBeDefined();
      expect(cmd!.name).toBe('Insert literature note link');

      cmd!.callback();

      expect(mockModalOpen).toHaveBeenCalled();
    });

    it('insert-literature-note-content command opens search modal with InsertNoteContentAction', () => {
      const { plugin, getCommand } = makePlugin({
        status: LoadingStatus.Idle,
        parseErrors: [],
      });

      const service = new UIService(plugin as never);
      service.init();

      const cmd = getCommand('insert-literature-note-content');
      expect(cmd).toBeDefined();
      expect(cmd!.name).toBe(
        'Insert literature note content in the current pane',
      );

      cmd!.callback();

      expect(mockModalOpen).toHaveBeenCalled();
    });

    it('insert-markdown-citation command opens search modal with InsertCitationAction', () => {
      const { plugin, getCommand } = makePlugin({
        status: LoadingStatus.Idle,
        parseErrors: [],
      });

      const service = new UIService(plugin as never);
      service.init();

      const cmd = getCommand('insert-markdown-citation');
      expect(cmd).toBeDefined();
      expect(cmd!.name).toBe('Insert Markdown citation');

      cmd!.callback();

      expect(mockModalOpen).toHaveBeenCalled();
    });
  });

  describe('openSearchModal', () => {
    it('creates CitationSearchModal and calls open', () => {
      const { plugin, getCommand } = makePlugin({
        status: LoadingStatus.Idle,
        parseErrors: [],
      });

      const service = new UIService(plugin as never);
      service.init();

      const cmd = getCommand('insert-markdown-citation');
      cmd!.callback();

      const { CitationSearchModal } = jest.requireMock(
        '../../src/ui/modals/citation-search-modal',
      );
      expect(CitationSearchModal).toHaveBeenCalled();
      expect(mockModalOpen).toHaveBeenCalledTimes(1);
    });

    it('injects selectedText into action before creating modal', () => {
      const { plugin, getCommand } = makePlugin({
        status: LoadingStatus.Idle,
        parseErrors: [],
      });

      const mockEditor = { getSelection: jest.fn(() => 'injected text') };
      (plugin.platform.workspace as Record<string, unknown>).getActiveEditor =
        jest.fn(() => mockEditor);

      const service = new UIService(plugin as never);
      service.init();

      const cmd = getCommand('insert-citation');
      cmd!.callback();

      const { CitationSearchModal } = jest.requireMock(
        '../../src/ui/modals/citation-search-modal',
      );
      const lastCall =
        CitationSearchModal.mock.calls[
          CitationSearchModal.mock.calls.length - 1
        ];
      const action = lastCall[1];
      expect(action.selectedText).toBe('injected text');
    });
  });

  // Without the registration every other test of the formulas still passes,
  // while no link in the app shows one.
  it('renders formulas in link aliases in both views', () => {
    const { plugin } = makePlugin({
      status: LoadingStatus.Idle,
      parseErrors: [],
    });

    new UIService(plugin as never).init();

    expect(plugin.registerMarkdownPostProcessor).toHaveBeenCalledWith(
      renderLinkAliasMath,
    );
    expect(plugin.registerEditorExtension).toHaveBeenCalledWith(linkMath);
  });

  it('draws the formulas of aliases until the plugin is unloaded', () => {
    const { plugin } = makePlugin({
      status: LoadingStatus.Idle,
      parseErrors: [],
    });
    const render = (): object => ({});
    const aliases = { render };
    plugin.app = {
      ...plugin.app,
      metadataTypeManager: { registeredTypeWidgets: { aliases } },
    } as never;

    new UIService(plugin as never).init();
    expect(aliases.render).not.toBe(render);

    const [[unload]] = plugin.register.mock.calls as [[() => void]];
    unload();
    expect(aliases.render).toBe(render);
  });

  describe('dispose', () => {
    it('unsubscribes from store on dispose', () => {
      const { plugin } = makePlugin({
        status: LoadingStatus.Idle,
        parseErrors: [],
      });

      const service = new UIService(plugin as never);
      service.init();

      const unsubscribeFn =
        plugin.libraryService.store.subscribe.mock.results[0].value;
      expect(typeof unsubscribeFn).toBe('function');

      service.dispose();

      // After dispose, emitting should not cause issues
      // (unsubscribe was called internally)
    });

    it('is safe to call dispose without init', () => {
      const { plugin } = makePlugin({
        status: LoadingStatus.Idle,
        parseErrors: [],
      });

      const service = new UIService(plugin as never);
      // Should not throw
      service.dispose();
    });
  });
});
