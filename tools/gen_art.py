"""Генерация арта для пяти слотов через PlusVibe (OpenAI-совместимый API).

Промты — из DESIGN_BANNERS.md (не переписываем их здесь, а берём оттуда,
чтобы правка текста не расходилась с документацией).

    python tools/gen_art.py --dry-run          # показать план и цену, ничего не тратя
    python tools/gen_art.py                    # сгенерировать все пять
    python tools/gen_art.py --only assistant-emblem
    python tools/gen_art.py --force            # перегенерировать уже готовые

Кладёт результат в frontend/public/img/banners/<slot>.webp — оттуда его
подхватывает ArtSlot по обычному URL, без импорта в бандл.

Края приводятся ровно к #012624 (канвас интерфейса): арт растворяется на фоне,
а не лежит светлым прямоугольником.
"""
from __future__ import annotations

import argparse
import base64
import json
import sys
from pathlib import Path

import httpx
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ENV_FILE = ROOT / "backend" / ".env"
PROMPTS_FILE = ROOT / "DESIGN_BANNERS.md"
OUT_DIR = ROOT / "frontend" / "public" / "img" / "banners"

CANVAS = (1, 38, 36)  # #012624 — фон интерфейса
MODEL = "gpt-image-2"

# Слот → раздел в DESIGN_BANNERS.md, размер запроса и итоговая пропорция.
# Размеры — из списка, который принимает модель: 1024x1024, 1792x1024,
# 1024x1792, 1024x768, 768x1024, 1536x1024, 1024x1536, 2016x864.
SLOTS = {
    "auth-network": {
        "doc": 1,
        "size": "768x1024",       # ровно 3:4
        "crop": (3, 4),
        "feather": 0.06,
        "note": "вход/регистрация, портрет 3:4",
    },
    "overview-pulse": {
        "doc": 2,
        "size": "2016x864",       # 21:9, обрезаем по центру до 4:1
        "crop": (4, 1),
        "feather": 0.10,
        "fade_left": 0.30,        # слева живёт заголовок пустого состояния
        "note": "обзор, пустое состояние, полоса 4:1",
    },
    "assistant-emblem": {
        "doc": 3,
        "size": "1024x1024",      # ровно 1:1
        "crop": (1, 1),
        "feather": 0.14,
        "note": "чат, эмблема 1:1",
    },
    "medcard-checkup": {
        "doc": 4,
        "size": "2016x864",       # ровно 21:9
        "crop": (21, 9),
        "feather": 0.08,
        "note": "медкарта, промо-полоса чек-апа 21:9",
    },
    "doctor-summary": {
        "doc": 5,
        "size": "1792x1024",      # 7:4, обрезаем до 2:1
        "crop": (2, 1),
        "feather": 0.10,
        "note": "карточка пациента, фон сводки 2:1",
    },
}

#: Оценка стоимости одного изображения при указанном размере (₽), по прайсу
#: /api/media/price-table. Нужна только для проверки баланса до траты.
PRICE = {"768x1024": 0.53, "1024x1024": 0.53, "1536x1024": 2.70, "2016x864": 2.70, "1792x1024": 2.70}


def read_env() -> dict[str, str]:
    env: dict[str, str] = {}
    for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            env[key.strip()] = value.strip().strip('"').strip("'")
    return env


def load_prompts() -> dict[int, str]:
    """Достаёт промты из DESIGN_BANNERS.md: блоки ``` после каждого «## N.»."""
    text = PROMPTS_FILE.read_text(encoding="utf-8")
    prompts: dict[int, str] = {}
    current: int | None = None
    inside = False
    buffer: list[str] = []
    for line in text.splitlines():
        if line.startswith("## "):
            current = None
            inside = False
            head = line[3:].strip()
            if head[:1].isdigit():
                current = int(head.split(".")[0])
            continue
        if current is None:
            continue
        if line.startswith("```"):
            if inside:
                prompts[current] = " ".join(" ".join(buffer).split())
                buffer, inside = [], False
            else:
                inside = True
            continue
        if inside:
            buffer.append(line)
    return prompts


def negative_block() -> str:
    """Негатив из документации: генераторы охотно рисуют буквы и клипарт."""
    text = PROMPTS_FILE.read_text(encoding="utf-8")
    marker = "**Negative (добавлять к каждому):**"
    start = text.find(marker)
    if start == -1:
        return ""
    start = text.find("```", start)
    end = text.find("```", start + 3)
    if start == -1 or end == -1:
        return ""
    return " ".join(text[start + 3:end].split())


def balance(client: httpx.Client, key: str, base_root: str) -> float | None:
    try:
        resp = client.get(f"{base_root}/v1/balance", headers={"Authorization": f"Bearer {key}"})
        resp.raise_for_status()
        return float(resp.json().get("balance_rub", 0))
    except (httpx.HTTPError, ValueError, TypeError):
        return None


def crop_to(im: Image.Image, ratio: tuple[int, int]) -> Image.Image:
    """Центральная обрезка под точную пропорцию слота."""
    want = ratio[0] / ratio[1]
    have = im.width / im.height
    if abs(have - want) < 1e-6:
        return im
    if have > want:  # шире, чем нужно — режем бока
        width = round(im.height * want)
        left = (im.width - width) // 2
        return im.crop((left, 0, left + width, im.height))
    height = round(im.width / want)
    top = (im.height - height) // 2
    return im.crop((0, top, im.width, top + height))


