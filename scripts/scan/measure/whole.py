"""The whole way on photographs of the test, to look at: whole.py <page weights> <light weights> <part of a name>..."""
import os; HERE=os.path.dirname(os.path.abspath(__file__)); LAB=os.environ.get('SCAN_LAB','scan-lab').rstrip('/')+'/'; os.makedirs('/tmp/dev',exist_ok=True)
import sys,cv2,numpy as np,json,subprocess; from score import *
D='/tmp/real/'; os.makedirs(D,exist_ok=True); R=rows(); F=[]; 
for i,k in enumerate(sys.argv[3:]):
    r=[x for x in R if k in x[1]][0]; im=cv2.imread(r[1]); f=f'{D}{i}'; F.append(f); json.dump([im.shape[1],im.shape[0]],open(f+'.json','w')); cv2.cvtColor(im,cv2.COLOR_BGR2RGBA).tofile(f+'.rgba')
subprocess.run(['node','--no-warnings','--import',HERE+'/ts.mjs',HERE+'/whole.mjs',sys.argv[1],sys.argv[2],*F],check=True); o=[]
for f in F:
    m=json.load(open(f+'.out')); r=[]
    for k in ('photo','color','ink'): w,h=m[k]; x=cv2.cvtColor(np.fromfile(f+'-'+k,np.uint8).reshape(h,w,4),cv2.COLOR_RGBA2BGR); x=cv2.rotate(x,cv2.ROTATE_90_CLOCKWISE) if w>h else x; r.append(cv2.resize(x,(430,600),interpolation=cv2.INTER_AREA))
    o.append(np.hstack(r)); print(m)
for i in range(0,len(o),4): cv2.imwrite(f'/tmp/dev/real{i//4}.jpg',np.vstack([np.hstack(o[j:j+2]) for j in range(i,min(i+4,len(o)),2)]),[1,90])
for f in os.listdir(D): os.remove(D+f)
