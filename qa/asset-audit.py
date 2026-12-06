# Static asset audit for kkokkok-tv: every local file path written in HTML/CSS/JS/JSON must exist,
# plus the index-based voice clips the games build from data.
# Paths in template/data files (games/<g>/templates/list.js, shared/sync.js) are resolved the way the
# page resolves them: next to the file, next to its folder, from the repo root, and from the game page.
# Run: python3 qa/asset-audit.py   (from anywhere)
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXTS = ('mp3', 'ogg', 'png', 'jpg', 'jpeg', 'svg', 'gif', 'webp', 'json', 'css', 'js', 'webmanifest', 'html',)
SKIP_DIRS = {'.git', 'node_modules'}
PAT = re.compile(r'[\'"`(]([.\w\-/]+\.(?:' + '|'.join(EXTS) + r'))[\'"`)]')

missing = []
checked = 0


def walk():
    for dirpath, dirnames, filenames in os.walk(ROOT):
        rel = os.path.relpath(dirpath, ROOT).replace(os.sep, '/')
        if any(rel == d or rel.startswith(d + '/') for d in SKIP_DIRS):
            dirnames[:] = []
            continue
        for f in filenames:
            if f.endswith(('.html', '.js', '.css', '.json', '.webmanifest')):
                yield os.path.join(dirpath, f)


def exists_any(path, ref):
    """resolve ref the ways a browser or a loader in this repo would"""
    d = os.path.dirname(path)
    rel = os.path.relpath(path, ROOT).replace(os.sep, '/')
    game_dir = os.path.join(ROOT, rel.split('/')[0], rel.split('/')[1]) if rel.startswith('games/') else None
    cands = [os.path.join(os.path.dirname(d), ref)] if rel.endswith('templates/' + os.path.basename(rel)) else []
    cands += [os.path.join(d, ref), os.path.join(d, 'templates', ref), os.path.join(d, 'refs', ref),
              os.path.join(ROOT, ref)]
    if game_dir:
        cands += [os.path.join(game_dir, ref), os.path.join(game_dir, 'refs', ref), os.path.join(game_dir, 'templates', ref)]
    for c in cands:
        if os.path.exists(os.path.normpath(c)):
            return True
    return False


def scan(path):
    global checked
    try:
        text = open(path, encoding='utf-8').read()
    except UnicodeDecodeError:
        return
    for m in PAT.finditer(text):
        ref = m.group(1)
        if ref.startswith('http') or ref.startswith('//') or ref.startswith('data:'):
            continue
        if '+' in ref or '*' in ref or '${' in ref:
            continue
        checked += 1
        if not exists_any(path, ref):
            missing.append((os.path.relpath(path, ROOT), ref))


for p in walk():
    scan(p)

# index-based voice clips: hangul/voice/iN.mp3 for every item (listen/match/firstsound reuse them)
items = json.load(open(os.path.join(ROOT, 'games/hangul/items.json'), encoding='utf-8'))
for i in range(len(items)):
    checked += 1
    if not os.path.exists(os.path.join(ROOT, 'games/hangul/voice/i%d.mp3' % i)):
        missing.append(('games/hangul/items.json', 'voice/i%d.mp3 (item %s)' % (i, items[i]['t'])))

# every data card that shows a picture must have one
no_pic = [(i, it['t'], it['k']) for i, it in enumerate(items) if it['k'].startswith('w') and not it['e']]

# lines the hangul builder records must exist as clips
build = open(os.path.join(ROOT, 'games/hangul/build.py'), encoding='utf-8').read()
for key in re.findall(r"'([a-z]+\d?)':", build):
    checked += 1
    if not os.path.exists(os.path.join(ROOT, 'games/hangul/voice/%s.mp3' % key)):
        missing.append(('games/hangul/build.py', 'voice/%s.mp3' % key))

# pokemon sticker voice map: every mp3 named in map.js must exist
pmap = os.path.join(ROOT, 'pokemon-sticker/voice/map.js')
if os.path.exists(pmap):
    src = open(pmap, encoding='utf-8').read()
    files = set(re.findall(r'"([^"]+\.mp3)"', src)) | set(re.findall(r"'([^']+\.mp3)'", src))
    for f in sorted(files):
        checked += 1
        if not os.path.exists(os.path.join(ROOT, 'pokemon-sticker/voice', f)):
            missing.append(('pokemon-sticker/voice/map.js', f))

print('references checked:', checked)
print('missing:', len(missing))
for m in missing[:80]:
    print('  MISSING', m[0], '->', m[1])
print('word cards without picture:', no_pic)
sys.exit(1 if missing or no_pic else 0)
