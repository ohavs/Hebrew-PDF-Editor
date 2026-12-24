"""Real photographs cut so that part of the page is out of them: cut.py <weights> <per background> <seed> [show]
Compared is what can be seen: how much of the page is lost, and how much that is not page is taken."""
import os,sys,subprocess,struct,json,cv2,numpy as np; from multiprocessing import Pool; from score import *
HERE=os.path.dirname(os.path.abspath(__file__)); W=sys.argv[1]; per=int(sys.argv[2]); seed=int(sys.argv[3])
def init():
    global P; cv2.setNumThreads(1); P=subprocess.Popen(['node','--no-warnings','--import',HERE+'/ts.mjs',HERE+'/app.mjs',W],stdin=subprocess.PIPE,stdout=subprocess.PIPE)
def common(a,b): v,p=cv2.intersectConvexConvex(cv2.convexHull(np.float32(a)),cv2.convexHull(np.float32(b))); return v,p
def one(a):
    n,r=a; g=np.random.default_rng(seed*10000+n); im=cv2.imread(r[1]); H,w=im.shape[:2]; q=r[2]; lo,hi=q.min(0),q.max(0); c0=(lo+hi)/2
    for _ in range(200):
        asp=g.choice([3/4,4/3,9/16]); fill=g.uniform(1.0,2.2); cw=max((hi-lo)[0],(hi-lo)[1]*asp)/fill; ch=cw/asp; c=c0+g.uniform(-.35,.35,2)*(hi-lo); x,y=int(c[0]-cw/2),int(c[1]-ch/2); cw,ch=int(cw),int(ch)
        if x<0 or y<0 or x+cw>w or y+ch>H: continue
        t=q-[x,y]; F=np.float32([[0,0],[cw,0],[cw,ch],[0,ch]]); v,_=common(t,F); out=np.maximum(0,np.maximum(-t,t-[cw,ch])).max(1)/max(cw,ch)
        if v>.35*cw*ch and out.max()>.04: break
    else: return None
    k=1200/max(cw,ch); s=cv2.resize(im[y:y+ch,x:x+cw],None,fx=k,fy=k,interpolation=cv2.INTER_CUBIC); t=t*k; h2,w2=s.shape[:2]; F=np.float32([[0,0],[w2,0],[w2,h2],[0,h2]])
    P.stdin.write(struct.pack('<II',w2,h2)+cv2.cvtColor(s,cv2.COLOR_BGR2RGBA).tobytes()); P.stdin.flush(); a=json.loads(P.stdout.readline()); f=F if a['quad'] is None or not a['use'] else np.array(a['quad'])*[w2,h2]
    z=600/max(w2,h2); size=(int(h2*z),int(w2*z)) # counted in dots: the exact way goes wrong where two outlines share a side
    def dots(c): m=np.zeros(size,np.uint8); cv2.fillConvexPoly(m,np.int32(np.round(cv2.convexHull(np.float32(c))[:,0]*z*16)),1,shift=4); return m>0
    lean=np.nan
    if a['use']: # how far the lines of the page are from straight in what comes out
        Ht=cv2.getPerspectiveTransform(np.float32([[0,0],[1,0],[1,1],[0,1]]),np.float32(t)); ra=a['ratio']; Ho=cv2.getPerspectiveTransform(np.float32(f),np.float32([[0,0],[ra,0],[ra,1],[0,1]])); M=Ho@Ht
        go=lambda H,q: (lambda z: z[:2]/z[2])(H@np.array([*q,1.0])); all_=[]
        for uv in g.uniform(0,1,(300,2)):
            pt=go(Ht,uv)
            if 0<=pt[0]<=w2 and 0<=pt[1]<=h2:
                for d in ((1e-3,0),(0,1e-3)): v_=go(M,uv+np.array(d))-go(M,uv); an=np.degrees(np.arctan2(v_[1],v_[0]))%90; all_.append(min(an,90-an))
        lean=np.percentile(all_,90) if all_ else np.nan
    A,B=dots(t),dots(f); v,u,b=A.sum(),B.sum(),(A&B).sum(); pic=None
    if len(sys.argv)>4:
        cv2.polylines(s,[np.int32(t)],True,(0,220,0),6); cv2.polylines(s,[np.int32(f)],True,(0,0,255) if a['use'] else (255,0,255),4); kk=260/max(w2,h2); z=np.full((260,260,3),40,np.uint8); m=cv2.resize(s,None,fx=kk,fy=kk,interpolation=cv2.INTER_AREA)[:260,:260]; z[:m.shape[0],:m.shape[1]]=m; cv2.putText(z,f"{1-b/v:.2f} {a['sure']:.2f}",(4,254),0,.6,(0,255,255),2); pic=z
    return r[0],b/(v+u-b),1-b/v,a['sure'],sum(out>.02),pic,v/A.size,0 if a['quad'] is None else a['sure'],lean
if __name__=='__main__':
    with Pool(4,init) as p: o=[x for x in p.map(one,list(enumerate(pick(per,seed))),chunksize=4) if x]
    a=np.array([x[:5] for x in o],float); print(len(a),'by background, share in common:','  '.join(f"{a[a[:,0]==b][:,1].mean():.3f}" for b in range(1,6)),f"| all {a[:,1].mean():.3f}, >.95 {(a[:,1]>.95).mean()*100:.1f}% | lost: more than 2% of the page {(a[:,2]>.02).mean()*100:.1f}%, 5% {(a[:,2]>.05).mean()*100:.1f}%, 10% {(a[:,2]>.1).mean()*100:.1f}% | sure p10 50 90",np.percentile(a[:,3],[10,50,90]).round(2))
    L=np.array([x[8] for x in o]); L=L[~np.isnan(L)]; print(f'cut out: {len(L)/len(o)*100:.0f}% of them; lines lean by (degrees) median {np.median(L):.2f}, p75 {np.percentile(L,75):.2f}, p90 {np.percentile(L,90):.2f}; more than 3: {(L>3).mean()*100:.0f}%')
    if len(sys.argv)>4: b=[x[5] for x in sorted(o,key=lambda x:-x[2])[:40]]; cv2.imwrite('/tmp/cut.jpg',np.vstack([np.hstack(b[j:j+8]) for j in range(0,40,8)]))
