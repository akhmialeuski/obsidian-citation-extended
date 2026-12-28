/**
 * jsdom has no TextDecoder, which `@retorquere/bibtex-parser` creates on import
 * to read strings out of WebAssembly memory. Obsidian and its workers have it.
 */
const { TextDecoder, TextEncoder } = require('node:util');

globalThis.TextDecoder ??= TextDecoder;
globalThis.TextEncoder ??= TextEncoder;
