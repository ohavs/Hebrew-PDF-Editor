"""Photographs of pages that never were: a page in space, on some surface, under some light, with things over it.
Gives a square picture (256) with what is to be found in it, on a grid of 64: the page, its border, its corners."""
import os; LAB=os.environ.get('SCAN_LAB','scan-lab').rstrip('/')+'/'
import glob, os, numpy as np, cv2
L=LAB; S=256; G=64; V=320
def load():
    pages=sorted(glob.glob(L+'pages/*.jpg'))
    bg=sorted(glob.glob(L+'oi/bg/*.jpg')); obj=sorted(glob.glob(L+'oi/obj/*.png'))
    return pages,bg,obj
class Synth:
    def __init__(s, seed, split='train', hard=False, near=False, cut=False):
        s.cut=cut # larger than the picture, or partly out of it
        s.hard=hard; s.near=near # near: as the second look sees it, cut out around the page
        s.r=np.random.default_rng(seed); s.pages,s.bg,s.obj=load()
        cut=lambda a,k:[x for i,x in enumerate(a) if (i%10==0)==(split!='train')]
        s.pages,s.bg,s.obj=cut(s.pages,0),cut(s.bg,0),cut(s.obj,0); s.cache={}
        s.mip=[]; s.ratio=[]
        for f in s.pages: p=cv2.imread(f); s.ratio.append(p.shape[1]/p.shape[0]); s.mip.append([cv2.resize(p,None,fx=k/max(p.shape[:2]),fy=k/max(p.shape[:2]),interpolation=cv2.INTER_AREA) for k in (150,230,340)])
    def u(s,a,b): return s.r.uniform(a,b)
    def surface(s,w,h):
        r=s.r; t=r.random()
        if t<.62:
            k=r.integers(len(s.bg)); im=s.cache.get(k)
            if im is None:
                im=cv2.imread(s.bg[k])
                if len(s.cache)>500: s.cache.pop(next(iter(s.cache)))
                s.cache[k]=im
            H,W=im.shape[:2]; z=s.u(.18,1)**1.0; cw=int(min(W,H*w/h)*z); ch=int(cw*h/w); x=r.integers(0,max(1,W-cw)); y=r.integers(0,max(1,H-ch))
            c=im[y:y+max(8,ch),x:x+max(8,cw)]; c=cv2.resize(c,(w,h),interpolation=cv2.INTER_AREA if cw>w else cv2.INTER_LINEAR)
            if r.random()<.5: c=c[:,::-1]
            out=c.astype(np.float32)
            if r.random()<(.45 if s.hard else .25): # a pale surface that still has its grain
                m=out.mean((0,1)); out=(out-m)*s.u(.1,.4)+np.float32([s.u(170,245)]*3)+r.uniform(-14,14,3).astype(np.float32)
        else:
            base=np.float32([s.u(175,250)]*3)+r.uniform(-16,16,3).astype(np.float32) if t<.85 else r.uniform(5,250,3).astype(np.float32)
            out=np.ones((h,w,3),np.float32)*base; g=r.normal(0,1,(h//s.r.integers(1,9)+2,w//s.r.integers(1,30)+2)).astype(np.float32); out+=cv2.resize(g,(w,h),interpolation=cv2.INTER_CUBIC)[...,None]*s.u(0,7)
            if r.random()<.35: # the end of the table
                a=s.u(0,2*np.pi); d=s.u(.25,.6)*max(w,h); yy,xx=np.mgrid[0:h,0:w]; side=((xx-w/2)*np.cos(a)+(yy-h/2)*np.sin(a))>d; out[side]=out[side]*0+r.uniform(0,255,3).astype(np.float32)
        return out
    def pose(s,ratio,w,h,like=None):
        """The four corners in the picture, and what carries a point of the page (u, v, height) there."""
        r=s.r; near=r.random()*(.6 if s.near else 1)
        for _ in range(60):
            f=s.u(.75,1.5)*max(w,h); tilt=np.deg2rad(abs(r.normal(0,22))); turn=s.u(0,2*np.pi)
            roll=(r.choice([0,.5,1,1.5],p=[.62,.17,.06,.15])*np.pi+r.normal(0,.12 if r.random()<.75 else .5))
            c,k=np.cos(turn),np.sin(turn); axis=np.array([c,k,0]); K=np.array([[0,-axis[2],axis[1]],[axis[2],0,-axis[0]],[-axis[1],axis[0],0]]); R=np.eye(3)+np.sin(tilt)*K+(1-np.cos(tilt))*K@K
            Z=np.array([[np.cos(roll),-np.sin(roll),0],[np.sin(roll),np.cos(roll),0],[0,0,1]]); R=R@Z
            size=np.array([ratio,1.0])/np.hypot(ratio,1)
            fill=s.u(.78,1.18) if near<.6 else s.u(.38,.85)
            if s.cut: fill=s.u(.95,2.3)
            # as far as makes it that part of the picture
            flat=np.abs((R@np.array([[a*size[0]/2,b*size[1]/2,0] for a in (-1,1) for b in (-1,1)]).T)[:2]).max(1)*2
            dist=f*max(flat[0]/w,flat[1]/h)/fill
            off=np.array([r.normal(0,.05)*w,r.normal(0,.05)*h])+(np.array([s.u(-.2,.2)*w,s.u(-.2,.2)*h]) if near>=.6 or s.cut else 0)
            def at(U,Vv,H=0.0,R=R,f=f,dist=dist,off=off,size=size):
                P=np.stack([(U-.5)*size[0],(Vv-.5)*size[1],np.zeros_like(U)+H]); q=R.reshape(3,3)@P.reshape(3,-1); z=q[2]+dist
                return (f*q[0]/z+w/2+off[0]).reshape(np.shape(U)),(f*q[1]/z+h/2+off[1]).reshape(np.shape(U))
            if dist<(.3 if s.cut else .75): continue
            x,y=at(np.array([0,1,1,0.]),np.array([0,0,1,1.])); q=np.stack([x,y],1)
            out=np.maximum(0,np.maximum(-q,q-[w,h])).max(1)/max(w,h)
            if s.cut:
                seen=cv2.intersectConvexConvex(q.astype(np.float32),np.float32([[0,0],[w,0],[w,h],[0,h]]))[0]
                if out.max()>.04 and seen>.3*w*h: return q,at
                continue
            if out.max()<.09 and (out>0).sum()<=2 and cv2.contourArea(q.astype(np.float32))>.06*w*h: return q,at
        return None,None
    def lay(s,scene,tex,q,at,w,h,curl,round_=0):
        """Puts a page into the scene. Gives where it is seen, and its border as lines."""
        H=cv2.getPerspectiveTransform(q.astype(np.float32),np.float32([[0,0],[1,0],[1,1],[0,1]]))
        yy,xx=np.mgrid[0:h,0:w].astype(np.float32); dx=dy=0
        def back(px,py):
            d=H[2,0]*px+H[2,1]*py+H[2,2]; return (H[0,0]*px+H[0,1]*py+H[0,2])/d,(H[1,0]*px+H[1,1]*py+H[1,2])/d
        U,W_=back(xx,yy); edge=np.linspace(0,1,25); sides=[(edge,edge*0),(edge*0+1,edge),(edge[::-1],edge*0+1),(edge*0,edge[::-1])]
        if curl:
            up,axis,phase,freq=curl
            def hgt(a,b): t=(a if axis==0 else b); return -np.abs(up)*(1-np.cos(2*np.pi*freq*np.clip(t,-.2,1.2)+phase))/2
            for _ in range(3):
                u_,v_=np.clip(U,-.3,1.3),np.clip(W_,-.3,1.3); x1,y1=at(u_,v_,hgt(u_,v_)); x0,y0=at(u_,v_,0.0); U,W_=back(xx-(x1-x0).astype(np.float32),yy-(y1-y0).astype(np.float32))
            lines=[np.stack(at(a,b,hgt(a,b)),1) for a,b in sides]
        else: lines=[np.stack(at(a,b),1) for a,b in sides] if at else []
        U,W_=U.astype(np.float32),W_.astype(np.float32); th,tw=tex.shape[:2]
        m=np.minimum(np.minimum(U,1-U)*tw,np.minimum(W_,1-W_)*th)
        if round_:
            ax=np.maximum(0,round_-np.minimum(U,1-U)*tw); ay=np.maximum(0,round_-np.minimum(W_,1-W_)*th); m=np.where((ax>0)&(ay>0),round_-np.hypot(ax,ay),m)
        k=max(1e-3,np.sqrt(abs(cv2.contourArea(q.astype(np.float32)))/(tw*th))); a=np.clip(m*k+.5,0,1)
        p=cv2.remap(tex,U*tw-.5,W_*th-.5,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
        if curl: # the light falls differently where it rises
            t=(U if curl[1]==0 else W_); p*=(1+s.u(-.9,.9)*abs(curl[0])*4*np.sin(2*np.pi*curl[3]*np.clip(t,0,1)+curl[2]))[...,None].astype(np.float32)
        if s.r.random()<(.55 if s.hard else .8): # what it casts on the table
            g=s.u(.6,6); o=s.r.normal(0,3,2); sh=cv2.warpAffine(a,np.float32([[1,0,o[0]],[0,1,o[1]]]),(w,h)); sh=cv2.GaussianBlur(sh,(0,0),g); scene*=(1-s.u(.03,.25 if s.hard else .5)*sh)[...,None]
        a3=a[...,None]; scene[:]=scene*(1-a3)+p*a3
        return a,lines
    def page(s,w,h,main=True):
        r=s.r; i=r.integers(len(s.mip)); q,at=s.pose(s.ratio[i],w,h)
        if q is None: return None
        long=max(np.linalg.norm(q[0]-q[1]),np.linalg.norm(q[1]-q[2])); t=s.mip[i][0 if long<170 else 1 if long<260 else 2]
        if long>380: p=cv2.imread(s.pages[i]); k=min(1,long/max(p.shape[:2])); t=cv2.resize(p,None,fx=k,fy=k,interpolation=cv2.INTER_AREA)
        rnd=0
        if r.random()<.1: t=cv2.resize(t[:int(t.shape[1]*.63)],(t.shape[1],int(t.shape[1]*.63))) if t.shape[0]>t.shape[1]*.63 else t; q,at=s.pose(t.shape[1]/t.shape[0],w,h); rnd=t.shape[1]*s.u(.02,.05)
        if q is None: return None
        if s.cut and r.random()<.35: # coloured paper
            t=np.clip(t.astype(np.float32)*np.float32([[120,225,250],[190,190,250],[235,215,170],[150,190,215],[195,235,200]][r.integers(5)])/255*s.u(.9,1.1),0,255).astype(np.uint8)
        curl=(abs(r.normal(0,.035)),int(r.integers(2)),s.u(0,6.28),s.u(.3,1.1)) if r.random()<.45 else None
        return t,q,at,curl,rnd
    def __call__(s):
        r=s.r; asp=r.choice([3/4,4/3,9/16,16/9,1.0],p=[.42,.18,.16,.2,.04]); big=V+100*s.near; w,h=(int(big*asp),big) if asp<1 else (big,int(big/asp))
        im=s.surface(w,h); none=not s.near and r.random()<.07; mask=np.zeros((h,w),np.float32); lines=[]
        if not none:
            got=s.page(w,h)
            if got is None: return s()
            t,q,at,curl,rnd=got; mid=q.mean(0)
            if r.random()<(.75 if s.near else .68 if s.hard else .3): # other sheets under it
                for _ in range(r.integers(1,4)):
                    o=t if s.hard and r.random()<.35 else s.mip[r.integers(len(s.mip))][1]; a=r.normal(0,.12 if r.random()<(.35 if s.near else .6) or not s.hard else .05); R=np.array([[np.cos(a),-np.sin(a)],[np.sin(a),np.cos(a)]]); d=r.normal(0,.07*max(w,h),2)*((1 if r.random()<.7 else 5) if not s.hard else r.choice([.35,1,5],p=[.65,.28,.07] if s.near else [.5,.3,.2]))
                    s.lay(im,o,((q-mid)*(s.u(.96,1.05) if s.near and r.random()<.7 else s.u(.9,1.08))@R.T+mid+d),None,w,h,None)
            mask,lines=s.lay(im,t,q,at,w,h,curl,rnd)
            if r.random()<.12: # a crease or a fold
                a,b=r.uniform(0,1,2),r.uniform(0,1,2); c=np.zeros((h,w),np.float32); pa,pb=q[0]+(q[1]-q[0])*a[0]+(q[3]-q[0])*a[1],q[0]+(q[1]-q[0])*b[0]+(q[3]-q[0])*b[1]; cv2.line(c,tuple(int(v) for v in pa),tuple(int(v) for v in pb),1.0,1,cv2.LINE_AA); im*=(1-.25*cv2.GaussianBlur(c,(0,0),1)*mask)[...,None]
        if r.random()<(.65 if s.hard else .4): # things lying about
            for _ in range(r.integers(1,6 if s.hard else 4)):
                o=cv2.imread(s.obj[r.integers(len(s.obj))],-1); k=s.u(.12,.5)*max(w,h)/max(o.shape[:2]); M=cv2.getRotationMatrix2D((o.shape[1]/2,o.shape[0]/2),s.u(0,360),k); c=r.uniform(0,1,2)*[w,h]; M[:,2]+=c-np.array(o.shape[1::-1])/2
                p=cv2.warpAffine(o,M,(w,h),flags=cv2.INTER_AREA); a=p[...,3:].astype(np.float32)/255
                if not none and (a[...,0]*mask).sum()>.3*mask.sum(): continue
                sh=cv2.GaussianBlur(a[...,0],(0,0),s.u(1,6)); im*=(1-s.u(0,.4)*sh)[...,None]; im[:]=im*(1-a)+p[...,:3]*a
        if r.random()<.25 and not none: # the fingers that hold it
            skin=np.float32(r.choice([[150,175,225],[120,150,205],[90,120,175],[60,85,130],[45,60,90]]))*s.u(.8,1.1); e=r.integers(4)
            for _ in range(r.integers(1,4)):
                t0=s.u(.1,.9); p0=q[e]+(q[(e+1)%4]-q[e])*t0; inw=mid-p0; inw/=np.linalg.norm(inw)+1e-6; tip=p0+inw*s.u(.02,.13)*max(w,h); root=p0-inw*max(w,h)*s.u(.4,.9)+r.normal(0,15,2); wd=int(s.u(.05,.1)*max(w,h)); a=np.zeros((h,w),np.uint8); cv2.line(a,tuple(int(v) for v in tip),tuple(int(v) for v in root),255,max(3,wd),cv2.LINE_AA)
                a=cv2.GaussianBlur(a.astype(np.float32)/255,(0,0),.7); rd=cv2.GaussianBlur(a,(0,0),wd/3.0); im*=(1-.25*cv2.GaussianBlur(a,(0,0),4))[...,None]; im[:]=im*(1-a[...,None])+(skin*(.55+.5*rd[...,None]))*a[...,None]
        if r.random()<(.38 if s.hard else .12): # a cable
            n=np.cumsum(r.normal(0,1,(9,2)),0); n=(n-n.min(0))/(np.ptp(n,axis=0)+1e-6)*[w*1.3,h*1.3]-[w*.15,h*.15]; t_=np.linspace(0,8,120); pts=np.stack([np.interp(t_,range(9),n[:,k]) for k in (0,1)],1); pts=cv2.blur(pts.astype(np.float32),(1,15)); cv2.polylines(im,[pts.astype(np.int32)],False,tuple(float(v) for v in r.uniform(0,60,3)) if r.random()<.7 else (235.,235.,235.),int(r.integers(1,5)),cv2.LINE_AA)
        # light
        yy,xx=np.mgrid[0:h,0:w].astype(np.float32); a=s.u(0,2*np.pi); g=((xx/w-.5)*np.cos(a)+(yy/h-.5)*np.sin(a)); im*=(1+s.u(0,.7)*g)[...,None]
        if r.random()<.4: # a shadow of whoever takes the picture
            n=r.integers(3,7); c=r.uniform(-.2,1.2,2)*[w,h]; ang=np.sort(r.uniform(0,2*np.pi,n)); rad=r.uniform(.15,.8,n)*max(w,h); pts=np.stack([c[0]+np.cos(ang)*rad,c[1]+np.sin(ang)*rad],1).astype(np.int32); m=np.zeros((h,w),np.float32); cv2.fillPoly(m,[pts],1.0); m=cv2.GaussianBlur(m,(0,0),s.u(1,22)); im*=(1-s.u(.15,.65)*m)[...,None]
        if r.random()<.2: # a lamp that shines back
            c=r.uniform(0,1,2)*[w,h]; sg=s.u(.04,.25)*max(w,h); im+=(s.u(40,200)*np.exp(-((xx-c[0])**2+(yy-c[1])**2)/(2*sg*sg)))[...,None]
        im*=np.float32(np.exp(r.normal(0,.09,3)))*s.u(.55,1.25)
        if r.random()<.5: g=s.u(.7,1.5); im=255*np.power(np.clip(im,0,255)/255,g)
        t=r.random()
        if t<.35: im=cv2.GaussianBlur(im,(0,0),s.u(.3,1.6))
        elif t<.5:
            n=int(r.integers(3,9)); k=np.zeros((n,n),np.float32); a=s.u(0,np.pi); c=(n-1)/2; cv2.line(k,(int(round(c-np.cos(a)*c)),int(round(c-np.sin(a)*c))),(int(round(c+np.cos(a)*c)),int(round(c+np.sin(a)*c))),1.0); im=cv2.filter2D(im,-1,k/k.sum())
        if s.near: # a little more or less on every side
            lo,hi=q.min(0),q.max(0); m=(hi-lo)*r.uniform(.05,.23,(2,2)); x0,y0=np.maximum(0,lo-m[0]).astype(int); x1,y1=np.minimum([w,h],hi+m[1]).astype(int); im=im[y0:y1,x0:x1]; mask=mask[y0:y1,x0:x1]; lines=[l-[x0,y0] for l in lines]; w,h=x1-x0,y1-y0
        x=np.clip(cv2.resize(im,(S,S),interpolation=cv2.INTER_AREA)+r.normal(0,s.u(0,7),(S,S,3)),0,255).astype(np.uint8)
        if r.random()<.4: x=cv2.imdecode(cv2.imencode('.jpg',x,[1,int(r.integers(35,92))])[1],1)
        y=np.zeros((3,G,G),np.float32)
        if not none:
            y[0]=cv2.resize(mask,(G,G),interpolation=cv2.INTER_AREA); k=np.array([G/w,G/h]); gy,gx=np.mgrid[0:G,0:G].astype(np.float32)+.5
            d=np.full((G,G),99.,np.float32)
            for l in lines:
                p=l*k
                for a_,b_ in zip(p[:-1],p[1:]):
                    v=b_-a_; t_=np.clip(((gx-a_[0])*v[0]+(gy-a_[1])*v[1])/(v@v+1e-6),0,1); d=np.minimum(d,np.hypot(gx-a_[0]-t_*v[0],gy-a_[1]-t_*v[1]))
            y[1]=np.exp(-d*d/(2*.8**2))
            for l in lines: c=l[0]*k; y[2]=np.maximum(y[2],np.exp(-((gx-c[0])**2+(gy-c[1])**2)/(2*1.3**2)))
        if r.random()<.1: x=np.repeat(cv2.cvtColor(x,cv2.COLOR_BGR2GRAY)[...,None],3,2)
        return x,(y*255).astype(np.uint8)
if __name__=='__main__':
    import time; cv2.setNumThreads(1); s=Synth(3,hard=True,near=True); t=time.time(); n=60; o=[s() for _ in range(n)]; print((time.time()-t)/n*1000,'ms')
    W=np.vstack([np.hstack([np.vstack([o[r*12+c][0],cv2.resize(o[r*12+c][1].transpose(1,2,0),(256,256))]) for c in range(12)]) for r in range(3)]); cv2.imwrite('/tmp/synth.jpg',cv2.resize(W,None,fx=.6,fy=.6,interpolation=3))
