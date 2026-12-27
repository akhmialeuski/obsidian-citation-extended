import type { App } from 'obsidian';

import { joinFormulas, renderFormulas } from './render-math';

/**
 * Draws the formulas of an alias where Obsidian prints it as plain text: in the
 * `aliases` property, in the `[[` suggestions and in the quick switcher.
 *
 * Obsidian has no public API for these three. Each is reached through the method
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

/** What draws a property of one type. */
interface PropertyWidget {
  render: (...args: unknown[]) => { multiselect?: MultiSelect };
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
    registeredTypeWidgets?: { aliases?: PropertyWidget };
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

/** The property only the suggestions for links have. */
const LINK_SUGGEST_MARK = 'suggestManager';

/** The type of a row that stands for an alias. */
const ALIAS_ROW = 'alias';

/** The alias in such a row. The path of the note stands under it. */
const ROW_TITLE = '.suggestion-title';

/** Returns what gives Obsidian its own renderers back. */
export function drawAliasMath(app: App): () => void {
  const internals = app as unknown as AppInternals;
  const restore = [
    extendProperty(
      internals.metadataTypeManager?.registeredTypeWidgets?.aliases,
    ),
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

function extendProperty(widget: PropertyWidget | undefined): () => void {
  if (!widget) return () => {};

  const { render } = widget;
  widget.render = (...args) => {
    const field = render.apply(widget, args);
    if (field.multiselect) drawFormulasIn(field.multiselect);
    return field;
  };
  return () => {
    widget.render = render;
  };
}

function drawFormulasIn(list: MultiSelect): void {
  const { optionRenderer } = list;
  if (!optionRenderer) return;

  list.setOptionRenderer?.((value, els) => {
    optionRenderer(value, els);
    void renderFormulas(els.el);
  });
}

/** Draws the formulas of a row after `method` of `suggest` has seen it. */
function extendRows(
  suggest: NoteSuggest | undefined,
  method: keyof NoteSuggest,
): () => void {
  const original = suggest?.[method];
  if (!suggest || !original) return () => {};

  // The class a method is inherited from draws other lists as well.
  const isInherited = !Object.prototype.hasOwnProperty.call(suggest, method);
  suggest[method] = function (this: NoteSuggest, row, el): void {
    original.call(this, row, el);
    if (row?.type === ALIAS_ROW) drawRow(el);
  };
  return () => {
    if (isInherited) delete suggest[method];
    else suggest[method] = original;
  };
}

function drawRow(el: HTMLElement): void {
  const title = el.querySelector<HTMLElement>(ROW_TITLE);
  if (!title) return;

  joinFormulas(title);
  void renderFormulas(title);
}
