import {
  initSync,
  parse,
  type Entry as ParserEntry,
  type FieldValue,
  type Name as ParserName,
  type Options,
  type ParseError,
  type ParseMode,
} from '@retorquere/bibtex-parser';
import wasmBase64 from '@retorquere/bibtex-parser/bibtex_parser_bg.wasm';

import type {
  BibLaTeXName,
  EntryDataBibLaTeX,
} from '../adapters/biblatex-adapter';
import type { ParseErrorInfo } from '../types/worker-protocol';

/**
 * Parses BibTeX and BibLaTeX with `@retorquere/bibtex-parser`, a Rust parser
 * compiled to WebAssembly, and maps its entries to {@link EntryDataBibLaTeX}.
 * User templates read that shape through `entry.data`, so it stays the same
 * whatever the library returns.
 */

const PARSER_OPTIONS: Options = {
  // Drops an unknown command from the text and still reports it. The content of
  // an unknown environment goes with it, see unwrapEnvironments().
  unsupported: 'ignore',
  // Only English titles are sentence-cased, and Zotero names the language in
  // `language`, not in `langid`.
  languageAsLangid: true,
  // The second `file` of an entry would be read as TeX. restoreMisreadFields()
  // parses these fields under their own name.
  verbatimFields: ['*+duplicate-*'],
};

/** The parser returns the second `note` of an entry as `note+duplicate-1`. */
const DUPLICATE = /\+duplicate-\d+$/;

/**
 * Commands the parser reports as unhandled although dropping them loses only
 * styling or spacing. A warning about each would hide the real ones.
 */
const STYLING_COMMANDS: ReadonlySet<string | undefined> = new Set([
  '\\mathsfbf',
  '\\mkern',
]);

/** Comma-separated lists that templates read as the text of the source. */
const SOURCE_TEXT_LISTS: ReadonlySet<string> = new Set([
  'entryset',
  'ids',
  'related',
  'relatedoptions',
  'xdata',
]);

/**
 * A field the parser reads verbatim, with its value in braces, up to three
 * levels deep, or in quotes. An escaped brace is text there, not a level. When a
 * brace is not closed, the search stops at the next entry, as the parser does.
 */
const VERBATIM_FIELD =
  /[{,\s](?:files?|pdf|url|doi|eprint|verb[abc]|ids|groups|bdsk-url-\d+|citeulike-linkout-\d+)\s*=\s*(?:\{(?:\\[\s\S]|(?!\n@)[^{}\\]|\{(?:\\[\s\S]|(?!\n@)[^{}\\]|\{(?:\\[\s\S]|(?!\n@)[^{}\\])*\})*\})*\}|"[^"]*")/gi;

/** Private-use characters, which no reference manager writes. */
const DOLLAR_PLACEHOLDER = '\ue000';
const HIDDEN_DOLLAR = new RegExp(DOLLAR_PLACEHOLDER, 'g');
const PERCENT_PLACEHOLDER = '\ue001';
const HIDDEN_PERCENT = new RegExp(PERCENT_PLACEHOLDER, 'g');
const COMMA_PLACEHOLDER = '\ue002';
const HIDDEN_COMMA = new RegExp(COMMA_PLACEHOLDER, 'g');

/**
 * The start or the end of an environment whose content the parser drops. It
 * converts only the ones excluded here.
 */
const DROPPED_ENVIRONMENT =
  /\\(begin|end)\s*\{(?!(?:itemize|quotation|em|it|sl|bf|sc|tt)\})([^{}]*)\}/g;

/** The source of an environment in an error, except the ones the parser knows. */
const UNKNOWN_ENVIRONMENT = /^\\begin\{(?!(?:itemize|quotation)\})/;

/**
 * Group 1: an escaped character, which is kept. Groups 2 to 4: the content of
 * `$...$`, of `$$...$$` and of `\ensuremath{...}` outside them.
 */
const ESCAPED_OR_MATH =
  /(\\(?!ensuremath\s*\{)[\s\S])|\$((?:\\[\s\S]|[^\\$])+)\$|\$\$((?:\\[\s\S]|[^\\$])+)\$\$|\\ensuremath\s*\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\}/g;

const DEGREE = /\^\s*(?:\\circ(?![A-Za-z])|\{\s*\\circ\s*\})/g;

