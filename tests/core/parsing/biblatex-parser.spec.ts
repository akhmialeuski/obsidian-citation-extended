import { parse } from '@retorquere/bibtex-parser';
import { parseBibLaTeX } from '../../../src/core/parsing/biblatex-parser';

/**
 * Templates read `entry.data.fields.*` and `entry.data.creators.*` directly
 * (docs/templates/variables.md), so the shape of a parsed entry is a public
 * contract that must not follow the parser library.
 */
function parseOne(fields: string) {
  const { entries, parseErrors } = parseBibLaTeX(`@article{key1, ${fields}}`);
  expect(entries).toHaveLength(1);
  return { ...entries[0], parseErrors };
}

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('parseBibLaTeX: entry shape', () => {
  it('returns the key, the type, fields and creators only', () => {
    const { entries } = parseBibLaTeX('@article{key1, title={T}}');

    expect(entries).toEqual([
      { key: 'key1', type: 'article', fields: { title: ['T'] }, creators: {} },
    ]);
  });

  it('returns the fields in alphabetical order', () => {
    const { fields } = parseOne('year={2000}, title={T}, doi={d}, note={N}');

    expect(Object.keys(fields)).toEqual(['doi', 'note', 'title', 'year']);
  });

  it('wraps a scalar field in an array', () => {
    expect(parseOne('file={a.pdf;b.pdf}, pages={1--2}').fields).toEqual({
      file: ['a.pdf;b.pdf'],
      pages: ['1–2'],
    });
  });

  it('splits keywords and keeps other lists as one value', () => {
    expect(
      parseOne('keywords={a, b,c}, publisher={Wiley and Sons}').fields,
    ).toEqual({ keywords: ['a', 'b', 'c'], publisher: ['Wiley and Sons'] });
  });

  it('keeps an options field as its source text', () => {
    expect(parseOne('options={useprefix=true,x=y}').fields.options).toEqual([
      'useprefix=true,x=y',
    ]);
  });

  it('keeps lists of entry keys as their source text', () => {
    expect(parseOne('ids={k1,k2}, related={a,b}').fields).toEqual({
      ids: ['k1,k2'],
      related: ['a,b'],
    });
  });

  it.each([
    ['may', '05'],
    ['5', '5'],
    ['{05}', '05'],
    ['{May}', 'May'],
    ['{M\\"arz}', 'März'],
    ['"10~" # may', '10\u00a005'],
    ['{5--6}', '5–6'],
  ])('keeps month = %s as %s', (month, expected) => {
    expect(parseOne(`month=${month}`).fields.month).toEqual([expected]);
  });

  it('returns names as creators and as strings', () => {
    const { creators, fields } = parseOne(
      'author={Doe, John and {CMS Collaboration} and van der Berg, Jr., Jan}, editor={Foo, Bea}',
    );

    expect(creators).toEqual({
      author: [
        { firstName: 'John', lastName: 'Doe' },
        { literal: 'CMS Collaboration' },
        { firstName: 'Jan', lastName: 'van der Berg', suffix: 'Jr.' },
      ],
      editor: [{ firstName: 'Bea', lastName: 'Foo' }],
    });
    expect(fields).toEqual({
      author: ['Doe, John', 'CMS Collaboration', 'van der Berg, Jr., Jan'],
      editor: ['Foo, Bea'],
    });
  });

  it('keeps the particle apart in the extended name format', () => {
    const { creators, fields } = parseOne(
      'author={family=Berg, given=Jan Piet, prefix=van der, useprefix=true}',
    );

    expect(creators.author).toEqual([
      { firstName: 'Jan Piet', prefix: 'van der', lastName: 'Berg' },
    ]);
    expect(fields.author).toEqual(['van der Berg, Jan Piet']);
  });

  it('keeps the particle apart in an extended name without useprefix', () => {
    // {{lastname}} names notes, so a joined particle would rename them.
    const { creators, fields } = parseOne(
      'author={family=Beethoven, given=Ludwig, prefix=van}',
    );

    expect(creators.author).toEqual([
      { firstName: 'Ludwig', prefix: 'van', lastName: 'Beethoven' },
    ]);
    expect(fields.author).toEqual(['van Beethoven, Ludwig']);
  });

  it.each([
    [
      'Ludwig van Beethoven',
      { firstName: 'Ludwig', prefix: 'van', lastName: 'Beethoven' },
    ],
    ['Jane Doe', { firstName: 'Jane', lastName: 'Doe' }],
    ['Jane {X and Y}', { firstName: 'Jane', lastName: 'X and Y' }],
  ])('keeps the order and the particle of %s', (source, creator) => {
    const { creators, fields } = parseOne(
      `author={Berg, Jan and and ${source} and {A, B and C}}`,
    );

    expect(creators.author[1]).toEqual(creator);
    expect(fields.author).toEqual([
      'Berg, Jan',
      Object.values(creator).join(' '),
      'A, B and C',
    ]);
  });
});

