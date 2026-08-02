import { createRequire } from 'node:module';

/**
 * Load jszip via createRequire (CJS package). Isolated so the rest of the app
 * can typecheck without battling default-import interop.
 */
export function loadJSZip(): { new (): { folder(name: string): unknown; generateAsync(opts: unknown): Promise<Uint8Array> }; loadAsync(data: Buffer): Promise<unknown> } {
  const require = createRequire(import.meta.url);
  return require('jszip');
}
