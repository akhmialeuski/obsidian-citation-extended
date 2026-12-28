/** @jest-environment jsdom */
import type { App } from 'obsidian';

import { drawPlainTextMath } from '../../src/ui/plain-text-math';
import { htmlToFragment } from '../helpers/html-to-fragment';
import { installCreateSpan, mathElement } from '../helpers/obsidian-dom';

jest.mock(
  'obsidian',
  () => ({
    loadMathJax: () => Promise.resolve(),
    finishRenderMath: () => Promise.resolve(),
    renderMath: (source: string) => mathElement(source),
  }),
  { virtual: true },
);

type Renderer = (value: string, els: { el: HTMLElement }) => void;

/** Does what Obsidian's list of values does: it draws them, and keeps them. */
class MultiSelect {
  readonly rootEl = document.createElement('div');
  optionRenderer!: Renderer;

  constructor(readonly values: string[]) {
    this.setOptionRenderer((value, { el }) => {
      el.textContent = value;
    });
  }

  setOptionRenderer(renderer: Renderer): void {
    this.optionRenderer = renderer;
    this.rootEl.replaceChildren(
      ...this.values.map((value) => {
        const el = document.createElement('div');
        renderer(value, { el });
        return el;
      }),
    );
  }
}

/** An Obsidian that knows the widget of the property only. */
const appWith = (aliases: unknown): App =>
  ({
    metadataTypeManager: { registeredTypeWidgets: { aliases } },
  }) as unknown as App;

/** The property of a note with `aliases`, once its formulas are drawn. */
async function show(...aliases: string[]): Promise<MultiSelect> {
  const widget = {
    render: (values: string[]) => ({ multiselect: new MultiSelect(values) }),
  };
  drawPlainTextMath(appWith(widget));

  const { multiselect } = widget.render(aliases);
  await new Promise((resolve) => setTimeout(resolve, 0));
  return multiselect;
}

const drawn = ({ rootEl }: MultiSelect): string[] =>
  Array.from(
    rootEl.querySelectorAll('mjx-container'),
    (el) => el.textContent ?? '',
  );

beforeAll(installCreateSpan);

describe('drawPlainTextMath in the aliases', () => {
  it('draws the formulas of every alias', async () => {
    const field = await show('On $\\ensuremath{\\psi}$ decays', '$\\nu_e$');

    expect(drawn(field)).toEqual(['{\\psi}', '\\nu_e']);
    expect(field.rootEl.textContent).toBe('On {\\psi} decays\\nu_e');
  });

  // Obsidian writes the values into the file, never what is on the screen.
  it('leaves the values of the property as they are', async () => {
    const field = await show('On $\\psi$');

    expect(field.values).toEqual(['On $\\psi$']);
  });

  it.each(['My favorite paper', 'The $5 and $10 question'])(
    'keeps %s as text',
    async (alias) => {
      const field = await show(alias);

      expect(drawn(field)).toEqual([]);
      expect(field.rootEl.textContent).toBe(alias);
    },
  );

  it('gives Obsidian its own renderer back', () => {
    const render = () => ({});
    const widget = { render };
    const restore = drawPlainTextMath(appWith(widget));
    expect(widget.render).not.toBe(render);

    restore();

    expect(widget.render).toBe(render);
  });

  // Other plugins patch the same method, and plugins unload in any order.
  it('keeps the patch of a plugin that was loaded later', async () => {
    const widget = {
      render: (values: string[]) => ({ multiselect: new MultiSelect(values) }),
    };
    const restore = drawPlainTextMath(appWith(widget));
    const { render } = widget;
    const laterPatch = jest.fn((values: string[]) => render(values));
    widget.render = laterPatch;

    restore();
    const { multiselect } = widget.render(['On $\\psi$']);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(laterPatch).toHaveBeenCalledTimes(1);
    expect(drawn(multiselect)).toEqual([]);
  });

  // None of this is a public API, so an update of Obsidian may take it away.
  it.each([
    ['no type manager', {} as App],
    ['no widget for aliases', appWith(undefined)],
  ])('does nothing in an Obsidian with %s', (_name, app) => {
    expect(() => drawPlainTextMath(app)()).not.toThrow();
  });

  it.each([
    ['no list of values', {}],
    ['a list that draws in another way', { multiselect: {} }],
  ])('keeps a property with %s', (_name, field) => {
    const widget = { render: () => field };
    drawPlainTextMath(appWith(widget));

    expect(widget.render()).toBe(field);
  });
});