describe('parseBibLaTeX: fields inherited from other entries', () => {
  const PARENT_FIELDS =
    'editor={Doe, Jane}, publisher={X and Y}, month=may, keywords={a,b}';
  const INHERITED = {
    editor: ['Doe, Jane'],
    publisher: ['X and Y'],
    month: ['05'],
    keywords: ['a', 'b'],
  };

  it('converts the fields of a crossref parent and keeps the other entries', () => {
    const { entries, parseErrors } = parseBibLaTeX(
      `@inproceedings{a, crossref={b}, title={A}}
       @proceedings{b, title={B}, ${PARENT_FIELDS}}
       @misc{c, title={C}}`,
    );

    expect(parseErrors).toEqual([]);
    expect(entries.map((entry) => entry.key)).toEqual(['a', 'b', 'c']);
    expect(entries[0].fields).toEqual({
      ...INHERITED,
      booktitle: ['B'],
      crossref: ['b'],
      title: ['A'],
    });
    expect(entries[0].creators).toEqual({
      editor: [{ firstName: 'Jane', lastName: 'Doe' }],
    });
  });

  it('follows a chain of crossref parents', () => {
    const { entries } = parseBibLaTeX(
      `@inbook{a, crossref={b}, title={A}}
       @book{b, crossref={c}, title={B}}
       @mvbook{c, title={C}, ${PARENT_FIELDS}}`,
    );

    expect(entries[0].fields).toMatchObject({ ...INHERITED, maintitle: ['C'] });
  });

  it('inherits from a crossref parent that has a syntax error', () => {
    const { entries } = parseBibLaTeX(
      `@inproceedings{a, crossref={b}, title={A}}
       @proceedings{b, ${PARENT_FIELDS}, title={x $ y}}`,
    );

    expect(entries.map((entry) => entry.key)).toEqual(['a']);
    expect(entries[0].fields).toMatchObject(INHERITED);
  });

  it('prefers the field of a crossref parent to the one of an xdata entry', () => {
    const { entries } = parseBibLaTeX(
      `@xdata{x, publisher={X}}
       @proceedings{p, publisher={P}, title={T}}
       @inproceedings{a, crossref={p}, xdata={x}, title={A}}`,
    );

    expect(entries[2].fields.publisher).toEqual(['P']);
  });

  it('copies the missing fields of xdata entries in alphabetical order', () => {
    const { entries } = parseBibLaTeX(
      `@xdata{x1, publisher={P}, year={1}}
       @xdata{x2, publisher={Q}, location={L}, editor={Doe, Jane}}
       @book{b, xdata={x1, x2, unknown}, year={2}, title={T}}`,
    );

    expect(Object.entries(entries[2].fields)).toEqual([
      ['editor', ['Doe, Jane']],
      ['location', ['L']],
      ['publisher', ['P']],
      ['title', ['T']],
      ['xdata', ['x1, x2, unknown']],
      ['year', ['2']],
    ]);
    expect(entries[2].creators.editor).toHaveLength(1);
  });

  it('still needs the workaround for xdata', () => {
    // Fails once retorquere/bibtex-parser#33 is fixed. Then remove
    // inheritXdata() from biblatex-parser.ts together with this test.
    parseBibLaTeX('');
    const { entries } = parse(
      '@xdata{x, publisher={P}} @book{b, xdata={x}, title={T}}',
    );

    expect(entries[1].fields).not.toHaveProperty('publisher');
  });
});

