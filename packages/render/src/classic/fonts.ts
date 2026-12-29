// 原版渲染器用到的字体：从主清单 FONTS 派生，Node 端（index.ts）直接读包里的 ttf，App 端由 tools/fonts.mjs 按这份清单做子集。
import { FONTS, type FontFace } from '../fonts.ts';

export interface ClassicFont {
  family: string;
  weight: number;
  pkg: string;
  dir: string;
  cjk?: boolean;
}

type ClassicFamilySpec = readonly [family: string, weights?: readonly number[]];

// 保持原有字体族顺序（Satori 按此顺序做字形回退），并限制 CJK 字重以控制 Satori 内存占用。
const CLASSIC_FAMILIES: readonly ClassicFamilySpec[] = [
  ['Inter'],
  ['JetBrains Mono'],
  ['Instrument Serif'],
  ['Newsreader'],
  ['Noto Sans SC', [400, 500, 700]],
  ['Noto Serif SC', [400, 500]],
  ['Cinzel'],
  ['Cinzel Decorative'],
  ['Playfair Display'],
  ['Libre Baskerville'],
  ['Oswald'],
  ['Poiret One'],
  ['Limelight'],
  ['UnifrakturMaguntia'],
  ['VT323'],
  ['Press Start 2P'],
  ['Monoton'],
  ['Archivo Black'],
  ['Anton'],
  ['ZCOOL XiaoWei'],
  ['ZCOOL QingKe HuangYou'],
  ['Ma Shan Zheng'],
];

const toClassicFont = ({ family, weight, pkg, dir, cjk }: FontFace): ClassicFont => ({ family, weight, pkg, dir, cjk });

export function deriveClassicFonts(manifest: readonly FontFace[], specs: readonly ClassicFamilySpec[]): ClassicFont[] {
  const result: ClassicFont[] = [];
  for (const [family, weights] of specs) {
    const faces = manifest.filter((f) => f.family === family && !f.italic);
    if (!faces.length) throw new Error(`Classic font family missing from FONTS: ${family}`);
    if (weights) {
      if (!weights.length) throw new Error(`Classic font weights missing for family: ${family}`);
      for (const weight of weights) {
        const face = faces.find((f) => f.weight === weight);
        if (!face) throw new Error(`Classic font face missing from FONTS: ${family} ${weight}`);
        result.push(toClassicFont(face));
      }
    } else {
      for (const face of faces) result.push(toClassicFont(face));
    }
  }
  return result;
}

export const CLASSIC_FONTS: ClassicFont[] = deriveClassicFonts(FONTS, CLASSIC_FAMILIES);

/** 一个主题实际用到的字体：主题自己的字体 + 各形式里直接写死的（等宽、窄体、首字母）。
 *  satori 会把给它的每个字体都解析进内存，全给的话出一张图要六七百 MB */
export function fontsFor(t: {
  sans: string;
  display: string;
  num: string;
  labelFont: string;
  deco?: string;
}): ClassicFont[] {
  const fams = new Set(['Inter', 'JetBrains Mono', 'Oswald', 'Noto Sans SC']);
  for (const s of [t.sans, t.display, t.num, t.labelFont, t.deco ?? ''])
    for (const f of s.split(',')) if (f.trim()) fams.add(f.trim());
  return CLASSIC_FONTS.filter((f) => fams.has(f.family));
}
