// Слот «auth-network» (3:4): спектральная сеть — узлы-орбы на тонких линиях.
//
// Композиция вертикальная, центр тяжести в нижней трети: верх остаётся
// воздухом, поэтому портрет не спорит с заголовком слева от него.
// Объём — только тоном заливки (radialGradient), без filter/glow.
import { scatter } from './particles'

const W = 600
const H = 800

// Ядро и опорные узлы: координаты заданы руками, чтобы сеть выглядела
// построенной, а не случайной.
const CX = 330
const CY = 545
const NODES: [number, number, number][] = [
  [330, 205, 6],
  [150, 300, 8],
  [470, 330, 5],
  [92, 470, 6],
  [520, 500, 9],
  [205, 620, 7],
  [455, 655, 6],
  [300, 720, 5],
  [120, 690, 4],
  [540, 745, 4],
]

const DUST = scatter(120, 20261129, { x0: 40, y0: 140, x1: 560, y1: 780 }, [0.5, 1.9], [0.1, 0.42])
const ORBIT_DUST = scatter(46, 7701, { x0: 120, y0: 340, x1: 540, y1: 750 }, [0.6, 1.5], [0.16, 0.4])

export default function SpectralNetwork({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      aria-hidden
      focusable="false"
      className={className}
      preserveAspectRatio="xMidYMid meet"
    >
      <defs>
        <radialGradient id="net-core" cx="36%" cy="30%" r="74%">
          <stop offset="0%" stopColor="#172554" />
          <stop offset="44%" stopColor="#1e3a8a" />
          <stop offset="78%" stopColor="#172554" />
          <stop offset="100%" stopColor="#0b296f" />
        </radialGradient>
        <radialGradient id="net-orb" cx="40%" cy="34%" r="70%">
          <stop offset="0%" stopColor="#4a67d0" />
          <stop offset="60%" stopColor="#172554" />
          <stop offset="100%" stopColor="#0b296f" />
        </radialGradient>
        <radialGradient id="net-veil" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#e8edf9" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Мягкое пятно под ядром — глубина без свечения */}
      <ellipse cx={CX} cy={CY} rx="250" ry="250" fill="url(#net-veil)" />

      {/* Орбиты */}
      <g stroke="#9fb0d6" fill="none" strokeWidth="0.9">
        <ellipse cx={CX} cy={CY} rx="205" ry="205" opacity="0.16" />
        <ellipse cx={CX} cy={CY} rx="150" ry="150" opacity="0.2" />
        <ellipse cx={CX} cy={CY} rx="96" ry="96" opacity="0.26" />
        <ellipse cx={CX} cy={CY} rx="240" ry="240" opacity="0.1" />
      </g>

      {/* Каркас: радиальные связи от ядра и хорды между узлами */}
      <g stroke="#9fb0d6" strokeWidth="0.9" fill="none" opacity="0.32">
        {NODES.map(([x, y]) => (
          <line key={`r${x}-${y}`} x1={CX} y1={CY} x2={x} y2={y} />
        ))}
        <line x1="150" y1="300" x2="470" y2="330" opacity="0.6" />
        <line x1="92" y1="470" x2="520" y2="500" opacity="0.6" />
        <line x1="205" y1="620" x2="455" y2="655" opacity="0.6" />
        <line x1="330" y1="205" x2="520" y2="500" opacity="0.45" />
        <line x1="150" y1="300" x2="92" y2="470" opacity="0.45" />
        <line x1="470" y1="330" x2="520" y2="500" opacity="0.45" />
        <line x1="205" y1="620" x2="300" y2="720" opacity="0.45" />
        <line x1="455" y1="655" x2="300" y2="720" opacity="0.45" />
      </g>

      {/* Пыль: спектральная составляющая сети */}
      <g fill="#172554">
        {DUST.map((d, i) => (
          <circle key={`d${i}`} cx={d.x} cy={d.y} r={d.r} opacity={d.o} />
        ))}
      </g>
      <g fill="#4a67d0">
        {ORBIT_DUST.map((d, i) => (
          <circle key={`o${i}`} cx={d.x} cy={d.y} r={d.r} opacity={d.o} />
        ))}
      </g>

      {/* Узлы: полая сфера — тон, не заливка */}
      {NODES.map(([x, y, r]) => (
        <g key={`n${x}-${y}`}>
          <circle cx={x} cy={y} r={r} fill="url(#net-orb)" stroke="#172554" strokeOpacity="0.5" strokeWidth="0.9" />
          <circle cx={x} cy={y} r={r + 5} fill="none" stroke="#172554" strokeOpacity="0.14" strokeWidth="0.8" />
        </g>
      ))}

      {/* Ядро — единственный крупный залитый объект */}
      <circle cx={CX} cy={CY} r="44" fill="url(#net-core)" stroke="#172554" strokeOpacity="0.55" strokeWidth="1" />
      <circle cx={CX} cy={CY} r="60" fill="none" stroke="#172554" strokeOpacity="0.16" strokeWidth="0.9" />

      {/* Акценты: лаванда только точкой */}
      <circle cx="418" cy="452" r="4" fill="#e62a7b" opacity="0.95" />
      <circle cx="238" cy="500" r="2.6" fill="#ffffff" opacity="0.8" />
      <circle cx="392" cy="596" r="2.2" fill="#ffffff" opacity="0.7" />
      <circle cx="272" cy="655" r="2" fill="#ffffff" opacity="0.6" />
    </svg>
  )
}