describe('parseBibLaTeX: text conversion', () => {
  it('returns ^ for \\textasciicircum', () => {
    expect(
      parseOne('title={Decay \\$K\\textasciicircum \\{-\\}\\$}').fields.title,
    ).toEqual(['Decay $K^{-}$']);
  });

  it('returns accented letters in composed form', () => {
    const { fields, creators } = parseOne(
      "address={Krak\\'ow}, author={G\\'omez, Jos\\'e}",
    );

    expect(fields.address).toEqual(['Krak\u00f3w']);
    expect(creators.author).toEqual([
      { firstName: 'Jos\u00e9', lastName: 'G\u00f3mez' },
    ]);
  });

  it('keeps < and > as they are', () => {
    expect(parseOne('note={5 < x > 3, ¿Qué?}').fields.note).toEqual([
      '5 < x > 3, ¿Qué?',
    ]);
  });

  it('starts a new line after a paragraph break in a note', () => {
    expect(parseOne('note={Main points\\par - first}').fields.note).toEqual([
      'Main points<p>\n- first',
    ]);
  });

  it('starts a new line after a line break in a note', () => {
    expect(parseOne('note={Main points\\\\- first}').fields.note).toEqual([
      'Main points<br>\n- first',
    ]);
  });

  it('drops an unknown command, keeps its argument and reports it', () => {
    const { fields, parseErrors } = parseOne('note={Test \\foo{bar}}');

    expect(fields.note).toEqual(['Test bar']);
    expect(parseErrors).toEqual([
      { message: 'unhandled control sequence \\foo' },
    ]);
  });

  it('drops math styling commands without reporting them', () => {
    const { fields, parseErrors } = parseOne(
      'abstract={sfbf \\mathsfbf{X}, kern a\\mkern 2mu b}',
    );

    expect(fields.abstract).toEqual(['sfbf X, kern a2mu b']);
    expect(parseErrors).toEqual([]);
  });

  it('reports a syntax error and still returns the other entries', () => {
    const { entries, parseErrors } = parseBibLaTeX(
      '@article{a, title "x"}\n@article{b, title={ok}}',
    );

    expect(entries.map((e) => e.key)).toEqual(['b']);
    expect(parseErrors).toHaveLength(1);
  });

  it.each([
    ['an unpaired dollar sign', '@misc{a, year={1}, title={It costs $50}}'],
    ['the end of the file', '@misc{a, year={1}, title={It costs'],
  ])('leaves out an entry cut by %s', (_name, broken) => {
    // With only the fields before the error, an update would clear the rest of
    // the literature note.
    const { entries, parseErrors } = parseBibLaTeX(
      `@misc{b, title={ok}}\n${broken}`,
    );

    expect(entries.map((e) => e.key)).toEqual(['b']);
    expect(parseErrors).toHaveLength(1);
  });

  it.each([
    ['howpublished', '\\url{http://x.org/a_b}'],
    ['organization', '\\url{http://x.org/a_b}'],
    ['keywords', '\\url{http://x.org/a_b}'],
    ['author', '{\\url{http://x.org/a_b}}'],
  ])('returns the address of \\url in %s as plain text', (name, value) => {
    expect(parseOne(`${name}={${value}}`).fields[name]).toEqual([
      'http://x.org/a_b',
    ]);
  });

  it('keeps the text of \\href beside its address', () => {
    expect(
      parseOne('note={See \\href{http://x.org/a}{the page}}').fields.note,
    ).toEqual(['See <a href="http://x.org/a">the page</a>']);
  });
});

describe('parseBibLaTeX: titles in other languages', () => {
  it('keeps the capital letters of a title that is not English', () => {
    expect(
      parseOne('language={german}, title={Die Welt der Physik}').fields.title,
    ).toEqual(['Die Welt der Physik']);
  });

  it('writes an English title in sentence case', () => {
    expect(
      parseOne('language={english}, title={The World of Physics}').fields.title,
    ).toEqual(['The world of physics']);
  });
});