/** Group 1: the argument, a group, a command without one or a character. */
const HAT =
  /\\(?:wide)?hat(?![A-Za-z])\s*(\{(?:[^{}]|\{[^{}]*\})*\}|\\[A-Za-z]+(?![A-Za-z]|\s*\{)|[^\s{}\\])/g;

/** A fraction, except one of two digits, which the parser converts to `½`. */
const FRACTION =
  /\\frac\s*(?!\{\d\}\s*\{\d\})\{((?:[^{}]|\{[^{}]*\})*)\}\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g;

/** An escaped character, which is kept, or a percent sign without a backslash. */
const ESCAPED_OR_PERCENT = /(\\[\s\S])|%/g;

/** The escaped characters are matched so that `\{` does not count as a brace. */
const ESCAPED_OR_BRACE_OR_COMMA = /\\[\s\S]|[{},]/g;

/** The extended name format names every part: `family=Berg, given=Jan`. */
const EXTENDED_NAME = /^\s*[a-z-]+\s*=/i;

/** The fields that decide whether a title is written in sentence case. */
const LANGUAGE_FIELDS = ['langid', 'hyphenation', 'language'];

/** `\url{x}`, which the parser renders as a link from an address to itself. */
const BARE_URL_LINK = /<a href="([^"]*)">\1<\/a>/g;

/** `\LaTeX`, drawn with a raised A and a lowered E. Sentence case changes it. */
const LATEX_LOGO = /L\u1d2cT<sub>E<\/sub>X/gi;

/** A dotless i or j that carries a combining accent. */
const DOTLESS_WITH_ACCENT = /[\u0131\u0237](?=\p{Mn})/gu;

type EntriesByKey = ReadonlyMap<string, ParserEntry>;

/** A field as the entry that holds it has it. */
interface FieldSource {
  value: FieldValue;
  mode?: ParseMode;
  verbatim: string;
}

export function parseBibLaTeX(raw: string): {
  entries: EntryDataBibLaTeX[];
  parseErrors: ParseErrorInfo[];
} {
  ensureParserReady();
  const library = parse(hideVerbatimDollars(raw), PARSER_OPTIONS);
  // The second parse in restoreMisreadFields() keeps the content of an
  // environment, and reports one that is still lost.
  const errors = library.errors.filter(
    ({ input }) => !UNKNOWN_ENVIRONMENT.test(input ?? ''),
  );
  const entries = library.entries.map((entry) =>
    restoreMisreadFields(entry, errors),
  );
  // A later entry replaces an earlier one with its key, as in the parser.
  const byKey = new Map(entries.map((entry) => [entry.key, entry]));

  return {
    entries: entries
      .filter(isIntact)
      .map((entry) => toEntryData(inheritXdata(entry, byKey), byKey)),
    parseErrors: errors.filter(isWorthReporting).map(toParseErrorInfo),
  };
}

let isParserReady = false;

/**
 * The plugin ships as a single main.js, so the module is embedded as base64
 * instead of being fetched. Compiling it synchronously is fine in the worker.
 */
function ensureParserReady(): void {
  if (isParserReady) return;

  const module = Uint8Array.from(atob(wasmBase64), (c) => c.charCodeAt(0));
  initSync({ module });
  isParserReady = true;
}

/**
 * Workaround for https://github.com/retorquere/bibtex-parser/issues/30: a `$`
 * without a pair in a verbatim field drops that field and the rest of the
 * entry. Zotero puts one into the name of an attachment when it cuts a title
 * with a formula. {@link toText} puts the dollar signs back.
 *
 * Remove it once a release with the fix is installed. The test "still needs the
 * workaround for an unpaired dollar sign" fails then.
 */
function hideVerbatimDollars(raw: string): string {
  return raw.replace(VERBATIM_FIELD, (field) =>
    field.replace(/\$/g, DOLLAR_PLACEHOLDER),
  );
}

