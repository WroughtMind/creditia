// Build the portable print masters from the image assets and the still SVGs exported by the model specimen.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { families } from '../src/imprint/model-families.ts';

const plates = process.argv[2];
if (!plates) throw new Error('Pass the directory of model specimen SVGs.');
const media = new URL('../../../site/app/src/models/media/', import.meta.url);
const convert = (args, input) => execFileSync('magick', args, { input, maxBuffer: 16 * 1024 * 1024 });
function pack(input, size) {
  const rgba = convert(['-', '-trim', '+repage', ...(size ? ['-resize', size] : []), '-strip', '-depth', '8', 'PNG32:-'], input);
  // 256-colour RGBA PNG keeps crisp bevel highlights and smooth alpha while keeping masters.json ~3.5 MB.
  const png = execFileSync(
    'python3',
    [
      '-c',
      [
        'from PIL import Image',
        'import sys',
        'im = Image.open(sys.stdin.buffer).convert("RGBA")',
        'q = im.quantize(256, method=Image.Quantize.FASTOCTREE)',
        'tr = q.info.get("transparency")',
        'if isinstance(tr, bytes): q.info["transparency"] = bytes(255 if b >= 248 else b for b in tr)',
        'q.save(sys.stdout.buffer, "PNG", optimize=True)',
      ].join('\n'),
    ],
    { input: rgba },
  );
  return { w: png.readUInt32BE(16), h: png.readUInt32BE(20), png: png.toString('base64') };
}
const objects = {},
  words = {},
  stems = {};
for (const kind of ['paper', 'resin'])
  for (let n = 0; n < 10; n++) {
    const key = kind + '-' + n;
    objects[key] = pack(readFileSync(new URL(key + '.png', media)), 'x360>');
  }
objects.stamp = pack(readFileSync(new URL('signature-stamp.webp', media)), '360x360>');
for (const name of [
  'gpt',
  'gemini',
  'gemma',
  'qwen',
  'kimi',
  'mistral',
  'ministral',
  'deepseek',
  'grok',
  'composer',
  'glm',
  'minimax',
  'doubao',
  'llama',
  'muse',
  'nova',
  'command',
  'opus',
  'sonnet',
  'fable',
]) {
  stems[name] = pack(readFileSync(new URL('sculptures/' + name + '.webp', media)), '390x130>');
}
for (const { models } of families)
  for (const model of models) {
    const file = model.name.replace(/[/\\:*?"<>|]/g, '-') + '.svg';
    const svg = readFileSync(path.join(plates, file), 'utf8');
    const png = new Resvg(svg, { fitTo: { mode: 'width', value: 920 } }).render().asPng();
    words[model.name] = pack(png, '920x300>');
  }
writeFileSync(new URL('../src/imprint/masters.json', import.meta.url), JSON.stringify({ objects, words, stems }) + '\n');
console.log(Object.keys(objects).length, 'objects,', Object.keys(words).length, 'model inscriptions');
