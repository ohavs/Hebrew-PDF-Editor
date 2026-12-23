"""Flat pages with their light, written out once: make_light.py <how many each of four>"""
import os; LAB=os.environ.get('SCAN_LAB','scan-lab').rstrip('/')+'/'
import sys, numpy as np, cv2, time, os; from multiprocessing import Pool; from shade import Shade
D=LAB+'data/'
def part(a):
    split,k,n=a; cv2.setNumThreads(1); s=Shade(900+k+(50 if 'val' in split else 0),'val' if 'val' in split else 'train'); os.makedirs(D+split,exist_ok=True)
    X=np.lib.format.open_memmap(f'{D}{split}/x{k}.npy','w+',np.uint8,(n,256,256,3)); Y=np.lib.format.open_memmap(f'{D}{split}/y{k}.npy','w+',np.uint8,(n,3,64,64))
    for i in range(n): X[i],Y[i]=s()
    X.flush(); Y.flush(); return n
if __name__=='__main__':
    t=time.time(); n=int(sys.argv[1])
    with Pool(4) as p: print(p.map(part,[('light',k,n) for k in range(4)]+[('light_val',0,600)]),time.time()-t)
