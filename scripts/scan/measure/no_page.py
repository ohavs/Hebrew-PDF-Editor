"""How sure one look is where there is a page, and where there is none: none.py <weights>"""
import os; HERE=os.path.dirname(os.path.abspath(__file__)); LAB=os.environ.get('SCAN_LAB','scan-lab').rstrip('/')+'/'; os.makedirs('/tmp/dev',exist_ok=True)
import sys,subprocess,struct,json,cv2,numpy as np,glob; from score import *
P=subprocess.Popen(['node','--no-warnings','--import',HERE+'/ts.mjs',HERE+'/no_page.mjs',sys.argv[1]],stdin=subprocess.PIPE,stdout=subprocess.PIPE)
def ask(im):
    k=min(1,720/max(im.shape[:2])); s=cv2.resize(im,None,fx=k,fy=k,interpolation=cv2.INTER_AREA); P.stdin.write(struct.pack('<II',s.shape[1],s.shape[0])+cv2.cvtColor(s,cv2.COLOR_BGR2RGBA).tobytes()); P.stdin.flush(); return json.loads(P.stdout.readline())
yes=[]
for r in pick(40,33):
    im=cv2.imread(r[1]); a=ask(im); yes.append((a['sure'],score(None if a['quad'] is None else np.array(a['quad'])*im.shape[1::-1],r[2],r[3])[0]))
yes=np.array(yes); no=[]
for f in [x for i,x in enumerate(sorted(glob.glob(LAB+'oi/bg/*.jpg'))) if i%10==0][:500]: a=ask(cv2.imread(f)); no.append((a['sure'],f,a['quad']))
n=np.array([x[0] for x in no])
for t in (.25,.35,.45,.5,.55,.6,.65,.7): print(f'sure>={t}: page {(yes[:,0]>=t).mean()*100:5.1f}% (right enough {(yes[yes[:,0]>=t][:,1]>.88).mean()*100:.0f}%)   none {(n>=t).mean()*100:5.1f}%')
o=[]
for s,f,q in sorted(no,reverse=True)[:18]:
    im=cv2.resize(cv2.imread(f),(320,240)); cv2.polylines(im,[(np.array(q)*[320,240]).astype(int)],True,(0,0,255),2); cv2.putText(im,f'{s:.2f}',(5,20),0,.6,(0,0,255),2); o.append(im)
cv2.imwrite('/tmp/dev/none.jpg',np.vstack([np.hstack(o[i:i+6]) for i in (0,6,12)]))
