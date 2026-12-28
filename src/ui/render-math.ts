import { finishRenderMath, loadMathJax, renderMath } from 'obsidian';

import { findFormulas } from '../core';

/**
 * Typesets the TeX formulas in plain text with Obsidian's MathJax.
 * Obsidian shows a result title and the alias of a wiki link as plain text, so
 * both would otherwise show the LaTeX source.
 */

/** A formula in the DOM that still shows its source. */
interface PendingFormula {
  el: HTMLElement;
  tex: string;
}

/**
 * Typeset every formula in the text of `root`. Until MathJax has loaded, each
 * one shows its source. The promise resolves once all of them are drawn.
 */
export async function renderFormulas(
  root: DocumentFragment | HTMLElement,
): Promise<void> {
  const pending = textNodesOf(root).flatMap(isolateFormulas);

  if (pending.length > 0) {
    await typeset(pending);
  }
}

/**
 * Put every formula of `root` that is split over several elements into one text
 * node. Obsidian marks the letters of a match with an element each, also inside
 * a formula, where the marks have to go.
 */
export function joinFormulas(root: HTMLElement): void {
  const text = root.textContent ?? '';

  for (const { from, to } of findFormulas(text).reverse()) {
    const range = rangeOf(root, from, to);
    if (range.startContainer === range.endContainer) continue;

    range.deleteContents();
    range.insertNode(root.ownerDocument.createTextNode(text.slice(from, to)));
  }
}

/** The part of `root` that holds the characters `from` to `to` of its text. */
function rangeOf(root: HTMLElement, from: number, to: number): Range {
  const range = root.ownerDocument.createRange();
  let end = 0;

  for (const node of textNodesOf(root)) {
    const start = end;
    end += node.length;
    if (start <= from && from < end) range.setStart(node, from - start);
    if (start < to && to <= end) range.setEnd(node, to - start);
  }
  return range;
}

function textNodesOf(root: DocumentFragment | HTMLElement): Text[] {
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
  const pending: PendingFormula[] = [];
  let end = 0;

  for (const { from, to, tex } of findFormulas(text)) {
    const el = createSpan({ text: text.slice(from, to) });
    pending.push({ el, tex });
    parts.push(text.slice(end, from), el);
    end = to;
  }

  if (pending.length > 0) {
    node.replaceWith(...parts, text.slice(end));
  }
  return pending;
}

/**
 * Obsidian loads MathJax on first use. Once it is loaded the await settles in a
 * microtask, before the next paint, so the source does not flash.
 */
async function typeset(formulas: PendingFormula[]): Promise<void> {
  try {
    await loadMathJax();
    for (const { el, tex } of formulas) {
      el.replaceWith(renderMath(tex, false));
    }
    await finishRenderMath();
  } catch (error) {
    console.error('Citation plugin: failed to render math', error);
  }
}
