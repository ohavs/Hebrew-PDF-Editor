"""Small enough to be written out by hand in the app: 3x3, depthwise 3x3 and 1x1 convolutions, doubling, adding."""
import torch, torch.nn as nn, torch.nn.functional as F
def cb(i,o,k,s=1,g=1,act=True): return nn.Sequential(nn.Conv2d(i,o,k,s,k//2,groups=g,bias=False),nn.BatchNorm2d(o),*( [nn.ReLU(inplace=True)] if act else []))
class Block(nn.Module):
    """Wide, across, narrow again; added to what came in when it is the same size."""
    def __init__(s,i,o,e,st=1):
        super().__init__(); s.a=cb(i,i*e,1); s.b=cb(i*e,i*e,3,st,i*e); s.c=cb(i*e,o,1,act=False); s.add=i==o and st==1
    def forward(s,x): y=s.c(s.b(s.a(x))); return x+y if s.add else y
class Up(nn.Module):
    def __init__(s,i,skip,o): super().__init__(); s.a=cb(i,o,1); s.k=cb(skip,o,1); s.d=cb(o,o,3,1,o); s.p=cb(o,o,1)
    def forward(s,x,k): return s.p(s.d(F.interpolate(s.a(x),scale_factor=2,mode='nearest')+s.k(k)))
class Net(nn.Module):
    def __init__(s,out=3):
        super().__init__(); s.stem=cb(3,16,3,2)
        s.s1=nn.Sequential(Block(16,24,2,2),Block(24,24,2))              # 64
        s.s2=nn.Sequential(Block(24,40,3,2),Block(40,40,2),Block(40,40,2)) # 32
        s.s3=nn.Sequential(Block(40,80,3,2),*[Block(80,80,3) for _ in range(3)]) # 16
        s.s4=nn.Sequential(Block(80,128,3,2),*[Block(128,128,3) for _ in range(3)]) # 8
        s.u3=Up(128,80,64); s.u2=Up(64,40,48); s.u1=Up(48,24,32); s.r=Block(32,32,2); s.out=nn.Conv2d(32,out,1)
    def forward(s,x):
        a=s.s1(s.stem(x)); b=s.s2(a); c=s.s3(b); d=s.s4(c); return s.out(s.r(s.u1(s.u2(s.u3(d,c),b),a)))
def macs(m,S=256):
    n=[0]; hs=[l.register_forward_hook(lambda l,i,o:n.__setitem__(0,n[0]+o.shape[2]*o.shape[3]*l.weight.numel())) for l in m.modules() if isinstance(l,nn.Conv2d)]
    m.eval()(torch.zeros(1,3,S,S)); [h.remove() for h in hs]; return n[0]
if __name__=='__main__': m=Net(); print(sum(p.numel() for p in m.parameters())/1e3,'K weights',macs(m)/1e6,'M')
