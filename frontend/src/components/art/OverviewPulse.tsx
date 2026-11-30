// Слот «overview-pulse» (4:1): линия пульса из частиц на светлой подложке.
//
// Ровный ритм точек и один высокий пик с розовым маркером — «пока пусто,
// но будет». Никаких тёмных заливок: полоса живёт как графика на фоне страницы.
import { scatter } from './particles'

const W = 1200
const H = 300

// Профиль линии: спокойный фон + два пика. Значения заданы руками, чтобы
// ритм читался как кардиограмма, а не как случайный шум.
const PEAKS: [number, number, number][] = [
  // [центр, высота, ширина]
  [200, 26, 70],
  [420, 120, 60],
  [560, 74, 52],
  [700, 34, 66],
]

function heightAt(x: number): number {
  let h = 0
  for (const [c, amp, w] of PEAKS) {
    h += amp * Math.exp(-((x - c) ** 2) / (2 * w * w))
  }
  return h
}

// Точки линии: шаг 7px, лёгкая дрожь по вертикали — «живой» ряд.
const JITTER = scatter(180, 617, { x0: 0, y0: -2.2, x1: 1, y1: 2.2 }, [0, 0], [0, 0])
const LINE = Array.from({ length: 171 }, (_, i) => {
  const x = 20 + i * 6.8
  return {
    x,
    y: H / 2 - heightAt(x) * 0.78 + JITTER[i].y,
    r: 1.1 + (heightAt(x) / 120) * 1.5,
    o: 0.35 + (heightAt(x) / 120) * 0.6,
  }
})

// Маркер — на первом пике.
const MARK_X = 20 + Math.round(((420 - 20) / 6.8)) * 6.8
const MARK_Y = H / 2 - heightAt(420) * 0.78

export default function OverviewPulse({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      aria-hidden
      focusable="false"
      className={className}
      preserveAspectRatio="xMidYMid meet"
    >
      <defs>
        <linearGradient id="pulse-band" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#e4f5f4" stopOpacity="0" />
          <stop offset="55%" stopColor="#e4f5f4" stopOpacity="0.75" />
          <stop offset="100%" stopColor="#e4f5f4" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="pulse-line" x1="0" y1="0" x2={W} y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#9fd6d3" />
          <stop offset="42%" stopColor="#13b5b0" />
          <stop offset="100%" stopColor="#5fd3ce" />
        </linearGradient>
      </defs>

      {/* Мягкая тиловая полоса по центру */}
      <rect x="0" y={H / 2 - 70} width={W} height="140" fill="url(#pulse-band)" />

      {/* Базовая линия-ось */}
      <line x1="20" y1={H / 2} x2={W - 20} y2={H / 2} stroke="#dbeae9" strokeWidth="1" strokeDasharray="2 6" />

      {/* Точки пульса */}
      <g fill="url(#pulse-line)">
        {LINE.map((d, i) => (
          <circle key={`p${i}`} cx={d.x} cy={d.y} r={d.r} opacity={d.o} />
        ))}
      </g>

      {/* Маркер пика: розовый орб — единственный акцент */}
      <circle cx={MARK_X} cy={MARK_Y} r="26" fill="#e62a7b" opacity="0.1" />
      <circle cx={MARK_X} cy={MARK_Y} r="13" fill="#e62a7b" opacity="0.18" />
      <circle cx={MARK_X} cy={MARK_Y} r="5.5" fill="#e62a7b" />
    </svg>
  )
}
