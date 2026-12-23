"""Normalize official SVG and raster agent marks into monochrome SVG fragments for packages/render/src/logos.ts."""
import base64
import io
import json
from pathlib import Path
import re
import sys
import xml.etree.ElementTree as ET

from PIL import Image

SVG_NS = 'http://www.w3.org/2000/svg'
XLINK_HREF = '{http://www.w3.org/1999/xlink}href'
ET.register_namespace('', SVG_NS)

ASSETS = Path(__file__).resolve().parent.parent / 'assets' / 'logos'


def icon(key: str, spec: dict) -> dict:
    file = ASSETS / spec['file']
    if file.suffix != '.svg':
        im = Image.open(file).convert('RGBA')
        if 'viewBox' in spec:
            x, y, w, h = map(int, spec['viewBox'].split())
            im = im.crop((x, y, x + w, y + h))
        mode = spec['mask']
        pixels = []
        for r, g, b, a in im.getdata():
            light = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
            factor = {
                'alpha': 1,
                'light': light,
                'dark': 1 - light,
                'white': max(0, min(r, g, b) - 220) / 35,
            }[mode]
            pixels.append((255, 255, 255, round(a * factor)))
        im.putdata(pixels)
        im.thumbnail((96, 96), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, 'PNG')
        data = base64.b64encode(buf.getvalue()).decode()
        vb = f'0 0 {im.width} {im.height}'
        # Alpha masks preserve the source silhouette; only currentColor is painted.
        inner = (
            f'<defs><mask id="logo-{key}" mask-type="alpha">'
            f'<image width="{im.width}" height="{im.height}" href="data:image/png;base64,{data}"/>'
            f'</mask></defs><rect width="100%" height="100%" fill="currentColor" '
            f'mask="url(#logo-{key})"/>'
        )
        return {'vb': vb, 'svg': inner}

    root = ET.fromstring(file.read_text(encoding='utf-8'))
    for parent in root.iter():
        for node in list(parent):
            tag = node.tag.split('}')[-1]
            if (
                tag in ('style', 'title', 'metadata')
                or (key == 'jazz' and parent is root and tag == 'rect')
                or (key == 'reasonix' and tag == 'rect')
                or (key == 'codearts-agent' and tag in ('defs', 'mask', 'rect'))
                or (key == 'lingma' and tag in ('defs', 'mask'))
                or (key == 'eve' and node.get('d') == 'M0 0h102v102H0z')
                or (key == 'mcpjam' and node.get('fill') == '#2D2D2D')
                or (key == 'inference-sh' and tag == 'linearGradient')
                or (key == 'tinycloud' and node.get('class', '').startswith('d1-'))
                or (key == 'tabnine' and node.get('class') == 'letter')
            ):
                parent.remove(node)

    ids = {
        node.get('id'): f'logo-{key}-{node.get("id")}'
        for node in root.iter()
        if node.get('id')
    }
    mask_nodes = set()
    for node in root.iter():
        if node.tag.split('}')[-1] == 'mask':
            mask_nodes.update(node.iter())

    for node in root.iter():
        # Convert xlink:href to SVG 2 plain href so nested <svg> never depends on xmlns:ns1.
        if XLINK_HREF in node.attrib:
            node.set('href', node.attrib.pop(XLINK_HREF))
        if key in ('codearts-agent', 'lingma') and 'mask' in node.attrib:
            del node.attrib['mask']
        for attr, value in list(node.attrib.items()):
            if attr in ('fill', 'stroke') and value not in ('none', 'transparent') and node not in mask_nodes:
                node.set(attr, 'currentColor')
            elif attr == 'id':
                node.set(attr, ids[value])
            elif attr in ('style', 'class'):
                del node.attrib[attr]
            else:
                for old, new in ids.items():
                    value = value.replace(f'url(#{old})', f'url(#{new})')
                    if value == f'#{old}':
                        value = f'#{new}'
                node.set(attr, value)
        if key == 'augment' and node.tag.endswith('path'):
            node.set('fill', 'currentColor')

    vb = spec.get('viewBox') or root.get('viewBox')
    if not vb:
        w = re.sub(r'[^0-9.]', '', root.get('width') or '24')
        h = re.sub(r'[^0-9.]', '', root.get('height') or '24')
        vb = f'0 0 {w} {h}'

    # Serialize inner child nodes without the outer <svg> wrapper.
    parts = []
    for child in root:
        chunk = ET.tostring(child, encoding='unicode')
        # Strip redundant default SVG namespace declaration emitted on child elements.
        chunk = chunk.replace(f' xmlns="{SVG_NS}"', '')
        parts.append(chunk)
    return {'vb': vb, 'svg': ''.join(parts)}


def main():
    manifest = json.load(sys.stdin)
    out = {key: icon(key, spec) for key, spec in manifest.items()}
    print(json.dumps(out))


if __name__ == '__main__':
    main()
