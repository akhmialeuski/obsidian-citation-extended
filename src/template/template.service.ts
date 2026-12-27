import Handlebars from 'handlebars';
import { CitationsPluginSettings } from '../ui/settings/settings';
import {
  Entry,
  FORMULA_FORMS,
  FormulaForm,
  TemplateContext,
  Result,
  ok,
  err,
  TemplateRenderError,
  parseKeyBlocks,
  replaceFrontmatter,
  splitFrontmatter,
} from '../core';
import { ITemplateService } from '../container';
import { registerAllHelpers } from './helpers';

/** The property Obsidian reads the other names of a note from. */
const ALIASES_KEY = 'aliases';

export class TemplateService implements ITemplateService {
  private hbs = Handlebars.create();
  private cache = new Map<string, Handlebars.TemplateDelegate>();
  private templateSettings = {
    noEscape: true,
  };

  constructor(private settings: CitationsPluginSettings) {
    registerAllHelpers(this.hbs);
  }

  public getTemplateVariables(
    entry: Entry,
    extras?: { selectedText?: string },
    form?: FormulaForm,
  ): TemplateContext {
    return entry.toTemplateContext(extras, form);
  }

  private compile(templateStr: string): Handlebars.TemplateDelegate {
    let compiled = this.cache.get(templateStr);
    if (!compiled) {
      compiled = this.hbs.compile(templateStr, this.templateSettings);
      this.cache.set(templateStr, compiled);
    }
    return compiled;
  }

  public clearCache(): void {
    this.cache.clear();
  }

  public render(
    templateStr: string,
    variables: TemplateContext,
  ): Result<string, TemplateRenderError> {
    try {
      const template = this.compile(templateStr);
      return ok(template(variables));
    } catch (e) {
      return err(
        new TemplateRenderError(
          `Template render failed: ${(e as Error).message}`,
        ),
      );
    }
  }

  /**
   * Render the content of a literature note. Obsidian typesets formulas in the
   * text of a note but shows properties as plain text, so the frontmatter comes
   * from a second render with the formulas written as text. The aliases stay TeX:
   * they are the text of links, and the plugin draws them in the property too.
   */
  public renderNote(
    templateStr: string,
    entry: Entry,
    extras?: { selectedText?: string },
  ): Result<string, TemplateRenderError> {
    const renderWith = (
      form: FormulaForm,
    ): Result<string, TemplateRenderError> =>
      this.render(templateStr, this.getTemplateVariables(entry, extras, form));

    const note = renderWith(FORMULA_FORMS.Tex);
    if (!note.ok) return note;

    const { frontmatter } = splitFrontmatter(note.value);
    if (!frontmatter.some((line) => line.includes('$'))) return note;

    const asText = renderWith(FORMULA_FORMS.Text);
    if (!asText.ok) return asText;

    const { prelude, order, raw } = parseKeyBlocks(
      splitFrontmatter(asText.value).frontmatter,
    );
    const aliases = parseKeyBlocks(frontmatter).raw.get(ALIASES_KEY);
    if (aliases !== undefined) raw.set(ALIASES_KEY, aliases);

    return ok(
      replaceFrontmatter(note.value, [
        ...prelude,
        ...order.map((key) => raw.get(key) ?? ''),
      ]),
    );
  }

  public getTitle(
    variables: TemplateContext,
  ): Result<string, TemplateRenderError> {
    return this.render(this.settings.literatureNoteTitleTemplate, variables);
  }

  public getMarkdownCitation(
    variables: TemplateContext,
    alternative = false,
  ): Result<string, TemplateRenderError> {
    const templateStr = alternative
      ? this.settings.getEffectiveAlternativeMarkdownCitationTemplate()
      : this.settings.getEffectiveMarkdownCitationTemplate();
    return this.render(templateStr, variables);
  }

  public validate(templateStr: string): Result<void, TemplateRenderError> {
    try {
      this.hbs.precompile(templateStr, this.templateSettings);
      return ok(undefined);
    } catch (e) {
      return err(
        new TemplateRenderError(`Invalid template: ${(e as Error).message}`),
      );
    }
  }
}
