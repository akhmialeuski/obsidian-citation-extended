/**
 * A title with formulas on its way from a BibTeX database into a literature
 * note. Everything the template writes is TeX that can be drawn. The file name
 * keeps the title as the database has it, so a note is found again.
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

const NAME =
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

it('writes TeX into every part of a new note', async () => {
  const { notes, library, create } = setUp();

  await notes.getOrCreateLiteratureNoteFile(CITEKEY, library);

  const [path, content] = create.mock.calls[0] as [string, string];

  expect(path).toBe(`Notes/${NAME}`);
  expect(content).toBe(`---
title: "Spin of $X(2370)$ as \${0}^{{-}+}$ from $J/{\\\\psi}$"
aliases:
- "Spin of $X(2370)$ as \${0}^{{-}+}$ from $J/{\\\\psi}$"
---

# Spin of $X(2370)$ as \${0}^{{-}+}$ from $J/{\\psi}$

---

- [Spin of $X(2370)$ as \${0}^{{-}+}$ from $J/{\\psi}$](zotero://select/items/@bes2024)
`);
});

it('finds a note that exists, and its entry', async () => {
  const { notes, library, create, vault } = setUp(`Notes/${NAME}`);

  const file = await notes.getOrCreateLiteratureNoteFile(CITEKEY, library);

  expect(file).toBe(vault[0]);
  expect(create).not.toHaveBeenCalled();
  expect(notes.findCitekeyForFile(vault[0], library)).toBe(CITEKEY);
});

// Hayagriva writes math in Typst syntax, which MathJax does not read.
it('keeps the formula of a Hayagriva title', () => {
  const title = 'On $\\ensuremath{x}$';
  const entry = new HayagrivaAdapter({
    id: 't',
    type: 'article',
    title,
  });

  expect(entry.toTemplateContext().title).toBe(title);
});
