# Builds games/hangul: item list (letters, syllables, words), voice clips, and index.html from template.html.
# Run: python3 games/hangul/build.py   (needs ffmpeg + network to translate.googleapis.com for new clips)
import json, os, subprocess, time, urllib.parse, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__))

NAMES = {'ㄱ': '기역', 'ㄴ': '니은', 'ㄷ': '디귿', 'ㄹ': '리을', 'ㅁ': '미음', 'ㅂ': '비읍', 'ㅅ': '시옷', 'ㅇ': '이응', 'ㅈ': '지읒',
         'ㅊ': '치읓', 'ㅋ': '키읔', 'ㅌ': '티읕', 'ㅍ': '피읖', 'ㅎ': '히읗',
         'ㅏ': '아', 'ㅑ': '야', 'ㅓ': '어', 'ㅕ': '여', 'ㅗ': '오', 'ㅛ': '요', 'ㅜ': '우', 'ㅠ': '유', 'ㅡ': '으', 'ㅣ': '이'}
CONS = list('ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ')
VOWS = list('ㅏㅑㅓㅕㅗㅛㅜㅠㅡㅣ')
SYL = list('가나다라마바사아자차카타파하고노도로모보소오조호구누두루무부수우주후기니디리미비시이지히거너머서어저')
W0 = [('나비', '🦋'), ('오이', '🥒'), ('우유', '🥛'), ('포도', '🍇'), ('바나나', '🍌'), ('나무', '🌳'), ('하마', '🦛'), ('기차', '🚂'),
      ('모자', '👒'), ('사자', '🦁'), ('고기', '🍖'), ('바다', '🌊'), ('두꺼비', '🐸'), ('소라', '🐚'), ('치마', '👗'), ('토마토', '🍅'),
      ('아기', '👶'), ('거미', '🕷️'), ('오리', '🦆'), ('가지', '🍆'), ('배', '🍐'), ('새', '🐦'), ('해', '☀️'), ('개', '🐕'),
      ('비', '🌧️'), ('코', '👃'), ('귀', '👂'), ('자전거', '🚲'), ('피자', '🍕'), ('시계', '⌚'), ('의자', '🪑'), ('과자', '🍪'),
      ('사과', '🍎'), ('고래', '🐳'), ('거북이', '🐢'), ('너구리', '🦝'), ('토끼', '🐰'), ('아이', '🧒'), ('부엉이', '🦉'), ('머리', '💇')]
W1 = [('예준', '😊'), ('엄마', '👩'), ('아빠', '👨'), ('곰', '🐻'), ('별', '⭐'), ('달', '🌙'), ('꽃', '🌸'), ('공', '⚽'),
      ('강아지', '🐶'), ('고양이', '🐱'), ('수박', '🍉'), ('딸기', '🍓'), ('사탕', '🍬'), ('양말', '🧦'), ('우산', '☂️'), ('자동차', '🚗'),
      ('비행기', '✈️'), ('기린', '🦒'), ('사슴', '🦌'), ('호랑이', '🐯'), ('오징어', '🦑'), ('문어', '🐙'), ('병아리', '🐥'), ('눈사람', '⛄'),
      ('장난감', '🧸'), ('책', '📚'), ('물', '💧'), ('빵', '🍞'), ('밥', '🍚'), ('김밥', '🍙'), ('연필', '✏️'), ('가방', '🎒'),
      ('신발', '👟'), ('할머니', '👵'), ('친구', '🧑‍🤝‍🧑'), ('사랑', '❤️'), ('무지개', '🌈'), ('공룡', '🦖'), ('컵', '🥤'), ('다람쥐', '🐿️'),
      ('도토리', '🌰'), ('경찰차', '🚓'), ('소방차', '🚒'), ('버스', '🚌'), ('구름', '☁️'), ('하늘', '🌤️'), ('바람', '🌬️'), ('눈', '❄️')]

