import {
  finishRenderMath,
  loadMathJax,
  renderMath,
  sanitizeHTMLToDom,
} from 'obsidian';

/**
 * Renders an entry title the way Zotero and a note would show it: formulas
 * through Obsidian's MathJax, and Zotero's rich text tags as real markup.
 * Reference managers store both inside a plain string, so without this step the
 * reader sees raw LaTeX and literal tags in the search results.
 */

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

const HTML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
};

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

/** A formula in the DOM that still shows its source. */
interface PendingFormula {
  el: HTMLElement;
  source: string;
}

/**
 * Append `title` to `container` with its rich text rendered, and with its
 * formulas rendered when `hasTex` says that `$...$` in it is TeX.
 */
export function renderTitle(
  container: HTMLElement,
  title: string,
  hasTex: boolean,
): void {
  const fragment = sanitizeHTMLToDom(escapeExceptZoteroTags(title));
  const formulas = hasTex ? textNodesOf(fragment).flatMap(isolateFormulas) : [];
  container.append(fragment);

  if (formulas.length > 0) {
    void typeset(formulas);
  }
}

function escapeExceptZoteroTags(title: string): string {
  // For each open span, whether it was kept. Its closing tag follows it.
  const keptSpans: boolean[] = [];

  return title.replace(TAG_OR_SPECIAL_CHARACTER, (match) => {
    let keep = ZOTERO_TAG.test(match);
    if (match === '</span>') {
      keep = keptSpans.pop() ?? false;
    } else if (match.startsWith('<span')) {
      keptSpans.push(keep);
    }

    return keep ? match : match.replace(/[&<>]/g, (c) => HTML_ESCAPES[c]);
  });
}

function textNodesOf(root: DocumentFragment): Text[] {
  const walker = root.ownerDocument.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT,
  );
  const nodes: Text[] = [];
  while (walker.nextNode()) {
    nodes.push(walker.currentNode as Text);
  }
  return nodes;
}

/** Wrap each formula of a text node in a span that holds its source for now. */
function isolateFormulas(node: Text): PendingFormula[] {
  const text = node.data;
  const parts: (string | HTMLElement)[] = [];
  const formulas: PendingFormula[] = [];
  let end = 0;

  for (const match of text.matchAll(MATH)) {
    const source = match[1] ?? match[2];
    if (source === undefined) continue;

    const el = createSpan({ text: match[0] });
    formulas.push({ el, source: toMathJaxSource(source) });
    parts.push(text.slice(end, match.index), el);
    end = match.index + match[0].length;
  }

  if (formulas.length > 0) {
    node.replaceWith(...parts, text.slice(end));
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
 * Obsidian loads MathJax on first use. Once it is loaded the await settles in a
 * microtask, before the next paint, so the source does not flash.
 */
async function typeset(formulas: PendingFormula[]): Promise<void> {
  try {
    await loadMathJax();
    for (const { el, source } of formulas) {
      el.replaceWith(renderMath(source, false));
    }
    await finishRenderMath();
  } catch (error) {
    console.error('Citation plugin: failed to render math in a title', error);
  }
}
