"""Texture jobs for Tools/Models/import_glb.mjs (Pillow). argv[1] = jobs.json: a list of
{"in": path, "out": path, "max": px, "op": "copy" | "grey", "format": "jpg" | "png"}.

op "grey": divide the image by its mean colour and keep the luminance, so a baked, already-coloured skin (paint + AO /
panel-line shading) becomes a neutral shading map that the game multiplies with the chosen livery colour.

Usage: uv run --no-project --with pillow python -I Tools/Models/tex_tool.py jobs.json
"""
import json, sys
from PIL import Image, ImageOps


def main():
    jobs = json.load(open(sys.argv[1], encoding='utf8'))
    for j in jobs:
        im = Image.open(j['in'])
        im.load()
        has_alpha = im.mode in ('RGBA', 'LA') or (im.mode == 'P' and 'transparency' in im.info)
        im = im.convert('RGBA' if has_alpha else 'RGB')
        m = int(j.get('max', 1024))
        if max(im.size) > m:
            s = m / max(im.size)
            im = im.resize((max(1, round(im.size[0] * s)), max(1, round(im.size[1] * s))), Image.LANCZOS)
        if j.get('op') == 'grey':
            rgb = im.convert('RGB')
            mean = rgb.resize((1, 1), Image.BOX).getpixel((0, 0))
            lum_mean = max(1.0, 0.2126 * mean[0] + 0.7152 * mean[1] + 0.0722 * mean[2])
            g = ImageOps.grayscale(rgb)
            # the mean maps to ~0.86 so the livery colour reads true on flat panels and the AO only darkens
            g = g.point(lambda v: max(0, min(255, int(v / lum_mean * 220))))
            im = Image.merge('RGB', (g, g, g))
            has_alpha = False
        fmt = j.get('format', 'png')
        if fmt == 'jpg':
            im.convert('RGB').save(j['out'], 'JPEG', quality=88)
        else:
            im.save(j['out'], 'PNG', optimize=True)


if __name__ == '__main__':
    main()
