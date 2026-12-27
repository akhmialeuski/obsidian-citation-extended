import * as BibTeXParser from '@retorquere/bibtex-parser';

import {
  type LatexCommand,
  latexCommandToUnicode,
  textInPlaceOf,
} from './parsing/latex-commands';

/**
 * The one place that knows the markup a reference manager stores in the plain
 * string of a title: TeX formulas and Zotero's rich text tags. Whoever shows a
 * title or writes it into a note asks this module for the form it can show.
 */

/** How a formula is written. Obsidian typesets TeX only in the text of a note. */
export const FORMULA_FORMS = {
  /** TeX that MathJax understands, for the text of a note and for a link. */
  Tex: 'tex',
  /** Unicode characters, for what shows plain text: a property, a file name. */
  Text: 'text',
  /** As the database has it, which is how older versions named their notes. */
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

/**
 * Commands of math mode that neither the parser nor its tables know. They are
 * kept apart from the commands of a database, because an addition there changes
 * titles that are already read, and the names of the notes with them.
 */
const MATH_COMMANDS: Readonly<Record<string, string>> = {
  '\\sqrt': '√',
  '\\hbar': 'ℏ',
  '\\vert': '|',
  '\\lesssim': '≲',
  '\\gtrsim': '≳',
  // The font changes, the letters stay.
  '\\text': '',
  '\\mathbb': '',
  '\\mathcal': '',
  '\\boldsymbol': '',
};

/** Functions TeX prints by their name. */
const FUNCTION_NAME = /^\\(arg|cos|det|exp|lim|ln|log|max|min|sin|tan)\s*$/;

/** The letters of the block Mathematical Alphanumeric Symbols. */
const MATH_LETTER = /[\u{1D400}-\u{1D7FF}]/gu;

/**
 * What the parser puts around an index that has no Unicode character of its own.
 * Such an index is written on the line, as in `KS⁰`.
 */
const INDEX_TAG = /<\/?su[bp]>/g;

const FIELD = 'note';

/**
 * The characters of a command. The parser takes the space after a command as its
 * end, and a function name keeps it apart from its argument.
 */
function commandText(command: LatexCommand): string | undefined {
  return (
    latexCommandToUnicode(command) ??
    MATH_COMMANDS[command.source.trim()] ??
    (FUNCTION_NAME.test(command.source) ? command.source.slice(1) : undefined)
  );
}

/**
 * The formula as text, `0⁻⁺` for `{0}^{{-}+}`. The parser that reads BibTeX
 * databases turns math into Unicode, so the formula goes through it as a field of
 * an entry. Null when a command has no character, because the text would then
 * miss a part of the formula.
 */
function formulaToText(tex: string): string | null {
  let isComplete = true;

  const { entries, errors } = BibTeXParser.parse(
    `@misc{formula, ${FIELD} = {$${tex}$}}`,
    {
      sentenceCase: false,
      htmlFields: [],
      errorHandler: () => {
        isComplete = false;
      },
      unknownCommandHandler: (command) => {
        const text = commandText(command);
        isComplete &&= text !== undefined;
        return textInPlaceOf(command, text ?? '');
      },
    },
  );

  const text = entries[0]?.fields[FIELD]?.[0];
  if (!isComplete || errors.length > 0 || !text) return null;

  return text
    .replace(INDEX_TAG, '')
    .replace(MATH_LETTER, (letter) => letter.normalize('NFKC'));
}

/**
 * `text` with its formulas in the given form. A formula that cannot be written
 * as text stays TeX.
 */
export function writeFormulas(text: string, form: FormulaForm): string {
  if (form === FORMULA_FORMS.Stored) return text;

  return findFormulas(text).reduceRight((result, { from, to, tex }) => {
    const plain = form === FORMULA_FORMS.Text ? formulaToText(tex) : null;
    const delimiter = text.startsWith('$$', from) ? '$$' : '$';

    return (
      result.slice(0, from) +
      (plain ?? delimiter + tex + delimiter) +
      result.slice(to)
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
