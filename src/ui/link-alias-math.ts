import { syntaxTree } from '@codemirror/language';
import { type EditorState, Prec, type Range } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  type PluginValue,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { editorLivePreviewField, livePreviewState } from 'obsidian';

import { findFormulas } from '../core';
import { renderFormulas } from './render-math';

/**
 * Renders the formulas in the alias of a wiki link, `[[note|$\psi$ decays]]`.
 * Obsidian prints an alias as plain text, in Reading view and in Live Preview
 * alike. A link without an alias is left alone: it shows a file name, where
 * the backslashes of a formula are already replaced.
 */

/** Obsidian sets the label, which names the target, only on an aliased link. */
const ALIASED_LINK = 'a.internal-link[aria-label]';

/** The class Obsidian's Markdown mode gives to the text of an alias. */
const ALIAS_NODE = 'link-alias';

/** The class of every `|` in a link, also of one inside the alias. */
const ALIAS_PIPE_NODE = 'link-alias-pipe';

/** The classes of the text of a link. Obsidian follows a click inside both. */
const LINK_CLASSES = 'cm-hmd-internal-link cm-underline';

/** The class of the mark Obsidian puts on a match of the search in the note. */
const SEARCH_MATCH = 'obsidian-search-match-highlight';

const LINK_START = '[[';
const LINK_END = ']]';

/**
 * Markdown post processor for Reading view, embeds, hover previews and the PDF
 * export, which waits for the promise before it prints the note.
 */
export async function renderLinkAliasMath(el: HTMLElement): Promise<void> {
  const links = Array.from(el.querySelectorAll<HTMLElement>(ALIASED_LINK));
  await Promise.all(links.map((link) => renderFormulas(link)));
}

/** Shows a formula in place of its source. */
class FormulaWidget extends WidgetType {
  constructor(private readonly source: string) {
    super();
  }

  eq(other: FormulaWidget): boolean {
    return other.source === this.source;
  }

  /**
   * Obsidian ignores a click inside a widget unless the widget is draggable,
   * as the text of a link is in Live Preview. It puts no mark of a link on a
   * `|`, so a formula with one lies outside the marks and brings its own.
   */
  toDOM(view: EditorView): HTMLElement {
    const el = createSpan({ text: this.source });
    if (this.source.includes('|')) el.className = LINK_CLASSES;
    el.draggable = true;

    void this.draw(el, view);
    return el;
  }

  /**
   * The formula gets its size only with the styles and the fonts of MathJax, so
   * the editor has to measure its lines again. With the old heights it takes
   * the mouse to be over another link than the one on the screen.
   */
  private async draw(el: HTMLElement, view: EditorView): Promise<void> {
    await renderFormulas(el);
    await el.ownerDocument.fonts.ready;
    view.requestMeasure();
  }

  /** The editor handles a click, so it follows the link or puts the cursor. */
  ignoreEvent(): boolean {
    return false;
  }
}

/** A part of the document. */
interface Span {
  from: number;
  to: number;
}

/**
 * The aliases in the visible part of the editor. Emphasis marks such as the
 * `_` of an index split an alias into several nodes, and so does a `|` in it,
 * so neighbours are joined. A `|` with no alias before it opens one.
 */
function visibleAliases(view: EditorView): Span[] {
  const aliases: Span[] = [];

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter: (node) => {
        const classes = node.name.split('_');
        const isText = classes.includes(ALIAS_NODE);
        if (!isText && !classes.includes(ALIAS_PIPE_NODE)) return;

        const last = aliases[aliases.length - 1];
        if (last && node.from <= last.to) {
          last.to = Math.max(last.to, node.to);
        } else if (isText) {
          aliases.push({ from: node.from, to: node.to });
        }
      },
    });
  }

  return aliases;
}

/** Whether the search in the note marks a match that touches `span`. */
function hasSearchMatch(state: EditorState, span: Span): boolean {
  return state.facet(EditorView.decorations).some((source) => {
    // Obsidian provides the marks as a set. A function draws something else.
    if (typeof source === 'function') return false;

    let isFound = false;
    source.between(span.from, span.to, (_from, _to, mark) => {
      const spec = mark.spec as { class?: string };
      isFound ||= spec.class === SEARCH_MATCH;
    });
    return isFound;
  });
}

/**
 * Whether the link around `alias` shows its source, by the rule of Obsidian for
 * the brackets of a link: the cursor or a selection touches it while the editor
 * has focus, or the search in the note found something in it. The cursor counts
 * only once it is placed, see `placesCursor()`.
 */
