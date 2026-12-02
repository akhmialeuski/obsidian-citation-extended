import { NoteLookupIndex } from '../../src/notes/note-lookup-index';
import { createMockPlatformAdapter } from '../helpers/mock-platform';

describe('legacy citation identifiers', () => {
  test('finds a wrapped citekey after the filename template changes', () => {
    const platform = createMockPlatformAdapter();
    const file = { path: 'Papers/@key.md', name: '@key.md' };
    jest.spyOn(platform.vault, 'getMarkdownFiles').mockReturnValue([file]);
    jest.spyOn(platform.vault, 'getFrontmatter').mockReturnValue({
      'Cite Key': '[@key]',
    });
    expect(new NoteLookupIndex(platform).byIdentifier('Cite Key', 'key')).toBe(
      file,
    );
  });

  test('prefers an exact identifier over a wrapped fallback', () => {
    const platform = createMockPlatformAdapter();
    const wrapped = { path: 'Papers/@key.md', name: '@key.md' };
    const exact = { path: 'Papers/Paper.md', name: 'Paper.md' };
    jest
      .spyOn(platform.vault, 'getMarkdownFiles')
      .mockReturnValue([wrapped, exact]);
    jest.spyOn(platform.vault, 'getFrontmatter').mockImplementation((file) => ({
      'Cite Key': file.path === exact.path ? 'key' : '[@key]',
    }));
    expect(new NoteLookupIndex(platform).byIdentifier('Cite Key', 'key')).toBe(
      exact,
    );
  });
});
