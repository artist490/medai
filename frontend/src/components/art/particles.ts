// Детерминированный псевдослучайный поток для иллюстраций.
//
// Частицы должны стоять на одних и тех же местах при каждом рендере: иначе
// картинка «дрожит» при переключении вкладок и не совпадает с макетом.
// Math.random для этого не годится — берём seeded PRNG (mulberry32) и
// считаем точки один раз на уровне модуля.
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export type Dot = { x: number; y: number; r: number; o: number }

/** Россыпь точек в прямоугольнике: позиция, радиус и прозрачность. */
export function scatter(
  count: number,
  seed: number,
  box: { x0: number; y0: number; x1: number; y1: number },
  radius: [number, number] = [0.6, 2.2],
  opacity: [number, number] = [0.12, 0.5],
): Dot[] {
  const rand = seeded(seed)
  return Array.from({ length: count }, () => ({
    x: box.x0 + rand() * (box.x1 - box.x0),
    y: box.y0 + rand() * (box.y1 - box.y0),
    r: radius[0] + rand() * (radius[1] - radius[0]),
    o: opacity[0] + rand() * (opacity[1] - opacity[0]),
  }))
}

/** Точки на сфере, спроецированной на круг: плотнее к краю, как у орба. */
export function sphere(count: number, seed: number, cx: number, cy: number, radius: number): Dot[] {
  const rand = seeded(seed)
  return Array.from({ length: count }, () => {
    const angle = rand() * Math.PI * 2
    // pow < 1 прижимает точки к краю — читается как объём, а не как диск
    const dist = radius * Math.pow(rand(), 0.38)
    return {
      x: cx + Math.cos(angle) * dist,
      y: cy + Math.sin(angle) * dist,
      r: 0.7 + rand() * 1.6,
      o: 0.18 + (dist / radius) * 0.55 + rand() * 0.15,
    }
  })
}
