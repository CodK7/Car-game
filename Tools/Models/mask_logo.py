# Paint over a rectangle of a texture (default: the maker roundel cell of the BMW M4 GT3 detail atlas) so no real
# car logo ships in a game build. Coordinates are in a 512 px reference frame and scale with the image.
# Usage: uv run --no-project --with pillow python -I Tools/Models/mask_logo.py <texture.png> [x0 y0 x1 y1]
import sys
from PIL import Image, ImageDraw

path = sys.argv[1]
box = [int(v) for v in sys.argv[2:6]] if len(sys.argv) >= 6 else [0, 0, 182, 182]
im = Image.open(path).convert('RGBA')
s = im.size[0] / 512
ImageDraw.Draw(im).rectangle([int(v * s) for v in box], fill=(58, 58, 60, 255))
im.save(path)
print('masked', path, box, im.size)
