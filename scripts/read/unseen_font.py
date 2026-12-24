"""The font of the unseen words in src/ocr/layer.ts, as base64: one letter without a surface. Needs fonttools"""
from fontTools.fontBuilder import FontBuilder
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._g_l_y_f import Glyph
import base64
fb=FontBuilder(1000,isTTF=True); fb.setupGlyphOrder(['.notdef','a']); fb.setupCharacterMap({0x20:'a'}); 
from fontTools.pens.ttGlyphPen import TTGlyphPen
p=TTGlyphPen(None); p.moveTo((0,-200)); p.lineTo((500,900)); p.lineTo((0,-200)); p.lineTo((500,900)); p.closePath()
fb.setupGlyf({'.notdef':Glyph(),'a':p.glyph()}); fb.setupHorizontalMetrics({'.notdef':(500,0),'a':(500,0)}); fb.setupHorizontalHeader(ascent=900,descent=-200); fb.setupNameTable({'familyName':'Unseen','styleName':'Regular','psName':'Unseen'}); fb.setupOS2(sTypoAscender=900,sTypoDescender=-200,usWinAscent=900,usWinDescent=200); fb.setupPost(keepGlyphNames=False)
f=fb.font; f['name'].names=[n for n in f['name'].names if n.platformID==3 and n.nameID in (1,6)]; f['head'].created=f['head'].modified=0; f.recalcTimestamp=False; import io; o=io.BytesIO(); f.save(o); b=o.getvalue(); print(base64.b64encode(b).decode())
