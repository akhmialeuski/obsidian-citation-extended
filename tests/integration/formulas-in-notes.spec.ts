/**
 * A title with formulas on its way from a BibTeX database into a literature
 * note. The text of the note gets TeX, because Obsidian typesets it there, and so
 * do the aliases, which the plugin draws. The other properties and the file name
 * get Unicode characters, because Obsidian shows both as plain text.
 */
import {
  convertToEntries,
  DATABASE_FORMATS,
  HayagrivaAdapter,
  Library,
  loadEntries,
} from '../../src/core';
import { NoteService } from '../../src/notes/note.service';
import type { IVaultFile } from '../../src/platform/platform-adapter';
import { TemplateService } from '../../src/template/template.service';
import { CitationsPluginSettings } from '../../src/ui/settings/settings';
import { createMockPlatformAdapter } from '../helpers/mock-platform';

jest.mock('obsidian', () => ({}), { virtual: true });

const CITEKEY = 'bes2024';

/** As Better BibTeX exports a title of the American Physical Society. */
const DATABASE = String.raw`@article{bes2024,
  title = {Spin of \$X(2370)\$ as \$\textbraceleft 0\textbraceright\textasciicircum\textbraceleft\textbackslash ensuremath\textbraceleft -\textbraceright +\textbraceright\$ from \$J/\textbackslash ensuremath\textbraceleft\textbackslash psi\textbraceright\$}
}`;

const TEMPLATE = `---
title: {{quote title}}
aliases:
- {{quote entry.title}}
---

# {{title}}

---

- [{{title}}]({{zoteroSelectURI}})
`;

const NAME = 'Spin of X(2370) as 0⁻⁺ from J_ψ.md';

/** What versions up to 0.7.7 called the note. */
const FORMER_NAME =
  'Spin of $X(2370)$ as ${0}\u02c6{_ensuremath{-}+}$ from $J__ensuremath{_psi}$.md';

function setUp(...files: string[]) {
  const vault: IVaultFile[] = files.map((path) => ({
    path,
    name: path.split('/').pop() ?? '',
  }));
  const platform = createMockPlatformAdapter();
  (platform.vault.getMarkdownFiles as jest.Mock).mockReturnValue(vault);
  (platform.vault.getAbstractFileByPath as jest.Mock).mockImplementation(
    (path: string) => vault.find((file) => file.path === path) ?? null,
  );

  const settings = new CitationsPluginSettings();
  settings.literatureNoteFolder = 'Notes';
  settings.literatureNoteTitleTemplate = '{{title}}';

  const { entries } = loadEntries(DATABASE, DATABASE_FORMATS.BibLaTeX);
  const [entry] = convertToEntries(DATABASE_FORMATS.BibLaTeX, entries);
  const notes = new NoteService(
    platform,
    settings,
    new TemplateService(settings),
    () => Promise.resolve(TEMPLATE),
  );
  return {
    notes,
    vault,
    create: platform.vault.create as jest.Mock,
    library: new Library({ [CITEKEY]: entry }),
  };
}

describe('a new note for a title with formulas', () => {
  it('has TeX in its text and aliases, and Unicode characters in its title', async () => {
    const { notes, library, create } = setUp();

    await notes.getOrCreateLiteratureNoteFile(CITEKEY, library);

    const [path, content] = create.mock.calls[0] as [string, string];
    expect(path).toBe(`Notes/${NAME}`);
    expect(content).toBe(`---
title: "Spin of X(2370) as 0⁻⁺ from J/ψ"
aliases:
- "Spin of $X(2370)$ as \${0}^{{-}+}$ from $J/{\\\\psi}$"
---

# Spin of $X(2370)$ as \${0}^{{-}+}$ from $J/{\\psi}$

---

- [Spin of $X(2370)$ as \${0}^{{-}+}$ from $J/{\\psi}$](zotero://select/items/@bes2024)
`);
  });
});

describe.each([
  ['the present name', NAME],
  ['the name of an older version', FORMER_NAME],
])('a note with %s', (_case, name) => {
  it.each(['Notes/', 'Notes/Physics/', 'Archive/'])(
    'is found in %s and not created again',
    async (folder) => {
      const { notes, library, create, vault } = setUp(folder + name);

      const file = await notes.getOrCreateLiteratureNoteFile(CITEKEY, library);

      expect(file).toBe(vault[0]);
      expect(create).not.toHaveBeenCalled();
    },
  );

  it('belongs to its entry', () => {
    const { notes, library, vault } = setUp(`Notes/${name}`);

    expect(notes.findCitekeyForFile(vault[0], library)).toBe(CITEKEY);
    expect(notes.hasGeneratedName(vault[0], CITEKEY, library)).toBe(true);
  });
});

it('takes the note with the present name when both exist', () => {
  const { notes, library, vault } = setUp(
    `Notes/${FORMER_NAME}`,
    `Notes/${NAME}`,
  );

  expect(notes.findExistingLiteratureNoteFile(CITEKEY, library)).toBe(vault[1]);
});

it('takes a name in another case for its own', () => {
  const { notes, library, vault } = setUp(`Notes/${NAME.toLowerCase()}`);

  expect(notes.hasGeneratedName(vault[0], CITEKEY, library)).toBe(true);
});

it('knows a name the user gave the note', () => {
  const { notes, library, vault } = setUp('Notes/My favorite paper.md');

  expect(notes.hasGeneratedName(vault[0], CITEKEY, library)).toBe(false);
});

// Hayagriva writes math in Typst syntax, which neither MathJax nor the parser of
// TeX reads.
it('keeps the formula of a Hayagriva title in every form', () => {
  const entry = new HayagrivaAdapter({
    id: 'typst',
    type: 'article',
    title: 'On $x in A$',
  });

  const service = new TemplateService(new CitationsPluginSettings());
  const result = service.renderNote('---\nt: {{title}}\n---\n{{title}}', entry);

  expect(result).toEqual({
    ok: true,
    value: '---\nt: On $x in A$\n---\nOn $x in A$',
  });
});
