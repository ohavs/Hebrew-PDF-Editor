"""Large photographs of sheets that are not flat, with where their border really is."""
import os; LAB=os.environ.get('SCAN_LAB','scan-lab').rstrip('/')+'/'
import sys,json,numpy as np,cv2; sys.path.insert(0,os.path.join(os.path.dirname(__file__),'..','train')); from synth import *
from multiprocessing import Pool
def one(k):
    cv2.setNumThreads(1); s=Synth.__new__(Synth); s.hard=False; s.r=np.random.default_rng(7000+k); s.pages,s.bg,s.obj=load(); cut=lambda a:[x for i,x in enumerate(a) if i%10==0]; s.pages,s.bg=cut(s.pages),cut(s.bg); s.cache={}; r=s.r
    t=cv2.imread(s.pages[r.integers(len(s.pages))]); w,h=(1200,1600)
    while True:
        q,at=s.pose(t.shape[1]/t.shape[0],w,h)
        if q is not None and q.min()>20 and q[:,0].max()<w-20 and q[:,1].max()<h-20 and cv2.contourArea(q.astype(np.float32))>.3*w*h: break
    curl=None if k%3==0 else (abs(r.normal(0,.03))+.006,int(r.integers(2)),s.u(0,6.28),s.u(.3,1.1))
    im=s.surface(w,h); f=1600/max(t.shape[:2]); t=cv2.resize(t,None,fx=f,fy=f,interpolation=cv2.INTER_CUBIC if f>1 else cv2.INTER_AREA); _,lines=s.lay(im,t,q,at,w,h,curl); im=cv2.GaussianBlur(im,(0,0),1.); im=np.clip(im+r.normal(0,4,im.shape),0,255).astype(np.uint8)
    lines=np.array(lines); cv2.imwrite(f'b{k}.jpg',im,[1,90]); np.dstack([im[...,::-1],np.full((h,w),255,np.uint8)]).tofile(f'b{k}.rgba')
    chord=[]; 
    for l in lines: u=l[-1]-l[0]; n=np.array([-u[1],u[0]])/np.linalg.norm(u); chord.append(float(np.abs((l-l[0])@n).max()))
    return dict(k=k,lines=lines.tolist(),curl=curl is not None,bow=chord)
if __name__=='__main__':
    with Pool(2) as p: o=p.map(one,range(48)); json.dump(o,open('truth.json','w'))
    b=np.array([x['bow'] for x in o if x['curl']]); print('bow of the sides, px: median',np.median(b),'p90',np.percentile(b,90))
    I=[cv2.resize(cv2.imread(f'b{k}.jpg'),(225,300),interpolation=cv2.INTER_AREA) for k in range(16)]; cv2.imwrite('/tmp/dev/bend.png',np.vstack([np.hstack(I[:8]),np.hstack(I[8:])]))