interface Row {
  type: string;
  title: string;
  note: string;
}

/** Draws a row as Obsidian does, with the path of the note under the title. */
class Suggestions {
  renderSuggestion({ title, note }: Row, el: HTMLElement): void {
    for (const [cls, text] of [
      ['suggestion-title', title],
      ['suggestion-note', note],
    ]) {
      const part = document.createElement('div');
      part.className = cls;
      part.textContent = text;
      el.append(part);
    }
  }
}

class LinkSuggest extends Suggestions {
  readonly suggestManager = {};
}

/**
 * Every switcher draws with a function of its own, and hands each row to
 * `attachRowEvents()` once it is drawn.
 */
class QuickSwitcher extends Suggestions {
  constructor() {
    super();
    this.renderSuggestion = (row, el) => {
      super.renderSuggestion(row, el);
      this.attachRowEvents(row, el);
    };
  }

  attachRowEvents(_row: Row, el: HTMLElement): void {
    el.dataset.hasEvents = 'true';
  }
}

describe('drawPlainTextMath in the suggestions', () => {
  function setUp() {
    class QuickSwitcherModal extends QuickSwitcher {}
    const links = new LinkSuggest();
    const tags = new Suggestions();
    const app = {
      workspace: { editorSuggest: { suggests: [tags, links] } },
      internalPlugins: {
        plugins: { switcher: { instance: { QuickSwitcherModal } } },
      },
    } as unknown as App;

    return {
      restore: drawPlainTextMath(app),
      links,
      tags,
      switcher: new QuickSwitcherModal(),
    };
  }

  async function render(
    suggestions: Suggestions,
    row: Partial<Row>,
  ): Promise<string[]> {
    const el = document.createElement('div');
    suggestions.renderSuggestion(
      { type: 'alias', title: 'On $\\psi$', note: '$_psi$.md', ...row },
      el,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    return Array.from(
      el.querySelectorAll('mjx-container'),
      (formula) => formula.textContent ?? '',
    );
  }

  // The path under the alias may hold what is left of a formula. It is a name.
  it.each(['links', 'switcher'] as const)(
    'draws the formulas of an alias, but not of the path, in %s',
    async (place) => {
      expect(await render(setUp()[place], {})).toEqual(['\\psi']);
    },
  );

  // Obsidian marks the letters that match, also inside a formula.
  it('draws a formula with a match in it, and keeps the other marks', async () => {
    const el = document.createElement('div');
    jest
      .spyOn(Suggestions.prototype, 'renderSuggestion')
      .mockImplementation((_row, target) => {
        target.append(
          htmlToFragment(
            '<div class="suggestion-title"><b>O</b>n $\\s<b>qr</b>t{<b>s</b>}$ = <b>1</b>3</div>',
          ),
        );
      });

    const { links } = setUp();
    links.renderSuggestion({ type: 'alias', title: '', note: '' }, el);
    await new Promise((resolve) => setTimeout(resolve, 0));
    jest.restoreAllMocks();

    expect(el.querySelector('mjx-container')?.textContent).toBe('\\sqrt{s}');
    expect(el.textContent).toBe('On \\sqrt{s} = 13');
    expect(Array.from(el.querySelectorAll('b'), (b) => b.textContent)).toEqual([
      'O',
      '1',
    ]);
  });

  it('keeps the name of a file as text', async () => {
    const { links } = setUp();

    expect(await render(links, { type: 'file' })).toEqual([]);
  });

  it('leaves the other suggestions alone', async () => {
    expect(await render(setUp().tags, {})).toEqual([]);
  });

  it('gives Obsidian its own renderers back', async () => {
    const { links, switcher, restore } = setUp();

    restore();

    expect(await render(links, {})).toEqual([]);
    expect(await render(switcher, {})).toEqual([]);
  });

  it('keeps the patch of a plugin that was loaded later', async () => {
    const { links, restore } = setUp();
    const own = links.renderSuggestion.bind(links);
    const laterPatch = jest.fn((row: Row, el: HTMLElement) => own(row, el));
    links.renderSuggestion = laterPatch;

    restore();

    expect(await render(links, {})).toEqual([]);
    expect(laterPatch).toHaveBeenCalledTimes(1);
  });
});

/**
 * A text property as Obsidian has it: the input is saved when the focus leaves
 * it, and a link takes its place while nobody edits.
 */
class TextField {
  readonly containerEl = document.createElement('div');
  readonly inputEl = document.createElement('div');
  readonly saved: string[] = [];
  /** What Obsidian selects: all of the text, or nothing at one of its ends. */
  readonly focusedAt: string[] = [];
  value = '';

  constructor(value: string) {
    this.inputEl.contentEditable = 'true';
    this.inputEl.tabIndex = 0;
    this.inputEl.addEventListener('blur', () => {
      const text = this.inputEl.textContent ?? '';
      this.saved.push(text);
      this.setValue(text);
    });
    document.body.append(this.containerEl);
    this.setValue(value);
  }

  setValue(value: string): void {
    this.value = value;
    this.inputEl.textContent = value;
    this.render();
  }

  render(): void {
    const link = document.createElement('a');
    link.textContent = this.value;
    this.containerEl.replaceChildren(
      this.value.startsWith('http') ? link : this.inputEl,
    );
  }

  onFocus(position = 'both'): void {
    this.focusedAt.push(position);
    this.containerEl.replaceChildren(this.inputEl);
    this.inputEl.focus();
  }
}

describe('drawPlainTextMath in a text property', () => {
  const flushMath = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

  async function show(value: string): Promise<TextField> {
    const text = { render: (stored: string) => new TextField(stored) };
    drawPlainTextMath({
      metadataTypeManager: { registeredTypeWidgets: { text } },
    } as unknown as App);

    const field = text.render(value);
    await flushMath();
    return field;
  }

  const formulas = ({ containerEl }: TextField): string[] =>
    Array.from(
      containerEl.querySelectorAll('mjx-container'),
      (el) => el.textContent ?? '',
    );

  afterEach(() => document.body.replaceChildren());

  it('draws the formulas and keeps them out of the input', async () => {
    const field = await show('On $\\ensuremath{\\psi}$ decays');

    expect(formulas(field)).toEqual(['{\\psi}']);
    expect(field.inputEl.textContent).toBe('On $\\ensuremath{\\psi}$ decays');
    expect(field.saved).toEqual([]);
  });

  it('shows the source when it is clicked, and saves nothing else', async () => {
    const field = await show('On $\\psi$');

    field.containerEl.querySelector('span')?.click();
    expect(formulas(field)).toEqual([]);
    expect(field.containerEl.textContent).toBe('On $\\psi$');

    field.inputEl.blur();
    await flushMath();
    expect(field.saved).toEqual(['On $\\psi$']);
    expect(formulas(field)).toEqual(['\\psi']);
  });

  // With all of the text selected, the next key would replace the whole title.
  it('puts the cursor at the end when it is clicked', async () => {
    const field = await show('On $\\psi$');

    field.containerEl.querySelector('span')?.click();

    expect(field.focusedAt).toEqual(['end']);
  });

  it('draws what was typed', async () => {
    const field = await show('On $\\psi$');

    field.containerEl.querySelector('span')?.click();
    field.inputEl.textContent = 'On $\\nu$';
    field.inputEl.blur();
    await flushMath();

    expect(field.saved).toEqual(['On $\\nu$']);
    expect(formulas(field)).toEqual(['\\nu']);
  });

  it.each(['A title', '', 'The $5 and $10 question'])(
    'leaves the input in place for %j',
    async (value) => {
      const field = await show(value);

      expect(field.inputEl.parentElement).toBe(field.containerEl);
    },
  );

  it('leaves a link to Obsidian', async () => {
    const field = await show('https://example.com/$x$');

    expect(formulas(field)).toEqual([]);
    expect(field.containerEl.querySelector('a')).not.toBeNull();
  });
});
