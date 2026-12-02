import { readFile, writeFile, mkdir, stat } from 'fs/promises';
import * as path from 'path';
import { createHash } from 'crypto';
import type { Entry } from '../../src/core';
import { LocalFigureExtractor } from '../../src/platform/local-figure-extractor';

const run = process.env.FIGURE_CASES ? describe : describe.skip;

run('real local paper integration', () => {
  test('extracts both papers through the same adapter used by note creation', async () => {
    const cases = JSON.parse(
      await readFile(process.env.FIGURE_CASES!, 'utf8'),
    ) as { id: string; pdf: string; note: string; expectedLabels: string[] }[];
    const root = path.resolve('output/figure-prototype/plugin-test-vault');
    await mkdir(root, { recursive: true });
    for (const item of cases) {
      const before = createHash('sha256')
        .update(await readFile(item.note))
        .digest('hex');
      const provider = new LocalFigureExtractor(root, () => ({
        enabled: true,
        pythonPath: path.resolve('.pixi/envs/default/bin/python'),
        scriptPath: path.resolve('tools/figures/extract_figures.py'),
        outputFolder: 'Images/Zotero',
      }));
      const entry = {
        attachments: [{ path: item.pdf }],
        files: [],
      } as unknown as Entry;
      const figures = await provider.prepare(entry, `Papers/${item.id}.md`);
      expect(figures.map((f) => f.label)).toEqual(item.expectedLabels);
      for (const figure of figures) {
        expect(
          (
            await stat(
              path.resolve(
                root,
                'Papers',
                decodeURIComponent(figure.imagePath),
              ),
            )
          ).size,
        ).toBeGreaterThan(5000);
      }
      expect(await provider.prepare(entry, `Papers/${item.id}.md`)).toEqual(
        figures,
      );
      expect(
        createHash('sha256')
          .update(await readFile(item.note))
          .digest('hex'),
      ).toBe(before);
      await writeFile(
        path.join(root, `${item.id}.result.json`),
        JSON.stringify({ figures, sourceNoteUnchanged: true }, null, 2),
      );
    }
  }, 120000);
});
