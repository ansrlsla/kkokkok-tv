# Makes gentle Korean voice clips: python3 games/tools/voice.py <out_dir> <lines.json>   (lines.json = {"id": "문장", ...})
import json, os, subprocess, sys, time, urllib.parse, urllib.request
FILTER = 'asetrate=22050*1.07,aresample=22050,atempo=0.85,bass=g=2:f=180,treble=g=-3:f=5000,afade=t=in:d=0.03'
def make(out, lines):
    os.makedirs(out, exist_ok=True); fails = []
    for k, text in lines.items():
        dst = os.path.join(out, k + '.mp3')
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
    return fails
if __name__ == '__main__':
    print('fails', make(sys.argv[1], json.load(open(sys.argv[2], encoding='utf-8'))))
