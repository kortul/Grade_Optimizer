from pathlib import Path
import fitz, math
from PIL import Image,ImageDraw
out=Path('review')
out.mkdir(exist_ok=True)
for path in Path('examples').glob('*.pdf'):
 doc=fitz.open(path)
 w=400 if doc[0].rect.width>700 else 292
 h=round(w*doc[0].rect.height/doc[0].rect.width)
 cols=min(len(doc),3 if w==400 else 5)
 sheet=Image.new('RGB',((w+5)*cols,(h+5)*math.ceil(len(doc)/cols)),'#ccd5d6')
 for i,page in enumerate(doc):
  pix=page.get_pixmap(matrix=fitz.Matrix(1.7,1.7))
  pix.save(out/(path.stem+str(i)+'.png'))
  im=Image.frombytes('RGB',(pix.width,pix.height),pix.samples)
  sheet.paste(im.resize((w,h),Image.Resampling.LANCZOS),(i%cols*(w+5),i//cols*(h+5)))
  assert all(doc.extract_font(f[0])[3] for f in page.get_fonts())
  assert all(page.rect.contains(fitz.Rect(*word[:4])) for word in page.get_text('words'))
  assert 'С В Е Т Л О Е' in page.get_text()
  assert page.get_drawings()
 sheet.save(out/(path.stem+'.jpg'),quality=92)
