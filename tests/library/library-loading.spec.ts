import { LibraryService } from '../../src/library/library.service';
import { CitationsPluginSettings } from '../../src/ui/settings/settings';
import { WorkerManager } from '../../src/util';
import { LoadingStatus } from '../../src/library/library-state';
import { createMockPlatformAdapter } from '../helpers/mock-platform';
import { SourceManager } from '../../src/infrastructure/source-manager';
import {
  NormalizationPipeline,
  SourceTaggingStep,
  DeduplicationStep,
} from '../../src/infrastructure/normalization-pipeline';
import type { DatabaseType } from '../../src/core/types/database';

import { LocalFileSource } from '../../src/sources/local-file-source';

// Mock dependencies
jest.mock('../../src/sources/local-file-source');
jest.mock(
  'obsidian',
  () => ({
    FileSystemAdapter: class {
      getBasePath() {
        return '/mock/vault';
      }
    },
    Notice: class {
      hide() {}
      show() {}
    },
    PluginSettingTab: class {},
    Events: class {
      on() {}
      off() {}
      trigger() {}
    },
  }),
  { virtual: true },
);

jest.mock('../../src/util', () => ({
  WorkerManager: jest.fn().mockImplementation(() => ({
    dispose: jest.fn(),
  })),
}));

global.window = {
  setTimeout: global.setTimeout,
  clearTimeout: global.clearTimeout,
} as unknown as Window & typeof globalThis;

