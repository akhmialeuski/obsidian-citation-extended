/** @jest-environment jsdom */
import { defaultHighlightStyle, StreamLanguage } from '@codemirror/language';
import {
  Compartment,
  EditorState,
  type Extension,
  type Range,
  StateEffect,
  StateField,
} from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
} from '@codemirror/view';

import { linkMath, renderLinkAliasMath } from '../../src/ui/link-math';
import { htmlToFragment } from '../helpers/html-to-fragment';
import { installCreateSpan, mathElement } from '../helpers/obsidian-dom';

const mockLivePreview = { mousedown: false };
const mockMathJax = { loaded: Promise.resolve() };

/** Stands in for `document.fonts`, which jsdom lacks. */
const fonts = { ready: Promise.resolve() };

// Obsidian exports its editor state as CodeMirror objects, so the doubles are
// real ones: a field for the Live Preview switch, a plugin for the mouse.
jest.mock(
  'obsidian',
  () => {
    const { StateField } =
      jest.requireActual<typeof import('@codemirror/state')>(
        '@codemirror/state',
      );
    const { ViewPlugin } =
      jest.requireActual<typeof import('@codemirror/view')>('@codemirror/view');

    return {
      editorLivePreviewField: StateField.define({
        create: () => true,
        update: (value: boolean) => value,
      }),
      livePreviewState: ViewPlugin.define(() => mockLivePreview),
      loadMathJax: () => mockMathJax.loaded,
      finishRenderMath: () => Promise.resolve(),
      renderMath: (source: string) => mathElement(source),
    };
  },
  { virtual: true },
);

const { editorLivePreviewField, livePreviewState } =
  jest.requireMock<typeof import('obsidian')>('obsidian');

/** Any highlighting tag: a node is only named when its token has one. */
const [{ tag }] = defaultHighlightStyle.specs;

type LinkPart =
  'text' | 'target' | 'alias' | 'label' | 'bareLabel' | 'end' | 'url';

/** What opens or closes a part of a link, the names of it, and what follows. */
const BRACKETS: Record<LinkPart, [RegExp, string, LinkPart][]> = {
  text: [
    [/^https?:\S+/, 'url', 'text'],
    [/^\[\[/, 'formatting-link formatting-link-start', 'target'],
    [/^!\[/, 'formatting formatting-image image link', 'text'],
    [/^\[(?=[^\]]+\](?:\(| ?\[))/, 'formatting formatting-link link', 'label'],
    [/^\[/, 'formatting formatting-link hmd-barelink link', 'bareLabel'],
  ],
  target: [
    [/^\]\]/, 'formatting-link formatting-link-end', 'text'],
    [/^\|/, 'hmd-internal-link link-alias-pipe', 'alias'],
  ],
  alias: [
    [/^\]\]/, 'formatting-link formatting-link-end', 'text'],
    [/^\|/, 'hmd-internal-link link-alias-pipe', 'alias'],
  ],
  label: [[/^\]/, 'formatting formatting-link link', 'end']],
  bareLabel: [[/^\]/, 'formatting formatting-link hmd-barelink link', 'end']],
  end: [[/^\(/, 'formatting formatting-link-string string url', 'url']],
  url: [[/^\)/, 'formatting formatting-link-string string url', 'text']],
};

/** The names of a character of each part. A `_` may open emphasis. */
const PART_NAMES: Record<LinkPart, string | null> = {
  text: null,
  target: 'hmd-internal-link link-has-alias',
  alias: 'hmd-internal-link link-alias',
  label: 'link',
  bareLabel: 'hmd-barelink link',
  end: null,
  url: 'string url',
};

/**
 * Names the nodes of a link as Obsidian's Markdown mode does. A `_` in the text
 * becomes a node of its own there, because it may open emphasis, and so does
 * every `|` of a wiki link, which is named as if it opened another alias. A `[`
 * is a bare link unless an address follows the first `]`, so a link with
 * brackets in its text is one as well. The text of a link ends with the line.
 */
