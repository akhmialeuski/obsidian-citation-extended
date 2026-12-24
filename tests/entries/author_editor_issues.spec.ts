import {
  EntryCSLAdapter,
  EntryBibLaTeXAdapter,
  EntryDataCSL,
  loadEntries,
} from '../../src/core';
import { Entry as EntryDataBibLaTeX } from '@retorquere/bibtex-parser';

describe('Author/Editor Display Issues', () => {
  describe('CSL-JSON Adapter', () => {
    it('should handle authors with "literal" field (single name/organization)', () => {
      const data = {
        id: 'literal-author',
        type: 'book',
        author: [{ literal: 'Organization Name' }],
        title: 'Test Title',
      } as unknown as EntryDataCSL;

      const entry = new EntryCSLAdapter(data);
      expect(entry.authorString).toBe('Organization Name');
    });

    it('should fallback to editors if author is missing', () => {
      const data = {
        id: 'editor-only',
        type: 'book',
        editor: [{ given: 'John', family: 'Doe' }],
        title: 'Edited Book',
      } as unknown as EntryDataCSL;

      const entry = new EntryCSLAdapter(data);
      expect(entry.authorString).toBe('John Doe (Eds.)');
    });

    it('should handle editors with "literal" field', () => {
      const data = {
        id: 'editor-literal',
        type: 'book',
        editor: [{ literal: 'Organization Editor' }],
        title: 'Edited Book',
      } as unknown as EntryDataCSL;

      const entry = new EntryCSLAdapter(data);
      expect(entry.authorString).toBe('Organization Editor (Eds.)');
    });

    // Zotero exports "van der Berg" as a family name and a separate particle,
    // so an adapter that ignores the particle shows a different person.
    describe('names split into parts', () => {
      function entryWith(names: Partial<EntryDataCSL>): EntryCSLAdapter {
        return new EntryCSLAdapter({ id: 'key', type: 'book', ...names });
      }

      const VAN_DER_BERG = {
        given: 'Jan',
        family: 'Berg',
        'non-dropping-particle': 'van der',
      };
      const DE_MUSSET = {
        given: 'Alfred',
        family: 'Musset',
        'dropping-particle': 'de',
      };

      it('keeps both kinds of particle in the full and the short list', () => {
        const entry = entryWith({
          author: [VAN_DER_BERG, DE_MUSSET, { given: 'A.', family: 'Doe' }],
        });

        expect(entry.authorString).toBe(
          'Jan van der Berg, Alfred de Musset, A. Doe',
        );
        expect(entry.displayAuthors(2)).toBe(
          'Jan van der Berg, Alfred de Musset et al.',
        );
      });

      it('keeps the particle of an editor', () => {
        const entry = entryWith({ editor: [VAN_DER_BERG] });

        expect(entry.authorString).toBe('Jan van der Berg (Eds.)');
      });

      it('gives templates the particle as the prefix', () => {
        const entry = entryWith({ author: [VAN_DER_BERG] });

        expect(entry.author?.[0]).toMatchObject({
          given: 'Jan',
          prefix: 'van der',
          family: 'Berg',
        });
      });

      it('keeps the suffix in the full and the short list', () => {
        const entry = entryWith({
          author: [
            { given: 'Martin', family: 'King', suffix: 'Jr.' },
            { given: 'A.', family: 'Doe' },
          ],
        });

        expect(entry.authorString).toBe('Martin King Jr., A. Doe');
        expect(entry.displayAuthors(1)).toBe('Martin King Jr. et al.');
      });
    });
  });

  describe('BibLaTeX Adapter', () => {
    it('should fallback to editors if author is missing', () => {
      const data = {
        key: 'editor-only',
        type: 'book',
        creators: {
          editor: [{ firstName: 'John', lastName: 'Doe' }],
        },
        fields: {
          title: 'Edited Book',
        },
      } as unknown as EntryDataBibLaTeX;

      const entry = new EntryBibLaTeXAdapter(data);
      expect(entry.authorString).toBe('John Doe (Eds.)');
    });
  });

  // The result row shows the first authors only. Each name there has to match
  // the full list, or a collaboration turns into an empty name before a comma.
  describe('BibLaTeX entry with more authors than a result row shows', () => {
    function entryBy(author: string): EntryBibLaTeXAdapter {
      const { entries } = loadEntries(
        `@article{key, title = {Title}, author = {${author}}}`,
        'biblatex',
      );
      return new EntryBibLaTeXAdapter(entries[0] as EntryDataBibLaTeX);
    }

    it('keeps an organization among the first authors', () => {
      const entry = entryBy(
        '{ALICE Collaboration} and Acharya, S. and Adam, D. and Adler, A.',
      );

      expect(entry.displayAuthors(3)).toBe(
        'ALICE Collaboration, S. Acharya, D. Adam et al.',
      );
    });

    // Better BibTeX writes such names in the extended BibLaTeX format.
    it('keeps the prefix and the suffix of a name', () => {
      const entry = entryBy(
        'family=Gogh, given=Jan, prefix=van, useprefix=true and family=King, given=Martin, suffix=Jr. and Doe, A.',
      );

      expect(entry.displayAuthors(2)).toBe(
        'Jan van Gogh, Martin King Jr. et al.',
      );
    });

    it('starts the short list exactly as the full one', () => {
      const entry = entryBy(
        '{CMS Collaboration} and family=Gogh, given=Jan, prefix=van, useprefix=true and Doe, A.',
      );

      expect(entry.authorString).toBe(
        'CMS Collaboration, Jan van Gogh, A. Doe',
      );
      expect(entry.displayAuthors(2)).toBe(
        'CMS Collaboration, Jan van Gogh et al.',
      );
    });

    it('leaves the prefix out of the family name templates use', () => {
      const entry = entryBy(
        'family=Gogh, given=Jan, prefix=van, useprefix=true',
      );

      expect(entry.author[0]).toEqual({
        given: 'Jan',
        prefix: 'van',
        family: 'Gogh',
      });
    });

    it('uses the organization as the last name', () => {
      expect(entryBy('{ALICE Collaboration}').lastname()).toBe(
        'ALICE Collaboration',
      );
    });
  });
});
