/**
 * Jest transform for `@retorquere/bibtex-parser`, which ships only as an ES
 * module while the suite runs as CommonJS. `import.meta` does not exist in
 * CommonJS, and the package reads it only to locate its WebAssembly file, which
 * the plugin passes in instead.
 */
const ts = require('typescript');

module.exports = {
  process(source) {
    const { outputText } = ts.transpileModule(
      source.replaceAll('import.meta.url', '__filename'),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
      },
    );
    return { code: outputText };
  },
};
