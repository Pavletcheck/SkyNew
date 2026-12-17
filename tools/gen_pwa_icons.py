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
from PIL import Image, ImageDraw, ImageFilter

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


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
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


if __name__ == '__main__':
    main()