describe('LibraryService Loading Behavior', () => {
  let service: LibraryService;
  let settings: CitationsPluginSettings;
  let workerManager: WorkerManager;

  beforeEach(() => {
    settings = new CitationsPluginSettings();
    const platform = createMockPlatformAdapter();
    workerManager = new WorkerManager(() => ({}) as Worker);

    // Wire up SourceManager + pipeline (mirrors production setup)
    const factory = {
      create: (_def: { path: string; format: DatabaseType }, id: string) =>
        new LocalFileSource(id, _def.path, _def.format, workerManager, null),
    };

    service = new LibraryService(
      settings,
      platform,
      workerManager,
      new SourceManager(factory),
      new NormalizationPipeline()
        .addStep(new SourceTaggingStep())
        .addStep(new DeduplicationStep()),
    );

    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'debug').mockImplementation(() => {});
  });

  afterEach(() => {
    service.dispose();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('should set status to Error when source throws error (new behavior)', async () => {
    settings.databases = [
      { name: 'Test', path: 'test.json', type: 'csl-json' },
    ];

    (LocalFileSource as jest.Mock).mockImplementation(() => ({
      id: 'test-source',
      load: jest.fn().mockRejectedValue(new Error('File not found')),
      watch: jest.fn(),
      dispose: jest.fn(),
    }));

    const stateChangeSpy = jest.fn();
    service.store.subscribe(stateChangeSpy);

    await service.load();

    // Now we expect Error status because all sources failed
    expect(service.state.status).toBe(LoadingStatus.Error);
    expect(service.state.error).toBeDefined();
    expect(service.state.error?.message).toContain('File not found');
  });

  it('should time out a slow load, abort it and retry it once', async () => {
    jest.useFakeTimers();
    global.window.setTimeout = setTimeout;
    global.window.clearTimeout = clearTimeout;

    settings.databases = [
      { name: 'Slow', path: 'slow.json', type: 'csl-json' },
    ];

    // Never resolves — forces the load timeout to fire. Capture the signal so
    // we can assert it is aborted when the timeout fires.
    let capturedSignal: AbortSignal | undefined;
    const loadMock = jest.fn().mockImplementation((signal?: AbortSignal) => {
      capturedSignal = signal;
      return new Promise(() => {});
    });
    (LocalFileSource as jest.Mock).mockImplementation(() => ({
      id: 'slow-source',
      load: loadMock,
      watch: jest.fn(),
      dispose: jest.fn(),
    }));

    const loadPromise = service.load();

    // Fast-forward past the default 30s load timeout
    jest.advanceTimersByTime(31000);

    await loadPromise;

    expect(service.state.status).toBe(LoadingStatus.Error);
    expect(service.state.error?.message).toContain('Timeout');
    // The timeout must abort the threaded signal so sources stop in-flight work.
    expect(capturedSignal?.aborted).toBe(true);

    // The timeout is retried like any other failure, after the first 1 s
    // backoff, on a fresh signal: the aborted one stopped the first attempt.
    expect(loadMock).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1000);
    await Promise.resolve();
    expect(loadMock).toHaveBeenCalledTimes(2);
    expect(capturedSignal?.aborted).toBe(false);

    jest.useRealTimers();
  });

  it('drops the failure of a load that a newer load superseded', async () => {
    settings.databases = [
      { name: 'Test', path: 'test.json', type: 'csl-json' },
    ];

    let rejectFirst!: (error: Error) => void;
    const loadMock = jest
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectFirst = reject;
          }),
      )
      .mockResolvedValue({
        sourceId: 'test-source',
        entries: [],
        modifiedAt: new Date(),
      });
    (LocalFileSource as jest.Mock).mockImplementation(() => ({
      id: 'test-source',
      load: loadMock,
      watch: jest.fn(),
      dispose: jest.fn(),
    }));

    const first = service.load();
    const second = service.load();
    rejectFirst(new Error('read failed'));

    expect(await first).toBeNull();
    await second;
    expect(service.state.status).toBe(LoadingStatus.Success);
    expect(console.error).not.toHaveBeenCalledWith(
      'Citation plugin: Error loading library',
      expect.anything(),
    );
  });

  it('drops a load that a newer load superseded while its index was building', async () => {
    settings.databases = [
      { name: 'Test', path: 'test.json', type: 'csl-json' },
    ];

    (LocalFileSource as jest.Mock).mockImplementation(() => ({
      id: 'test-source',
      load: jest.fn().mockResolvedValue({
        sourceId: 'test-source',
        entries: [],
        modifiedAt: new Date(),
      }),
      watch: jest.fn(),
      dispose: jest.fn(),
    }));
    let releaseFirstIndex!: () => void;
    const buildIndex = jest
      .spyOn(service.searchService, 'buildIndex')
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            releaseFirstIndex = resolve;
          }),
      )
      .mockResolvedValue(undefined);

    const first = service.load();
    while (buildIndex.mock.calls.length === 0) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    const second = service.load();
    releaseFirstIndex();

    expect(await first).toBeNull();
    expect(await second).not.toBeNull();
    expect(service.state.status).toBe(LoadingStatus.Success);
  });

  it('recovers on the next source change after every retry timed out', async () => {
    jest.useFakeTimers();
    global.window.setTimeout = setTimeout;
    global.window.clearTimeout = clearTimeout;

    settings.databases = [
      { name: 'Exported', path: 'My Library.bib', type: 'biblatex' },
    ];

    // The first load and its five retries outlive the timeout, as a 16 MB
    // parse does while Zotero starts. The load after Better BibTeX rewrites
    // the file is fast.
    const attemptsBeforeRecovery = 6;
    let watchCallback: (() => void) | undefined;
    const loadMock = jest.fn();
    for (let i = 0; i < attemptsBeforeRecovery; i++) {
      loadMock.mockImplementationOnce(() => new Promise(() => {}));
    }
    loadMock.mockResolvedValue({
      sourceId: 'exported-source',
      entries: [],
      modifiedAt: new Date(),
    });
    (LocalFileSource as jest.Mock).mockImplementation(() => ({
      id: 'exported-source',
      load: loadMock,
      watch: jest.fn().mockImplementation((cb: () => void) => {
        watchCallback = cb;
      }),
      dispose: jest.fn(),
    }));

    void service.load();
    const timeoutsMs = attemptsBeforeRecovery * 30_000;
    const backoffsMs = 1_000 + 2_000 + 4_000 + 8_000 + 16_000;
    await jest.advanceTimersByTimeAsync(timeoutsMs + backoffsMs + 1_000);
    expect(loadMock).toHaveBeenCalledTimes(attemptsBeforeRecovery);
    expect(service.state.status).toBe(LoadingStatus.Error);
    // No retry is left, so only the watcher can bring the library back.
    expect(jest.getTimerCount()).toBe(0);

    watchCallback!();
    await jest.advanceTimersByTimeAsync(1_000);

    expect(loadMock).toHaveBeenCalledTimes(attemptsBeforeRecovery + 1);
    expect(service.state.status).toBe(LoadingStatus.Success);

    jest.useRealTimers();
  });
});
