"""How many letters come out wrong when the page is read by a machine: ocr.py <from> <to>"""
import json,sys,subprocess,numpy as np,cv2,re,os; os.environ['OMP_THREAD_LIMIT']='1'
T=json.load(open('text.json'))
def dist(a,b):
    p=np.arange(len(b)+1); B=np.array([ord(c) for c in b])
    for i,c in enumerate(a,1):
        n=np.minimum(p[1:]+1,p[:-1]+(B!=ord(c))); q=np.empty_like(p); q[0]=i; q[1:]=n; k=np.arange(len(q)); q=np.minimum.accumulate(q-k)+k; p=q
    return p[-1]
norm=lambda s:re.sub(r'\s+',' ',re.sub('[\u200e\u200f\u202a-\u202e]','',s)).strip()
def read(im,heb,name):
    cv2.imwrite(name,im); t=subprocess.run(['tesseract',name,'-','-l','heb' if heb else 'eng','--psm','6','--dpi',str(round(im.shape[0]/11.7))],capture_output=True,text=True).stdout; os.remove(name); return norm(t)
def magic(im): # what most apps do: divide by what is left once the letters are wiped out
    out=[]
    for c in cv2.split(im): b=cv2.medianBlur(cv2.dilate(c,np.ones((15,15),np.uint8)),51); out.append(cv2.normalize(255-cv2.absdiff(c,b),None,0,255,cv2.NORM_MINMAX))
    return cv2.merge(out)
def threshold(im): return cv2.adaptiveThreshold(cv2.cvtColor(im,cv2.COLOR_BGR2GRAY),255,cv2.ADAPTIVE_THRESH_GAUSSIAN_C,cv2.THRESH_BINARY,51,12)
if __name__=='__main__':
    for n in range(int(sys.argv[1]),int(sys.argv[2])):
        m=json.load(open(f'o{n}.json')); want=norm(' '.join(T[n]['text'])); get=lambda k: cv2.cvtColor(np.fromfile(f'o{n}-{k}.rgba',np.uint8).reshape(*m['size'].get(k,[m['w'],m['h']])[::-1],4),cv2.COLOR_RGBA2BGR); ph=get('photo'); row={}
        for k in sys.argv[3].split(',') if len(sys.argv)>3 else ['photo','magic','threshold','color','gray','ink']:
            im=magic(ph) if k=='magic' else threshold(ph) if k=='threshold' else get(k); row[k]=round(float(100*dist(want,read(im,T[n]['heb'],f't{n}-{k}.png'))/len(want)),2)
        json.dump(row,open(f'r{n}.json','w')); print(n,'he' if T[n]['heb'] else 'en',T[n]['size'],row,flush=True)
