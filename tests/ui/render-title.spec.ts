/** @jest-environment jsdom */
import {
  loadEntries,
  EntryBibLaTeXAdapter,
  type EntryDataBibLaTeX,
} from '../../src/core';
import { renderTitle } from '../../src/ui/render-title';
import { htmlToFragment } from '../helpers/html-to-fragment';
import { installCreateSpan, mathElement } from '../helpers/obsidian-dom';

// MathJax and the sanitizer live inside Obsidian. The doubles keep what the
// module relies on: the formula source stays readable in the DOM, and the
// sanitizer turns an HTML string into a fragment.
const mockLoadMathJax = jest.fn<Promise<void>, []>();
const mockRenderMath = jest.fn<HTMLElement, [string, boolean]>();
const mockFinishRenderMath = jest.fn<Promise<void>, []>();

jest.mock(
  'obsidian',
  () => ({
    loadMathJax: () => mockLoadMathJax(),
    renderMath: (source: string, display: boolean) =>
      mockRenderMath(source, display),
    finishRenderMath: () => mockFinishRenderMath(),
    sanitizeHTMLToDom: (html: string) => htmlToFragment(html),
  }),
  { virtual: true },
);

beforeAll(installCreateSpan);

beforeEach(() => {
  jest.resetAllMocks();
  mockLoadMathJax.mockResolvedValue(undefined);
  mockFinishRenderMath.mockResolvedValue(undefined);
  mockRenderMath.mockImplementation((source) => mathElement(source));
});

const flush = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

async function render(title: string): Promise<HTMLElement> {
  const el = document.createElement('span');
  renderTitle(el, title, true);
  await flush();
  return el;
}

/** The TeX sources handed to MathJax, in reading order. */
function formulas(el: HTMLElement): string[] {
  return Array.from(el.querySelectorAll('mjx-container')).map(
    (node) => node.textContent ?? '',
  );
}

