/**
 * Stand-in for Obsidian's `sanitizeHTMLToDom` in jsdom tests: parses an HTML
 * string into a fragment. It does not sanitize, so a test sees every element
 * the code under test let through.
 */
export function htmlToFragment(html: string): DocumentFragment {
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  const fragment = document.createDocumentFragment();
  fragment.append(...Array.from(body.childNodes));
  return fragment;
}