describe('parseBibLaTeX: data that version 16 of the parser lost', () => {
  it.each(['a!b', 'a@b', 'a|b', 'a?b'])('keeps the fields of %s', (key) => {
    const { entries } = parseBibLaTeX(`@misc{${key}, title={T}}`);

    expect(entries).toMatchObject([{ key, fields: { title: ['T'] } }]);
  });

  it('keeps the space after a backslash word in a file path', () => {
    const path = 'C:\\Users\\Wu et al.pdf';

    expect(parseOne(`file={${path}}`).fields.file).toEqual([path]);
  });
});

describe('parseBibLaTeX: percent signs', () => {
  it('still needs the workaround for a percent sign', () => {
    // Fails once retorquere/bibtex-parser#32 is fixed. Then remove
    // hidePercents() and its constants from biblatex-parser.ts together with
    // this test.
    parseBibLaTeX('');
    const { entries } = parse('@misc{a, note={20% off}}');

    expect(entries[0].fields.note).toBe('20');
  });

  it.each([
    ['title', '{{A 95% Interval}}', ['A 95% interval']],
    [
      'abstract',
      '{Up 20% in 2019,\n then 5\\% down}',
      ['Up 20% in 2019, then 5% down'],
    ],
    ['keywords', '{100% renewable, wind}', ['100% renewable', 'wind']],
    ['author', '{100% Design, X}', ['100% Design, X']],
    ['language', '{100% german}', ['100% german']],
    [
      'note',
      '{\\url{http://x.org/a%20b} 5% off}',
      ['http://x.org/a%20b 5% off'],
    ],
    ['file', '{a % b%20c.pdf}', ['a % b%20c.pdf']],
  ])('keeps the text after one in %s', (name, value, expected) => {
    const { fields, parseErrors } = parseOne(`${name}=${value}, year={2000}`);

    expect(fields).toEqual({ [name]: expected, year: ['2000'] });
    expect(parseErrors).toEqual([]);
  });

  it.each(['language', 'langid', 'hyphenation'])(
    'keeps the case of a title whose language is in %s',
    (field) => {
      expect(
        parseOne(`title={Die 5% der Welt}, ${field}={german}`).fields.title,
      ).toEqual(['Die 5% der Welt']);
    },
  );

  it('reaches an entry that inherits the field', () => {
    const { entries } = parseBibLaTeX(
      `@inproceedings{a, crossref={b}, title={A}}
       @proceedings{b, title={The 5% rule}}`,
    );

    expect(entries[0].fields.booktitle).toEqual(['The 5% rule']);
  });

  it('reports an unknown command in the text after one', () => {
    const { fields, parseErrors } = parseOne('note={20% \\foo{b}}');

    expect(fields).toEqual({ note: ['20% b'] });
    expect(parseErrors).toHaveLength(1);
  });

  it('shows one in the text of an error', () => {
    const { parseErrors } = parseOne('author={5% A, B, C, D, E, F}');

    expect(parseErrors.map(({ message }) => message).join()).toContain('5% A');
  });

  it('reports an unknown command before one only once', () => {
    expect(parseOne('note={\\foo{a} 20% b}').parseErrors).toHaveLength(1);
  });

  it('still reads one between the fields as a comment', () => {
    expect(parseOne('% first\n title={T}, % second\n year={1}').fields).toEqual(
      { title: ['T'], year: ['1'] },
    );
  });
});

describe('parseBibLaTeX: commas inside braces in a name', () => {
  it('still needs the workaround for a comma inside braces', () => {
    // Fails once retorquere/bibtex-parser#34 is fixed. Then remove
    // hideBracedCommas() and its constants from biblatex-parser.ts together
    // with this test.
    parseBibLaTeX('');
    const { entries } = parse('@misc{a, author={{Roe, Inc.}, Jane}}');

    expect(entries[0].fields.author?.[0].lastName).toBe('Roe');
  });

  it.each([
    ['{Roe, Inc.}, Jane', { firstName: 'Jane', lastName: 'Roe, Inc.' }],
    ['Jane {Roe, Inc.}', { firstName: 'Jane', lastName: 'Roe, Inc.' }],
    [
      'family={Roe, Inc.}, given=Jane',
      { firstName: 'Jane', lastName: 'Roe, Inc.' },
    ],
    ['{Barnes, Noble and Co.}', { literal: 'Barnes, Noble and Co.' }],
  ])('keeps one in %s', (source, creator) => {
    const { creators, parseErrors } = parseOne(
      `author={Doe, John and ${source}}`,
    );

    expect(creators.author).toEqual([
      { firstName: 'John', lastName: 'Doe' },
      creator,
    ]);
    expect(parseErrors).toEqual([]);
  });

  it('writes the name in the order of the source', () => {
    expect(
      parseOne('author={Jane {Roe, Inc.} and {Roe, Inc.}, Jane}').fields.author,
    ).toEqual(['Jane Roe, Inc.', 'Roe, Inc., Jane']);
  });
});

