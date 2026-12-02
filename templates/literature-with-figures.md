---
Year: {{quote year}}
Author: {{quote authorString}}
Tags:
  - '#paper'
URL: {{quote URL}}
DOI: {{quote DOI}}
Cite Key: "[@{{citekey}}]"
Links:
  -
---
# {{title}}
#### ({{year}}) - {{authorString}}

### Abstract

```
{{abstract}}
```

### Notes

### Annotations

{{#if note}}
{{note}}

{{/if}}
{{#each annotations}}
{{#if this.text}}
“{{this.text}}” ({{formatNames @root.entry.author max=1}}, {{@root.year}}{{#if this.pageLabel}}, {{#if this.openURI}}[p. {{this.pageLabel}}]({{this.openURI}}){{else}}p. {{this.pageLabel}}{{/if}}{{/if}})

{{/if}}
{{#if this.comment}}
**Comment:** {{this.comment}}

{{/if}}
{{#if (eq this.type "ink")}}
[Pen annotation{{#if this.pageLabel}}, p. {{this.pageLabel}}{{/if}}]({{this.openURI}})

{{/if}}
{{#if (eq this.type "image")}}
[Image annotation{{#if this.pageLabel}}, p. {{this.pageLabel}}{{/if}}]({{this.openURI}})

{{/if}}
{{/each}}

{{#if figures}}
### Figures

{{#each figures}}
#### {{this.label}}

![{{this.label}}]({{this.imagePath}})

{{this.caption}}

Source PDF page {{this.page}}.

{{/each}}
{{/if}}