describe('renderTitle: formulas', () => {
  it('replaces an inline formula and keeps the text around it', async () => {
    const el = await render('Observation of $J/\\psi p$ resonances');

    expect(el.innerHTML).toBe(
      'Observation of <mjx-container>J/\\psi p</mjx-container> resonances',
    );
    expect(mockRenderMath).toHaveBeenCalledWith('J/\\psi p', false);
    expect(mockFinishRenderMath).toHaveBeenCalledTimes(1);
  });

  it('renders every formula of a title', async () => {
    const el = await render('Numbers of $X(2370)$ as ${0}^{-+}$ from $K$');

    expect(formulas(el)).toEqual(['X(2370)', '{0}^{-+}', 'K']);
  });

  it('renders a $$ formula inline', async () => {
    const el = await render('Mass $$m_H$$ measured');

    expect(el.innerHTML).toBe(
      'Mass <mjx-container>m_H</mjx-container> measured',
    );
    expect(mockRenderMath).toHaveBeenCalledWith('m_H', false);
  });

  it.each([
    ['two prices', 'Costs $5 and $10 per run'],
    ['a closing dollar followed by a digit', 'From $5-$10 a day'],
    ['a space after the opening dollar', 'US$ 5 or A$ 7'],
    ['a single dollar', 'The $100 laptop'],
    ['escaped dollars', 'Escaped \\$x\\$ here'],
  ])('leaves %s as text without loading MathJax', async (_name, title) => {
    const el = await render(title);

    expect(el.textContent).toBe(title);
    expect(mockLoadMathJax).not.toHaveBeenCalled();
  });

  it('finds a formula after a price', async () => {
    const el = await render('A $5 test of $x^2$');

    expect(formulas(el)).toEqual(['x^2']);
    expect(el.textContent).toBe('A $5 test of x^2');
  });

  it('keeps an escaped dollar inside a formula', async () => {
    const el = await render('Price $p = 5\\$ + x$ model');

    expect(formulas(el)).toEqual(['p = 5\\$ + x']);
  });

  it('removes \\ensuremath, which MathJax does not define', async () => {
    const el = await render(
      '$\\ensuremath{\\psi}(2S)$ and $\\ensuremath\\eta$',
    );

    expect(formulas(el)).toEqual(['{\\psi}(2S)', '\\eta']);
  });

  it('keeps a command that only starts with \\ensuremath', async () => {
    const el = await render('$\\ensuremathbold{x}$');

    expect(formulas(el)).toEqual(['\\ensuremathbold{x}']);
  });

  it('restores superscripts in a title from an escaped .bib export', async () => {
    const { entries } = loadEntries(
      '@article{lhcb, title = {Decays \\$K\\textasciicircum \\{-\\}P\\$}}',
      'biblatex',
    );
    const title =
      new EntryBibLaTeXAdapter(entries[0] as EntryDataBibLaTeX).title ?? '';
    // unicode2latex 3.0.3 maps \textasciicircum to U+02C6. When this fails after
    // a parser upgrade, drop the U+02C6 replacement from render-title.ts.
    expect(title).toContain('\u02c6');

    const el = await render(title);

    expect(formulas(el)).toEqual(['K^{-}P']);
  });

  it('keeps U+02C6 outside a formula', async () => {
    const el = await render('The \u02c6 accent');

    expect(el.textContent).toBe('The \u02c6 accent');
  });

  it('shows the source until MathJax has loaded', async () => {
    let finishLoading: () => void = () => undefined;
    mockLoadMathJax.mockReturnValue(
      new Promise((resolve) => {
        finishLoading = resolve;
      }),
    );

    const el = await render('Mass $m_H$');
    expect(el.textContent).toBe('Mass $m_H$');

    finishLoading();
    await flush();
    expect(formulas(el)).toEqual(['m_H']);
  });

  it('keeps the source and reports the error when MathJax fails', async () => {
    const error = new Error('no MathJax');
    mockLoadMathJax.mockRejectedValue(error);
    const consoleError = jest.spyOn(console, 'error').mockImplementation();

    const el = await render('Mass $m_H$');

    expect(el.textContent).toBe('Mass $m_H$');
    expect(consoleError).toHaveBeenCalledWith(
      'Citation plugin: failed to render math in a title',
      error,
    );
    consoleError.mockRestore();
  });
});

describe('renderTitle: Zotero rich text', () => {
  it.each([
    '\u039b<sub>b</sub><sup>0</sup> decays',
    'The <i>E. coli</i> <b>genome</b>',
    '<span style="font-variant:small-caps;">abc</span> model',
    '<span class="nocase"><i>E. coli</i></span> growth',
  ])('applies the markup of %s', async (title) => {
    const el = await render(title);

    expect(el.innerHTML).toBe(title);
  });

  it.each([
    'p < 0.05 and a > b',
    'Vec<T> in Rust',
    'R&amp;D & more',
    '<img src=x onerror=alert(1)>',
    '<span onclick="x()">text',
    'Der <span lang="de">Zauberberg</span> revisited',
    'A stray </span> tag',
  ])('shows %s literally', async (title) => {
    const el = await render(title);

    expect(el.textContent).toBe(title);
    expect(el.children).toHaveLength(0);
  });

  // An unsupported span must not close the supported one around it.
  it('keeps a supported span open past an unsupported one', async () => {
    const el = await render(
      '<span class="nocase">a <span lang="de">b</span> c</span> d',
    );

    expect(el.querySelector('.nocase')?.textContent).toBe(
      'a <span lang="de">b</span> c',
    );
    expect(el.textContent).toBe('a <span lang="de">b</span> c d');
  });

  it('renders a formula inside a tag', async () => {
    const el = await render('<i>The $a<b$ case</i>');

    expect(el.querySelector('i')).not.toBeNull();
    expect(formulas(el)).toEqual(['a<b']);
  });

  it('renders an empty title as nothing', async () => {
    const el = await render('');

    expect(el.childNodes).toHaveLength(0);
  });
});
