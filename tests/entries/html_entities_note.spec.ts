/**
 * Tests for HTML entity decoding in note field (GitHub issue #150).
 */
import {
  loadEntries,
  EntryBibLaTeXAdapter,
  EntryDataBibLaTeX,
} from '../../src/core';

function makeEntry(noteValue: string): EntryBibLaTeXAdapter {
  const bib = `
@article{test_entry,
  title = {Test},
  author = {Doe, John},
  year = {2023},
  note = {${noteValue}},
}
`;
  const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const result = loadEntries(bib, 'biblatex');
  warnSpy.mockRestore();
  return new EntryBibLaTeXAdapter(result.entries[0] as EntryDataBibLaTeX);
}

describe('HTML entity decoding in note field (#150)', () => {
  it('keeps plain < and >', () => {
    const entry = makeEntry('5 < x > 3');
    expect(entry.note).toBe('5 < x > 3');
  });

  it('converts \\textless and \\textgreater to < and >', () => {
    const entry = makeEntry('ratio \\textless 0.5 or \\textgreater 1.0');
    expect(entry.note).toBe('ratio <0.5 or >1.0');
  });

  it('keeps Spanish punctuation', () => {
    expect(makeEntry('¿Qué? ¡Sí!').note).toBe('¿Qué? ¡Sí!');
  });

  it('preserves note content without entities unchanged', () => {
    const entry = makeEntry('Just a plain note with no entities');
    expect(entry.note).toBe('Just a plain note with no entities');
  });

  it('converts HTML anchor tags to Markdown links', () => {
    const entry = makeEntry(
      'See <a href="https://example.com">Example</a> for details',
    );
    expect(entry.note).toContain('[Example](https://example.com)');
  });

  it('converts \\href to Markdown links (existing behavior)', () => {
    const bib = `
@misc{href_test,
  title = {Test},
  note = {text (\\href{zotero://open-pdf/items/ABC}{Smith 2020:1})}
}
`;
    const result = loadEntries(bib, 'biblatex');
    const entry = new EntryBibLaTeXAdapter(
      result.entries[0] as EntryDataBibLaTeX,
    );
    expect(entry.note).toContain('[Smith 2020:1](zotero://open-pdf/items/ABC)');
  });
});