/**
 * Parses the fields that the parser misreads again, from their source text, which
 * is still whole. {@link rewriteMisread} rewrites the text before that, and
 * {@link toText} puts the hidden characters back.
 *
 * A field that the entry has more than once is parsed again as well. The parser
 * gives each repetition a name of its own, so it does not know how to read it, and
 * merges repeated `keywords` in no fixed order.
 *
 * Hiding two of the characters is a workaround.
 * https://github.com/retorquere/bibtex-parser/issues/32: a percent sign without a
 * backslash is read as a TeX comment, which drops the rest of the line without an
 * error. https://github.com/retorquere/bibtex-parser/issues/34: a comma inside
 * braces splits a name.
 *
 * Remove the part for each once a release with its fix is installed. The tests
 * "still needs the workaround for a percent sign" and "still needs the workaround
 * for a comma inside braces" fail then.
 *
 * @param errors  Receives what the parser reports about the restored text.
 */
function restoreMisreadFields(
  entry: ParserEntry,
  errors: ParseError[],
): ParserEntry {
  const fields: Record<string, FieldValue> = { ...entry.fields };
  const mode = { ...entry.mode };
  const languages = Object.fromEntries(
    LANGUAGE_FIELDS.map((field) => [
      field,
      hidePercents(entry.verbatim[field] ?? ''),
    ]),
  );

  const repeated = new Set(
    Object.keys(entry.verbatim)
      .filter((name) => DUPLICATE.test(name))
      .map((name) => name.replace(DUPLICATE, '')),
  );

  for (const [name, source] of Object.entries(entry.verbatim)) {
    const field = name.replace(DUPLICATE, '');
    const rewritten = rewriteMisread(source, entry.mode[field]);
    if (rewritten === source && !repeated.has(field)) continue;

    const text = Object.entries({ ...languages, [field]: rewritten })
      .map(([key, value]) => `${key}={${value}}`)
      .join(', ');

    const restored = parse(
      `@${entry.type}{${entry.key}, ${text}}`,
      PARSER_OPTIONS,
    );
    const restoredFields: Record<string, FieldValue> =
      restored.entries[0].fields;
    // Nothing is left of an environment without content.
    if (restoredFields[field] !== undefined) {
      fields[name] = restoredFields[field];
      mode[name] = entry.mode[field];
    }

    const known = new Set(errors.map(({ error }) => error));
    errors.push(...restored.errors.filter(({ error }) => !known.has(error)));
  }

  return { ...entry, fields: fields as ParserEntry['fields'], mode };
}

function rewriteMisread(source: string, mode: ParseMode): string {
  if (mode === 'verbatim') return source;

  const hidden = hidePercents(rewriteFormulas(unwrapEnvironments(source)));
  return mode === 'namelist' ? hideBracedCommas(hidden) : hidden;
}

/**
 * Keeps the content of an environment that the parser does not know. Without
 * this it is dropped together with the environment.
 *
 * `enumerate` is a workaround for
 * https://github.com/retorquere/bibtex-parser/issues/35. The parser converts
 * `\item` inside `<ol>`. Leave `enumerate` to it once a release with the fix is
 * installed. The test "still needs the workaround for a numbered list" fails then.
 */
function unwrapEnvironments(source: string): string {
  return source.replace(
    DROPPED_ENVIRONMENT,
    (_match, side: string, name: string) => {
      // The empty group ends a command before the tag, as in `\par\begin{quote}`.
      if (name !== 'enumerate') return '{}';

      return side === 'begin' ? '<ol>' : '</ol>';
    },
  );
}

/**
 * Writes the formulas that the parser misreads in a form that it converts.
 *
 * Workaround for https://github.com/retorquere/bibtex-parser/issues/36: `\hat` is
 * read as a wedge, most fractions as their source, and `$$...$$` as text. And for
 * https://github.com/retorquere/bibtex-parser/issues/37: `\_` starts a subscript
 * that takes the closing `$`, `^\circ` is a raised ring instead of a degree sign,
 * and the content of `\ensuremath` is text.
 *
 * Remove the part for each once a release with its fix is installed. The tests
 * "still needs the workaround for" each of the formulas fail then.
 */
function rewriteFormulas(source: string): string {
  return (
    source
      .replace(ESCAPED_OR_MATH, (_match, escaped?: string, ...rest) => {
        if (escaped !== undefined) return escaped;

        const [inline, display, ensured] = rest as (string | undefined)[];
        const formula = inline ?? display ?? ensured ?? '';

        return `$${formula.replace(/\\_/g, '\\textunderscore{}')}$`;
      })
      .replace(DEGREE, '\u00b0')
      // The braces keep `\cdot\hat q` from becoming `\cdotq`.
      .replace(HAT, '{$1}\u0302')
      .replace(FRACTION, '^{$1}\u2044_{$2}')
  );
}

