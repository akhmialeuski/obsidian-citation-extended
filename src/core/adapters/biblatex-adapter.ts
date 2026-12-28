import { Author, Entry, formatAuthorName } from '../types/entry';
import { EntryDataCSL } from './csl-adapter';
import { HayagrivaEntryData } from './hayagriva-adapter';
import { ReadwiseEntryData } from './readwise-adapter';
import type { ZoteroApiEntryData } from './zotero-api-adapter';

/** A person or an organization. An organization has only `literal`. */
export interface BibLaTeXName {
  literal?: string;
  firstName?: string;
  /** A particle such as "van der" that the source keeps apart. */
  prefix?: string;
  lastName?: string;
  suffix?: string;
}

/** A parsed BibTeX or BibLaTeX entry. Templates read it as `entry.data`. */
export interface EntryDataBibLaTeX {
  key: string;
  type: string;
  /**
   * Values by lowercase field name. Keywords and names hold several, and so does
   * a field that the entry has more than once.
   */
  fields: Record<string, string[]>;
  /** Names by field, such as `author` and `editor`, in source order. */
  creators: Record<string, BibLaTeXName[]>;
}

export type EntryData =
  | EntryDataCSL
  | EntryDataBibLaTeX
  | HayagrivaEntryData
  | ReadwiseEntryData
  | ZoteroApiEntryData;

export function isEntryDataBibLaTeX(
  entry: EntryData,
): entry is EntryDataBibLaTeX {
  return (entry as EntryDataBibLaTeX).key !== undefined;
}

/** Carry every part of a parsed name over, so none is lost for display. */
function toAuthor(name: BibLaTeXName): Author {
  return name.literal
    ? { literal: name.literal }
    : {
        given: name.firstName,
        prefix: name.prefix,
        family: name.lastName,
        suffix: name.suffix,
      };
}

export class EntryBibLaTeXAdapter extends Entry {
  abstract?: string;
  _containerTitle?: string;
  containerTitleShort?: string;
  DOI?: string;
  ISBN?: string;
  eprint?: string;
  eprinttype?: string;
  event?: string;
  eventPlace?: string;
  issued?: string;
  language?: string;
  page?: string;
  publisher?: string;
  publisherPlace?: string;
  series?: string;
  volume?: string;
  source?: string;
  title?: string;
  titleShort?: string;
  URL?: string;
  _year?: string;
  _note?: string[];
  keywords?: string[];
  zoteroId?: string;

  _sourceDatabase?: string;
  _compositeCitekey?: string;
  private _id?: string;

  constructor(private data: EntryDataBibLaTeX) {
    super();

    this.abstract = this.getField('abstract');
    this._containerTitle =
      this.getField('booktitle') ||
      this.getField('journal') ||
      this.getField('journaltitle');
    this.containerTitleShort = this.getField('shortjournal');
    this.DOI = this.getField('doi');
    this.ISBN = this.getField('isbn');
    this.eprint = this.getField('eprint');
    this.eprinttype = this.getField('eprinttype');
    this.event = this.getField('eventtitle');
    // BibLaTeX 'venue' or 'location' (if event is present) could be eventPlace.
    // Standard mapping: venue is often used for event place.
    this.eventPlace = this.getField('venue') || this.getField('location');
    this.series = this.getField('series');
    this.volume = this.getField('volume');
    this.issued = this.getField('date');
    this.page = this.getField('pages');
    this.publisher = this.getField('publisher');
    this.publisherPlace = this.getField('location');
    this.title = this.getField('title');
    this.titleShort = this.getField('shorttitle');
    this.URL = this.getField('url');
    this._year = this.getField('year');
    this._note = this.getArrayField('note');
    this.keywords = this.getArrayField('keywords');
    // Better BibTeX emits a comma-separated `collections` field when
    // "Export collections" is enabled. The parser may hand it back as a single
    // string or an array; normalize to a trimmed, non-empty string list.
    this.collections = this.getCommaSeparatedField('collections');
    this.zoteroId = this.getField('zotero-key');
  }

  private getField(key: string): string | undefined {
    if (!(key in this.data.fields)) return undefined;
    const val = this.data.fields[key];
    return Array.isArray(val) ? val[0] : val;
  }

