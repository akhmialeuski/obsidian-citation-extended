# Linking Literature Notes

## Problem

You are writing a synthesis note, a project overview, or a daily journal and want to reference a specific literature note inline. Instead of manually typing the file path or searching for it in the file explorer, you want to quickly insert a properly formatted link (either a wiki link `[[path]]` or a Markdown link `[text](path)`) with an appropriate display name.

This is different from inserting a citation (`[@citekey]`). A literature note link creates a navigable connection within your vault, whereas a citation is a formatted text string for eventual export to PDF or DOCX.

## Prerequisites

- At least one citation database configured and loaded
- Literature notes folder configured in **Settings > Citation Extended > Literature notes**
- (Optional) A hotkey assigned to **Citation Extended: Insert literature note link** (recommended: `Ctrl+Shift+L`)

## Step-by-Step Walkthrough

### Inserting a Wiki Link

1. Make sure your vault is set to use wiki links: **Settings > Files and links > Use `[[Wikilinks]]`** is enabled (this is the Obsidian default).

2. Place your cursor where you want the link:

   ```markdown
   For the theoretical foundation, see |
   ```

3. Open the Command Palette (`Ctrl+P`) and run **Citation Extended: Insert literature note link** (or press your configured hotkey, e.g. `Ctrl+Shift+L`).

4. The search modal opens. Type `lecun deep` to find the reference:

   ```
   Deep learning
   LeCun, Bengio, Hinton (2015)
   lecun2015
   ```

5. Press `Enter` to select it.

6. A wiki link is inserted using the note's title as display text:

   ```markdown
   For the theoretical foundation, see [[Reading notes/@lecun2015]]
   ```

7. If the literature note does not exist yet, it is created automatically (unless you have disabled automatic note creation in settings).

### Inserting a Markdown Link

1. If your vault uses Markdown links: **Settings > Files and links > Use `[[Wikilinks]]`** is disabled.

2. Follow the same steps as above. The inserted link uses Markdown syntax with the citekey as display text:

   ```markdown
   For the theoretical foundation, see [lecun2015](Reading notes/@lecun2015.md)
   ```

   The citekey is used as display text for Markdown links because it preserves special characters (colons, slashes) that would be stripped from filenames.

### Using a Custom Display Template

1. Go to **Settings > Citation Extended > Markdown citation templates > Literature note link display template**.

2. Enter a Handlebars template. For example:

   ```handlebars
   {{authorString}} ({{year}})
   ```

3. Now, when you insert a link, the display text uses your template instead of the default.

4. **Wiki link result:**

   ```markdown
   [[Reading notes/@lecun2015|LeCun, Bengio, Hinton (2015)]]
   ```

5. **Markdown link result:**

   ```markdown
   [LeCun, Bengio, Hinton (2015)](Reading notes/@lecun2015.md)
   ```

### Links to Titles with Formulas

