/** A WebAssembly module, inlined by the build as a base64 string. */
declare module '*.wasm' {
  const base64: string;
  export default base64;
}
