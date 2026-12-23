import csv, collections, random
names={}
for l in csv.reader(open('oidv7-class-descriptions.csv',encoding='utf-8')): names[l[0]]=l[1]
want={'Table','Desk','Wood','Floor','Flooring','Tile','Carpet','Textile','Granite','Marble','Coffee table','Tablecloth','Hardwood','Wood flooring','Countertop','Plywood','Laminate flooring','Leather','Concrete','Kitchen & dining room table','Pattern','Asphalt','Placemat','Linens','Writing desk','Computer desk','Wood stain','Textile','Rug','Mat','Woven fabric','Material','Office','Bed sheet','Stationery','Notebook','Paper','Computer keyboard','Tabletop'}
any_=random.Random(5)
got=collections.defaultdict(set); every=set()
for part,f in (('validation','oidv7-val-annotations-human-imagelabels.csv'),('test','oidv7-test-annotations-human-imagelabels.csv')):
    for r in csv.DictReader(open(f)):
        if r['Confidence']!='1': continue
        n=names.get(r['LabelName']); every.add((part,r['ImageID']))
        if n in want: got[n].add((part,r['ImageID']))
for n,s in sorted(got.items(),key=lambda x:-len(x[1])): print(n,len(s),end='; ')
paper=set().union(*(got[n] for n in ('Paper','Notebook') if n in got))
near=set().union(*(s for n,s in got.items() if n not in('Paper','Notebook')))-paper
near=sorted(near); any_.shuffle(near); rest=sorted(every-near.__class__(near).__class__(near) if False else every-set(near)-paper); any_.shuffle(rest)
pick=near[:4200]+rest[:1800]
lic={}
for part in ('validation','test'):
    for r in csv.DictReader(open(f'{part}-images-with-rotation.csv',encoding='utf-8')): lic[r['ImageID']]=r['License']
print('\n',len(near),len(rest),len(pick)); print(collections.Counter(lic.get(i) for _,i in pick))
open('list.txt','w').write(''.join(f'https://s3.amazonaws.com/open-images-dataset/{p}/{i}.jpg\n' for p,i in pick if lic.get(i)=='https://creativecommons.org/licenses/by/2.0/'))
