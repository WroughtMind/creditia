// Canonical desktop wall order, including repeated badge layouts and wide spans.
export interface BoardTile { id: string; variant?: string; span?: number }
export const CLASSIC_BOARD: BoardTile[] = [
  { id: 'share', span: 2 }, { id: 'persona' }, { id: 'tcg' }, { id: 'stickers' }, { id: 'vinyl', span: 2 },
  { id: 'tier' }, { id: 'people' }, { id: 'roll' }, { id: 'receipt' }, { id: 'donut' },
  { id: 'asterisk' }, { id: 'ribbon', span: 2 }, { id: 'waffle' }, { id: 'mosaic' }, { id: 'versions' }, { id: 'area' },
  { id: 'stream', span: 2 }, { id: 'survival' }, { id: 'evidence' }, { id: 'areas' },
  { id: 'lanes' }, { id: 'clock' }, { id: 'settle' }, { id: 'app' }, { id: 'fetch' },
  { id: 'codemap', span: 2 }, { id: 'calendar', span: 2 },
  { id: 'byline', span: 2 }, { id: 'badge' }, { id: 'badge', variant: 'emblem' }, { id: 'badge', variant: 'stack' },
];
export const V2_BOARD: BoardTile[] = [
  { id: 'share', span: 2 }, { id: 'persona' }, { id: 'tcg' }, { id: 'stickers' }, { id: 'vinyl', span: 2 },
  { id: 'tier' }, { id: 'people' }, { id: 'roll' }, { id: 'receipt' }, { id: 'donut' }, { id: 'asterisk' },
  { id: 'stream', span: 2 }, { id: 'waffle' }, { id: 'survival' }, { id: 'evidence' }, { id: 'versions' }, { id: 'areas' }, { id: 'lanes', span: 2 }, { id: 'clock', span: 2 },
  { id: 'mosaic' }, { id: 'codemap', span: 2 }, { id: 'calendar', span: 2 }, { id: 'badge', variant: 'emblem' }, { id: 'badge', variant: 'stack' }, { id: 'badge', variant: 'flat' }, { id: 'byline', span: 2 },
];

// The developer piece appears on this wall when the archive has prompts, reviews or written lines.
export const CAPSULE_BOARD: BoardTile[] = [...V2_BOARD.slice(0, 3), { id: 'hand' }, ...V2_BOARD.slice(3)];
export const svgBoard = (style: string) => style === 'capsule' || style === 'imprint' ? CAPSULE_BOARD : V2_BOARD;

// The folio prints each artwork once. The wall also offers alternate badge layouts.
export const IMPRINT_BOARD: BoardTile[] = [
  { id: 'share' }, { id: 'calendar' }, { id: 'receipt' }, { id: 'tier' }, { id: 'clock' },
  { id: 'persona' }, { id: 'tcg' }, { id: 'stickers' }, { id: 'vinyl' }, { id: 'hand' },
  { id: 'roll' }, { id: 'people' }, { id: 'asterisk' }, { id: 'donut' }, { id: 'waffle' },
  { id: 'survival' }, { id: 'evidence' }, { id: 'stream' }, { id: 'versions' }, { id: 'areas' },
  { id: 'lanes' }, { id: 'mosaic' }, { id: 'codemap' }, { id: 'badge' }, { id: 'byline' },
];