def feather(im: Image.Image, inset: float, fade_left: float = 0.0) -> Image.Image:
    """Растворяет края в цвет канваса: арт не лежит прямоугольником.

    inset — доля меньшей стороны, на которую уходит затухание.
    fade_left — дополнительное затухание слева (там текст поверх арта).
    """
    width, height = im.size
    pad = max(1, int(min(width, height) * inset))
    mask = Image.new("L", (width, height), 255)
    draw = ImageDraw.Draw(mask)
    # По краям — градиент из полос: каждая полоса чуть темнее предыдущей.
    for i in range(pad):
        alpha = int(255 * (i / pad) ** 0.75)
        draw.rectangle((0, i, width, i), fill=alpha)
        draw.rectangle((0, height - 1 - i, width, height - 1 - i), fill=alpha)
        draw.rectangle((i, 0, i, height), fill=alpha)
        draw.rectangle((width - 1 - i, 0, width - 1 - i, height), fill=alpha)
    if fade_left > 0:
        span = int(width * fade_left)
        for i in range(span):
            alpha = int(255 * (i / span) ** 1.2)
            # Не осветляем уже затушеванный край — берём минимум.
            band = Image.new("L", (1, height), alpha)
            strip = mask.crop((i, 0, i + 1, height))
            from PIL import ImageChops
            mask.paste(ImageChops.darker(strip, band), (i, 0))
    canvas = Image.new("RGB", (width, height), CANVAS)
    canvas.paste(im, (0, 0), mask)
    return canvas


def generate(client: httpx.Client, key: str, base: str, prompt: str, size: str) -> Image.Image:
    headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    body = {"model": MODEL, "prompt": prompt, "n": 1, "size": size}
    resp = client.post(f"{base}/images/generations", headers=headers, json=body)
    if resp.status_code != 200:
        raise RuntimeError(f"API {resp.status_code}: {resp.text[:300]}")
    item = resp.json()["data"][0]
    if item.get("b64_json"):
        raw = base64.b64decode(item["b64_json"])
    elif item.get("url"):
        raw = client.get(item["url"]).content
    else:
        raise RuntimeError(f"неожиданный ответ: {list(item)}")
    from io import BytesIO

    return Image.open(BytesIO(raw)).convert("RGB")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", action="append", choices=sorted(SLOTS))
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()

    env = read_env()
    key = env.get("LLM_API_KEY", "")
    if not key:
        print("В backend/.env нет LLM_API_KEY")
        return 2
    base = env.get("LLM_BASE_URL", "https://plusvibeapi.ru/v1").rstrip("/")
    root = base.rsplit("/v1", 1)[0]

    prompts = load_prompts()
    negative = negative_block()
    todo = args.only or list(SLOTS)
    missing = [slot for slot in todo if SLOTS[slot]["doc"] not in prompts]
    if missing:
        print("В DESIGN_BANNERS.md нет промтов для:", ", ".join(missing))
        return 2

    total = sum(PRICE.get(SLOTS[s]["size"], 0) for s in todo)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    with httpx.Client(timeout=300.0) as client:
        left = balance(client, key, root)
        print(f"модель {MODEL} | баланс: {left if left is not None else '?'} ₽ | нужно: {total:.2f} ₽")
        for slot in todo:
            spec = SLOTS[slot]
            target = OUT_DIR / f"{slot}.webp"
            state = "готово" if target.exists() else "нет"
            print(f"  {slot:<17} {spec['size']:<10} {PRICE.get(spec['size'], 0):>5.2f} ₽  [{state}] {spec['note']}")
        if args.dry_run:
            return 0
        if left is not None and left < total:
            print(f"\nНедостаточно средств: баланс {left:.2f} ₽, нужно {total:.2f} ₽.")
            print("Пополните баланс PlusVibe и запустите снова.")
            return 3

        for slot in todo:
            spec = SLOTS[slot]
            target = OUT_DIR / f"{slot}.webp"
            if target.exists() and not args.force:
                print(f"{slot}: уже есть, пропускаю (--force чтобы перегенерировать)")
                continue
            prompt = prompts[spec["doc"]]
            if negative:
                prompt = f"{prompt}\n\nAvoid: {negative}"
            print(f"{slot}: генерация {spec['size']} …", flush=True)
            try:
                image = generate(client, key, base, prompt, spec["size"])
            except (RuntimeError, httpx.HTTPError, KeyError, IndexError) as exc:
                print(f"  ошибка: {exc}")
                return 1
            image = crop_to(image, spec["crop"])
            image = feather(image, spec["feather"], spec.get("fade_left", 0.0))
            # Ширина под 2× слота: на ретине не мылит, вес остаётся десятками КБ.
            cap = 1600 if spec["crop"][0] / spec["crop"][1] >= 3 else 1200
            if image.width > cap:
                image = image.resize((cap, round(cap * image.height / image.width)), Image.LANCZOS)
            image.save(target, "WEBP", quality=86, method=6)
            print(f"  → {target.relative_to(ROOT)} ({image.width}×{image.height}, {target.stat().st_size // 1024} КБ)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
