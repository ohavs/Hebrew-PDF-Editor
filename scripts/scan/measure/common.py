import cv2,time,sys; from multiprocessing import Pool; from score import *; import classic
def one(r):
    cv2.setNumThreads(1); img=cv2.imread(r[1]); t=time.time(); q=classic.find(img); return (r[0],*score(q,r[2],r[3]),(time.time()-t)*1000)
if __name__=='__main__':
    with Pool(4) as p: table('classic',p.map(one,pick()))