# 글자마다 그 글자로 시작하는 그림 낱말이 하나씩 있도록 더한 낱말 (ㅛ·ㅠ·ㅡ·ㄹ, 라·마·차·카·타·파·노·로·보·조·누·루·주·후·니·디·리·미·이·지·히·서·어·저)
# 주의: 이 목록은 반드시 W0·W1 뒤에 붙는다. 중간에 넣으면 뒤쪽 낱말의 번호가 밀려 voice/i<번호>.mp3 녹음이 다른 낱말을 읽게 된다.
MORE = [('차', '🍵', 'w0'), ('카메라', '📷', 'w0'), ('타이어', '🛞', 'w0'), ('노래', '🎤', 'w0'), ('조개', '🦪', 'w0'),
        ('누나', '👧', 'w0'), ('루비', '💎', 'w0'), ('주사위', '🎲', 'w0'), ('니트', '🧥', 'w0'), ('히어로', '🦸', 'w0'),
        ('서커스', '🎪', 'w0'), ('요트', '⛵', 'w0'),
        ('라면', '🍜', 'w1'), ('마늘', '🧄', 'w1'), ('파인애플', '🍍', 'w1'), ('로봇', '🤖', 'w1'), ('보물', '💰', 'w1'),
        ('후라이팬', '🍳', 'w1'), ('디저트', '🍰', 'w1'), ('리본', '🎀', 'w1'), ('미역', '🥬', 'w1'), ('이불', '🛏️', 'w1'),
        ('어항', '🐠', 'w1'), ('저금통', '🐷', 'w1'), ('유니콘', '🦄', 'w1'), ('음악', '🎵', 'w1'), ('지갑', '👛', 'w1')]

items = []
def add(t, e, r, kind):
    items.append({'t': t, 'e': e, 'r': r, 'k': kind})
for c in CONS: add(c, '', NAMES[c], 'c')
for v in VOWS: add(v, '', NAMES[v], 'v')
for s in SYL: add(s, '', s, 's')
for w, e in W0: add(w, e, w, 'w0')
for w, e in W1: add(w, e, w, 'w1')
for w, e, k in MORE: add(w, e, w, k)

GENERIC = {
    'intro': '예준아, 초록 점에서 시작해서 선을 따라 써 봐!',
    'next': '이번엔 이 글자를 써 볼까?',
    'start': '초록 점에서 시작해 봐!',
    'follow': '선을 따라가 봐!',
    'look': '잘 봐! 이렇게 쓰는 거야.',
    'good0': '잘했어!', 'good1': '최고야!', 'good2': '멋지게 썼네!',
    'solved': '벌써 쓴 글자야! 다음으로 가 볼까?',
    'yejun': '예준아,',
    'trace': '이번엔 따라 써 봐!',
    'free': '이번엔 혼자 써 볼까? 할 수 있어!',
    'map': '어떤 글자를 써 볼까? 반짝이는 글자를 눌러 봐!',
    'star3': '별 세 개! 완벽해!',
    'star2': '별 두 개! 아주 잘했어!',
    'star1': '다 썼어! 다음엔 별을 더 모아 보자!',
    'town': '새 마을에 왔어! 같이 가 보자!',
    'demo': '잘 봐! 연필이 먼저 써 볼게.',
}
lines = dict(GENERIC)
for i, it in enumerate(items): lines['i%d' % i] = it['r'] + '!'

vdir = os.path.join(HERE, 'voice'); os.makedirs(vdir, exist_ok=True)
FILTER = 'asetrate=22050*1.07,aresample=22050,atempo=0.85,bass=g=2:f=180,treble=g=-3:f=5000,afade=t=in:d=0.03'
fails = []
for k, text in lines.items():
    dst = os.path.join(vdir, k + '.mp3')
    if os.path.exists(dst) and os.path.getsize(dst) > 800: continue
    url = 'https://translate.googleapis.com/translate_tts?ie=UTF-8&tl=ko&client=gtx&q=' + urllib.parse.quote(text)
    for attempt in range(4):
        try:
            data = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=20).read()
            raw = dst + '.raw.mp3'; open(raw, 'wb').write(data)
            subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', raw, '-af', FILTER, '-ac', '1', '-ar', '22050', '-b:a', '40k', dst], check=True)
            os.remove(raw); break
        except Exception:
            time.sleep(1.5 * (attempt + 1))
    else: fails.append(k)
    time.sleep(0.12)

json.dump(items, open(os.path.join(HERE, 'items.json'), 'w', encoding='utf-8'), ensure_ascii=False)   # shared with other games
tpl = open(os.path.join(HERE, 'template.html'), encoding='utf-8').read()
data = json.dumps({'items': items, 'lines': GENERIC}, ensure_ascii=False).replace('<', '\\u003c')
open(os.path.join(HERE, 'index.html'), 'w', encoding='utf-8').write(tpl.replace('/*DATA*/null', data))
print('items', len(items), 'clips', len(lines), 'fails', fails)