With the note title template `{{title}}`, a paper called `$\ensuremath{\psi}(2S)$ Suppression in Pb-Pb Collisions` gets the note `ψ(2S) Suppression in Pb-Pb Collisions`, because a file name shows plain text. See [Titles with Formulas](creating-literature-notes.md#titles-with-formulas). The command adds the title itself as the alias:

```markdown
[[ψ(2S) Suppression in Pb-Pb Collisions|${\psi}(2S)$ Suppression in Pb-Pb Collisions]]
```

The alias also keeps the characters a file name cannot hold: `[[J_ψp resonances|$J/\psi p$ resonances]]`.

Obsidian prints an alias as plain text, and in Live Preview the text of a Markdown link too. The plugin renders the formulas in both:

![A note in Live Preview with two links whose aliases show formulas](../images/link-alias-formulas.png)

- **Every wiki link with an alias** is covered in Live Preview and in Reading view, also one you typed or picked from the `[[` suggestions. No setting is needed.
- **Every Markdown link**, such as `[$\psi$ decays](https://example.com)`, is covered in Live Preview. In Reading view Obsidian renders its formulas itself.
- **Formulas** follow the dollar sign rule described in [Searching Effectively](searching-effectively.md#titles-with-formulas-and-rich-text), so `$5 and $10` stays text.
- **Editing**: place the cursor in the link to see and change its source. The search in the note (`Ctrl+F`) shows the source of a link it finds something in as well.
- **In a table**: the command writes the `|` of the link as `\|`, because a plain `|` would end the cell. This works in rows that start with a `|`. A `|` in a formula becomes `\vert`, which looks the same, because `\|` is a norm in LaTeX. Obsidian shows the backslash of a `\|` elsewhere in the title.
- **Suggestions**: Obsidian draws the Properties panel, the quick switcher and the `[[` suggestions as plain text. A note the plugin creates has the formulas of its aliases written with Unicode characters, so they are readable there. An alias you typed in LaTeX keeps its source.
- **A note you renamed** keeps its name in the link, and the title is not added as the alias: `[[My favorite paper]]`. A display template still applies. See [Renaming Literature Notes](renaming-literature-notes.md).
- **A title that contains `]]` or `[[`** is not added as the alias, because Obsidian would not read the link as a whole. When a title or your display template ends with `]`, the command writes a space after it, as in `[[note|[Smith, 2023] ]]`. Obsidian does not show this space in Reading view.
- **Rich text tags** of Zotero, such as `<i>` and `<sub>`, are left out of the alias, because Obsidian would show them as text. `H<sub>2</sub>O` becomes `H2O`.
- **A Hayagriva title with a formula** is not added as the alias either. Hayagriva writes math in Typst syntax, and an alias is rendered as LaTeX.

## Template Setup

The display text template is configured in **Settings > Citation Extended > Markdown citation templates > Literature note link display template**. This is a single-line Handlebars template with access to all entry variables.

### Common Display Templates

| Template | Wiki link result | Markdown link result |
|----------|-----------------|---------------------|
| (empty, default) | `[[Reading notes/@lecun2015]]` | `[lecun2015](Reading notes/@lecun2015.md)` |
| `{{authorString}} ({{year}})` | `[[Reading notes/@lecun2015\|LeCun, Bengio, Hinton (2015)]]` | `[LeCun, Bengio, Hinton (2015)](Reading notes/@lecun2015.md)` |
| `{{titleShort}}` | `[[Reading notes/@lecun2015\|Deep learning]]` | `[Deep learning](Reading notes/@lecun2015.md)` |
| `@{{citekey}}` | `[[Reading notes/@lecun2015\|@lecun2015]]` | `[@lecun2015](Reading notes/@lecun2015.md)` |
| `{{formatNames entry.author max=1}}, {{year}}` | `[[Reading notes/@lecun2015\|LeCun et al., 2015]]` | `[LeCun et al., 2015](Reading notes/@lecun2015.md)` |

## Expected Result

Given an entry:

```json
{
  "id": "hinton2012",
  "type": "paper-conference",
  "title": "ImageNet Classification with Deep Convolutional Neural Networks",
  "author": [
    {"family": "Krizhevsky", "given": "Alex"},
    {"family": "Sutskever", "given": "Ilya"},
    {"family": "Hinton", "given": "Geoffrey"}
  ],
  "issued": {"date-parts": [[2012]]}
}
```

**Default wiki link:**

```markdown
[[Reading notes/@hinton2012]]
```

**Default Markdown link:**

```markdown
[hinton2012](Reading notes/@hinton2012.md)
```

**With display template `{{formatNames entry.author max=2}} ({{year}})`:**

Wiki link:

```markdown
[[Reading notes/@hinton2012|Krizhevsky and Sutskever et al. (2012)]]
```

Markdown link:

```markdown
[Krizhevsky and Sutskever et al. (2012)](Reading notes/@hinton2012.md)
```

## Variations

### Link Without Auto-Creating the Note

If you want to insert links only to notes that already exist:

1. Go to **Settings > Citation Extended > Literature notes**
2. Enable **Disable automatic note creation**
3. Now, inserting a link for a reference without an existing note shows an error message

### Inline Citation Link

Set the display template to create citation-style links that are also navigable:

```handlebars
@{{citekey}}
```

Result:

```markdown
[[Reading notes/@lecun2015|@lecun2015]]
```

This looks like a citation in reading mode but functions as a clickable link to the literature note.

### Link with Title and Year

```handlebars
{{titleShort}} ({{year}})
```

Result:

```markdown
[[Reading notes/@lecun2015|Deep learning (2015)]]
```

This is more readable in prose than a bare citekey.

## Tips

- **Wiki links vs. Markdown links** is a vault-level setting in Obsidian, not a plugin setting. The plugin respects whatever you have configured.
- **The display template affects both link types.** You do not need separate templates for wiki and Markdown links.
- **Links work with subfolder organization.** If your title template is `{{type}}/{{citekey}}`, the link path reflects the subfolder structure: `[[Reading notes/article-journal/@lecun2015]]`.
- **Difference from "Insert Markdown citation":** The citation command inserts formatted text like `[@lecun2015]`. The link command inserts a navigable vault link like `[[Reading notes/@lecun2015]]`. Use citations for export-ready documents and links for internal knowledge graphs.
- **Auto-creation happens silently.** When a literature note is created via the link command, it happens in the background: the note file is created but not opened. You stay in your current document.
