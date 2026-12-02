import type { Plate } from '../../../packages/render/src/imprint/plates.ts';

// Only the worker rendering this style needs its photographic digits and lettering.
export const objects: Record<string, Plate> = {};
export const words: Record<string, Plate> = {};
export const stems: Record<string, Plate> = {};
let pending: Promise<void> | undefined;

export function loadPrintMasters() {
  return (pending ??= fetch(new URL('../../../packages/render/src/imprint/masters.json', import.meta.url))
    .then(async (response) => {
      if (!response.ok) throw new Error('Imprint materials: HTTP ' + response.status);
      const data = await response.json();
      Object.assign(objects, data.objects);
      Object.assign(words, data.words);
      Object.assign(stems, data.stems);
    })
    .catch((error) => {
      pending = undefined;
      throw error;
    }));
}