  private getArrayField(key: string): string[] | undefined {
    if (!(key in this.data.fields)) return undefined;
    const val = this.data.fields[key];
    return Array.isArray(val) ? val : [val];
  }

  /**
   * Read a field that may arrive either as an array or as a single
   * comma-separated string (e.g. Better BibTeX's `collections`), returning a
   * flat list of trimmed, non-empty values. Returns undefined when the field
   * is absent or yields no values.
   */
  private getCommaSeparatedField(key: string): string[] | undefined {
    const raw = this.getArrayField(key);
    if (!raw) return undefined;
    const values = raw
      .flatMap((v) => v.split(','))
      .map((v) => v.trim())
      .filter((v) => v.length > 0);
    return values.length > 0 ? values : undefined;
  }

  get id(): string {
    return this._id || this.data.key;
  }
  set id(value: string) {
    this._id = value;
  }

  get citekey(): string {
    return this.data.key;
  }

  get type(): string {
    return this.data.type;
  }

  /**
   * Normalize file paths from various BibTeX exporters.
   * Mendeley uses `:C\:\\Project/Literature/MyPDF.pdf:PDF` format.
   */
  private static normalizeFilePath(filePath: string): string {
    let p = filePath.trim();
    // Mendeley format: :C\:\\path:PDF -- strip leading colon and trailing :TYPE
    if (p.match(/^:[A-Za-z][\\/]/)) {
      p = p.substring(1);
    }
    // Strip trailing :TYPE indicator (e.g. :PDF, :HTML).
    // Safe: [A-Za-z]+$ only matches pure-letter suffixes -- filenames with dots/numbers won't match.
    p = p.replace(/:[A-Za-z]+$/, '');
    // BibTeX escaped colon (Mendeley: C\:\\path -> C:\\path after unescape)
    p = p.replace(/\\:/g, ':');
    // Normalize backslashes to forward slashes
    p = p.replace(/\\\\/g, '/').replace(/\\/g, '/');
    return p;
  }

  get files(): string[] {
    // For some reason the bibtex parser doesn't reliably parse file list to
    // array ; so we'll do it manually / redundantly
    let ret: string[] = [];
    if (this.data.fields.file) {
      ret = ret.concat(this.data.fields.file.flatMap((x) => x.split(';')));
    }
    if (this.data.fields.files) {
      ret = ret.concat(this.data.fields.files.flatMap((x) => x.split(';')));
    }

    return ret
      .map((f) => EntryBibLaTeXAdapter.normalizeFilePath(f))
      .filter((f) => f.length > 0);
  }

  /**
   * Memoized author string. Sort comparators and search-document building
   * call this getter repeatedly; the map+join is computed only once.
   */
  get authorString(): string | undefined {
    return this.memo('authorString', () => this.computeAuthorString());
  }

  private computeAuthorString(): string | undefined {
    const { author, editor } = this.data.creators;
    if (author) {
      return author.map(toAuthor).map(formatAuthorName).join(', ');
    } else if (editor) {
      const names = editor.map(toAuthor).map(formatAuthorName);
      return `${names.join(', ')} (Eds.)`;
    } else {
      return this.data.fields.author?.join(', ');
    }
  }

  get containerTitle(): string | undefined {
    if (this._containerTitle) {
      return this._containerTitle;
    } else if (this.eprint) {
      const eprinttype = this.eprinttype;
      const prefix = eprinttype ? `${eprinttype}:` : '';
      const primaryClassVal = this.data.fields.primaryclass;
      const primaryClass = Array.isArray(primaryClassVal)
        ? primaryClassVal[0]
        : primaryClassVal;
      const suffix = primaryClass ? ` [${primaryClass}]` : '';
      return `${prefix}${this.eprint}${suffix}`;
    }
  }

  /** Memoized issued date — `new Date()` parsing runs at most once per entry. */
  get issuedDate(): Date | null {
    return this.memo('issuedDate', () =>
      this.issued ? new Date(this.issued) : null,
    );
  }

  get author(): Author[] {
    return this.data.creators.author?.map(toAuthor);
  }
}
