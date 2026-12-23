import csv, io, os, sys, zipfile, urllib.request, numpy as np, cv2, random
from concurrent.futures import ThreadPoolExecutor
names={l[0]:l[1] for l in csv.reader(open('oidv7-class-descriptions.csv',encoding='utf-8'))}
want={'Coffee cup','Camera','Mobile phone','Orange (fruit)','Apple','Coin','Laptop','Computer keyboard','Spoon','Pen','Mug','Watch','Computer mouse','Ruler','Remote control','Pencil case','Book','Box','Bottle','Corded phone'}
rows=[r for r in csv.DictReader(open('validation-annotations-object-segmentation.csv')) if names.get(r['LabelName']) in want]
zips={}
def z(c): return c, zipfile.ZipFile(io.BytesIO(urllib.request.urlopen(f'https://storage.googleapis.com/openimages/v5/validation-masks/validation-masks-{c}.zip',timeout=60).read()))
with ThreadPoolExecutor(8) as p: zips=dict(p.map(z,'0123456789abcdef'))
masks={r['MaskPath']:zips[r['MaskPath'][0]].read(r['MaskPath']) for r in rows}
os.makedirs('obj',exist_ok=True); cv2.setNumThreads(1)
by={}
for r in rows: by.setdefault(r['ImageID'],[]).append(r)
def one(i):
    n=0
    try: im=cv2.imdecode(np.frombuffer(urllib.request.urlopen(f'https://s3.amazonaws.com/open-images-dataset/validation/{i}.jpg',timeout=30).read(),np.uint8),1)
    except Exception: return 0
    for k,r in enumerate(by[i]):
        m=cv2.resize(cv2.imdecode(np.frombuffer(masks[r['MaskPath']],np.uint8),0),(im.shape[1],im.shape[0]),interpolation=cv2.INTER_LINEAR)
        ys,xs=np.where(m>127)
        if len(ys)<6000: continue
        y0,y1,x0,x1=ys.min(),ys.max()+1,xs.min(),xs.max()+1; c=np.dstack([im[y0:y1,x0:x1],cv2.erode(cv2.GaussianBlur(m[y0:y1,x0:x1],(5,5),0),np.ones((3,3)))]); s=min(1,300/max(c.shape[:2]))
        cv2.imwrite(f'obj/{i}_{k}.png',cv2.resize(c,None,fx=s,fy=s,interpolation=cv2.INTER_AREA)); n+=1
    return n
with ThreadPoolExecutor(16) as p: print(sum(p.map(one,by)),'objects')
