import { rollup } from 'rollup';
import config from '../rollup.config.mjs';

try {
  const { output, ...input } = config;
  const bundle = await rollup(input);
  try {
    await bundle.write(output);
  } finally {
    await bundle.close();
  }
  process.stdout.write('Prototype build completed and bundle closed.\n');
  // The upstream worker loader can leave idle handles after a one-shot build.
  process.exit(0);
} catch (error) {
  console.error(error);
  process.exit(1);
}
