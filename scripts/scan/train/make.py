import sys, numpy as np, cv2, os; from synth import *
part,of,total,split,out=int(sys.argv[1]),int(sys.argv[2]),int(sys.argv[3]),sys.argv[4],sys.argv[5]
cv2.setNumThreads(1); n=total//of; s=Synth(int(sys.argv[6])*100+part,split,len(sys.argv)>7 and not (sys.argv[7:]==['cut'] and part%2),sys.argv[7:]==['near'],sys.argv[7:]==['cut'])
X=np.lib.format.open_memmap(f'{out}/x{part}.npy','w+',np.uint8,(n,S,S,3)); Y=np.lib.format.open_memmap(f'{out}/y{part}.npy','w+',np.uint8,(n,3,G,G))
for i in range(n): X[i],Y[i]=s()
X.flush(); Y.flush(); print(part,'done',n)
