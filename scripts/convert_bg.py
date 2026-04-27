from PIL import Image
import os

src = r'C:\Users\EDY\Desktop\输出8.png'
dst = r'C:\Users\EDY\mahjong-icon-tool\public\bg.jpg'

MAX_WIDTH = 3840

im = Image.open(src)
if im.mode != 'RGB':
    im = im.convert('RGB')

w, h = im.size
if w > MAX_WIDTH:
    new_h = round(h * MAX_WIDTH / w)
    im = im.resize((MAX_WIDTH, new_h), Image.LANCZOS)

im.save(dst, 'JPEG', quality=88, optimize=True, progressive=True)
print('saved', dst, 'size', im.size, 'bytes', os.path.getsize(dst))
