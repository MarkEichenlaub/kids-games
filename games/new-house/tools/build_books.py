"""Seals Mira & Maia's Books (the kids-books reader site) into the library in Our New House.

The library's big bookcase shows every book on the kids-books site, grouped into shelves,
with its cover; tapping one opens that book in the kids-books reader. The site is private
(behind Cloudflare Access) and its covers are stills from shows and movies, so the list and
the covers never go into this public repo in the clear: they are sealed with the family key
(like the house photos, see build_photos.py) into data/books.bin.

Rerun after books are added to kids-books, then commit and push:
    python tools/build_books.py
"""
import base64, io, json, os, re, secrets, unicodedata

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
GAME = os.path.dirname(HERE)
PRIVATE = os.environ.get('KIDS_GAMES_PRIVATE', r'G:\My Drive\kids-games-private')
KEY = os.path.join(PRIVATE, 'whats-hiding', 'key.txt')
BOOKS = os.environ.get('KIDS_BOOKS_DOCS', os.path.join(os.path.expanduser('~'), 'github', 'kids-books', 'docs'))
SITE = 'https://kids-books.mark-d-eichenlaub.workers.dev/'
OUT = os.path.join(GAME, 'data', 'books.bin')
BOX, QUALITY = 300, 72

# shelves, in order: (shelf title, [(series on the site, icon, color)]); a new series lands in "More books"
SHELVES = [
    ('Our own books', [("Books by Baba", '👨‍👧‍👧', '#ff8fb8'), ("Mira's Original Stories", '✏️', '#b58cff')]),
    ('TV shows', [('Bluey', '🐶', '#5fa8ff'), ('Sofia the First', '👑', '#b07cff'), ('Elena of Avalor', '🏰', '#e5533d'),
                  ("Daniel Tiger's Neighborhood", '🐯', '#ff9f43'), ('Peppa Pig', '🐷', '#ff8fb8'), ('Pokémon', '⚡', '#ffcf3d'),
                  ('My Little Pony', '🦄', '#d58cff'), ('Winnie the Pooh', '🍯', '#f2b33d'), ("Alice's Wonderland Bakery", '🧁', '#6fd0c9')]),
    ('Movies', [('Movies & Stories', '🎬', '#4d8dff'), ('Toy Story', '🤠', '#f2a23d'), ('Inside Out', '😊', '#ffd93d'), ('Ne Zha', '🔥', '#ff6f4f')]),
    ('Learn about the world', [('Fact Books', '🔭', '#4cc27b')]),
    ('Story sheets', [('Story Sheets', '📄', '#8fa3b8')]),
]


def fold(s):
    return ''.join(c for c in unicodedata.normalize('NFKD', s) if not unicodedata.combining(c)).lower()


def split_title(title, series):
    """'Bluey - Duck Cake' on the Bluey shelf -> ('Duck Cake', ''); 'Otters - The Animal That ...' -> ('Otters', 'The Animal That ...')."""
    if ' - ' not in title:
        return title, ''
    head, rest = title.split(' - ', 1)
    h, s = fold(head).replace("'s", ''), fold(series).replace("'s", '')
    if h in s or s in h:
        return rest, ''
    return head, rest


def natural(s):
    s = re.sub(r'^(the|a|an) ', '', fold(s))
    return [int(t) if t.isdigit() else t for t in re.split(r'(\d+)', s)]


def thumb(path):
    im = Image.open(path).convert('RGB')
    im.thumbnail((BOX, BOX), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, 'JPEG', quality=QUALITY, optimize=True)
    return 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode(), im.size


def main():
    books = json.load(open(os.path.join(BOOKS, 'books.json'), encoding='utf-8'))
    known = {name for _, ss in SHELVES for name, _, _ in ss}
    extra = sorted({b['series'] for b in books} - known)
    shelves = SHELVES + ([('More books', [(n, '📚', '#9aa5b1') for n in extra])] if extra else [])
    out, n = [], 0
    for shelf, series in shelves:
        secs = []
        for name, icon, color in series:
            items = []
            for b in books:
                if b['series'] != name:
                    continue
                short, sub = split_title(b['title'], name)
                cover, (w, h) = thumb(os.path.join(BOOKS, b['cover']))
                items.append({'slug': b['slug'], 'title': b['title'], 'short': short, 'sub': sub,
                              'pages': b['pages'], 'cover': cover, 'tall': h > w})
            if not items:
                continue
            items.sort(key=lambda x: natural(x['short']))
            n += len(items)
            secs.append({'name': name, 'icon': icon, 'color': color, 'books': items})
        if secs:
            out.append({'shelf': shelf, 'sections': secs})
    data = json.dumps({'site': SITE, 'shelves': out}, ensure_ascii=False, separators=(',', ':')).encode()
    k = open(KEY).read().strip()
    aes = AESGCM(base64.urlsafe_b64decode(k + '=' * (-len(k) % 4)))
    iv = secrets.token_bytes(12)
    with open(OUT, 'wb') as f:
        f.write(iv + aes.encrypt(iv, data, None))
    print(f'{n} of {len(books)} books on {sum(len(s["sections"]) for s in out)} shelves, {len(data) / 1e6:.1f} MB sealed into data/books.bin')
    if extra:
        print('New series filed under "More books":', ', '.join(extra))


main()
