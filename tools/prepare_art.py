"""Подготовка готового арта к слоту: обрезка по пропорции, приведение фона
к канвасу интерфейса, затухание краёв, webp.

Арт рисуется где угодно (нейростудия провайдера, внешний генератор, ручной
экспорт) — этот скрипт делает из него файл, который садится в слот без
доработок: ровно та пропорция, ровно тот тёмный фон, мягкие края.

    python tools/prepare_art.py --slot overview-pulse путь/к/картинке.png
    python tools/prepare_art.py --slot auth-network in.webp --no-grade
    python tools/prepare_art.py --slot assistant-emblem in.png --preview

Пишет в frontend/public/img/banners/<slot>.webp. `--preview` дополнительно
кладёт jpg рядом в gui-test-screenshots для быстрого просмотра.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "frontend" / "public" / "img" / "banners"
PREVIEW_DIR = ROOT / "gui-test-screenshots"

#: Канвас интерфейса — к нему приводится фон, чтобы арт растворялся в странице.
CANVAS = (1, 38, 36)  # #012624

#: Слот → пропорция, затухание краёв (доля меньшей стороны), доп. затухание
#: слева (там, где поверх арта живёт текст) и предел ширины.
SLOTS: dict[str, dict] = {
    "auth-network":     {"crop": (3, 4),  "feather": 0.06, "cap": 900},
    "overview-pulse":   {"crop": (4, 1),  "feather": 0.10, "cap": 1600},
    "assistant-emblem": {"crop": (1, 1),  "feather": 0.14, "cap": 700},
    "medcard-checkup":  {"crop": (21, 9), "feather": 0.08, "cap": 1600},
    "doctor-summary":   {"crop": (2, 1),  "feather": 0.10, "cap": 1400},
}


def crop_ratio(im: Image.Image, ratio: tuple[int, int]) -> Image.Image:
    """Центральная обрезка под точную пропорцию слота."""
    want = ratio[0] / ratio[1]
    have = im.width / im.height
    if abs(have - want) < 1e-6:
        return im
    if have > want:
        width = round(im.height * want)
        left = (im.width - width) // 2
        return im.crop((left, 0, left + width, im.height))
    height = round(im.width / want)
    top = (im.height - height) // 2
    return im.crop((0, top, im.width, top + height))


def grade_to_canvas(im: Image.Image, low: float = 0.16, high: float = 0.42) -> Image.Image:
    """Тёмный фон тянет к #012624, светлые частицы оставляет как есть.

    Генераторы дают «тёмно-синий» вместо нашей бирюзы: на странице такой арт
    читается инородным прямоугольником. Градация мягкая — по яркости, без
    порогов, поэтому ореолы вокруг частиц не рвутся.
    """
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b = px[x, y]
            lum = max(r, g, b) / 255.0
            if lum >= high:
                continue
            t = 1.0 if lum <= low else (high - lum) / (high - low)
            px[x, y] = (
                round(r * (1 - t) + CANVAS[0] * t),
                round(g * (1 - t) + CANVAS[1] * t),
                round(b * (1 - t) + CANVAS[2] * t),
            )
    return im


def feather(im: Image.Image, inset: float, fade_left: float = 0.0) -> Image.Image:
    """Растворяет края в цвет канваса: арт не лежит прямоугольником."""
    width, height = im.size
    pad = max(1, int(min(width, height) * inset))
    mask = Image.new("L", (width, height), 255)
    draw = ImageDraw.Draw(mask)
    for i in range(pad):
        alpha = int(255 * (i / pad) ** 0.8)
        draw.rectangle((0, i, width, i), fill=alpha)
        draw.rectangle((0, height - 1 - i, width, height - 1 - i), fill=alpha)
        draw.rectangle((i, 0, i, height), fill=alpha)
        draw.rectangle((width - 1 - i, 0, width - 1 - i, height), fill=alpha)
    if fade_left > 0:
        span = int(width * fade_left)
        for i in range(span):
            alpha = int(255 * (i / span) ** 1.1)
            band = Image.new("L", (1, height), alpha)
            mask.paste(ImageChops.darker(mask.crop((i, 0, i + 1, height)), band), (i, 0))
    canvas = Image.new("RGB", (width, height), CANVAS)
    canvas.paste(im, (0, 0), mask)
    return canvas


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("source", help="исходная картинка (png/jpg/webp)")
    parser.add_argument("--slot", required=True, choices=sorted(SLOTS))
    parser.add_argument("--no-grade", action="store_true", help="не трогать цвет фона")
    parser.add_argument("--no-feather", action="store_true", help="не затухать края")
    parser.add_argument("--fade-left", type=float, default=0.0, help="доп. затухание слева, 0..1")
    parser.add_argument("--preview", action="store_true", help="положить jpg для просмотра")
    args = parser.parse_args()

    source = Path(args.source)
    if not source.is_file():
        print(f"нет файла: {source}")
        return 2

    spec = SLOTS[args.slot]
    image = Image.open(source).convert("RGB")
    before = image.size
    image = crop_ratio(image, spec["crop"])
    if not args.no_grade:
        image = grade_to_canvas(image)
    if not args.no_feather:
        image = feather(image, spec["feather"], args.fade_left)
    if image.width > spec["cap"]:
        image = image.resize(
            (spec["cap"], round(spec["cap"] * image.height / image.width)), Image.LANCZOS
        )

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    target = OUT_DIR / f"{args.slot}.webp"
    image.save(target, "WEBP", quality=88, method=6)
    print(f"{before[0]}×{before[1]} → {image.width}×{image.height}  "
          f"{target.relative_to(ROOT)}  {target.stat().st_size // 1024} КБ")

    if args.preview:
        PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
        preview = PREVIEW_DIR / f"art-{args.slot}.jpg"
        image.save(preview, "JPEG", quality=92)
        print(f"превью: {preview.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
