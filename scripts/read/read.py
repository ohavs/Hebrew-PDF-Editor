"""How many words the app reads right, at their place, and in the right order: read.py <folder> phone|office [how many of the wrong ones to show]"""
import sys,os,json,struct,subprocess,re,collections,numpy as np,cv2; from multiprocessing import Pool
HERE=os.path.dirname(os.path.abspath(__file__))
clean=lambda s:re.sub('[\u200e\u200f\u202a-\u202e\u2066-\u2069]','',s)
soft=lambda s:re.sub(r'[^\w@₪%]|_','',clean(s).replace('״','"').replace('׳',"'")) # what a search needs: letters and digits
def dist(a,b):
    p=list(range(len(b)+1))
    for i,x in enumerate(a,1):
        n=[i]
        for j,y in enumerate(b,1): n.append(min(p[j]+1,n[-1]+1,p[j-1]+(x!=y)))
        p=n
    return p[-1]
def judge(truth,got,W,H):
    """for every true word what was read where it is; words read as one or in pieces are put together from what lies there"""
    r=collections.Counter(); bad=[]
    for w,x0,y0,x1,y1 in truth:
        x0,x1,y0,y1=x0*W,x1*W,y0*H,y1*H; here=[g for g in got if y0-.2*(y1-y0)<(g[2]+g[4])/2<y1+.2*(y1-y0) and min(g[3],x1)-max(g[1],x0)>.5*min(g[3]-g[1],x1-x0)]
        a=soft(w)
        if not a: continue
        heb=bool(re.search('[א-ת]',a)); k='he' if heb else 'num' if re.search(r'\d',a) else 'la'; r[k]+=1; t=[soft(g[0]) for g in here]; ok=a in t or a==''.join(t) or a==''.join(t[::-1]); r[k+'+']+=ok; r['len']+=len(a); r['err']+=0 if ok else min([len(a)]+[dist(a,v) for v in (''.join(t),''.join(t[::-1]),*t)])
        if not ok: bad.append((w,[clean(g[0]) for g in here]))
    return r,bad
def show(name,rs):
    t=sum((r for r,_ in rs),collections.Counter()); all_=t['he']+t['num']+t['la']; print(f"{name:34s} words right {100*(t['he+']+t['num+']+t['la+'])/all_:5.1f}%  | hebrew {100*t['he+']/t['he']:5.1f}  numbers {100*t['num+']/t['num']:5.1f}  latin {100*t['la+']/max(1,t['la']):5.1f} | letters wrong {100*t['err']/t['len']:.2f}%",flush=True)
def init():
    global P; cv2.setNumThreads(1); P=subprocess.Popen(['node','--no-warnings','--import',HERE+'/ts.mjs',HERE+'/read.mjs'],stdin=subprocess.PIPE,stdout=subprocess.PIPE)
def one(a):
    D,k,n,truth=a; im=cv2.imread(f'{D}/{k}{n}.jpg'); H,W=im.shape[:2]; P.stdin.write(struct.pack('<II',W,H)+cv2.cvtColor(im,cv2.COLOR_BGR2RGBA).tobytes()); P.stdin.flush(); o=json.loads(P.stdout.readline())
    r,b=judge(truth['words'],[(w['text'],w['x0'],w['y0'],w['x1'],w['y1']) for l in o['lines'] for w in l['words']],W,H)
    # the order: of true words that follow each other and were both read right, how many follow each other here
    got=[soft(w['text']) for l in o['lines'] for w in l['words']]; pairs=set(zip([g for g in got if g],[g for g in got if g][1:])); tw=[soft(w[0]) for w in truth['words']]; tw=[t for t in tw if t]; S=set(got); tp=[(x,y) for x,y in zip(tw,tw[1:]) if x in S and y in S]; r['pairs']=len(tp); r['pairs+']=sum(p in pairs for p in tp)
    return r,b,o['ms'],len(o['rules']),o['odd']
if __name__=='__main__':
    D,k=sys.argv[1:3]; T=json.load(open(f'{D}/truth.json'))
    with Pool(4,init) as p: rs=p.map(one,[(D,k,n,t) for n,t in enumerate(T)],chunksize=1)
    show(f'{D} {k} the app',[r[:2] for r in rs]); t=sum((r[0] for r in rs),collections.Counter()); print('   order kept',f"{100*t['pairs+']/t['pairs']:.1f}%",'| ms: lines, hebrew, latin, together',np.median([r[2] for r in rs],0),'| lines drawn',[r[3] for r in rs][:8],'| read again',np.mean([r[4] for r in rs]).round(1))
    if len(sys.argv)>3: print(*[(n,*b) for n,r in enumerate(rs) for b in r[1]][:int(sys.argv[3])],sep='\n')