describe('parseBibLaTeX: dollar signs in verbatim fields', () => {
  it('still needs the workaround for an unpaired dollar sign', () => {
    // Fails once retorquere/bibtex-parser#30 is fixed. Then remove
    // hideVerbatimDollars() and its constants from biblatex-parser.ts together
    // with this test.
    parseBibLaTeX('');
    const { entries } = parse('@misc{a, file={a $.pdf}, year={2000}}');

    expect(entries[0].fields).toEqual({});
  });

  it.each([
    ['in braces', '{of $.pdf}', 'of $.pdf'],
    ['in quotes', '"of $.pdf"', 'of $.pdf'],
    ['beside a nested group', '{of {a} $.pdf}', 'of {a} $.pdf'],
    ['in a pair', '{of $x$ a.pdf}', 'of $x$ a.pdf'],
    ['after a backslash', '{C:\\\\$Bin\\\\a.pdf}', 'C:\\\\$Bin\\\\a.pdf'],
    ['beside three levels of groups', '{a {b {c} d} $}', 'a {b {c} d} $'],
    ['beside an escaped brace', '{a \\} \\{ $.pdf}', 'a \\} \\{ $.pdf'],
  ])('keeps one %s, and the fields after it', (_name, value, expected) => {
    const { fields, parseErrors } = parseOne(`file = ${value}, year={2000}`);

    expect(fields).toEqual({ file: [expected], year: ['2000'] });
    expect(parseErrors).toEqual([]);
  });

  it.each([
    'url',
    'doi',
    'eprint',
    'pdf',
    'FILE',
    'bdsk-url-1',
    'citeulike-linkout-0',
  ])('covers %s', (name) => {
    expect(parseOne(`${name}={10.1/a$b}`).fields).toEqual({
      [name.toLowerCase()]: ['10.1/a$b'],
    });
  });

  it.each(['a $.pdf', 'a \\{ $.pdf'])(
    'leaves the formulas after file={%s} to the parser',
    (file) => {
      expect(
        parseOne(`file={${file}}, abstract={Energy $E^2$}`).fields.abstract,
      ).toEqual(['Energy E²']);
    },
  );

  it('stops at the next entry when a brace is not closed', () => {
    // Without the stop the search runs on through the library. It overflows the
    // stack on a large file, and hides the formulas of the entries it passes.
    const { entries } = parseBibLaTeX(
      '@misc{a, url={http://x/{a}{, title={T}}\n@misc{b, title={Energy $E^2$}}\n}',
    );

    expect(entries.map(({ key, fields }) => [key, fields.title])).toEqual([
      ['b', ['Energy E²']],
    ]);
  });
});

