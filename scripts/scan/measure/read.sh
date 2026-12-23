# read.sh <light weights> <photo,magic,threshold,color,gray,ink>: all sixteen pages, a few at a time, as each is large
HERE=$(cd "$(dirname "$0")" && pwd); cd "$SCAN_LAB/ocr"
lane() { for n in $1; do node --no-warnings --import $HERE/ts.mjs $HERE/read_make.mjs $2 $n $((n+1)) >/dev/null && python3 $HERE/read.py $n $((n+1)) $3 | cut -c1-200; rm -f o$n-*.rgba; done; }
for l in "0 4 8 12" "1 5 9 13" "2 6 10 14" "3 7 11 15"; do lane "$l" $1 $2 & done; wait
python3 -c "
import json; T=json.load(open('text.json')); r=[json.load(open(f'r{n}.json')) for n in range(16)]
for k in r[0]: print(f'{k:10s} all {sum(x[k] for x in r)/16:6.2f}%  he {sum(x[k] for x,t in zip(r,T) if t[\"heb\"])/8:6.2f}%  en {sum(x[k] for x,t in zip(r,T) if not t[\"heb\"])/8:6.2f}%  worst {max(x[k] for x in r):.1f}%')"
