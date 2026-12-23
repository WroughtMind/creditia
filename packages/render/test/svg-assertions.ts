// The aggregate static fingerprints predate the collectible editions. Pin the catalog that
// produced those hashes so new editions can be tested without re-recording the original art.
export const baselineSvgIds = new Set([
  'minimal',
  'noir',
  'glass',
  'ink',
  'ukiyoe',
  'woodblock',
  'cinema',
  'baroque',
  'grimoire',
  'manuscript',
  'pastel',
  'cutout',
  'meadow',
  'manga',
  'cyber',
  'terminal',
]);

// Encoded PNG bytes may spell “NaN” by chance. Keep every SVG attribute and text node in the check.
export const withoutImageBytes = (svg: string) => svg.replace(/(href="data:image\/png;base64,)[^"]*/g, '$1');
