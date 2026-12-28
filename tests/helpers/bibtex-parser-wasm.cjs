/**
 * Stand-in for the `.wasm` import of `@retorquere/bibtex-parser` under Jest,
 * which refuses to require a `.wasm` file. It exports the binary as base64, as
 * the inline-wasm plugin in rollup.config.mjs does for the build.
 */
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const wasm = join(
  __dirname,
  '../../node_modules/@retorquere/bibtex-parser/dist/bibtex_parser_bg.wasm',
);

exports.__esModule = true;
exports.default = readFileSync(wasm, 'base64');
