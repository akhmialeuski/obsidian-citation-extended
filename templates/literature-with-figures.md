---
Year: {{quote year}}
Author: {{quote authorString}}
Tags:
  - '#paper'
URL: {{quote URL}}
DOI: {{quote DOI}}
Cite Key: {{quote citekey}}
Links:
  -
---
# {{title}}
{{formatNames entry.author max=3}}{{#if year}} ({{year}}){{/if}}

{{#if zoteroSelectURI}}[Open in Zotero]({{zoteroSelectURI}}){{/if}}{{#if DOI}} · [DOI](https://doi.org/{{DOI}}){{/if}}

## Abstract

{{abstract}}

## Notes

## Annotations

{{#if note}}
{{note}}

{{/if}}
{{#each annotations}}
{{#if (or this.text this.comment (eq this.type "ink") (eq this.type "image"))}}
>
{{#if this.text}}
> “{{replace this.text "\r?\n" "
> "}}”
{{else}}
{{#if (eq this.type "ink")}}
> *Pen annotation*
{{/if}}
{{#if (eq this.type "image")}}
> *Image annotation*
{{/if}}
{{/if}}
{{#if this.comment}}
>
> **My note:** {{replace this.comment "\r?\n" "
> "}}
{{/if}}
>
> {{#if this.openURI}}[{{#if this.pageLabel}}p. {{this.pageLabel}}{{else}}Open annotation{{/if}}]({{this.openURI}}){{else}}{{#if this.pageLabel}}p. {{this.pageLabel}}{{/if}}{{/if}}

{{/if}}
{{/each}}

{{#if figures}}
## Figures

{{#each figures}}
### {{this.label}}

![{{this.label}}]({{this.imagePath}})

{{this.caption}}

*Source: PDF page {{this.page}}.*

{{/each}}
{{/if}}