describe('parseBibLaTeX: fields given more than once', () => {
  it('keeps every value in the order of the source', () => {
    // Zotero writes one `annotation` per note of an item.
    const notes = Array.from({ length: 11 }, (_, i) => `N${i + 1}`);
    const { fields, parseErrors } = parseOne(
      notes.map((note) => `annotation={${note}}`).join(', '),
    );

    expect(fields).toEqual({ annotation: notes });
    expect(parseErrors).toEqual([]);
  });

  it('keeps the names of every list', () => {
    const { creators, fields } = parseOne(
      'author={Doe, J}, author={Ann van Roe and {A, B}, C}',
    );

    expect(creators).toEqual({
      author: [
        { firstName: 'J', lastName: 'Doe' },
        { firstName: 'Ann', prefix: 'van', lastName: 'Roe' },
        { firstName: 'C', lastName: 'A, B' },
      ],
    });
    expect(fields).toEqual({ author: ['Doe, J', 'Ann van Roe', 'A, B, C'] });
  });

  it('does not read a second file path as TeX', () => {
    const paths = ['C:\\Users\\a_b.pdf', 'C:\\Users\\Wu et al_z $.pdf'];
    const { fields, parseErrors } = parseOne(
      paths.map((path) => `file={${path}}`).join(', '),
    );

    expect(fields).toEqual({ file: paths });
    expect(parseErrors).toEqual([]);
  });

  it.each([
    ['keywords={5% a}, keywords={b, c}', { keywords: ['5% a', 'b', 'c'] }],
    ['keywords={a}, keywords={5% b}', { keywords: ['a', '5% b'] }],
    ['note={}, note={x}', { note: ['x'] }],
    ['ids={a}, ids={b,c}', { ids: ['a', 'b,c'] }],
    ['options={a=b}, options={c=d}', { options: ['a=b', 'c=d'] }],
    ['note={a}, note={}, note={c}', { note: ['a', 'c'] }],
    [
      'title={Big 5% House}, title={New House}',
      { title: ['Big 5% house', 'New house'] },
    ],
  ])('keeps the values of %s', (source, expected) => {
    expect(parseOne(source).fields).toEqual(expected);
  });

  it('keeps the library when the second name list cannot be read', () => {
    // An exception about one entry would leave the user without any.
    const { entries, parseErrors } = parseBibLaTeX(
      '@misc{a, author={Doe, J}, author="A&M $5"}\n@misc{b, title={B}}',
    );

    expect(entries.map((entry) => entry.key)).toEqual(['a', 'b']);
    expect(entries[0].fields.author).toEqual(['Doe, J', 'A&M $5']);
    expect(entries[0].creators.author).toEqual([
      { firstName: 'J', lastName: 'Doe' },
      { literal: 'A&M $5' },
    ]);
    expect(parseErrors).toHaveLength(1);
  });

  it('adds no name for a second list that holds only an empty environment', () => {
    const { creators } = parseOne(
      'author={Doe, J}, author={\\begin{x}\\end{x}}',
    );

    expect(creators.author).toEqual([{ firstName: 'J', lastName: 'Doe' }]);
  });

  it('reports an unknown command in the second value once', () => {
    const { fields, parseErrors } = parseOne('note={a}, note={\\foo{b}}');

    expect(fields).toEqual({ note: ['a', 'b'] });
    expect(parseErrors).toEqual([
      { message: 'unhandled control sequence \\foo' },
    ]);
  });

  it('passes every value on to an entry that inherits the field', () => {
    const REPEATED = 'note={p1}, note={p2}, editor={Doe, J}, editor={Roe, K}';
    const { entries } = parseBibLaTeX(
      `@inproceedings{a, crossref={p}, title={A}}
       @proceedings{p, title={P}, ${REPEATED}}
       @book{b, xdata={x}, title={B}}
       @book{c, xdata={x}, title={C}, note={own}}
       @xdata{x, ${REPEATED}}`,
    );
    const [a, , b, c] = entries;

    for (const { fields, creators } of [a, b]) {
      expect(fields).toMatchObject({
        note: ['p1', 'p2'],
        editor: ['Doe, J', 'Roe, K'],
      });
      expect(creators.editor).toHaveLength(2);
    }
    expect(c.fields.note).toEqual(['own']);
    expect(Object.keys(c.fields)).toEqual(['editor', 'note', 'title', 'xdata']);
  });
});

