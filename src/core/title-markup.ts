/**
 * The one place that knows the markup a reference manager stores in the plain
 * string of a title: TeX formulas and Zotero's rich text tags. Whoever shows a
 * title or writes it into a note asks this module for the form it can show.
 */

/** How a formula is written. */
export const FORMULA_FORMS = {
  /** TeX that MathJax understands, for whatever is drawn. */
  Tex: 'tex',
  /** As the database has it. Notes are named so, and found by that name. */
  Stored: 'stored',
} as const;

export type FormulaForm = (typeof FORMULA_FORMS)[keyof typeof FORMULA_FORMS];

/** A formula of a text: its span with the dollar signs, and its TeX. */
export interface Formula {
  from: number;
  to: number;
  tex: string;
}

/**
 * Finds TeX math by the rule Pandoc documents for `tex_math_dollars`
 * (https://pandoc.org/MANUAL.html#extension-tex_math_dollars): the opening `$`
 * has a non-space character to its right, the closing one has a non-space
 * character to its left and no digit to its right, so `$5 and $10` stays text.
 * Obsidian tests the same characters in a note but exports that tokenizer only
 * as part of MarkdownRenderer, which would also interpret `*`, `_` and `#` in a
 * title.
 *
 * Alternatives in order: a backslash escape (skipped), `$$...$$` (group 1),
 * `$...$` (group 2).
 */
const MATH =
  /\\[\s\S]|\$\$((?:\\[\s\S]|[^\\$])+)\$\$|\$(?!\s)((?:\s*(?:\\[\s\S]|[^\\$\s]))+)\$(?!\d)/g;

/** A TeX control word ends at the first non-letter. */
const ENSUREMATH = /\\ensuremath(?![A-Za-z])/g;

/** U+02C6, which unicode2latex 3.0.3 returns for `\textasciicircum`. */
const MODIFIER_CIRCUMFLEX = /\u02c6/g;

/** The formulas of `text`, in order. Prices and escaped dollars are none. */
export function findFormulas(text: string): Formula[] {
  const formulas: Formula[] = [];

  for (const match of text.matchAll(MATH)) {
    const source = match[1] ?? match[2];
    if (source === undefined) continue;

    const from = match.index;
    formulas.push({
      from,
      to: from + match[0].length,
      tex: toMathJaxSource(source),
    });
  }

  return formulas;
}

/**
 * `\ensuremath{x}` is `x` once in math mode, and MathJax does not define it.
 * U+02C6 has no meaning in TeX math, so there it can only be a lost `^`. The
 * second replacement goes away with the upgrade of the BibTeX parser.
 */
function toMathJaxSource(source: string): string {
  return source.replace(ENSUREMATH, '').replace(MODIFIER_CIRCUMFLEX, '^');
}

/** `text` with its formulas in the given form. */
export function writeFormulas(text: string, form: FormulaForm): string {
  if (form === FORMULA_FORMS.Stored) return text;

  return findFormulas(text).reduceRight((result, { from, to, tex }) => {
    const delimiter = text.startsWith('$$', from) ? '$$' : '$';
    return (
      result.slice(0, from) + delimiter + tex + delimiter + result.slice(to)
    );
  }, text);
}

/**
 * The closed set of tags Zotero documents for rich text in a title
 * (https://www.zotero.org/support/kb/rich_text_bibliography). A `</span>` is
 * absent, because it is supported only when the span it closes is.
 */
const ZOTERO_TAG =
  /^<(?:\/?(?:i|b|sub|sup)|span style="font-variant:\s*small-caps;?"|span class="nocase")>$/;

/** A tag that may be one of Zotero's, or a character special in HTML. */
const TAG_OR_SPECIAL_CHARACTER =
  /<\/?(?:i|b|sub|sup)>|<span(?:\s[^<>]*)?>|<\/span>|[&<>]/g;

/**
 * Replace every tag of `title` and every character special in HTML with the
 * result of `replace`, which learns whether the match is one of Zotero's tags.
 */
export function replaceMarkup(
  title: string,
  replace: (match: string, isZoteroTag: boolean) => string,
): string {
  // For each open span, whether it is supported. Its closing tag follows it.
  const openSpans: boolean[] = [];

  return title.replace(TAG_OR_SPECIAL_CHARACTER, (match) => {
    let isZoteroTag = ZOTERO_TAG.test(match);
    if (match === '</span>') {
      isZoteroTag = openSpans.pop() ?? false;
    } else if (match.startsWith('<span')) {
      openSpans.push(isZoteroTag);
    }

    return replace(match, isZoteroTag);
  });
}
