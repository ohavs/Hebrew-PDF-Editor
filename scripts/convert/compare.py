# Needs PyMuPDF. compare.py <folder of the pdf files> <folder of the same files after Word and back>
# How far the words went from where they were
import sys,glob,re,os,statistics as st,pymupdf as fitz
from multiprocessing import Pool
def words(f):
    d=fitz.open(f); out=[]
    for n,page in enumerate(d):
        rows={}
        for b in page.get_text('rawdict')['blocks']:
            for l in b.get('lines',[]):
                for s in l['spans']:
                    for c in s['chars']:
                        if not c['c'].isspace(): rows.setdefault(round(c['origin'][1]*2),[]).append((c['bbox'][0],c['bbox'][2],c['origin'][1],s['size'],c['c']))
        for y in sorted(rows):
            if y-1 in rows: rows[y]+=rows.pop(y-1)
        for r in rows.values():
            now=[]
            def end():
                w=re.sub(r'[^\w@]','',''.join(c[4] for c in now))
                # Where its middle is, and the line its letters stand on: the height of a letter depends on what the font says of itself
                if w: out.append((''.join(sorted(w)),n,(min(c[0] for c in now)+max(c[1] for c in now))/2,now[0][2]))
                now.clear()
            for c in sorted(r):
                if now and c[0]-max(k[1] for k in now)>0.09*c[3]: end()
                now.append(c)
            end()
    return out,len(d)
def one(f):
    g=f'{sys.argv[2]}/{os.path.basename(f)}'
    if not os.path.exists(g): return os.path.basename(f),None
    (a,pa),(b,pb)=words(f),words(g); ka,kb=[(w,n) for w,n,_,_ in a],[(w,n) for w,n,_,_ in b]
    # the same word on the same page, the nearest of them
    left={}; [left.setdefault(k,[]).append(i) for i,k in enumerate(kb)]; d=[]; side=[]; down=[]
    for i,k in enumerate(ka):
        c=left.get(k)
        if not c: d.append(999); continue
        j=min(c,key=lambda j:abs(b[j][2]-a[i][2])+abs(b[j][3]-a[i][3])); c.remove(j); dx,dy=b[j][2]-a[i][2],b[j][3]-a[i][3]; d.append(max(abs(dx),abs(dy))); side.append(dx); down.append(dy)
    return os.path.basename(f),dict(pages=(pa,pb),n=len(a),d=d,dx=st.median(side) if side else 0,dy=st.median(down) if down else 0,lost=sum(v==999 for v in d))
R=Pool(4).map(one,sorted(glob.glob(sys.argv[1]+'/*.pdf'),key=lambda f:(len(f),f))); al=[]
for f,r in R:
    if not r: print(f,'NOT MADE'); al+=[999]; continue
    al+=r['d']; print(f"{f:10s} pages {r['pages'][0]}/{r['pages'][1]}{'  <<<' if r['pages'][0]!=r['pages'][1] else ''}  within 2pt {100*sum(v<2 for v in r['d'])/max(1,r['n']):5.1f}%  within 6pt {100*sum(v<6 for v in r['d'])/max(1,r['n']):5.1f}%  middle {r['dx']:+.1f} {r['dy']:+.1f}  elsewhere {r['lost']}")
print(f"ALL  within 2pt {100*sum(v<2 for v in al)/len(al):.1f}%  within 6pt {100*sum(v<6 for v in al)/len(al):.1f}%  same pages {sum(1 for _,r in R if r and r['pages'][0]==r['pages'][1])}/{len(R)}")