describe('parseBibLaTeX: TeX environments', () => {
  it('still needs the workaround for a numbered list', () => {
    // Fails once retorquere/bibtex-parser#35 is fixed. Then let
    // unwrapEnvironments() in biblatex-parser.ts leave `enumerate` to the
    // parser, and remove this test.
    parseBibLaTeX('');
    const { entries } = parse(
      '@misc{a, note={\\begin{enumerate}\\item x\\end{enumerate}}}',
    );

    expect(entries[0].fields.note).not.toContain('<ol>');
  });

  it.each([
    [
      'a numbered list',
      'A \\begin{enumerate}\\item one \\item 5% two\\end{enumerate} B',
      'A <ol><li>one <li>5% two</ol> B',
    ],
    [
      'a numbered list inside a list',
      'A \\begin{itemize}\\item x \\begin{enumerate}\\item y\\end{enumerate}\\end{itemize} B',
      'A <ul><li>x <ol><li>y</ol></ul> B',
    ],
    [
      'a list inside a numbered list',
      'A \\begin{enumerate}\\item x \\begin{itemize}\\item y\\end{itemize}\\end{enumerate} B',
      'A <ol><li>x <ul><li>y</ul></ol> B',
    ],
    [
      'an equation',
      'We solve \\begin{equation*}E = m\\end{equation*} here',
      'We solve E = m here',
    ],
    [
      'an environment with a dash in its name',
      'A \\begin{my-env}x\\end{my-env} B',
      'A x B',
    ],
    [
      'an environment without content, which is nothing',
      '\\begin{quote}\\end{quote}',
      '',
    ],
    ['a formatting environment', 'A \\begin{em}x\\end{em} B', 'A <i>x</i> B'],
    [
      'a quotation',
      'A \\begin{quotation}x\\end{quotation} B',
      'A <blockquote>x</blockquote> B',
    ],
    [
      'an environment between a command and a word',
      'A\\par\\begin{quote}One two\\ldots\\end{quote}Next',
      'A<p>\nOne two\u2026Next',
    ],
  ])('keeps the content of %s', (_name, source, expected) => {
    const { fields, parseErrors } = parseOne(`annotation={${source}}`);

    expect(fields.annotation).toEqual([expected]);
    expect(parseErrors).toEqual([]);
  });

  it('leaves a file path that looks like one alone', () => {
    const path = 'C:\\begin{enumerate}.pdf';

    expect(parseOne(`file={${path}}`).fields.file).toEqual([path]);
  });
});

describe('parseBibLaTeX: formulas', () => {
  it.each([
    ['$\\hat{q}$', 'q\u2227'],
    ['$\\frac{\\pi}{2}$', '\\frac{\\pi}{2}'],
    ['$$x^2$$', 'x^2'],
    ['$x\\_1$', 'x\u2081'],
    ['$^\\circ$C', '<sup>\u2218</sup>C'],
    ['\\ensuremath{x^2}', 'x^2'],
  ])('still needs the workaround for %s', (source, misread) => {
    // The first three fail once retorquere/bibtex-parser#36 is fixed, and the
    // others once retorquere/bibtex-parser#37 is. Then remove the part of
    // rewriteFormulas() in biblatex-parser.ts for each, together with its row.
    parseBibLaTeX('');
    const { entries } = parse(`@misc{a, note={${source}}}`);

    expect(entries[0].fields.note).toBe(misread);
  });

  it.each([
    ['$\\hat{q}$', 'q\u0302'],
    ['$\\hat q$', 'q\u0302'],
    ['$\\hat\\theta_0$', '\u03b8\u0302\u2080'],
    ['$\\widehat{x}$', 'x\u0302'],
    ['$\\frac{dN}{d\\eta}$', '<sup>dN</sup>\u2044<sub>d\u03b7</sub>'],
    ['$\\frac{1}{2}$', '\u00bd'],
    ['$$x^2$$', 'x\u00b2'],
    ['$$\\hat{x}^2$$', 'x\u0302\u00b2'],
    ['\\$$x^2$ and $y^2$$z^2$', '$x\u00b2 and y\u00b2z\u00b2'],
    ['$a \\wedge b$', 'a\u2227b'],
    ['$a\\cdot\\hat q$', 'a\u22c5q\u0302'],
    ['$\\sigma\\_$v and w', '\u03c3_v and w'],
    ['\\$$\\rho\\_\\backslash$mathrm\\{tt\\}\\$ b', '$\u03c1_\\mathrm{tt}$ b'],
    ['$x\\_{ab}$ and c\\_d', 'x_ab and c_d'],
    ['25 $^\\circ$C and $45^{\\circ}$', '25 \u00b0C and 45\u00b0'],
    ['$f\\circ g$', 'f\u2218g'],
    ['\\ensuremath{^{13}}C and \\ensuremath{x^2}', '\u00b9\u00b3C and x\u00b2'],
    ['$\\ensuremath{x}^2$ \\$5', 'x\u00b2 $5'],
  ])('converts %s', (source, expected) => {
    const { fields, parseErrors } = parseOne(`abstract={${source}}`);

    expect(fields.abstract).toEqual([expected.normalize('NFC')]);
    expect(parseErrors).toEqual([]);
  });

  it.each([
    ['$$\\frac{a}{b}$$', '\u1d43\u2044<sub>b</sub>'],
    ['\\ensuremath{\\frac{a}{b}}', '\u1d43\u2044<sub>b</sub>'],
    ['Spin-\\ensuremath{\\frac{3}{2}}', 'Spin-\u00b3\u2044\u2082'],
  ])(
    'converts the fraction in %s, which the parser also reports',
    (source, expected) => {
      expect(parseOne(`abstract={${source}}`).fields.abstract).toEqual([
        expected,
      ]);
    },
  );

  it('leaves a formula in a file name alone', () => {
    const path = 'Bounds on $\\hat{q}$ and $\\frac{a}{b}$.pdf';

    expect(parseOne(`file={${path}}`).fields.file).toEqual([path]);
  });
});

