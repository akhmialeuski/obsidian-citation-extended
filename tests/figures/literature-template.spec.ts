import { readFileSync } from 'fs';
import { TemplateService } from '../../src/template/template.service';
import { CitationsPluginSettings } from '../../src/ui/settings/settings';
import type { TemplateContext } from '../../src/core';

describe('literature note presentation', () => {
  test('keeps multiline comments with their highlight and preserves short selections', () => {
    const service = new TemplateService(new CitationsPluginSettings());
    const template = readFileSync(
      'templates/literature-with-figures.md',
      'utf8',
    );
    const context = {
      citekey: 'paper2026',
      title: 'Paper title',
      year: '2026',
      entry: { author: [{ family: 'Smith' }] },
      abstract: 'A prose abstract.',
      annotations: [
        {
          type: 'highlight',
          text: 'First line\nSecond line',
          comment: 'My first thought\nMy second thought',
          pageLabel: '4',
          openURI: 'zotero://open-pdf/library/items/EXAMPLE?page=4',
        },
        { type: 'highlight', text: 'e', comment: 'Keep my explanation.' },
      ],
    } as unknown as TemplateContext;
    const result = service.render(template, context);
    if (!result.ok) throw result.error;
    expect(result.value).toContain('Cite Key: "paper2026"');
    expect(result.value).toContain('> “First line\n> Second line”');
    expect(result.value).toContain(
      '> **My note:** My first thought\n> My second thought',
    );
    expect(result.value).toContain(
      '[p. 4](zotero://open-pdf/library/items/EXAMPLE?page=4)',
    );
    expect(result.value).toContain('> “e”');
    expect(result.value).toContain('Keep my explanation.');
    expect(result.value).not.toContain('```');
    expect(result.value).not.toContain('## Figures');
  });
});
