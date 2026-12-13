#!/usr/bin/env python3
"""Synthetic copier kit; requires macOS fonts, Pillow and pdftoppm. No network."""
from pathlib import Path
import hashlib
import json
import subprocess
import tempfile
import zlib
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
SOURCE = HERE / 'blank.pdf'
SOURCE_SHA256 = '9e4bf9634deeefe1a92dad60290510b6713baa690c4a5aeba27a6aabd5e03dd1'
FONT = '/System/Library/Fonts/Supplemental/'
regular = FONT + 'Arial.ttf'
bold = FONT + 'Arial Bold.ttf'
mono = FONT + 'Courier New.ttf'
hand_fonts = {1: FONT + 'Bradley Hand Bold.ttf', 2: FONT + 'Chalkboard.ttc'}


def f(path, size):
    return ImageFont.truetype(path, size)


def pdf_images(path, pages):
    # Minimal PDF with one 8-bit grayscale Flate image per page (no text
    # layer).
    objects = []
    def add(value):
        objects.append(value)
        return len(objects)

    catalog = add(b'')
    tree = add(b'')
    pageids = []
    for im in pages:
        im = im.convert('L')
        w, h = im.size
        data = zlib.compress(im.tobytes(), 9)
        img = add(
            f'<< /Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length {len(data)} >>\nstream\n'.encode() +
            data +
            b'\nendstream')
        content = b'q 612 0 0 792 0 0 cm /Im0 Do Q'
        stream = add(
            f'<< /Length {len(content)} >>\nstream\n'.encode() +
            content +
            b'\nendstream')
        pageids.append(add(
            f'<< /Type /Page /Parent {tree} 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 {img} 0 R >> >> /Contents {stream} 0 R >>'.encode()))
    objects[catalog - 1] = f'<< /Type /Catalog /Pages {tree} 0 R >>'.encode()
    kids = b' '.join(f'{page} 0 R'.encode() for page in pageids)
    objects[tree - 1] = (
        f'<< /Type /Pages /Count {len(pageids)} /Kids [ '.encode()
        + kids + b' ] >>'
    )
    out = bytearray(b'%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')
    offsets = [0]
    for i, obj in enumerate(objects, 1):
        offsets.append(len(out))
        out.extend(f'{i} 0 obj\n'.encode() + obj + b'\nendobj\n')
    xref = len(out)
    out.extend(f'xref\n0 {len(offsets)}\n0000000000 65535 f \n'.encode())
    for offset in offsets[1:]:
        out.extend(f'{offset:010} 00000 n \n'.encode())
    out.extend(
        f'trailer\n<< /Size {len(offsets)} /Root {catalog} 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode())
    path.write_bytes(out)


writing = [
    {
        'booklet': 1,
        'question': 46,
        'language': 'java',
        'text': 'int total = 0;\nfor (int i = 1; i <= 5; i++) {\n    total += i;\n}\nSystem.out.println(total);',
        'note': 'Inclusive Java loop; proposed target is the sum 1 through 5.',
    },
    {
        'booklet': 1,
        'question': 47,
        'language': 'python',
        'text': 'def is_odd(n):\n    return n % 2 == 1',
        'note': 'Python indentation and equality operator matter.',
    },
    {
        'booklet': 1,
        'question': 48,
        'language': 'python',
        'text': 'total = 0\nfor n in range(1, 11):\n    if n % 2 == 1:\n        total += n\nprint(total)',
        'note': 'Correct odd-sum program; expected output 25.',
    },
    {
        'booklet': 2,
        'question': 46,
        'language': 'java',
        'text': 'int total = 0;\nfor (int i = 1; i < 5; i++) {\n    total += i;\n}\nSystem.out.println(total);',
        'note': 'Genuine mistake: exclusive upper bound omits 5.',
    },
    {
        'booklet': 2,
        'question': 47,
        'language': 'python',
        'text': 'def is_odd(n):\n    return n % 2 == 0',
        'note': 'Genuine mistake: this tests evenness.',
    },
    {
        'booklet': 2,
        'question': 48,
        'language': 'java',
        'text': 'int total = 0;\nfor (int n = 1; n <= 10; n++) {\n    if (n % 2 == 1) {\n        total += n;\n    }\n}\nSystem.out.println(total);',
        'note': 'Correct odd-sum program; expected output 25.',
    },
]
if hashlib.sha256(SOURCE.read_bytes()).hexdigest() != SOURCE_SHA256:
    raise ValueError('blank.pdf does not match the frozen source digest')

bubbles = []
for b in (1, 2):
    for q in range(1, 46):
        mark = 'ABCD'[q % 4]
        if (b, q) in ((1, 8), (2, 12)):
            mark = 'double'
        if (b, q) in ((1, 17), (2, 28)):
            mark = 'blank'
        if (b, q) in ((1, 23), (2, 35)):
            mark = 'erasure'
        if (b, q) == (2, 6):
            mark = 'A'  # deliberately differs from sample key C
        bubbles.append({'booklet': b, 'question': q, 'mark': mark})
(HERE / 'labels.json').write_text(json.dumps(
    {'writing': writing, 'bubbles': bubbles}, indent=2) + '\n')
identities = {1: ('Mara', 'Bellamy', '726419385'),
              2: ('Theo', 'Marlin', '814205793')}
# Simulated erasure: faded A and a clear C. Light single at 1:11 and 2:19.
with tempfile.TemporaryDirectory() as tmp:
    subprocess.run(['pdftoppm', '-r', '150', '-gray', '-png',
                   str(SOURCE), str(Path(tmp) / 'p')], check=True)
    sheets = [Image.open(Path(tmp) /
                         f'p-{i}.png').convert('L') for i in range(1, 7)]
    for idx, im in enumerate(sheets):
        b = idx // 3 + 1
        p = idx % 3 + 1
        d = ImageDraw.Draw(im)  # coordinates below scaled from 1000px preview
        hand = hand_fonts[b]
        sx = im.width / 773
        sy = im.height / 1000
        def xy(x, y):
            return (round(x * sx), round(y * sy))

        first, last, num = identities[b]
        d.text(xy(142, 47), first, font=f(hand, 24), fill=45)
        d.text(xy(287, 47), last, font=f(hand, 24), fill=45)
        for j, ch in enumerate(num):
            d.text(xy(434 + j * 15.8, 47), ch, font=f(hand, 22), fill=45)
        if p == 1:
            for item in [x for x in bubbles if x['booklet'] == b]:
                q = item['question']
                mark = item['mark']
                col = (q - 1) // 15
                row = (q - 1) % 15
                xs = [94 + col * 214.5 + o * 26.5 for o in range(4)]
                y = 240 + row * 40.4
                if mark == 'blank':
                    opts = []
                elif mark == 'double':
                    opts = [0, 1]
                elif mark == 'erasure':
                    opts = [0, 2]
                else:
                    opts = ['ABCD'.index(mark)]
                for o in opts:
                    if mark == 'erasure' and o == 0:
                        gray = 190
                    elif (b, q) in ((1, 11), (2, 19)):
                        gray = 150
                    else:
                        gray = 55
                    x = xs[o]
                    d.ellipse((int((x - 5.5) * sx), int((y - 5.5) * sy),
                              int((x + 5.5) * sx), int((y + 5.5) * sy)), fill=gray)
        else:
            for item in [x for x in writing if x['booklet'] == b and (
                    x['question'] == 48 if p == 3 else x['question'] in (46, 47))]:
                y0 = 132 if item['question'] in (46, 48) else 565
                for i, line in enumerate(item['text'].splitlines()):
                    spaces = len(line) - len(line.lstrip(' '))
                    d.text(xy(60 + spaces * 8, y0 + i * 30.3),
                           line.lstrip(), font=f(hand, 23), fill=40)
    order = [5, 0, 4, 2, 3, 1]  # one-based 6,1,5,3,4,2
    pages = [sheets[i].rotate(180) if i == 4 else sheets[i] for i in order]
    pdf_images(HERE / 'simulated.pdf', pages)

# Writer cards: two pages per volunteer, intended as reference only, not
# scan sheets.
cards = []
for b in (1, 2):
    for p in (1, 2):
        im = Image.new('L', (1275, 1650), 255)
        d = ImageDraw.Draw(im)

        def t(y, text, size=27, x=80, face=regular):
            d.text((x, y), text, font=f(face, size), fill=0)

        t(55, f'WRITER {b}  |  BOOKLET 7MP4-0{b}  |  ' +
          ('DEVELOPMENT' if b == 1 else 'RESERVED'), 32, face=bold)
        t(102, 'SYNTHETIC ONLY — do not use real student information', 24)
        if p == 1:
            first, last, num = identities[b]
            t(160, 'Copy this fictional identity onto ALL THREE sheets:', 27, face=bold)
            t(204, f'First: {first}    Last: {last}    ID: {num}', 27)
            t(260, 'Page 1: fill the numbered bubbles exactly as shown.', 27, face=bold)
            t(305, 'Double = fill A and B. Blank = leave all empty.', 24)
            t(338, 'Erasure = lightly shade A, erase it visibly, then fill C.', 24)
            t(371,
              f'Fill question {11 if b==1 else 19} LIGHTLY; fill other singles normally.',
              24)
            vals = [x for x in bubbles if x['booklet'] == b]
            for col in range(3):
                for row in range(15):
                    item = vals[col * 15 + row]
                    d.text(
                        (95 + col * 390, 440 + row * 60),
                        f"{item['question']:2}.  {item['mark'].upper()}",
                        font=f(mono, 29), fill=0,
                    )
            t(1400, 'Then copy the code from your second card to pages 2 and 3.', 24)
        else:
            t(160, 'Copy code exactly, including indentation and operators.', 27, face=bold)
            t(200, 'Do not correct mistakes. Q46 and Q47 go on page 2; Q48 on page 3.', 23)
            y = 260
            for item in [x for x in writing if x['booklet'] == b]:
                t(y,
                  f"Q{item['question']} ({item['language'].upper()})",
                  26,
                  face=bold)
                y += 38
                for line in item['text'].splitlines():
                    t(y, line, 25, x=100, face=mono)
                    y += 34
                y += 38
            t(1450,
              'After writing, compare every mark and character with these cards.',
              24,
              face=bold)
        cards.append(im)
pdf_images(HERE / 'writer-cards.pdf', cards)
print('Generated writer-cards.pdf, simulated.pdf and labels.json from blank.pdf')
