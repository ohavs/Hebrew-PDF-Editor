"""The documents as a phone and as an office scanner give them, the first through the app's own cleaning: photographs.py <folder>"""
import sys,os,json,subprocess,numpy as np,cv2; HERE=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,HERE+'/../scan/train'); import shade; from multiprocessing import Pool
D=sys.argv[1]; W,H=3000,4000
def one(n):
    cv2.setNumThreads(1); r=np.random.default_rng(40+n); p=cv2.imread(f'{D}/p{n}.png').astype(np.float32)/255; h,w=p.shape[:2]
    # as an office scanner gives it: 200 dots to an inch, a little turned, a little grey
    M=cv2.getRotationMatrix2D((827,1170),r.uniform(-.6,.6),1); q=cv2.warpAffine(cv2.resize(p,(1654,2339),interpolation=cv2.INTER_AREA),M,(1654,2339),borderValue=(1,1,1)); q=cv2.GaussianBlur(q,(0,0),.6)*r.uniform(.9,1)*255+r.normal(0,3,(2339,1654,3)); cv2.imwrite(f'{D}/office{n}.jpg',np.clip(q,0,255).astype(np.uint8),[1,75])
    s=shade.Shade.__new__(shade.Shade); s.r=np.random.default_rng(140+n); s.yy,s.xx=np.mgrid[0:256,0:256].astype(np.float32)/256
    while True:
        l=s.light()
        if l.min()<.62*np.percentile(l,90) and l.min()>.06: break
    ink=r.uniform(.03,.15); p=ink+(1-ink)*p; p=p*cv2.resize(l,(w,h),interpolation=cv2.INTER_CUBIC)
    ww=r.uniform(.74,.86)*W; hh=ww*1.414; c=np.array([W/2,H/2]); q=np.array([[-ww/2,-hh/2],[ww/2,-hh/2],[ww/2,hh/2],[-ww/2,hh/2]]); a=np.radians(r.uniform(-7,7)); q=q@np.array([[np.cos(a),np.sin(a)],[-np.sin(a),np.cos(a)]]); lean=r.uniform(0,.14); q[:,0]*=1+lean*q[:,1]/hh; q=q*.96+c
    M=cv2.getPerspectiveTransform(np.float32([[0,0],[w,0],[w,h],[0,h]]),q.astype(np.float32)); im=cv2.warpPerspective(p,M,(W,H),flags=cv2.INTER_AREA,borderValue=(.2,.27,.33))
    im=cv2.GaussianBlur(im,(0,0),r.uniform(.9,1.7)); im=np.clip(im*255+r.normal(0,r.uniform(2,6),im.shape),0,255).astype(np.uint8); im=cv2.imdecode(cv2.imencode('.jpg',im,[1,88])[1],1)
    f=f'{D}/s{n}.rgba'; np.dstack([im[...,::-1],np.full((H,W),255,np.uint8)]).tofile(f)
    a,b=map(int,subprocess.run(['node','--no-warnings','--import',HERE+'/ts.mjs',HERE+'/flat.mjs',f,json.dumps((q/[W,H]).tolist()),f+'.o'],capture_output=True,text=True,check=True).stdout.split()); o=np.fromfile(f+'.o',np.uint8).reshape(b,a,4); cv2.imwrite(f'{D}/phone{n}.jpg',cv2.cvtColor(o,cv2.COLOR_RGBA2BGR),[1,82]); os.remove(f); os.remove(f+'.o'); return a,b
if __name__=='__main__':
    N=len(json.load(open(f'{D}/truth.json')))
    with Pool(4) as p: print(p.map(one,range(N),chunksize=1)[:4])
