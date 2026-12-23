"""How well the page was found: SmartDoc's own measure. The page found is laid on the true page, flat, and
compared by the area they share (IoU); and how far each corner is, in thousandths of the page's diagonal."""
import os; LAB=os.environ.get('SCAN_LAB','scan-lab').rstrip('/')+'/'
import csv, gzip, sys, numpy as np, cv2
R=LAB+'smartdoc/frames/'
def rows():
    out=[]
    for x in csv.DictReader(gzip.open(R+'metadata.csv.gz','rt')):
        q=np.array([[float(x[c+'_x']),float(x[c+'_y'])] for c in ('tl','tr','br','bl')])
        out.append((int(x['bg_id'])+1, R+x['image_path'], q, (float(x['model_width']),float(x['model_height']))))
    return out
def pick(per=150, seed=7):
    all_=rows(); rng=np.random.default_rng(seed); out=[]
    for b in range(1,6):
        mine=[r for r in all_ if r[0]==b]; out+= [mine[i] for i in sorted(rng.choice(len(mine),per,replace=False))]
    return out
def order_like(q, true):
    q=np.asarray(q,float); best=None
    for flip in (q, q[::-1]):
        for k in range(4):
            c=np.roll(flip,k,0); d=np.abs(c-true).sum()
            if best is None or d<best[0]: best=(d,c)
    return best[1]
def score(q, true, size):
    """(iou, mean corner distance per mille of the diagonal)"""
    if q is None: return 0.0, 1000.0
    w,h=size; flat=np.array([[0,0],[w,0],[w,h],[0,h]],np.float32); H=cv2.getPerspectiveTransform(true.astype(np.float32),flat)
    q=order_like(q,true); p=cv2.perspectiveTransform(np.asarray(q,np.float32)[None],H)[0]
    if not np.isfinite(p).all() or np.abs(p).max()>50*max(w,h): return 0.0,1000.0
    hull=cv2.convexHull(p.astype(np.float32)); inter,_=cv2.intersectConvexConvex(hull,flat); a=cv2.contourArea(hull)
    return float(inter/(a+w*h-inter)), float(np.linalg.norm(p-flat,axis=1).mean()/np.hypot(w,h)*1000)
def table(name, res):
    """res: list of (bg, iou, dist, ms)"""
    a=np.array(res,float); line=[name]
    for b in range(1,6):
        m=a[a[:,0]==b]; line.append(f"{m[:,1].mean():.4f}/{(m[:,1]>.95).mean()*100:3.0f}%")
    line.append(f"| all {a[:,1].mean():.4f}  ok(>.95) {(a[:,1]>.95).mean()*100:.1f}%  median corner {np.median(a[:,2]):.2f}‰  p95 {np.percentile(a[:,2],95):.1f}‰  {a[:,3].mean():.0f}ms"); print('  '.join(line),flush=True)
