import { FORMULA_FORMS, writeFormulas } from '../../src/core';

/** The title of a paper as the American Physical Society publishes it. */
const APS_TITLE =
  "Spin of $X(2370)$ as ${0}\u02c6{\\ensuremath{-}+}$ from $J/\\ensuremath{\\psi}\\ensuremath{\\rightarrow}\\ensuremath{\\gamma}{\\ensuremath{\\eta}}\u02c6{\\ensuremath{'}}$";

describe('writeFormulas', () => {
  const toTex = (text: string): string =>
    writeFormulas(text, FORMULA_FORMS.Tex);

  it('writes the TeX that MathJax understands', () => {
    expect(toTex(APS_TITLE)).toBe(
      "Spin of $X(2370)$ as ${0}^{{-}+}$ from $J/{\\psi}{\\rightarrow}{\\gamma}{{\\eta}}^{{'}}$",
    );
  });

  it('keeps the dollar signs of a displayed formula', () => {
    expect(toTex('$$\\ensuremath{\\psi}$$')).toBe('$${\\psi}$$');
  });

  it.each([
    'The \u02c6 accent and \\ensuremath',
    'The $50 Million Mistake, $5 or $10',
  ])('changes nothing outside a formula: %s', (text) => {
    expect(toTex(text)).toBe(text);
  });

  it('returns the title of the database in the stored form', () => {
    expect(writeFormulas(APS_TITLE, FORMULA_FORMS.Stored)).toBe(APS_TITLE);
  });
});
