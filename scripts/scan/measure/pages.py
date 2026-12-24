"""The app's own code, as it ships, on real photographs: t_app.py <weights.bin> [per] [seed]"""
import os,sys,subprocess,struct,json,cv2,numpy as np; from multiprocessing import Pool; from score import *
HERE=os.path.dirname(os.path.abspath(__file__)); W=sys.argv[1]; per=int(sys.argv[2]) if len(sys.argv)>2 else 150; seed=int(sys.argv[3]) if len(sys.argv)>3 else 7
def init():
    global P; cv2.setNumThreads(1); P=subprocess.Popen(['node','--no-warnings','--import',HERE+'/ts.mjs',HERE+'/app.mjs',W],stdin=subprocess.PIPE,stdout=subprocess.PIPE)
def one(r):
    img=cv2.imread(r[1]); H,w=img.shape[:2]; k=min(1,1600/max(H,w)); s=cv2.resize(img,(round(w*k),round(H*k)),interpolation=cv2.INTER_AREA)
    P.stdin.write(struct.pack('<II',s.shape[1],s.shape[0])+cv2.cvtColor(s,cv2.COLOR_BGR2RGBA).tobytes()); P.stdin.flush(); a=json.loads(P.stdout.readline())
    f=lambda q: None if q is None else np.array(q)*[w,H]
    return (r[0],*score(f(a['first']),r[2],r[3]),0),(r[0],*score(f(a['quad']),r[2],r[3]),a['ms']),a['sure'],r[1],(a['ratio'] or 0)/(r[3][0]/r[3][1]),a['use']
if __name__=='__main__':
    with Pool(4,init) as p: o=p.map(one,pick(per,seed),chunksize=4)
    table('first look',[x[0] for x in o]); table('app       ',[x[1] for x in o]); bad=sorted(o,key=lambda x:x[1][1])[:int(sys.argv[4]) if len(sys.argv)>4 else 10]
    for x in bad: print(f'{x[1][1]:.3f} (first {x[0][1]:.3f}) sure {x[2]:.2f}',x[3][-45:])
    s=np.array([[x[2],x[1][1]] for x in o]); print('taken as a page:',f"{np.mean([bool(x[5]) for x in o])*100:.1f}%")
    for lo in (0,.2,.35,.45,.55,.7): m=s[s[:,0]>=lo]; print(f'sure>={lo}: {len(m)/len(s)*100:.0f}% of them, right {(m[:,1]>.95).mean()*100:.1f}%, badly wrong {(m[:,1]<.8).mean()*100:.1f}%')
    g=np.array([x[4] if x[4]<1.4 else x[4]/(297/210)**2 for x in o if x[1][1]>.95]); e=np.abs(g-1)*100; print(f'proportions, where the page was found: median error {np.median(e):.2f}%, 95 of 100 within {np.percentile(e,95):.1f}%')
