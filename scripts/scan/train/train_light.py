import os; LAB=os.environ.get('SCAN_LAB','scan-lab').rstrip('/')+'/'
import torch, numpy as np, time, sys, glob, os; from net import *
torch.manual_seed(1); torch.set_num_threads(4); D=LAB+'data/'; run=sys.argv[1]; hours=float(sys.argv[2]); start=sys.argv[3] if len(sys.argv)>3 else None; top=float(sys.argv[4]) if len(sys.argv)>4 else 3e-3
load=lambda s,k:[np.load(f,mmap_mode='r') for f in sorted(glob.glob(D+s+'/'+k+'*.npy'))]
X,Y,VX,VY=load('light','x'),load('light','y'),load('light_val','x'),load('light_val','y'); n=len(X[0]); print(len(X)*n)
m=Net().to(memory_format=torch.channels_last); 
if start: m.load_state_dict({k:v for k,v in torch.load(start).items() if not k.startswith('out.')},strict=False)
ema={k:v.clone() for k,v in m.state_dict().items()}
no=[p for p in m.parameters() if p.ndim<2]; yes=[p for p in m.parameters() if p.ndim>1]; opt=torch.optim.AdamW([{'params':yes,'weight_decay':1e-2},{'params':no,'weight_decay':0}],lr=1e-3)
def loss(o,y):
    # by how many parts it is off, which is what is seen once the page is divided by it
    p=torch.sigmoid(o); d=torch.log((p+.03)/(y+.03)); a=F.smooth_l1_loss(d,torch.zeros_like(d),beta=.05)
    g=(d[...,1:]-d[...,:-1]).abs().mean()+(d[:,:,1:]-d[:,:,:-1]).abs().mean(); t=(d-d.mean(1,keepdim=True)).abs().mean(); return a+.6*g+.4*t, d.abs().mean()[None]
def prep(x): return ((x.float()-128)/64).permute(0,3,1,2).contiguous(memory_format=torch.channels_last)
rng=np.random.default_rng(int(top*1e6)); B=32; t0=time.time(); step=0; T=hours*3600; run_=[]; last=t0
while (el:=time.time()-t0)<T:
    k=rng.integers(len(X)); a=np.sort(rng.integers(0,len(X[k]),B)); x=torch.from_numpy(X[k][a]); y=torch.from_numpy(Y[k][a]).float()/255
    x=prep(x); g=int(rng.integers(8))
    if g&1: x,y=x.flip(3),y.flip(3)
    if g&2: x,y=x.flip(2),y.flip(2)
    if g&4: x,y=x.transpose(2,3),y.transpose(2,3)
    x=x.contiguous(memory_format=torch.channels_last)
    f=el/T; lr=top*min(1,(step+1)/300)*(.5*(1+np.cos(np.pi*f))*.99+.01)
    for q in opt.param_groups: q['lr']=lr
    m.train()
    with torch.autocast('cpu',torch.bfloat16,enabled=True): o=m(x)
    l,b=loss(o.float(),y); opt.zero_grad(set_to_none=True); l.backward(); torch.nn.utils.clip_grad_norm_(m.parameters(),5.); opt.step(); step+=1
    e=min(.999,(step+1)/(step+20))
    for q,v in m.state_dict().items():
        if v.dtype.is_floating_point: ema[q].mul_(e).add_(v,alpha=1-e)
        else: ema[q].copy_(v)
    run_.append(l.item())
    if time.time()-last>150:
        last=time.time(); v=Net(); v.load_state_dict(ema); v.eval(); r=[]; iou=[]
        with torch.no_grad():
            for i in range(0,300,50):
                yy=torch.from_numpy(np.array(VY[0][i:i+50])).float()/255; o=v(prep(torch.from_numpy(np.array(VX[0][i:i+50])))); r.append(loss(o,yy)[0].item()); iou.append(loss(o,yy)[1].item())
        print(f'{el/60:5.1f}m step {step} loss {np.mean(run_):.4f} val {np.mean(r):.4f} off {np.mean(iou):.4f} lr {lr:.5f}',flush=True); run_=[]; torch.save(ema,LAB+f'{run}.pt')
torch.save(ema,LAB+f'{run}.pt'); print('done',step)