const links = StreamLanguage.define<{ part: LinkPart }>({
  startState: () => ({ part: 'text' }),
  token(stream, state) {
    if (stream.sol()) state.part = 'text';

    for (const [bracket, names, next] of BRACKETS[state.part]) {
      if (stream.match(bracket)) {
        state.part = next;
        return names;
      }
    }

    if (state.part === 'label' && stream.match(/^`[^`]*`/)) {
      return 'inline-code link';
    }
    if (state.part === 'bareLabel' && stream.match(/^\[[^\]]*\]/)) {
      return PART_NAMES.bareLabel;
    }

    const names = PART_NAMES[state.part];
    const isUnderscore = stream.next() === '_';
    return isUnderscore && names ? `em ${names}` : names;
  },
  tokenTable: Object.fromEntries(
    [
      'em',
      'formatting',
      'formatting-image',
      'formatting-link',
      'formatting-link-end',
      'formatting-link-start',
      'formatting-link-string',
      'hmd-barelink',
      'hmd-internal-link',
      'image',
      'inline-code',
      'link',
      'link-alias',
      'link-alias-pipe',
      'link-has-alias',
      'string',
      'url',
    ].map((name) => [name, tag]),
  ),
});

const showMatches = StateEffect.define<Range<Decoration>[]>();

const searchMatch = Decoration.mark({
  class: 'obsidian-search-match-highlight',
});

/** Holds the matches of the search in the note, as Obsidian's editor does. */
const searchMatches = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (matches, { effects }) =>
    effects.reduce(
      (set, effect) =>
        effect.is(showMatches) ? Decoration.set(effect.value) : set,
      matches,
    ),
  provide: (field) => EditorView.decorations.from(field),
});

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const flush = (): Promise<void> => wait(0);

/** CodeMirror reports a change of focus after 10 ms. */
const FOCUS_REPORT_MS = 20;

/** The TeX of every formula drawn in `el`, in reading order. */
function drawn(el: HTMLElement): string[] {
  return Array.from(el.querySelectorAll('mjx-container')).map(
    (node) => node.textContent ?? '',
  );
}

beforeAll(() => {
  installCreateSpan();
  Object.defineProperty(document, 'fonts', { value: fonts });
});

describe('renderLinkAliasMath', () => {
  async function process(html: string): Promise<HTMLElement> {
    const el = document.createElement('div');
    el.append(htmlToFragment(html));
    await renderLinkAliasMath(el);
    return el;
  }

  it('renders the formulas of an aliased link', async () => {
    const el = await process(
      '<a class="internal-link" aria-label="note">$\\psi$ in $K^0$ decays</a>',
    );

    expect(el.querySelector('a')!.innerHTML).toBe(
      '<mjx-container>\\psi</mjx-container> in <mjx-container>K^0</mjx-container> decays',
    );
  });

  it.each([
    [
      'a link that shows its file name',
      '<a class="internal-link">$_psi$ x</a>',
    ],
    ['an external link', '<a class="external-link" aria-label="x">$x$</a>'],
    [
      'prices in an alias',
      '<a class="internal-link" aria-label="note">$5 and $10</a>',
    ],
    ['text outside a link', '<p>$x$</p>'],
  ])('leaves %s alone', async (_name, html) => {
    expect((await process(html)).innerHTML).toBe(html);
  });

  // Obsidian awaits a post processor before it prints a note to PDF. Without
  // the promise the page is printed with the source of the formula.
  it('resolves only when the formulas are drawn', async () => {
    let finishLoading = (): void => undefined;
    mockMathJax.loaded = new Promise((resolve) => {
      finishLoading = resolve;
    });
    const el = document.createElement('div');
    el.append(
      htmlToFragment('<a class="internal-link" aria-label="note">$x$</a>'),
    );

    setTimeout(finishLoading, 0);
    await renderLinkAliasMath(el);

    expect(drawn(el)).toEqual(['x']);
  });
});

describe('linkMath', () => {
  let view: EditorView;

  /** Holds the switch between Live Preview and source mode. */
  const viewMode = new Compartment();

  /** `marks` stand before the formulas, as those of Obsidian do. */
  async function open(
    doc: string,
    livePreview = true,
    marks: Extension = [],
  ): Promise<void> {
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({
        doc,
        extensions: [
          links,
          viewMode.of(editorLivePreviewField.init(() => livePreview)),
          livePreviewState,
          searchMatches,
          marks,
          linkMath,
        ],
      }),
    });
    await flush();
  }

  async function moveCursor(anchor: number): Promise<void> {
    view.dispatch({ selection: { anchor } });
    await flush();
  }

  async function focusEditor(): Promise<void> {
    view.focus();
    await wait(FOCUS_REPORT_MS);
  }

  afterEach(() => {
    view.destroy();
    mockLivePreview.mousedown = false;
    mockMathJax.loaded = Promise.resolve();
    fonts.ready = Promise.resolve();
  });

  it('draws every formula of an alias in place of its source', async () => {
    await open('See [[note|$\\psi$ in $K^0$ decays]] here');

    expect(drawn(view.dom)).toEqual(['\\psi', 'K^0']);
    expect(view.contentDOM.textContent).toBe(
      'See [[note|\\psi in K^0 decays]] here',
    );
  });

  it('draws a formula whose indices split the alias into nodes', async () => {
    await open('See [[note|flux of $\\nu_e$ and $\\nu_\\mu$]]');

    expect(drawn(view.dom)).toEqual(['\\nu_e', '\\nu_\\mu']);
  });

  it('draws a formula with vertical bars, which split the alias as well', async () => {
    await open('See [[note|Measurement of $|V_{cb}|$ here]], [[b|$|q|$]]');

    expect(drawn(view.dom)).toEqual(['|V_{cb}|', '|q|']);
  });

  // Obsidian marks the text of a link but not a `|`, and follows a click only
  // on an element with both classes.
  it('makes a formula with vertical bars a part of the link itself', async () => {
    await open('See [[note|$|q|$ and $x$]]');

    const isMarked = Array.from(view.dom.querySelectorAll('mjx-container')).map(
      (el) => el.closest('.cm-hmd-internal-link.cm-underline') !== null,
    );
    expect(isMarked).toEqual([true, false]);
  });

  // Obsidian follows a click only inside the mark it puts on the text of a link.
  it('keeps a formula at either end of an alias inside the mark of the link', async () => {
    const doc = 'See [[note|$x$ and $y$]] here';
    const link = Decoration.mark({ class: 'cm-hmd-internal-link' });
    const marks = EditorView.decorations.of(
      Decoration.set(link.range(doc.indexOf('$x$'), doc.indexOf(']]'))),
    );

    await open(doc, true, marks);

    const isInLink = Array.from(view.dom.querySelectorAll('mjx-container')).map(
      (el) => el.closest('.cm-hmd-internal-link') !== null,
    );
    expect(isInLink).toEqual([true, true]);
  });

  it('draws the formulas in the text of a Markdown link', async () => {
    await open('- [Flux of $\\nu_e$ and $K^0$](zotero://select/items/@a) here');

    expect(drawn(view.dom)).toEqual(['\\nu_e', 'K^0']);
  });

  it('draws the formula of a Markdown link with brackets in its text', async () => {
    await open(
      '- [Value of $\\mathrm{Re}[\\sigma]$ here](a.md) and [$x$](b.md)',
    );

    expect(drawn(view.dom)).toEqual(['\\mathrm{Re}[\\sigma]', 'x']);
  });

  // The bracket that closes it is no part of a link for Obsidian, so the links
  // after it have to be read from their own brackets.
  it('draws the formulas after a link that goes on in the next line', async () => {
    await open('A [long\ntext](a.md)\n[$x$](b.md) and $y$ [$z$](c.md)');

    expect(drawn(view.dom)).toEqual(['x', 'z']);
  });

  // An index that opens emphasis splits the text of the link, and Obsidian marks
  // every piece on its own.
  it.each([
    ['[$x$ and $K_S^0K_S^0$](a.md)', '.cm-link.cm-underline'],
    ['[[a|$x$ and $K_S^0K_S^0$]]', '.cm-hmd-internal-link.cm-underline'],
  ])('makes a split formula a part of the link in %s', async (doc, link) => {
    await open(doc);

    const isMarked = Array.from(view.dom.querySelectorAll('mjx-container')).map(
      (el) => el.closest(link) !== null,
    );
    expect(isMarked).toEqual([false, true]);
  });

  // A fold in a line splits it into two visible ranges.
  it('draws a formula once in a line with a fold', async () => {
    const doc = 'fold [$x$](a.md) and [$y$](b.md)';
    await open(doc);
    jest.spyOn(view, 'visibleRanges', 'get').mockReturnValue([
      { from: 0, to: 2 },
      { from: 4, to: doc.length },
    ]);

    view.dispatch({ changes: { from: 0, insert: ' ' } });
    await flush();

    expect(drawn(view.dom)).toEqual(['x', 'y']);
  });

  it('shows the source while the cursor is in the address of the link', async () => {
    const doc = 'A [$x$](a.md) and [$y$](b.md) end';
    await open(doc);
    await focusEditor();

    await moveCursor(doc.indexOf('a.md') + 2);
    expect(drawn(view.dom)).toEqual(['y']);

    await moveCursor(doc.length);
    expect(drawn(view.dom)).toEqual(['x', 'y']);
  });

  // Obsidian names an address in the text like that of a link.
  it('keeps the formula while the cursor is in an address of its own', async () => {
    const doc = 'A [$x$](a.md) or https://b.example end';
    await open(doc);
    await focusEditor();

    await moveCursor(doc.indexOf('b.example'));

    expect(drawn(view.dom)).toEqual(['x']);
  });

  it.each([
    ['code in a Markdown link', '[Set `$x$` here](a.md)'],
    ['the text of an image', '![$x$](a.png)'],
    ['text in brackets without an address', 'See [$x$] here'],
    ['a formula outside a link', 'Text $x$ here'],
    ['a link without an alias', 'See [[$_psi$ x]]'],
    ['prices in an alias', 'See [[note|$5 and $10]]'],
  ])('leaves %s as text', async (_name, doc) => {
    await open(doc);

    expect(drawn(view.dom)).toEqual([]);
    expect(view.contentDOM.textContent).toBe(doc);
  });

  it('shows the source while the cursor is in the link', async () => {
    const doc = 'See [[note|$\\psi$ decays]] and [[note|$K^0$]] too';
    await open(doc);
    await focusEditor();

    await moveCursor(doc.indexOf('[[note'));
    expect(drawn(view.dom)).toEqual(['K^0']);

    await moveCursor(doc.indexOf(']]') + 2);
    expect(drawn(view.dom)).toEqual(['K^0']);

    await moveCursor(0);
    expect(drawn(view.dom)).toEqual(['\\psi', 'K^0']);
  });

  // Obsidian hides the brackets of the link again once the editor loses focus,
  // and the cursor stays where it was.
  it('draws the formula again when the editor loses focus', async () => {
    await open('See [[note|$\\psi$ decays]]');
    await focusEditor();
    await moveCursor(12);
    expect(drawn(view.dom)).toEqual([]);

    view.contentDOM.blur();
    await wait(FOCUS_REPORT_MS);
    expect(drawn(view.dom)).toEqual(['\\psi']);
  });

  // Obsidian ignores the cursor of a note it has just opened, although the
  // editor has focus, until the cursor is set or the note is edited.
  it('draws the formula at the start of a note that was just opened', async () => {
    await open('[[note|$\\psi$ decays]] first');
    await focusEditor();
    expect(drawn(view.dom)).toEqual(['\\psi']);

    await moveCursor(0);
    expect(drawn(view.dom)).toEqual([]);
  });

  it.each([
    ['shows the source after an edit', 'input.type', []],
    ['draws the formula after a reload', 'set', ['\\psi']],
  ])(
    '%s of a note that was just opened',
    async (_name, userEvent, formulas) => {
      const doc = '[[note|$\\psi$ decays]] first';
      await open(doc);
      await focusEditor();

      view.dispatch({ changes: { from: doc.length, insert: '!' }, userEvent });
      await flush();

      expect(drawn(view.dom)).toEqual(formulas);
    },
  );

  // The editor measures when the formula replaces its source, but the formula
  // gets its size only with its fonts. Without another measurement the editor
  // takes the mouse to be over another line than the one on the screen.
  it('measures the lines again once the formula has its fonts', async () => {
    let finishLoading = (): void => undefined;
    mockMathJax.loaded = new Promise((resolve) => {
      finishLoading = resolve;
    });
    await open('See [[note|$\\psi$ decays]]');
    await wait(FOCUS_REPORT_MS);

    let loadFonts = (): void => undefined;
    fonts.ready = new Promise((resolve) => {
      loadFonts = resolve;
    });
    const requestMeasure = jest.spyOn(view, 'requestMeasure');

    finishLoading();
    await flush();
    expect(drawn(view.dom)).toEqual(['\\psi']);
    requestMeasure.mockClear();

    loadFonts();
    await flush();
    expect(requestMeasure).toHaveBeenCalled();
  });

  // The search bar has the focus then. Obsidian reveals the link and its own
  // formulas under a match, which is invisible while a formula covers it.
  it('shows the source under a search match, without focus too', async () => {
    const doc = 'See [[note|$\\psi$ decays]] and [[note|$K^0$]] too';
    await open(doc);
    const from = doc.indexOf('psi');

    view.dispatch({
      effects: showMatches.of([searchMatch.range(from, from + 3)]),
    });
    await flush();

    expect(drawn(view.dom)).toEqual(['K^0']);
    expect(
      view.dom.querySelector('.obsidian-search-match-highlight')?.textContent,
    ).toBe('psi');

    view.dispatch({ effects: showMatches.of([]) });
    await flush();
    expect(drawn(view.dom)).toEqual(['\\psi', 'K^0']);
  });

  it('draws nothing in source mode', async () => {
    await open('See [[note|$\\psi$ decays]]', false);

    expect(drawn(view.dom)).toEqual([]);
  });

  it('shows the source once the note is switched to source mode', async () => {
    await open('See [[note|$\\psi$ decays]]');
    expect(drawn(view.dom)).toEqual(['\\psi']);

    view.dispatch({
      effects: viewMode.reconfigure(editorLivePreviewField.init(() => false)),
    });
    await flush();

    expect(drawn(view.dom)).toEqual([]);
  });

  // A redraw would replace the text an input method is still composing.
  it('keeps the formula while text is composed with an input method', async () => {
    await open('See [[note|$\\psi$ decays]]');
    await focusEditor();

    const composing = jest.spyOn(view, 'composing', 'get');
    composing.mockReturnValue(true);
    await moveCursor(12);
    expect(drawn(view.dom)).toEqual(['\\psi']);

    composing.mockReturnValue(false);
    view.dispatch({ effects: StateEffect.define<null>().of(null) });
    await flush();
    expect(drawn(view.dom)).toEqual([]);
  });

  it('follows a change of the document', async () => {
    await open('See [[note|$\\psi$ decays]]');

    view.dispatch({ changes: { from: 0, insert: 'And [[note|$K^0$]]. ' } });
    await flush();

    expect(drawn(view.dom)).toEqual(['K^0', '\\psi']);
  });

  // Obsidian opens the link on a click, so the formula has to stay in place
  // between the press, which moves the cursor into the link, and the release.
  it('keeps the formula until the mouse button is released', async () => {
    await open('See [[note|$\\psi$ decays]]');
    await focusEditor();

    mockLivePreview.mousedown = true;
    await moveCursor(12);
    expect(drawn(view.dom)).toEqual(['\\psi']);

    mockLivePreview.mousedown = false;
    view.dispatch({ effects: StateEffect.define<null>().of(null) });
    await flush();
    expect(drawn(view.dom)).toEqual([]);
  });

  it('moves the formula with the text while a redraw has to wait', async () => {
    await open('See [[note|$\\psi$ decays]]');

    mockLivePreview.mousedown = true;
    view.dispatch({ changes: { from: 0, insert: 'Now ' } });
    await flush();

    expect(view.contentDOM.textContent).toBe('Now See [[note|\\psi decays]]');
  });

  it('hands clicks on a formula to the editor', async () => {
    await open('See [[note|$\\psi$ decays]]');
    const clicks: string[] = [];
    view.dispatch({
      effects: StateEffect.appendConfig.of(
        ViewPlugin.define(() => ({}), {
          eventHandlers: { mousedown: (event) => void clicks.push(event.type) },
        }),
      ),
    });

    const formula = view.dom.querySelector('mjx-container')!;
    formula.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));

    expect(clicks).toEqual(['mousedown']);
    expect(formula.closest<HTMLElement>('[draggable="true"]')).not.toBeNull();
  });
});
