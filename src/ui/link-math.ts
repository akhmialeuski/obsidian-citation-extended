import { syntaxTree } from '@codemirror/language';
import {
  type EditorState,
  Prec,
  type Range,
  type Text,
} from '@codemirror/state';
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
 * Renders the formulas in the text of a link. Obsidian prints the alias of a
 * wiki link, `[[note|$\psi$ decays]]`, as plain text in Reading view and in Live
 * Preview alike, and the text of a Markdown link, `[$\psi$ decays](url)`, in
 * Live Preview. A wiki link without an alias is left alone: it shows a file
 * name, where a formula may have lost its backslashes.
 */

/** Obsidian sets the label, which names the target, only on an aliased link. */
const ALIASED_LINK = 'a.internal-link[aria-label]';

/**
 * The names Obsidian's Markdown mode gives to the parts of a link. A name of a
 * node is a list of them, joined by `_`.
 */
const LINK_PART = {
  /** The `[[` and the `]]` of a wiki link. */
  WikiStart: 'formatting-link-start',
  WikiEnd: 'formatting-link-end',
  /** The text of an alias, and every `|` in a link, also one in the alias. */
  Alias: 'link-alias',
  AliasPipe: 'link-alias-pipe',
  /** The text of a Markdown link and both its brackets. */
  Text: 'link',
  /** Added to {@link LINK_PART.Text} for the brackets. */
  Bracket: 'formatting-link',
  /** The address in parentheses. */
  Address: 'url',
  /**
   * Added to {@link LINK_PART.Text} for text in brackets that may be no link:
   * `[text]`, and a link whose text has brackets of its own.
   */
  Bare: 'hmd-barelink',
} as const;

/**
 * Names of nodes that look like the text of a Markdown link and are none: an
 * image, code in the text, and the label of a reference, `[1]: url`.
 */
const NO_LINK_TEXT = ['image', 'inline-code', 'hmd-footnote'];

const CLOSING_BRACKET = ']';

/** The classes of the text of a link. Obsidian follows a click inside both. */
const WIKI_LINK_CLASSES = 'cm-hmd-internal-link cm-underline';
const MARKDOWN_LINK_CLASSES = 'cm-link cm-underline';

