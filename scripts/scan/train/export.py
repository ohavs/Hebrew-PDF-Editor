"""The network as the app reads it: every convolution with its batch norm folded in, as bytes with a size per output."""
import sys, torch, numpy as np, torch.nn as nn; from net import Net
def fold(m):
    out=[]; mods=list(m.modules()); order=[]
    def seq(cb,): c,b=cb[0],cb[1]; g=b.weight/torch.sqrt(b.running_var+b.eps); return (c.weight*g[:,None,None,None]).detach(),(b.bias-b.running_mean*g).detach()
    def blk(b): return [seq(b.a),seq(b.b),seq(b.c)]
    L=[seq(m.stem)]
    for s in (m.s1,m.s2,m.s3,m.s4):
        for b in s: L+=blk(b)
    for u in (m.u3,m.u2,m.u1): L+=[seq(u.a),seq(u.k),seq(u.d),seq(u.p)]
    L+=blk(m.r); L.append((m.out.weight.detach(),m.out.bias.detach())); return L
def pack(L):
    b=b''
    for w,c in L:
        w=w.reshape(w.shape[0],-1).numpy(); s=np.maximum(np.abs(w).max(1)/127,1e-12).astype('<f4'); q=np.clip(np.round(w/s[:,None]),-127,127).astype(np.int8); b+=s.tobytes()+c.numpy().astype('<f4').tobytes()+q.tobytes()
    return b
if __name__=='__main__':
    m=Net()
    if sys.argv[1]!='-': m.load_state_dict(torch.load(sys.argv[1]))
    m.eval(); 
    if sys.argv[1]=='-':
        m.train(); m(torch.randn(8,3,256,256)); m.eval()
    d=pack(fold(m)); open(sys.argv[2],'wb').write(d); print(len(d),'bytes')
    if len(sys.argv)>3: # something to compare the app's own arithmetic with
        x=np.random.default_rng(1).integers(0,255,(256,256,3)).astype(np.uint8)
        with torch.no_grad(): o=torch.sigmoid(m(((torch.from_numpy(x).float()-128)/64).permute(2,0,1)[None]))[0].numpy()
        rgba=np.dstack([x[...,::-1],np.full((256,256),255,np.uint8)]); rgba.tofile(sys.argv[3]+'.in'); o.astype('<f4').tofile(sys.argv[3]+'.out')
