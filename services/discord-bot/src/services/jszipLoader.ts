import { createRequire } from 'node:module';

/**
 * Load jszip via createRequire (CJS package).
 * Returns a loose constructor so call sites don't fight CJS typings.
 */
export function loadJSZip(): // loose on purpose
unknown {
  const require = createRequire(import.meta.url);
  return require('jszip');
}
