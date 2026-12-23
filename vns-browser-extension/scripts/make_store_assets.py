#!/usr/bin/env python3
"""Create store-ready screenshots (1280x800) and a 440x280 promo tile."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs" / "screenshots"
OUT = ROOT / "store" / "screenshots"
OUT.mkdir(parents=True, exist_ok=True)
STORE = ROOT / "store"
FONT_BOLD = "C:/Windows/Fonts/msyhbd.ttc"
FONT_REG = "C:/Windows/Fonts/msyh.ttc"
W, H = 1280, 800


def font(size, bold=False):
    return ImageFont.truetype(FONT_BOLD if bold else FONT_REG, size)


def gradient(w, h, a=(247, 245, 255), b=(232, 227, 255)):
    img = Image.new("RGB", (w, h), a)
    px = img.load()
    for y in range(h):
        t = y / max(1, h - 1)
        for x in range(w):
            u = (x / max(1, w - 1)) * 0.35 + t * 0.65
            px[x, y] = tuple(int(a[i] + (b[i] - a[i]) * u) for i in range(3))
    return img


def rounded_mask(w, h, r):
    mask = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle([0, 0, w - 1, h - 1], radius=r, fill=255)
    return mask


def paste_shot(canvas, shot_path, box, radius=18, shadow=True):
    x, y, w, h = box
    shot = Image.open(shot_path).convert("RGBA")
    shot = shot.resize((w, h), Image.LANCZOS)
    mask = rounded_mask(w, h, radius)
    if shadow:
        sh = Image.new("RGBA", (w + 60, h + 60), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sh)
        sd.rounded_rectangle([30, 34, w + 30, h + 34], radius=radius, fill=(45, 35, 110, 80))
        sh = sh.filter(ImageFilter.GaussianBlur(18))
        canvas.paste(sh, (x - 30, y - 24), sh)
    canvas.paste(shot, (x, y), mask)


def draw_wrapped(draw, text, xy, fnt, fill, width, line_gap=10):
    x, y = xy
    line = ""
    for ch in text:
        if ch == "\n":
            draw.text((x, y), line, font=fnt, fill=fill)
            y += fnt.size + line_gap
            line = ""
            continue
        if draw.textlength(line + ch, font=fnt) > width:
            draw.text((x, y), line, font=fnt, fill=fill)
            y += fnt.size + line_gap
            line = ch
        else:
            line += ch
    if line:
        draw.text((x, y), line, font=fnt, fill=fill)
        y += fnt.size + line_gap
    return y


def make_composite(shot_name, out_name, kicker, title, bullets, shot_box):
    canvas = gradient(W, H).convert("RGBA")
    d = ImageDraw.Draw(canvas, "RGBA")
    # Soft decorative blobs.
    d.ellipse([-220, -260, 420, 320], fill=(255, 255, 255, 70))
    d.ellipse([920, 560, 1500, 1040], fill=(91, 75, 214, 24))
    d.ellipse([1080, -180, 1420, 160], fill=(255, 255, 255, 80))

    x = 82
    y = 128
    d.rounded_rectangle([x, y, x + 8, y + 28], radius=4, fill=(91, 75, 214, 255))
    d.text((x + 22, y - 4), kicker, font=font(20, True), fill=(91, 75, 214, 255))
    y += 62
    y = draw_wrapped(d, title, (x, y), font(46, True), (29, 26, 43, 255), 620, line_gap=14)
    y += 26
    for bullet in bullets:
        d.ellipse([x, y + 10, x + 10, y + 20], fill=(91, 75, 214, 255))
        y = draw_wrapped(d, bullet, (x + 24, y), font(20), (76, 70, 100, 255), 570, line_gap=12)
        y += 12
    # Footer brand.
    icon = Image.open(ROOT / "src" / "assets" / "icon48.png").convert("RGBA").resize((30, 30), Image.LANCZOS)
    canvas.paste(icon, (82, 726), icon)
    d.text((122, 730), "Video Note Studio", font=font(18, True), fill=(45, 40, 70, 255))
    d.text((122, 753), "剪藏与登录助手 · 数据只在本机流转", font=font(13), fill=(112, 106, 135, 255))

    paste_shot(canvas, DOCS / shot_name, shot_box)
    canvas.convert("RGB").save(OUT / out_name, "PNG", optimize=True)
    print("wrote", (OUT / out_name).relative_to(ROOT))


def make_promo():
    w, h = 440, 280
    canvas = gradient(w, h, (84, 72, 214), (139, 92, 246)).convert("RGBA")
    d = ImageDraw.Draw(canvas, "RGBA")
    # Opaque tinted blobs: drawing alpha directly on RGBA would turn into white
    # after the final RGB conversion.
    d.ellipse([-120, -160, 220, 180], fill=(103, 90, 225, 255))
    d.ellipse([300, 160, 560, 420], fill=(150, 116, 248, 255))
    icon = Image.open(ROOT / "src" / "assets" / "icon128.png").convert("RGBA").resize((88, 88), Image.LANCZOS)
    canvas.paste(icon, (34, 36), icon)
    d.text((34, 138), "Video Note Studio", font=font(25, True), fill=(255, 255, 255, 255))
    d.text((34, 174), "剪藏与登录助手", font=font(19, True), fill=(235, 230, 255, 255))
    d.text((34, 216), "抓登录 Cookie · 网页转笔记", font=font(15), fill=(225, 220, 255, 255))
    canvas.convert("RGB").save(STORE / "promo-440x280.png", "PNG", optimize=True)
    print("wrote", "store/promo-440x280.png")


def main():
    make_composite(
        "popup-cookie-confirm.png",
        "01-cookie-confirmation.png",
        "登录 Cookie 抓取",
        "抓取登录 Cookie，\n先看清，再发送",
        [
            "支持 YouTube、B站、抖音、TikTok、知乎、百度网盘、公众号、微博、小红书、X，以及任意网站",
            "抓取后展示每个 Cookie 的名称、域名与安全属性",
            "默认只勾选登录相关项，你确认后才会发送到本机插件",
        ],
        (810, 20, 400, 781),
    )
    make_composite(
        "popup-main.png",
        "02-one-click-clip.png",
        "一键网页剪藏",
        "把网页变成\nObsidian 笔记",
        [
            "参考 Obsidian Web Clipper 的模板、属性与变量写法",
            "正文自动提取，选中文本可作为高亮附上",
            "预览、改标题 / 目录 / 标签，一键写入你的库",
        ],
        (810, 20, 400, 781),
    )
    # Full-page app screenshots are already 1280x800; copy them as-is.
    for src, dst in [
        ("editor.png", "03-clip-editor.png"),
        ("options-templates.png", "04-templates.png"),
        ("options-privacy.png", "05-privacy-permissions.png"),
    ]:
        im = Image.open(DOCS / src).convert("RGB")
        if im.size != (W, H):
            im = im.resize((W, H), Image.LANCZOS)
        im.save(OUT / dst, "PNG", optimize=True)
        print("wrote", (OUT / dst).relative_to(ROOT))
    make_promo()
    icon = Image.open(ROOT / "src" / "assets" / "icon128.png")
    icon.save(STORE / "icon-128.png", "PNG")
    icon256 = Image.open(ROOT / "src" / "assets" / "icon256.png")
    icon256.save(STORE / "icon-256.png", "PNG")
    print("wrote store icons")


if __name__ == "__main__":
    main()
