import { mkdtemp, writeFile, rm, mkdir, symlink, readFile } from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import type { Entry } from '../../src/core';
import {
  LocalFigureExtractor,
  LocalFigureOptions,
} from '../../src/platform/local-figure-extractor';

describe('local figure process boundary', () => {
  let root: string;
  let options: LocalFigureOptions;
  const entry = {
    attachments: [{ path: '/source; no shell $(expansion).pdf' }],
    files: [],
  } as unknown as Entry;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'citation-figure-test-'));
    options = {
      enabled: true,
      pythonPath: process.execPath,
      scriptPath: path.join(root, 'extract.cjs'),
      outputFolder: 'Images/Zotero',
    };
  });

  afterEach(async () => rm(root, { recursive: true, force: true }));

  test('disabled extraction starts no process', async () => {
    options.enabled = false;
    expect(
      await new LocalFigureExtractor(root, () => options).prepare(
        entry,
        'Papers/key.md',
      ),
    ).toEqual([]);
  });

  test('passes source paths literally and creates portable image links', async () => {
    const script = `if (process.argv[2] !== ${JSON.stringify(entry.attachments[0].path)}) process.exit(2); console.log(JSON.stringify({directory: process.argv[4] + '/hash', figures: [{label:'Figure 1',caption:'Chart',page:2,file:'figure-001.png'}],warnings:[]}));`;
    await writeFile(options.scriptPath, script);
    const refs = await new LocalFigureExtractor(root, () => options).prepare(
      entry,
      'Papers/key.md',
    );
    expect(refs).toEqual([
      {
        label: 'Figure 1',
        caption: 'Chart',
        page: 2,
        imagePath: '../Images/Zotero/hash/figure-001.png',
      },
    ]);
  });

  test('rejects output folders outside the vault before starting extraction', async () => {
    options.outputFolder = '../outside';
    await expect(
      new LocalFigureExtractor(root, () => options).prepare(entry, 'key.md'),
    ).rejects.toThrow('inside the vault');
  });

  test('rejects an extractor result that escapes the requested asset folder', async () => {
    await writeFile(
      options.scriptPath,
      `console.log(JSON.stringify({directory:'/outside',figures:[],warnings:[]}));`,
    );
    await expect(
      new LocalFigureExtractor(root, () => options).prepare(entry, 'key.md'),
    ).rejects.toThrow('invalid output');
  });

  test('reports failed extraction without touching an existing personal file', async () => {
    await writeFile(path.join(root, 'personal.md'), 'My own notes.');
    await writeFile(
      options.scriptPath,
      `console.error('PDF is corrupt');process.exit(1);`,
    );
    await expect(
      new LocalFigureExtractor(root, () => options).prepare(entry, 'key.md'),
    ).rejects.toThrow('PDF is corrupt');
    const { readFile } = await import('fs/promises');
    expect(await readFile(path.join(root, 'personal.md'), 'utf8')).toBe(
      'My own notes.',
    );
  });

  test('rejects a symlinked output ancestor outside the vault before starting a process', async () => {
    const outside = await mkdtemp(path.join(os.tmpdir(), 'citation-outside-'));
    try {
      await symlink(outside, path.join(root, 'Images'), 'dir');
      const marker = path.join(outside, 'process-started');
      await writeFile(
        options.scriptPath,
        `require('fs').writeFileSync(${JSON.stringify(marker)}, 'started'); console.log(JSON.stringify({directory:process.argv[4] + '/hash', figures:[],warnings:[]}));`,
      );
      await expect(
        new LocalFigureExtractor(root, () => options).prepare(entry, 'key.md'),
      ).rejects.toThrow('inside the vault');
      await expect(readFile(marker)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  test('escapes caption Markdown so source text cannot embed a remote image', async () => {
    const caption = 'Chart ![tracking](https://example.invalid/image) [[note]]';
    await mkdir(path.join(root, 'Images/Zotero'), { recursive: true });
    await writeFile(
      options.scriptPath,
      `console.log(JSON.stringify({directory:process.argv[4] + '/hash', figures:[{label:'Figure 1',caption:${JSON.stringify(caption)},page:1,file:'figure-001.png'}],warnings:[]}));`,
    );
    const figures = await new LocalFigureExtractor(root, () => options).prepare(
      entry,
      'key.md',
    );
    expect(figures[0].caption).toContain('\\!\\[tracking\\]\\(');
    expect(figures[0].caption).toContain('\\[\\[note\\]\\]');
  });
});
