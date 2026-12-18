#!/usr/bin/env python3
"""Генератор PNG-иконок PWA для SkyNew (assets/pwa/).

Рисует фирменную эмблему в тёмно-синих/золотых тонах: градиентный фон #1e2942,
тёмный круглый жетон с золотым гранёным алмазом и искрами. Иконки не содержат
прозрачности (RGB), чтобы apple-touch-icon и maskable выглядели одинаково
аккуратно на любом фоне.

Запуск: python tools/gen_pwa_icons.py
"""
import math
import os
import sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, 'assets', 'pwa')

SUPERSAMPLE = 4


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def make_background(size):
    """Вертикальный градиент + мягкое золотое свечение в центре."""
    n = 96
    small = Image.new('RGB', (n, n))
    px = small.load()
    top = (50, 74, 122)
    mid = (30, 41, 66)
    bottom = (17, 25, 43)
    for y in range(n):
        for x in range(n):
            t = (y / (n - 1)) * 0.82 + (x / (n - 1)) * 0.18
            if t < 0.5:
                c = lerp(top, mid, t / 0.5)
            else:
                c = lerp(mid, bottom, (t - 0.5) / 0.5)
            px[x, y] = c
    bg = small.resize((size, size), Image.BICUBIC)

    # Тёплое свечение за эмблемой
    glow_n = 128
    glow = Image.new('RGBA', (glow_n, glow_n), (0, 0, 0, 0))
    gpx = glow.load()
    cx = cy = (glow_n - 1) / 2.0
    max_r = glow_n * 0.48
    for y in range(glow_n):
        for x in range(glow_n):
            d = math.hypot(x - cx, y - cy) / max_r
            if d >= 1:
                continue
            a = int(round(60 * (1 - d) ** 2.2))
            gpx[x, y] = (246, 201, 69, a)
    glow = glow.resize((size, size), Image.BICUBIC)
    bg = Image.alpha_composite(bg.convert('RGBA'), glow)
    return bg


def draw_icon(size, content_scale=1.0):
    S = size * SUPERSAMPLE
    img = make_background(S)
    k = S * content_scale
    cx = cy = S / 2.0

    def P(dx, dy):
        return (cx + dx * k, cy + dy * k)

    def poly(points, fill, outline=None, width=0):
        d = ImageDraw.Draw(img)
        pts = [P(x, y) for x, y in points]
        d.polygon(pts, fill=fill)
        if outline:
            w = max(1, int(round(width * k)))
            d.line(pts + [pts[0]], fill=outline, width=w, joint='curve')

    R = 0.305 * k  # радиус жетона (с запасом внутри safe-зоны maskable)

    # Тень под жетоном
    shadow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.ellipse([cx - R, cy - R + 0.022 * k, cx + R, cy + R + 0.022 * k],
               fill=(4, 8, 18, 150))
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=max(1, int(0.028 * k))))
    img = Image.alpha_composite(img, shadow)

    d = ImageDraw.Draw(img)
    # Внешний тёмный обод
    d.ellipse([cx - R, cy - R, cx + R, cy + R], fill=(15, 23, 41, 255))
    # Внутренний золотой контур
    gold_ring = R - 0.016 * k
    d.ellipse([cx - gold_ring, cy - gold_ring, cx + gold_ring, cy + gold_ring],
              fill=(255, 207, 87, 255))
    # Поле жетона — градиент (заполняем только круг)
    inner = R - 0.032 * k
    px0 = img.load()
    y0 = max(0, int(cy - inner))
    y1 = min(S, int(cy + inner) + 1)
    x0 = max(0, int(cx - inner))
    x1 = min(S, int(cx + inner) + 1)
    r2 = inner * inner
    for y in range(y0, y1):
        t = (y - (cy - inner)) / (2.0 * inner)
        if t < 0.45:
            c = lerp((74, 96, 140), (43, 58, 91), t / 0.45)
        else:
            c = lerp((43, 58, 91), (22, 32, 54), (t - 0.45) / 0.55)
        dy = y - cy
        for x in range(x0, x1):
            dx = x - cx
            if dx * dx + dy * dy <= r2:
                px0[x, y] = (c[0], c[1], c[2], 255)

    # Внутренняя фаска-блик сверху
    arc = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ad = ImageDraw.Draw(arc)
    r_in = inner - 0.010 * k
    ad.arc([cx - r_in, cy - r_in, cx + r_in, cy + r_in], start=200, end=340,
           fill=(220, 234, 255, 130), width=max(1, int(0.010 * k)))
    img = Image.alpha_composite(img, arc)
    d = ImageDraw.Draw(img)

    # Гранёный алмаз (золото)
    gy = -0.020
    TL = (-0.112, -0.132)
    TR = (0.112, -0.132)
    GL = (-0.192, gy)
    GR = (0.192, gy)
    B = (0.0, 0.182)
    CTL = (-0.068, gy)
    CTR = (0.068, gy)

    # Коронка
    poly([TL, TR, CTR, CTL], '#ffe9a8')
    poly([TL, GL, CTL], '#ffd257')
    poly([TR, GR, CTR], '#e2a72a')
    # Павильон
    poly([GL, (0.0, gy), B], '#f6c945')
    poly([(0.0, gy), GR, B], '#cf8f1c')

    # Фацетные линии и контур
    line_col = (255, 249, 214, 220)
    dark = '#6b420f'
    lw = max(1, int(round(0.009 * k)))
    dd = ImageDraw.Draw(img)
    for a, b in [(GL, (0.0, gy)), ((0.0, gy), GR), ((0.0, gy), B),
                 (TL, GL), (TR, GR)]:
        dd.line([P(*a), P(*b)], fill=line_col, width=lw)
    outline = [TL, TR, GR, B, GL]
    pts = [P(x, y) for x, y in outline]
    dd.line(pts + [pts[0]], fill=dark, width=max(1, int(round(0.015 * k))), joint='curve')

    # Блик на алмазе
    star_col = (255, 255, 255, 235)
    sd2 = ImageDraw.Draw(img)
    hx, hy = -0.085, -0.090
    r1, r2 = 0.036, 0.010
    sd2.polygon([P(hx, hy - r1), P(hx + r2, hy - r2), P(hx + r1, hy),
                 P(hx + r2, hy + r2), P(hx, hy + r1), P(hx - r2, hy + r2),
                 P(hx - r1, hy), P(hx - r2, hy - r2)], fill=star_col)

    # Искры снаружи жетона
    def sparkle(sx, sy, sr, col):
        pts2 = []
        for i in range(8):
            ang = i * math.pi / 4
            rr = sr if i % 2 == 0 else sr * 0.30
            pts2.append(P(sx + math.cos(ang) * rr, sy + math.sin(ang) * rr))
        ImageDraw.Draw(img).polygon(pts2, fill=col)

    sparkle(0.242, -0.236, 0.042, (255, 243, 196, 230))
    sparkle(-0.262, -0.150, 0.026, (255, 243, 196, 190))
    sparkle(0.270, 0.090, 0.018, (255, 243, 196, 160))

    # Тонкая виньетка по краям, чтобы иконка не сливалась со светлым фоном
    out = img.convert('RGB').resize((size, size), Image.LANCZOS)
    return out