function hidePercents(source: string): string {
  return source.replace(
    ESCAPED_OR_PERCENT,
    (_match, escaped?: string) => escaped ?? PERCENT_PLACEHOLDER,
  );
}

function hideBracedCommas(source: string): string {
  let depth = 0;

  return source.replace(ESCAPED_OR_BRACE_OR_COMMA, (token) => {
    if (token === '{') depth++;
    if (token === '}') depth--;

    return token === ',' && depth > 0 ? COMMA_PLACEHOLDER : token;
  });
}

/**
 * Whether the parser read the entry to its end. After a syntax error it returns
 * the fields before the error and no source text. Such an entry is left out,
 * because an update would clear the missing fields in its literature note.
 */
function isIntact({ input }: ParserEntry): boolean {
  return input !== '';
}

/**
 * Workaround for https://github.com/retorquere/bibtex-parser/issues/33: the
 * parser does not resolve `xdata`. Adds the fields that the entry lacks from the
 * `@xdata` entries it names, in the form in which the parser itself returns a
 * field inherited through `crossref`.
 *
 * Remove it once a release with the fix is installed. The test "still needs the workaround
 * for xdata" fails then.
 */
function inheritXdata(entry: ParserEntry, byKey: EntriesByKey): ParserEntry {
  const fields: Record<string, FieldValue> = { ...entry.fields };
  const crossref = { ...entry.crossref };

  for (const parent of entry.fields.xdata ?? []) {
    const inherited: Record<string, FieldValue> =
      byKey.get(parent)?.fields ?? {};

    for (const field of Object.keys(inherited)) {
      // findSources() finds the repetitions beside the first value.
      if (field in fields || DUPLICATE.test(field)) continue;
      fields[field] = inherited[field];
      crossref[field] = { parent, field };
    }
  }

  return { ...entry, fields: fields as ParserEntry['fields'], crossref };
}

function isWorthReporting({ input }: ParseError): boolean {
  return !STYLING_COMMANDS.has(input);
}

function toParseErrorInfo({ error }: ParseError): ParseErrorInfo {
  const message = toText(error);
  console.warn(
    'Citation plugin: non-fatal error loading BibLaTeX entry:',
    message,
  );

  return { message };
}

function toEntryData(
  entry: ParserEntry,
  byKey: EntriesByKey,
): EntryDataBibLaTeX {
  const fields: EntryDataBibLaTeX['fields'] = {};
  const creators: EntryDataBibLaTeX['creators'] = {};

  // The parser returns the fields in no fixed order. A template that prints them
  // all would change its note with every load.
  const names = Object.keys(entry.fields).map((n) => n.replace(DUPLICATE, ''));
  for (const name of [...new Set(names)].sort()) {
    const sources = findSources(entry, name, byKey);
    if (sources[0].mode === 'namelist') {
      const parsed = sources.flatMap(toNames);
      creators[name] = parsed.map(({ creator }) => creator);
      fields[name] = parsed.map(({ text }) => text);
    } else {
      fields[name] = sources
        .flatMap((source) => toFieldValues(name, source))
        .map(toText);
    }
  }

  return { key: entry.key, type: entry.type, fields, creators };
}

/** The names of a list, each as a creator and as the text of the source. */
function toNames({
  value,
  verbatim,
}: FieldSource): { creator: BibLaTeXName; text: string }[] {
  // The first parse reads a repeated list as text. It stays so when the second
  // parse, which would read it as names, meets a syntax error.
  if (typeof value === 'string') {
    const literal = toText(value);

    return [{ creator: { literal }, text: literal }];
  }

  const texts = splitNames(hideBracedCommas(verbatim));
  const isGivenFirst = texts.map((text) => !text.includes(','));

  return (value as ParserName[])
    .map((parsed, i) => {
      const isParticleApart = isGivenFirst[i] || EXTENDED_NAME.test(texts[i]);
      const creator = toName(parsed, isParticleApart);

      return { creator, text: formatName(creator, isGivenFirst[i]) };
    })
    .filter(({ text }) => text !== '');
}

/**
 * Every value of a field, in the order of the source.
 *
 * The parser gives an inherited field only its value, without the mode and the
 * source text, and names the entry it comes from. That entry may have inherited
 * the field as well.
 */
