"""scans.py <folder of documents.cjs> <work folder>: the documents as an office scanner and as a phone give them,
read by the app's own reader. Makes <work folder>/office and /phone, each like the folder it began with: d0.pdf…, truth.json
Needs SCAN_LAB, as scripts/read/photographs.py does"""
import json, os, re, shutil, struct, subprocess, sys
from multiprocessing import Pool

import cv2
import numpy as np
import pymupdf

HERE = os.path.dirname(os.path.abspath(__file__))
NODE = ['node', '--no-warnings', '--import', HERE + '/../read/ts.mjs']


def init():
    global P
    cv2.setNumThreads(1)
    P = subprocess.Popen(NODE + [HERE + '/../read/read.mjs'], stdin=subprocess.PIPE, stdout=subprocess.PIPE)


def read(jpg):
    im = cv2.imread(jpg)
    h, w = im.shape[:2]
    P.stdin.write(struct.pack('<II', w, h) + cv2.cvtColor(im, cv2.COLOR_BGR2RGBA).tobytes())
    P.stdin.flush()
    out = json.loads(P.stdout.readline())
    return dict(jpg=jpg, w=595.276, h=595.276 * h / w, lines=[dict(rtl=l['rtl'], words=[dict(x, x0=x['x0'] / w, x1=x['x1'] / w, y0=x['y0'] / h, y1=x['y1'] / h) for x in l['words']]) for l in out['lines']])


if __name__ == '__main__':
    src, to = sys.argv[1:3]
    truth = json.load(open(f'{src}/truth.json'))
    os.makedirs(to, exist_ok=True)
    of = [n for n in range(len(truth)) for _ in pymupdf.open(f'{src}/d{n}.pdf')]
    # The pictures stay, so that another way of reading can be tried on them
    if not os.path.exists(f'{to}/phone{len(of) - 1}.jpg'):
        k = 0
        for n in range(len(truth)):
            for page in pymupdf.open(f'{src}/d{n}.pdf'):
                page.get_pixmap(dpi=300).save(f'{to}/p{k}.png')
                k += 1
        # photographs.py goes by how many there are
        json.dump(of, open(f'{to}/truth.json', 'w'))
        subprocess.run([sys.executable, HERE + '/../read/photographs.py', to], check=True, stdout=subprocess.DEVNULL)
    for kind in ('office', 'phone'):
        os.makedirs(f'{to}/{kind}', exist_ok=True)
        with Pool(4, init) as p:
            pages = p.map(read, [f'{to}/{kind}{k}.jpg' for k in range(len(of))], chunksize=1)
        for n in range(len(truth)):
            json.dump([p for p, d in zip(pages, of) if d == n], open(f'{to}/{kind}/d{n}.json', 'w'))
        shutil.copy(f'{src}/truth.json', f'{to}/{kind}/truth.json')
        subprocess.run(NODE + [HERE + '/scanned.ts', f'{to}/{kind}'], check=True)
    for f in os.listdir(to):
        if re.match(r'p\d+\.png|s\d+\.rgba', f):
            os.remove(f'{to}/{f}')