function showsSource(
  view: EditorView,
  alias: Span,
  isCursorPlaced: boolean,
): boolean {
  const { state } = view;
  const line = state.doc.lineAt(alias.from);
  const start = line.text.lastIndexOf(LINK_START, alias.from - line.from);
  const from = line.from + Math.max(start, 0);
  const to = alias.to + LINK_END.length;

  const isTouched =
    isCursorPlaced &&
    view.hasFocus &&
    state.selection.ranges.some((r) => r.from <= to && r.to >= from);
  return isTouched || hasSearchMatch(state, { from, to });
}

/**
 * CodeMirror puts a replacement that starts or ends together with a mark
 * outside that mark, so a formula at either end of an alias would leave the
 * link: in another colour, and not clickable. The outer dollar signs are
 * therefore hidden on their own, and the formula replaces what lies between.
 */
function formulaDecorations(
  state: EditorState,
  alias: Span,
): Range<Decoration>[] {
  const text = state.sliceDoc(alias.from, alias.to);

  return findFormulas(text).flatMap(({ from, to }) => {
    const widget = new FormulaWidget(text.slice(from, to));
    const start = alias.from + from;
    const end = alias.from + to;

    return [
      Decoration.replace({}).range(start, start + 1),
      Decoration.replace({ widget }).range(start + 1, end - 1),
      Decoration.replace({}).range(end - 1, end),
    ];
  });
}

/** The formulas to draw now: none in source mode or in a link shown as source. */
function decorate(view: EditorView, isCursorPlaced: boolean): DecorationSet {
  const { state } = view;
  if (!state.field(editorLivePreviewField)) return Decoration.none;

  return Decoration.set(
    visibleAliases(view)
      .filter((alias) => !showsSource(view, alias, isCursorPlaced))
      .flatMap((alias) => formulaDecorations(state, alias)),
  );
}

function needsRedraw(update: ViewUpdate): boolean {
  return (
    update.docChanged ||
    update.viewportChanged ||
    update.selectionSet ||
    update.focusChanged ||
    update.startState.facet(EditorView.decorations) !==
      update.state.facet(EditorView.decorations) ||
    syntaxTree(update.startState) !== syntaxTree(update.state) ||
    update.startState.field(editorLivePreviewField) !==
      update.state.field(editorLivePreviewField)
  );
}

/**
 * Whether the cursor counts from this update on. A note that was just opened
 * has its cursor at the start, where nobody put it, so Obsidian ignores it until
 * the selection is set or the note is edited. It marks its own reload of the
 * file with the user event `set`.
 */
function placesCursor(update: ViewUpdate): boolean {
  return update.transactions.some(
    (tr) =>
      tr.selection !== undefined || (tr.docChanged && !tr.isUserEvent('set')),
  );
}

/**
 * Whether a redraw has to wait. A pressed mouse button already moves the cursor
 * into the link, and turning the formula into its source at that moment would
 * take the element from under the click. Obsidian waits in the same way, and
 * updates the editor once the button is released.
 */
function mustWait(view: EditorView): boolean {
  return view.composing || !!view.plugin(livePreviewState)?.mousedown;
}

/**
 * Holds the formulas of the editor and keeps them up to date. Obsidian creates
 * the plugins of an editor anew for every note it opens.
 */
class LinkAliasMath implements PluginValue {
  decorations: DecorationSet;
  private isStale = false;
  private isCursorPlaced = false;

  constructor(view: EditorView) {
    this.decorations = decorate(view, this.isCursorPlaced);
  }

  update(update: ViewUpdate): void {
    this.isStale ||= needsRedraw(update);
    this.isCursorPlaced ||= placesCursor(update);

    if (mustWait(update.view)) {
      this.decorations = this.decorations.map(update.changes);
    } else if (this.isStale) {
      this.decorations = decorate(update.view, this.isCursorPlaced);
      this.isStale = false;
    }
  }
}

/**
 * Editor extension for Live Preview. CodeMirror wraps a widget only in marks of
 * a lower precedence, and Obsidian follows a click only inside the mark it puts
 * on the text of a link, so the formulas take the highest one.
 */
export const linkAliasMath = Prec.highest(
  ViewPlugin.fromClass(LinkAliasMath, {
    decorations: (plugin) => plugin.decorations,
  }),
);
