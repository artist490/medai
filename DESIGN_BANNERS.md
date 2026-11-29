# Баннеры и иллюстрации: промты для ИИ-генерации

Дата: 2026-11-28. Стиль — Auros (тёмный бирюзовый терминал, см. DESIGN_PLAN.md).
Куда класть: `frontend/public/img/banners/` (webp, локально — без CDN). Текст на
баннерах НЕ генерируем — только чистый фон/арт, надписи накладывает интерфейс.

## Общие правила для всех промтов

- База промта на английском (генераторы понимают его точнее), после промта —
  негативный блок.
- Палитра жёстко зашита hex-кодами, чтобы арт сливался с фоном интерфейса:
  канвас `#012624`, тил `#00827c`, аква `#cbfffc`, лаванда `#fde9ff`.
- Никакого текста, букв, логотипов и водяных знаков — генераторы портят буквы.
- Никаких людей, рук, стетоскопов-клипартов — «медицинскость» делаем линиями
  пульса и частицами, не атрибутами.

**Negative (добавлять к каждому):**
```
text, letters, words, logo, watermark, people, hands, face, stethoscope, doctor,
3D render, glossy plastic, clipart, cartoon, bright background, white background,
frame, border, noise, jpeg artifacts
```

## 1. Auth-страница — арт справа (портрет 3:4, ~1024×1365)

Молекулярная «спектральная сеть»: круги-узлы и тонкие соединительные линии,
часть узлов светится как биолюминесцентные орбы.

```
Minimal flat vector illustration on a very dark teal background #012624. An abstract
molecular network diagram: thin silver lines #bbc7c6 connecting circular nodes of
different sizes, several nodes glowing as bioluminescent orbs in cyan-teal #00827c
and #cbfffc, two or three accent nodes in pale lavender pink #fde9ff. Composition
sits in the lower right third, generous empty dark space above. Clean geometric
precision, fintech terminal aesthetic, subtle depth, no gradients except soft
orb glow. High detail, crisp edges.
```

## 2. Обзор, пустое состояние «Медкарта ждёт первого замера» (4:1, ~1600×400)

Горизонтальная волна пульса (ЭКГ), собранная из частиц-точек, один пик — лавандовый орб.

```
Wide minimal illustration on dark teal background #012624. A horizontal
electrocardiogram pulse line drawn as a stream of tiny glowing particles: most
dots in muted teal #00827c, the waveform peaks brighter in cyan #cbfffc, and one
single peak marked by a large soft glowing orb in pale lavender pink #fde9ff.
Thin elegant line, vast negative space on both sides, cinematic fintech terminal
mood, flat vector style, crisp and quiet.
```

## 3. Чат, приветствие ассистента (квадрат 1:1, ~512×512)

Малый эмблемный орб: сфера из частиц с крестом здоровья из точек внутри.

```
Small emblem illustration on dark teal background #012624. A sphere assembled from
hundreds of tiny glowing dots, teal #00827c and pale cyan #cbfffc, with a subtle
health cross constellation of five brighter dots inside, one dot accented in pale
lavender pink #fde9ff. Centered, symmetric, minimal fintech style, soft orb glow
only, flat vector look.
```

## 4. Медкарта, промо-полоса «Диспансеризация / чек-ап» (21:9, ~1680×720)

Спокойная горизонтальная сцена: линия горизонта с аврора-градиентом и редкими
частицами — фон под текст, левая треть пустая.

```
Ultra-wide minimal background illustration on dark teal #012624. A calm horizon
line of glowing bioluminescent particles in cyan #cbfffc with a faint aurora
gradient band from teal #00827c to pale lavender pink #fde9ff just above the
horizon, a few scattered floating dots. The left third completely empty dark
space for text overlay. Cinematic, quiet, flat vector, no objects.
```

## 5. Кабинет врача, фон сводки к приёму (2:1, ~1200×600)

Топография «глубины воды»: мягкие концентрические тил-слои, как глубина,
с одной точкой-маркером.

```
Abstract background illustration on dark teal #012624. Soft concentric layers of
slightly lighter teal surfaces (#011d1c to #003734) reading as underwater depth
levels, thin silver contour lines #bbc7c6, a single glowing marker dot in pale
lavender pink #fde9ff floating in the upper right. No objects, no text, minimal
geometric fintech terminal aesthetic, flat vector, large empty areas.
```

## Технические заметки

- Генерировать в 2× от размера слота, отдавать в webp (качество 82+): тёмный фон
  сжимается отлично, 60–120 КБ на баннер.
- Фон должен быть ровно #012624 по краям — если генератор даёт градиент к краям,
  обрезать/заливать край тем же цветом, чтобы арт «растворялся» в интерфейсе.
- Если модель (например, генератор с цитатами) вставляет текст — усиливать негатив:
  `typography, letters, numbers`.
- Приемлемые генераторы: любой с сильным вектор-минимализмом; промты рассчитаны
  на «flat vector illustration» формулировку.
