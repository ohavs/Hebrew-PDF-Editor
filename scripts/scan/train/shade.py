"""Flat pages under all kinds of light. The answer is the light: how a blank white sheet would look there."""
import os; LAB=os.environ.get('SCAN_LAB','scan-lab').rstrip('/')+'/'
import glob, numpy as np, cv2
L=LAB; S=256; G=64
class Shade:
    def __init__(s,seed,split='train'):
        s.r=np.random.default_rng(seed); f=[x for i,x in enumerate(sorted(glob.glob(L+'pages/*.jpg'))) if (i%10==0)==(split!='train')]
        s.pages=[]
        for x in f:
            p=cv2.imread(x); k=560/max(p.shape[:2]); s.pages.append(cv2.resize(p,None,fx=k,fy=k,interpolation=cv2.INTER_AREA))
        s.bg=[x for i,x in enumerate(sorted(glob.glob(L+'oi/bg/*.jpg'))) if (i%10==0)==(split!='train')]
        s.yy,s.xx=np.mgrid[0:S,0:S].astype(np.float32)/S
    def u(s,a,b): return s.r.uniform(a,b)
    def light(s,photo=False):
        r=s.r; X,Y=s.xx,s.yy; one=np.ones((S,S),np.float32)
        a=s.u(0,2*np.pi); d=(X-.5)*np.cos(a)+(Y-.5)*np.sin(a); l=one*(1+s.u(0,.9)*d+s.u(-.8,.4)*d*d)
        if r.random()<.5: # a lamp nearby
            c=r.uniform(-.3,1.3,2); q=(X-c[0])**2+(Y-c[1])**2; l=l*(s.u(.4,1)+s.u(.2,1.2)/(1+q*s.u(1,8)))
        if r.random()<.45: # the paper is not flat
            t=(X if r.random()<.5 else Y); t=t+s.u(-.3,.3)*(Y if r.random()<.5 else X); l=l*(1+s.u(.02,.22)*np.sin(2*np.pi*(t*s.u(.4,2.2)+s.u(0,1))))
        if r.random()<.12: # it was folded in three, or the fold of a book
            for _ in range(r.integers(1,3)):
                p=s.u(0,1); t=(X if r.random()<.5 else Y)-p; l=l*(1-np.sign(s.u(-1,1))*s.u(.03,.35)*np.exp(-np.abs(t)/s.u(.01,.12))*(t>0 if r.random()<.5 else 1))
        tint=np.exp(r.normal(0,.07,3)).astype(np.float32)
        out=l[...,None]*tint
        for _ in range(r.choice([0,1,2],p=[.35,.45,.2])): # shadows: a phone, a hand, an arm, the head above
            m=np.zeros((S,S),np.float32); k=r.random(); c=r.uniform(-.1,1.1,2)*S
            if k<.4:
                w,h=s.u(.15,.5)*S,s.u(.3,1.)*S; b=cv2.boxPoints((tuple(map(float,c)),(w,h),s.u(0,180))); cv2.fillPoly(m,[b.astype(np.int32)],1.)
            elif k<.75:
                p=c.copy(); an=s.u(0,2*np.pi)
                for i in range(r.integers(2,7)): q=p+np.array([np.cos(an),np.sin(an)])*s.u(.1,.4)*S; cv2.line(m,tuple(p.astype(int).tolist()),tuple(q.astype(int).tolist()),1.,int(s.u(.05,.3)*S)); p=q; an+=r.normal(0,.7)
            else:
                n=r.integers(5,12); an=np.sort(r.uniform(0,2*np.pi,n)); rd=r.uniform(.15,.7,n)*S; cv2.fillPoly(m,[np.stack([c[0]+np.cos(an)*rd,c[1]+np.sin(an)*rd],1).astype(np.int32)],1.)
            m=cv2.GaussianBlur(m,(0,0),s.u(.6,4) if r.random()<.45 else s.u(3,22)); dark=s.u(.15,.72); cool=np.exp(np.array([1,0,-1])*r.normal(0,.05)).astype(np.float32); out=out*(1-dark*m[...,None])*(1+(cool-1)*m[...,None])
        out=out/np.percentile(out,85)*s.u(.45,1.12); return np.clip(np.power(np.clip(out,1e-3,None),s.u(.65,1.35)),.02,1.0)
    def __call__(s):
        r=s.r; p=s.pages[r.integers(len(s.pages))]; h,w=p.shape[:2]
        # where it was cut is never exact
        q=np.float32([[0,0],[w,0],[w,h],[0,h]])+r.normal(0,.004,(4,2)).astype(np.float32)*[w,h]
        if r.random()<.1: z=s.u(.3,.8); x0,y0=s.u(0,w*(1-z)),s.u(0,h*(1-z)); q=np.float32([[x0,y0],[x0+w*z,y0],[x0+w*z,y0+h*z],[x0,y0+h*z]])
        M=cv2.getPerspectiveTransform(q.astype(np.float32),np.float32([[0,0],[2*S,0],[2*S,2*S],[0,2*S]])); im=cv2.warpPerspective(p,M,(2*S,2*S),flags=cv2.INTER_LINEAR,borderValue=tuple(float(v) for v in r.uniform(0,255,3)))
        im=cv2.resize(im,(S,S),interpolation=cv2.INTER_AREA).astype(np.float32)/255
        k=int(r.integers(4)); im=np.rot90(im,k).copy()
        ink=s.u(0,.22); im=ink+(1-ink)*im if r.random()<.7 else im  # print is never quite black
        l=s.light(); x=im*l
        if r.random()<.15: # shine
            c=r.uniform(0,1,2); sg=s.u(.03,.15); g=s.u(.1,.6)*np.exp(-((s.xx-c[0])**2+(s.yy-c[1])**2)/(2*sg*sg)); x=x+g[...,None]; l=l+g[...,None]
        x=np.clip(x,0,1); l=np.clip(l,0,1)
        if r.random()<.4: x=cv2.GaussianBlur(x,(0,0),s.u(.3,1.1))
        x=np.clip(x*255+r.normal(0,s.u(0,5),x.shape),0,255).astype(np.uint8)
        if r.random()<.3: x=cv2.imdecode(cv2.imencode('.jpg',x,[1,int(r.integers(45,92))])[1],1)
        return x,(cv2.resize(l,(G,G),interpolation=cv2.INTER_AREA).transpose(2,0,1)*255).astype(np.uint8)
if __name__=='__main__':
    import time; cv2.setNumThreads(1); s=Shade(4); t=time.time(); o=[s() for _ in range(40)]; print((time.time()-t)/40*1000,'ms')
    W=np.vstack([np.hstack([np.vstack([o[r_*12+c][0],cv2.resize(o[r_*12+c][1].transpose(1,2,0),(256,256))]) for c in range(12)]) for r_ in range(3)]); cv2.imwrite('/tmp/shade.jpg',cv2.resize(W,None,fx=.6,fy=.6,interpolation=3))