# Типичные iPhone/iPad (портрет + ландшафт): имя splash-<w>x<h>.png.
# В media-запросах index.html device-width/height — в CSS-пунктах (px/@dpr).
SPLASH_DEVICES = [
    (375, 667, 2),     # iPhone SE 2/3, 6/7/8
    (390, 844, 3),     # iPhone 12/13/14
    (430, 932, 3),     # iPhone 14/15 Pro Max
    (768, 1024, 2),    # iPad 9.7 / mini
    (810, 1080, 2),    # iPad 10.2
    (820, 1180, 2),    # iPad Air 4/5
    (1024, 1366, 2),   # iPad Pro 12.9
]


def find_font(size):
    candidates = [
        'C:/Windows/Fonts/arialbd.ttf',
        'C:/Windows/Fonts/segoeuib.ttf',
        '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
        '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
        '/System/Library/Fonts/Supplemental/Arial Bold.ttf',
    ]
    for p in candidates:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    try:
        return ImageFont.load_default()
    except Exception:
        return None


def make_splash(width, height):
    """Тёмный фон #1e2942 + фирменный жетон с алмазом и надпись SkyNew."""
    # Градиент на маленьком холсте, растянутый без потери качества.
    n = 96
    small = Image.new('RGB', (n, n))
    px = small.load()
    top = (44, 66, 108)
    mid = (30, 41, 66)
    bottom = (16, 24, 41)
    for y in range(n):
        for x in range(n):
            t = (y / (n - 1)) * 0.80 + (x / (n - 1)) * 0.20
            if t < 0.5:
                c = lerp(top, mid, t / 0.5)
            else:
                c = lerp(mid, bottom, (t - 0.5) / 0.5)
            px[x, y] = c
    bg = small.resize((width, height), Image.BICUBIC)

    # Мягкое золотое свечение в центре.
    gsize = 96
    glow = Image.new('RGBA', (gsize, gsize), (0, 0, 0, 0))
    gpx = glow.load()
    cx0 = (gsize - 1) / 2.0
    for y in range(gsize):
        for x in range(gsize):
            d = math.hypot(x - cx0, y - cx0) / (gsize * 0.48)
            if d >= 1:
                continue
            gpx[x, y] = (246, 201, 69, int(round(46 * (1 - d) ** 2.2)))
    glow = glow.resize((width, height), Image.BICUBIC)
    img = Image.alpha_composite(bg.convert('RGBA'), glow)

    # Жетон рисуем на маленьком тайле с 2x суперсэмплингом (быстро даже для iPad).
    unit = max(120, int(min(width, height) * 0.30))
    tile_size = min(unit, 360)
    S = tile_size * 3
    tile = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    cx = cy = S / 2.0
    k = S * 0.9
    R = 0.30 * k
    td = ImageDraw.Draw(tile)
    # тень
    td.ellipse([cx - R, cy - R + 0.02 * k, cx + R, cy + R + 0.02 * k], fill=(4, 8, 18, 130))
    td.ellipse([cx - R, cy - R, cx + R, cy + R], fill=(15, 23, 41, 255))
    gr = R - 0.016 * k
    td.ellipse([cx - gr, cy - gr, cx + gr, cy + gr], fill=(255, 207, 87, 255))
    inner = R - 0.032 * k
    # поле жетона — вертикальный градиент
    y0, y1 = int(cy - inner), int(cy + inner) + 1
    x0, x1 = int(cx - inner), int(cx + inner) + 1
    tpx = tile.load()
    r2 = inner * inner
    for y in range(max(0, y0), min(S, y1)):
        t = (y - (cy - inner)) / (2.0 * inner)
        c = lerp((74, 96, 140), (43, 58, 91), t / 0.45) if t < 0.45 \
            else lerp((43, 58, 91), (22, 32, 54), (t - 0.45) / 0.55)
        dy = y - cy
        for x in range(max(0, x0), min(S, x1)):
            dx = x - cx
            if dx * dx + dy * dy <= r2:
                tpx[x, y] = (c[0], c[1], c[2], 255)

    def P(dx, dy):
        return (cx + dx * k, cy + dy * k)

    gy = -0.020
    TL, TR = (-0.112, -0.132), (0.112, -0.132)
    GL, GR = (-0.192, gy), (0.192, gy)
    B = (0.0, 0.182)
    CTL, CTR = (-0.068, gy), (0.068, gy)
    polygon = ImageDraw.Draw(tile)
    polygon.polygon([P(*TL), P(*TR), P(*CTR), P(*CTL)], fill='#ffe9a8')
    polygon.polygon([P(*TL), P(*GL), P(*CTL)], fill='#ffd257')
    polygon.polygon([P(*TR), P(*GR), P(*CTR)], fill='#e2a72a')
    polygon.polygon([P(*GL), P(0.0, gy), P(*B)], fill='#f6c945')
    polygon.polygon([P(0.0, gy), P(*GR), P(*B)], fill='#cf8f1c')
    lw = max(1, int(round(0.009 * k)))
    for a, b in [(GL, (0.0, gy)), ((0.0, gy), GR), ((0.0, gy), B), (TL, GL), (TR, GR)]:
        polygon.line([P(*a), P(*b)], fill=(255, 249, 214, 220), width=lw)
    outline = [TL, TR, GR, B, GL]
    pts = [P(x, y) for x, y in outline]
    polygon.line(pts + [pts[0]], fill='#6b420f', width=max(1, int(round(0.015 * k))), joint='curve')

    tile = tile.resize((tile_size, tile_size), Image.LANCZOS)
    badge_x = int(round((width - tile_size) / 2.0))
    badge_y = int(round(height * 0.42 - tile_size / 2.0))
    img.alpha_composite(tile, (badge_x, badge_y))

    d = ImageDraw.Draw(img)
    font_size = max(28, int(min(width, height) * 0.075))
    font = find_font(font_size)
    title_y = int(badge_y + tile_size + font_size * 0.35)
    try:
        if font is not None:
            w1 = d.textlength('Sky', font=font)
            w2 = d.textlength('New', font=font)
            total = w1 + w2
            tx = (width - total) / 2.0
            d.text((tx, title_y), 'Sky', font=font, fill=(243, 246, 255, 255))
            d.text((tx + w1, title_y), 'New', font=font, fill=(255, 207, 87, 255))
    except Exception:
        pass
    return img.convert('RGB')


