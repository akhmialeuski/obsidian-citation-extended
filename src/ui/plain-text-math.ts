import { around } from 'monkey-around';
import type { App } from 'obsidian';

import { findFormulas } from '../core';
import { joinFormulas, renderFormulas } from './render-math';

/**
 * Draws the formulas of a title where Obsidian prints it as plain text: in a
 * property such as `title`, in the `aliases` property, and in the rows of an
 * alias in the `[[` suggestions and in the quick switcher.
 *
 * Obsidian has no public API for these places. Each is reached through the method
 * it draws a value with, which gets the value and an element, so what is on the
 * screen never gets into a file. Whatever an Obsidian does not have is skipped,
 * and the source of the formula stays there.
 */

/** Draws one value of a list into `els.el`. */
type OptionRenderer = (value: string, els: { el: HTMLElement }) => void;

/** The list of values of a property, as far as it is used here. */
interface MultiSelect {
  optionRenderer?: OptionRenderer;
  /** Sets the renderer and draws the values again. It does not save them. */
  setOptionRenderer?: (renderer: OptionRenderer) => unknown;
}

/** The `aliases` property. */
interface AliasesField {
  multiselect?: MultiSelect;
}

/** A property with one line of text. */
interface TextField {
  value?: string;
  /** Where the text is edited, and read from when the focus leaves. */
  inputEl?: HTMLElement;
  containerEl?: HTMLElement;
  /** Puts the input into the container, or a link when the value is one. */
  render?: () => void;
  /** Puts the input back and gives it the focus. `both` selects its text. */
  onFocus?: (position?: 'start' | 'end' | 'both') => void;
}

/** What draws a property of one type. */
interface PropertyWidget<Field> {
  render: (...args: unknown[]) => Field;
}

type RowMethod = (row: { type?: string } | null, el: HTMLElement) => void;

/** What draws the rows of a list of notes. */
interface NoteSuggest {
  renderSuggestion?: RowMethod;
  /** The quick switcher calls it for every row it has drawn. */
  attachRowEvents?: RowMethod;
}

/** The parts of Obsidian this module needs and its API does not name. */
interface AppInternals {
  metadataTypeManager?: {
    registeredTypeWidgets?: {
      aliases?: PropertyWidget<AliasesField>;
      text?: PropertyWidget<TextField>;
    };
  };
  workspace?: { editorSuggest?: { suggests?: NoteSuggest[] } };
  internalPlugins?: {
    plugins?: {
      switcher?: {
        instance?: { QuickSwitcherModal?: { prototype: NoteSuggest } };
      };
    };
  };
}

/** Gives an element the look of the input it stands for. */
const INPUT_CLASS = 'metadata-input-longtext';

/** The property only the suggestions for links have. */
const LINK_SUGGEST_MARK = 'suggestManager';

/** The type of a row that stands for an alias. */
const ALIAS_ROW = 'alias';

/** The alias in such a row. The path of the note stands under it. */
const ROW_TITLE = '.suggestion-title';

/**
 * Returns what takes the drawing back. Other plugins extend the same methods,
 * and `around()` keeps their extensions, whichever plugin is unloaded first.
 */
export function drawPlainTextMath(app: App): () => void {
  const internals = app as unknown as AppInternals;
  const widgets = internals.metadataTypeManager?.registeredTypeWidgets;
  const restore = [
    extendProperty(widgets?.aliases, drawInList),
    extendProperty(widgets?.text, drawOverInput),
    extendRows(linkSuggest(internals), 'renderSuggestion'),
    // A switcher draws with a function of its own, so its class is not asked.
    extendRows(quickSwitcher(internals), 'attachRowEvents'),
  ];

  return () => restore.forEach((undo) => undo());
}

/** What suggests notes after `[[`. */
function linkSuggest({ workspace }: AppInternals): NoteSuggest | undefined {
  return workspace?.editorSuggest?.suggests?.find(
    (suggest) => LINK_SUGGEST_MARK in suggest,
  );
}

/** What every quick switcher inherits from. Obsidian makes a new one each time. */
function quickSwitcher({
  internalPlugins,
}: AppInternals): NoteSuggest | undefined {
  const switcher = internalPlugins?.plugins?.switcher?.instance;
  return switcher?.QuickSwitcherModal?.prototype;
}

/** Hands every property that `widget` draws to `extend`. */
function extendProperty<Field>(
  widget: PropertyWidget<Field> | undefined,
  extend: (field: Field) => void,
): () => void {
  if (!widget) return () => {};

  return around(widget, {
    render: (next) =>
      function (this: PropertyWidget<Field>, ...args: unknown[]): Field {
        const field = next.apply(this, args);
        extend(field);
        return field;
      },
  });
}

function drawInList({ multiselect: list }: AliasesField): void {
  const renderer = list?.optionRenderer;
  if (!renderer) return;

  list.setOptionRenderer?.((value, els) => {
    renderer(value, els);
    void renderFormulas(els.el);
  });
}

/**
 * Obsidian saves the text of the input when the focus leaves it, so nothing is
 * drawn in there. The formulas are drawn in an element that takes the place of
 * the input until it is clicked, which is how Obsidian shows a link.
 */
function drawOverInput(field: TextField): void {
  const { render, inputEl, containerEl } = field;
  if (!render || !inputEl || !containerEl) return;

  field.render = () => {
    render.call(field);
    const value = field.value ?? '';
    const isLink = inputEl.parentElement !== containerEl;
    if (isLink || findFormulas(value).length === 0) return;

    const drawing = createSpan({ cls: INPUT_CLASS, text: value });
    drawing.addEventListener('click', () => field.onFocus?.('end'));
    inputEl.replaceWith(drawing);
    void renderFormulas(drawing);
  };
  field.render();
}

/** Draws the formulas of a row after `method` of `suggest` has seen it. */
function extendRows(
  suggest: NoteSuggest | undefined,
  method: keyof NoteSuggest,
): () => void {
  if (!suggest?.[method]) return () => {};

  return around(suggest as Required<NoteSuggest>, {
    [method]: (next: RowMethod): RowMethod =>
      function (this: NoteSuggest, row, el): void {
        next.call(this, row, el);
        if (row?.type === ALIAS_ROW) drawRow(el);
      },
  });
}

function drawRow(el: HTMLElement): void {
  const title = el.querySelector<HTMLElement>(ROW_TITLE);
  if (!title) return;

  joinFormulas(title);
  void renderFormulas(title);
}