function findSources(
  entry: ParserEntry,
  name: string,
  byKey: EntriesByKey,
): FieldSource[] {
  const link = entry.crossref?.[name];
  const parent = link && byKey.get(link.parent);
  if (parent) return findSources(parent, link.field, byKey);

  const fields: Record<string, FieldValue> = entry.fields;

  return Object.keys(fields)
    .filter((key) => key === name || key.startsWith(`${name}+duplicate-`))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .map((key) => ({
      value: fields[key],
      mode: entry.mode[key],
      verbatim: entry.verbatim[key],
    }));
}

function toFieldValues(
  name: string,
  { value, mode, verbatim }: FieldSource,
): string[] {
  // The parser drops the leading zero of `month = may`, which stands for 05.
  if (name === 'month' && /^\w+$/.test(verbatim)) return [verbatim];
  if (typeof value === 'string') {
    // A line break after the tag lets a Markdown list start a line of its own.
    return [value.replace(/<(p|br)>\s*/g, '<$1>\n')];
  }
  if (SOURCE_TEXT_LISTS.has(name)) return [verbatim];
  // Publishers, places and languages: one value, as it stands in the source.
  if (mode === 'literallist') return [(value as string[]).join(' and ')];
  if (mode === 'verbatimlist') return value as string[];
  // Options and annotations, which the parser returns as objects.
  return [verbatim];
}

/**
 * Text as the rest of the plugin compares it. The parser returns `\'o` as a
 * letter and a combining accent, while note paths and the search need the
 * composed letter. The search also needs `\LaTeX` as a word.
 *
 * The dotless letters are a workaround for
 * https://github.com/retorquere/bibtex-parser/issues/31: `\'\i` arrives as a
 * dotless i with an accent, which has no composed form. Remove it once a release
 * with the fix is installed. The test "still needs the workaround for an accent
 * over a dotless letter" fails then.
 */
function toText(text: string): string {
  return text
    .replace(HIDDEN_DOLLAR, '$')
    .replace(HIDDEN_PERCENT, '%')
    .replace(HIDDEN_COMMA, ',')
    .replace(LATEX_LOGO, 'LaTeX')
    .replace(BARE_URL_LINK, '$1')
    .replace(DOTLESS_WITH_ACCENT, (letter) => (letter === '\u0131' ? 'i' : 'j'))
    .normalize('NFC');
}

/** The source text of each name of a list, split at every "and" outside braces. */
function splitNames(source: string): string[] {
  const names = [''];
  let depth = 0;

  for (const part of source.split(/(\\[\s\S]|[{}]|\s+and(?=\s))/i)) {
    if (part === '{') depth++;
    if (part === '}') depth--;

    if (depth === 0 && /^\s+and$/i.test(part)) names.push('');
    else names[names.length - 1] += part;
  }

  // The parser skips the empty name between two "and" as well.
  return names.filter((name) => name.trim() !== '');
}

/**
 * The parser separates the particle of every name. The source keeps it apart in
 * the extended format and in `Jan van der Berg`. In `van der Berg, Jan` it belongs
 * to the family name. Templates have always found it where the source has it.
 */
function toName(name: ParserName, isParticleApart: boolean): BibLaTeXName {
  if (name.name !== undefined) return { literal: toText(name.name) };

  const { prefix, lastName } = isParticleApart
    ? name
    : { prefix: undefined, lastName: joinParticle(name) };

  return {
    ...(name.firstName && { firstName: toText(name.firstName) }),
    ...(prefix && { prefix: toText(prefix) }),
    ...(lastName && { lastName: toText(lastName) }),
    ...(name.suffix && { suffix: toText(name.suffix) }),
  };
}

function joinParticle(name: { prefix?: string; lastName?: string }): string {
  return [name.prefix, name.lastName].filter(Boolean).join(' ');
}

/** The name as one string, in the order of the source. */
function formatName(name: BibLaTeXName, isGivenFirst: boolean): string {
  if (name.literal !== undefined) return name.literal;

  return isGivenFirst
    ? [name.firstName, joinParticle(name)].filter(Boolean).join(' ')
    : [joinParticle(name), name.suffix, name.firstName]
        .filter(Boolean)
        .join(', ');
}
