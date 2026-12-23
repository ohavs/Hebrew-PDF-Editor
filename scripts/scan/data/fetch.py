import sys, os, urllib.request, numpy as np, cv2
from concurrent.futures import ThreadPoolExecutor
os.makedirs('bg',exist_ok=True); cv2.setNumThreads(1)
def one(u):
    out='bg/'+u.rsplit('/',1)[1]
    if os.path.exists(out): return 0
    for _ in range(3):
        try:
            b=urllib.request.urlopen(u,timeout=30).read(); im=cv2.imdecode(np.frombuffer(b,np.uint8),1); k=720/max(im.shape[:2])
            cv2.imwrite(out,cv2.resize(im,None,fx=k,fy=k,interpolation=cv2.INTER_AREA) if k<1 else im,[1,88]); return 1
        except Exception as e: err=e
    return -1
with ThreadPoolExecutor(24) as p: r=list(p.map(one,open('list.txt').read().split()))
print(sum(x==1 for x in r),'got',sum(x<0 for x in r),'failed')
