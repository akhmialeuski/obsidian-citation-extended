import { sanitizeHTMLToDom } from 'obsidian';

import { replaceMarkup } from '../core';
import { renderFormulas } from './render-math';

/**
 * Renders an entry title the way Zotero and a note would show it: formulas
 * through Obsidian's MathJax, and Zotero's rich text tags as real markup.
 * Reference managers store both inside a plain string, so without this step the
 * reader sees raw LaTeX and literal tags in the search results.
 */

const HTML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
};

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
  if (hasTex) {
    void renderFormulas(fragment);
  }

  container.append(fragment);
}

function escapeExceptZoteroTags(title: string): string {
  return replaceMarkup(title, (match, isZoteroTag) =>
    isZoteroTag ? match : match.replace(/[&<>]/g, (c) => HTML_ESCAPES[c]),
  );
}
