"""Photographs of the pages of text.cjs, as a phone would take them: from the side, in poor light, a little blurred."""
import os; LAB=os.environ.get('SCAN_LAB','scan-lab').rstrip('/')+'/'
import json,sys,numpy as np,cv2; sys.path.insert(0,os.path.join(os.path.dirname(__file__),'..','train')); import shade
from multiprocessing import Pool
W,H=3000,4000
def one(n):
    cv2.setNumThreads(1); r=np.random.default_rng(40+n); p=cv2.imread(f'p{n}.png').astype(np.float32)/255; h,w=p.shape[:2]
    s=shade.Shade.__new__(shade.Shade); s.r=np.random.default_rng(140+n); s.yy,s.xx=np.mgrid[0:256,0:256].astype(np.float32)/256
    while True: # some shadow in every one of them
        l=s.light(); 
        if l.min()<.62*np.percentile(l,90) and l.min()>.06: break
    ink=r.uniform(.03,.15); p=ink+(1-ink)*p; p=p*cv2.resize(l,(w,h),interpolation=cv2.INTER_CUBIC)
    ww=r.uniform(.74,.86)*W; hh=ww*1.414; c=np.array([W/2,H/2]); q=np.array([[-ww/2,-hh/2],[ww/2,-hh/2],[ww/2,hh/2],[-ww/2,hh/2]]); a=np.radians(r.uniform(-7,7)); q=q@np.array([[np.cos(a),np.sin(a)],[-np.sin(a),np.cos(a)]]); lean=r.uniform(0,.14); q[:,0]*=1+lean*q[:,1]/hh*(1 if r.random()<.5 else -1); q*=min(1,.97*W/2/np.abs(q[:,0]).max(),.97*H/2/np.abs(q[:,1]).max()); q+=c
    M=cv2.getPerspectiveTransform(np.float32([[0,0],[w,0],[w,h],[0,h]]),q.astype(np.float32)); im=cv2.warpPerspective(p,M,(W,H),flags=cv2.INTER_AREA,borderValue=(.2,.27,.33))
    im=cv2.GaussianBlur(im,(0,0),r.uniform(.9,1.7)); im=np.clip(im*255+r.normal(0,r.uniform(2,6),im.shape),0,255).astype(np.uint8); im=cv2.imdecode(cv2.imencode('.jpg',im,[1,88])[1],1)
    cv2.imwrite(f's{n}.jpg',im,[1,92]); np.dstack([im[...,::-1],np.full((H,W),255,np.uint8)]).tofile(f's{n}.rgba'); return (q/[W,H]).tolist()
if __name__=='__main__':
    with Pool(2) as p: json.dump(p.map(one,range(16)),open('quads.json','w'))
