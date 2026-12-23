"""What most simple scanners do: edges, outlines, the largest one with four corners."""
import cv2, numpy as np
def find(img):
    k=600/max(img.shape[:2]); s=cv2.resize(img,None,fx=k,fy=k,interpolation=cv2.INTER_AREA); g=cv2.GaussianBlur(cv2.cvtColor(s,cv2.COLOR_BGR2GRAY),(5,5),0)
    best=None
    for lo,hi in ((75,200),(30,90),(10,40)):
        e=cv2.dilate(cv2.Canny(g,lo,hi),np.ones((3,3),np.uint8))
        cs,_=cv2.findContours(e,cv2.RETR_LIST,cv2.CHAIN_APPROX_SIMPLE)
        for c in sorted(cs,key=cv2.contourArea,reverse=True)[:8]:
            a=cv2.contourArea(c)
            if a<g.size*.04: break
            p=cv2.approxPolyDP(c,.02*cv2.arcLength(c,True),True)
            if len(p)==4 and cv2.isContourConvex(p) and (best is None or a>best[0]) and a<g.size*.98: best=(a,p[:,0]/k)
        if best: break
    return best and best[1]