describe('parseBibLaTeX: the LaTeX logo', () => {
  it('returns it as a word, which the search can find', () => {
    const { fields, creators } = parseOne(
      'title={The {\\LaTeX} Companion}, keywords={{\\LaTeX}, a}, author={{{\\LaTeX} Project}}',
    );

    expect(fields.title).toEqual(['The LaTeX companion']);
    expect(fields.keywords).toEqual(['LaTeX', 'a']);
    expect(creators.author).toEqual([{ literal: 'LaTeX Project' }]);
  });
});

describe('parseBibLaTeX: accents over a dotless letter', () => {
  it('still needs the workaround for an accent over a dotless letter', () => {
    // Fails once retorquere/bibtex-parser#31 is fixed. Then remove
    // DOTLESS_WITH_ACCENT from biblatex-parser.ts together with this test.
    parseBibLaTeX('');
    const { entries } = parse("@misc{a, title={{\\'\\i}}}");

    expect(entries[0].fields.title).toBe('\u0131\u0301');
  });

  it.each([
    ["Garc{\\'\\i}a", 'Garc\u00eda'],
    ['na\\"{\\i}ve', 'na\u00efve'],
    ['Rossi{\\u \\i}ski', 'Rossi\u012dski'],
    ['{\\v \\j}', '\u01f0'],
  ])('composes %s', (source, expected) => {
    const { fields, creators } = parseOne(
      `title={{${source}}}, author={${source}, X}`,
    );

    expect(fields.title).toEqual([expected]);
    expect(creators.author[0].lastName).toBe(expected);
  });

  it('keeps a Turkish dotless i', () => {
    expect(parseOne('title={{I\u015f\u0131k}}').fields.title).toEqual([
      'I\u015f\u0131k',
    ]);
  });
});

describe('parseBibLaTeX: Cyrillic commands', () => {
  it.each([
    ['bare', '\\cyrchar\\CYRA\\cyrchar\\cyrn'],
    ['grouped', '{\\cyrchar\\CYRA}{\\cyrchar\\cyrn}'],
    ['with the argument in braces', '\\cyrchar{\\CYRA}\\cyrchar{\\cyrn}'],
  ])('converts %s commands', (_name, title) => {
    const { fields, parseErrors } = parseOne(`title={{${title}}}`);

    expect(fields.title).toEqual(['Ан']);
    expect(parseErrors).toEqual([]);
  });

  it('keeps the space that follows an empty group', () => {
    expect(
      parseOne('title={{\\cyrchar\\cyrya{} \\cyrchar\\cyrr}}').fields.title,
    ).toEqual(['я р']);
  });

  it('reports a Cyrillic command the table does not know', () => {
    const { parseErrors } = parseOne('title={\\cyrchar\\cyrnosuchletter}');

    expect(parseErrors).toHaveLength(1);
  });
});
