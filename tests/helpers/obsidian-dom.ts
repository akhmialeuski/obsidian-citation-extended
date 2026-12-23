/**
 * Doubles for the DOM helpers Obsidian provides at runtime and jsdom lacks.
 * They live here so every spec builds the same markup, and a new option is
 * supported in one place.
 */

/** Install the global `createSpan()` that Obsidian adds to the window. */
export function installCreateSpan(): void {
  (globalThis as { createSpan?: unknown }).createSpan = (
    opts: { text?: string; cls?: string } = {},
  ): HTMLSpanElement => {
    const el = document.createElement('span');
    if (opts.text) el.textContent = opts.text;
    if (opts.cls) el.className = opts.cls;
    return el;
  };
}

/** Stand-in for the output of `renderMath()` that keeps the TeX readable. */
export function mathElement(source: string): HTMLElement {
  const el = document.createElement('mjx-container');
  el.textContent = source;
  return el;
}
