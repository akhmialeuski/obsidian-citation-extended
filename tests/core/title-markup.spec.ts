import { FORMULA_FORMS, writeFormulas } from '../../src/core';

/** The title of a paper as the American Physical Society publishes it. */
const APS_TITLE =
  "Spin of $X(2370)$ as ${0}\u02c6{\\ensuremath{-}+}$ from $J/\\ensuremath{\\psi}\\ensuremath{\\rightarrow}\\ensuremath{\\gamma}{K}_{S}\u02c6{0}{\\ensuremath{\\eta}}\u02c6{\\ensuremath{'}}$";

const PRICES = 'The $50 Million Mistake, $5 or $10';

describe('writeFormulas as TeX', () => {
  const toTex = (text: string): string =>
    writeFormulas(text, FORMULA_FORMS.Tex);

  it('writes the TeX that MathJax understands', () => {
    expect(toTex(APS_TITLE)).toBe(
      "Spin of $X(2370)$ as ${0}^{{-}+}$ from $J/{\\psi}{\\rightarrow}{\\gamma}{K}_{S}^{0}{{\\eta}}^{{'}}$",
    );
  });

  it('keeps the dollar signs of a displayed formula', () => {
    expect(toTex('$$\\ensuremath{\\psi}$$')).toBe('$${\\psi}$$');
  });

  it.each(['The \u02c6 accent and \\ensuremath', PRICES])(
    'changes nothing outside a formula: %s',
    (text) => {
      expect(toTex(text)).toBe(text);
    },
  );
});

describe('writeFormulas as text', () => {
  const toText = (text: string): string =>
    writeFormulas(text, FORMULA_FORMS.Text);

  it('writes every formula of a title with Unicode characters', () => {
    expect(toText(APS_TITLE)).toBe("Spin of X(2370) as 0⁻⁺ from J/ψ→γKS⁰η'");
  });

  it.each([
    ['$\\nu_e$', 'νₑ'],
    ['$\\Lambda_b^0\\to J/\\psi K^-P$', 'Λb⁰→J/ψK⁻P'],
    ['$\\bar{p}p$', 'p̄p'],
    ['$10^{-5}$', '10⁻⁵'],
    ['$$H_2O$$', 'H₂O'],
  ])('writes %s as %s', (tex, text) => {
    expect(toText(tex)).toBe(text);
  });

  it.each([
    ['$\\sqrt{s_{_{\\rm{NN}}}} = 5.02$', '√sNN = 5.02'],
    ['$\\mathcal{O}(n \\log n)$', 'O(n log n)'],
  ])('writes %s, which the BibTeX parser alone cannot', (tex, text) => {
    expect(toText(tex)).toBe(text);
  });

  it('writes an ordinary letter where the parser has a mathematical one', () => {
    expect(toText('$\\mu$')).toBe('μ');
  });

  it('keeps characters that are special in HTML', () => {
    expect(toText('$x < y \\& z > 0$')).toBe('x < y & z > 0');
  });

  // A part of the formula would be missing from the text.
  it.each(['$\\foo{x}$', '${x$', '$x}$'])('keeps %s as TeX', (tex) => {
    expect(toText(tex)).toBe(tex);
  });

  it('writes the other formulas when one stays TeX', () => {
    expect(toText('$\\ensuremath{\\foo}$ and $\\psi$')).toBe('${\\foo}$ and ψ');
  });

  it('keeps prices', () => {
    expect(toText(PRICES)).toBe(PRICES);
  });
});

describe('writeFormulas as stored', () => {
  it('returns the title of the database', () => {
    expect(writeFormulas(APS_TITLE, FORMULA_FORMS.Stored)).toBe(APS_TITLE);
  });
});