def generate_splashes():
    os.makedirs(OUT_DIR, exist_ok=True)
    total = 0
    for (pw, ph, dpr) in SPLASH_DEVICES:
        for (w, h) in [(pw * dpr, ph * dpr), (ph * dpr, pw * dpr)]:
            name = 'splash-%dx%d.png' % (w, h)
            im = make_splash(w, h)
            path = os.path.join(OUT_DIR, name)
            im.save(path, 'PNG', optimize=True)
            size = os.path.getsize(path)
            total += size
            print('  %s: %dx%d, %d bytes' % (name, im.width, im.height, size))
    print('  splash total: %d bytes' % total)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    splash_only = '--splash-only' in sys.argv
    if not splash_only:
        jobs = [
            ('icon-192.png', 192, 1.0),
            ('icon-512.png', 512, 1.0),
            ('icon-maskable-512.png', 512, 0.84),
            ('apple-touch-icon-180.png', 180, 1.0),
        ]
        for name, size, scale in jobs:
            im = draw_icon(size, scale)
            path = os.path.join(OUT_DIR, name)
            im.save(path, 'PNG', optimize=True)
            print('  %s: %dx%d, %d bytes' % (name, im.width, im.height, os.path.getsize(path)))
    generate_splashes()


if __name__ == '__main__':
    main()