/** The class of the mark Obsidian puts on a match of the search in the note. */
const SEARCH_MATCH = 'obsidian-search-match-highlight';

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
  /** `classes` are those of a link, for a formula outside its marks. */
  constructor(
    private readonly source: string,
    private readonly classes: string,
  ) {
    super();
  }

  eq(other: FormulaWidget): boolean {
    return other.source === this.source && other.classes === this.classes;
  }

  /**
   * Obsidian ignores a click inside a widget unless the widget is draggable,
   * as the text of a link is in Live Preview.
   */
  toDOM(view: EditorView): HTMLElement {
    const el = createSpan({ text: this.source });
    if (this.classes) el.className = this.classes;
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

/** A link of the document. */
interface Link extends Span {
  classes: string;
  /** Whether it is only text in brackets, as far as no address follows it. */
  isBare: boolean;
  /** The pieces of its text, in order. Emphasis marks and a `|` split it. */
  pieces: Span[];
}

/** Collects the links from the nodes of the syntax tree, in document order. */
class LinkCollector {
  private readonly closed: Link[] = [];
  private open: Link | null = null;

  constructor(private readonly doc: Text) {}

  get links(): Link[] {
    return this.closed.filter(({ isBare }) => !isBare);
  }

  add({ from, to }: Span, names: string[]): void {
    const has = (name: string): boolean => names.includes(name);

    if (has(LINK_PART.WikiStart)) {
      this.start({ from, to }, WIKI_LINK_CLASSES, false);
    } else if (has(LINK_PART.WikiEnd)) {
      this.finish(to);
    } else if (has(LINK_PART.Address)) {
      this.extend({ from, to });
    } else if (has(LINK_PART.Alias) || has(LINK_PART.AliasPipe)) {
      this.addAlias({ from, to }, has(LINK_PART.Alias));
    } else if (has(LINK_PART.Text)) {
      this.addMarkdown({ from, to }, names);
    }
  }

  private start({ from, to }: Span, classes: string, isBare: boolean): void {
    this.open = { from, to, classes, isBare, pieces: [] };
  }

  private finish(to: number): void {
    if (!this.open) return;

    this.closed.push({ ...this.open, to });
    this.open = null;
  }

  /** The address follows the closing bracket and belongs to the link. */
  private extend({ from, to }: Span): void {
    const last = this.closed[this.closed.length - 1];
    if (last?.to !== from) return;

    last.to = to;
    last.isBare = false;
  }

  /** The first `|` opens the alias, and a later one is a part of its text. */
  private addAlias(piece: Span, isText: boolean): void {
    if (isText || this.open?.pieces.length) this.open?.pieces.push(piece);
  }

  /**
   * Obsidian names both brackets alike, and only the opening one when the text
   * goes on in the next line, so the bracket itself tells which one it is.
   */
  private addMarkdown(piece: Span, names: string[]): void {
    if (names.some((name) => NO_LINK_TEXT.includes(name))) return;

    if (!names.includes(LINK_PART.Bracket)) {
      this.open?.pieces.push(piece);
    } else if (this.doc.sliceString(piece.from, piece.to) === CLOSING_BRACKET) {
      this.finish(piece.to);
    } else {
      this.start(piece, MARKDOWN_LINK_CLASSES, names.includes(LINK_PART.Bare));
    }
  }
}

/**
 * The links in the visible lines of the editor. A link is read as a whole, so
 * the ranges grow to whole lines, and a line that two of them share is read once.
 */
function visibleLinks(view: EditorView): Link[] {
  const { doc } = view.state;
  const collector = new LinkCollector(doc);
  let readTo = -1;

  for (const { from, to } of view.visibleRanges) {
    const start = Math.max(doc.lineAt(from).from, readTo + 1);
    const end = doc.lineAt(to).to;
    if (start > end) continue;

    syntaxTree(view.state).iterate({
      from: start,
      to: end,
      enter: (node) => collector.add(node, node.name.split('_')),
    });
    readTo = end;
  }
  return collector.links;
}

/** The stretches of text without a gap. Code in the text of a link makes one. */
function joinNeighbours(pieces: Span[]): Span[] {
  const runs: Span[] = [];

  for (const { from, to } of pieces) {
    const last = runs[runs.length - 1];
    if (last?.to === from) last.to = to;
    else runs.push({ from, to });
  }
  return runs;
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
 * Whether `link` shows its source, by the rule of Obsidian for the brackets of
 * a link: the cursor or a selection touches it while the editor has focus, or
 * the search in the note found something in it. The cursor counts only once it
 * is placed, see `placesCursor()`.
 */
function showsSource(
  view: EditorView,
  link: Link,
  isCursorPlaced: boolean,
): boolean {
  const { state } = view;
  const isTouched =
    isCursorPlaced &&
    view.hasFocus &&
    state.selection.ranges.some((r) => r.from <= link.to && r.to >= link.from);
  return isTouched || hasSearchMatch(state, link);
}

/**
 * CodeMirror puts a replacement that starts or ends together with a mark
 * outside that mark, so a formula at either end of the text would leave the
 * link: in another colour, and not clickable. The outer dollar signs are
 * therefore hidden on their own, and the formula replaces what lies between.
 *
 * Obsidian marks each piece of the text on its own, and a `|` not at all. A
 * formula that is not within one piece lies outside the marks, so it brings the
 * classes of the link itself.
 */
function formulaDecorations(
  state: EditorState,
  { classes, pieces }: Link,
): Range<Decoration>[] {
  return joinNeighbours(pieces).flatMap((run) =>
    findFormulas(state.sliceDoc(run.from, run.to)).flatMap(({ from, to }) => {
      const start = run.from + from;
      const end = run.from + to;
      const isMarked = pieces.some((p) => p.from <= start && p.to >= end);
      const widget = new FormulaWidget(
        state.sliceDoc(start, end),
        isMarked ? '' : classes,
      );

      return [
        Decoration.replace({}).range(start, start + 1),
        Decoration.replace({ widget }).range(start + 1, end - 1),
        Decoration.replace({}).range(end - 1, end),
      ];
    }),
  );
}

/** The formulas to draw now: none in source mode or in a link shown as source. */
function decorate(view: EditorView, isCursorPlaced: boolean): DecorationSet {
  const { state } = view;
  if (!state.field(editorLivePreviewField)) return Decoration.none;

  return Decoration.set(
    visibleLinks(view)
      .filter((link) => !showsSource(view, link, isCursorPlaced))
      .flatMap((link) => formulaDecorations(state, link)),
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
class LinkMath implements PluginValue {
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
export const linkMath = Prec.highest(
  ViewPlugin.fromClass(LinkMath, {
    decorations: (plugin) => plugin.decorations,
  }),
);
