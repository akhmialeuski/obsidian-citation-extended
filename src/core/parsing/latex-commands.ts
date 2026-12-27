import type * as BibTeXParser from '@retorquere/bibtex-parser';
import { latex as latexToUnicode } from 'unicode2latex';

/**
 * Answers the BibTeX parser when it meets a LaTeX command it does not know.
 * Reading a database and writing a formula as text share the table, so both
 * print a command as the same character.
 */

type UnknownCommandHandler = Exclude<
  NonNullable<BibTeXParser.ParserOptions['unknownCommandHandler']>,
  false
>;

/** A command as the parser hands it over. */
export type LatexCommand = Parameters<UnknownCommandHandler>[0];

/**
 * Supplementary LaTeX-command → Unicode replacements for command spellings
 * that the unicode2latex `latex` table does not contain (it knows e.g.
 * `\lbrace`/`\ldots` but not the `\textbraceleft`/`\dots` aliases that
 * Zotero/Better BibTeX exports emit). Without these, every occurrence floods
 * the load warnings with "Unhandled command" AND silently drops the glyph
 * from titles/abstracts.
 *
 * Upgrading unicode2latex (3.x → 7.x) was evaluated as the standard fix, but
 * v7 is a breaking API redesign (split table files, different exports), so
 * this small alias table is kept instead.
 *
 * Keys are matched against the trimmed `node.source`, so multi-command
 * sequences (`\cyrchar\cyryat`) are supported. Styling/spacing commands map
 * to an empty string: their arguments are separate AST text nodes and are
 * preserved in the output.
 */
const LATEX_COMMAND_FALLBACKS: Record<string, string> = {
  '\\textbraceleft': '{',
  '\\textbraceright': '}',
  '\\dots': '…',
  '\\textnumero': '№',
  '\\texthorizontalbar': '―', // U+2015 HORIZONTAL BAR (not an em-dash)
  '\\textpm': '±',
  '\\copyright': '©',
  '\\textlnot': '¬',
  '\\textsurd': '√',
  '\\prime': '′', // U+2032 PRIME (not an apostrophe)
  // The parser resolves modern \cyrchar pairs itself, but not the archaic yat.
  '\\cyrchar\\cyryat': 'ѣ',
  '\\cyrchar\\CYRYAT': 'Ѣ',
  // Math styling / spacing / wrapper commands: drop the command itself.
  '\\mathbf': '',
  '\\mathsfbf': '',
  '\\mkern': '',
  '\\ensuremath': '',
};

/** The characters a command stands for, or undefined when no table has it. */
export function latexCommandToUnicode(
  command: LatexCommand,
): string | undefined {
  const source = command.source.trim();
  return (
    latexToUnicode[source] ??
    latexToUnicode[`${source}{}`] ??
    LATEX_COMMAND_FALLBACKS[source]
  );
}

/**
 * The text node the parser puts in place of `command`. Its Node union is not
 * constructible from outside the package. The cast is safe, because the parser
 * builds identical `{ kind: 'Text' }` nodes itself.
 */
export function textInPlaceOf(
  command: LatexCommand,
  text: string,
): ReturnType<UnknownCommandHandler> {
  return {
    kind: 'Text',
    value: text,
    loc: command.loc,
    source: text,
  } as unknown as ReturnType<UnknownCommandHandler>;
}
