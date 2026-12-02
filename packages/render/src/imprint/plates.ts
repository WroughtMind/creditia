import masters from './masters.json' with { type: 'json' };

export type Plate = { w: number; h: number; png: string };
export const objects: Record<string, Plate> = masters.objects;
export const words: Record<string, Plate> = masters.words;
export const stems: Record<string, Plate> = masters.stems;
