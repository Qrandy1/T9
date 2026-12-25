"""Export the local mark (rounded rectangles, circles and round lines) and word map."""
import json
from pathlib import Path
import struct
import sys
from xml.etree import ElementTree
import zlib

ROOT = Path(__file__).resolve().parent
S = 4  # samples per axis


def shape(el):
    kind = el.tag.split('}')[-1]
    keys = {'line': 'x1 y1 x2 y2 stroke-width', 'circle': 'cx cy r',
            'rect': 'x y width height rx'}[kind].split()
    color = bytes.fromhex(el.attrib['stroke' if kind == 'line' else 'fill'][1:])
    args = [int(el.attrib[k]) for k in keys]
    if kind == 'line':
        assert el.attrib['stroke-linecap'] == 'round'
        x, y, u, v, w = args
        dx, dy = u-x, v-y

        def inside(a, b):
            t = min(1, max(0, ((a-x)*dx+(b-y)*dy)/(dx*dx+dy*dy)))
            return (a-x-t*dx)**2 + (b-y-t*dy)**2 <= (w/2)**2
    elif kind == 'circle':
        x, y, r = args

        def inside(a, b):
            return (a-x)**2 + (b-y)**2 <= r*r
    else:
        x, y, w, h, r = args

        def inside(a, b):
            return max(x+r-a, a-x-w+r, 0)**2 + max(y+r-b, b-y-h+r, 0)**2 <= r*r
    return inside, color


def chunk(tag, data):
    return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag+data))


def png(size):
    svg = ElementTree.parse(ROOT/'mark.svg').getroot()
    assert svg.attrib['viewBox'] == '0 0 128 128'
    layers = [shape(el) for el in reversed(svg)]
    raw = bytearray()
    step = 128 / (size*S)
    for y in range(size):
        raw.append(0)
        for x in range(size):
            samples = []
            for j in range(S):
                for i in range(S):
                    a, b = (x*S+i+.5)*step, (y*S+j+.5)*step
                    for inside, color in layers:
                        if inside(a, b):
                            samples.append(color)
                            break
            n = len(samples)
            raw.extend([round(sum(c)/n) for c in zip(*samples)] if n else [0]*3)
            raw.append(round(255*n/(S*S)))
    header = struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)
    return (bytes.fromhex('89504e470d0a1a0a') + chunk(b'IHDR', header)
            + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


def emoji():
    table = {}
    for line in (ROOT/'words.txt').read_text(encoding='utf8').splitlines():
        symbol, *words = line.split()
        for word in words:
            key = word.lower().replace('ё', 'е')
            if not key.isalpha() or key in table:
                raise ValueError(key)
            table[key] = symbol
    body = json.dumps(table, ensure_ascii=False, sort_keys=True, indent=2)
    return ('globalThis.RU_T9_EMOJI_MAP = Object.freeze(' + body + ');\n').encode()


if __name__ == '__main__':
    if sys.argv[1:] not in ([], ['--check']):
        raise SystemExit('usage: build.py [--check]')
    for name, data in [('emoji.js', emoji()), ('icon-48.png', png(48)), ('icon-128.png', png(128))]:
        path = ROOT/name
        if '--check' in sys.argv:
            if path.read_bytes() != data:
                raise SystemExit('Mismatch: ' + name)
        else:
            path.write_bytes(data)
        print(name, len(data))
