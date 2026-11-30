// Слот «assistant-emblem» (1:1): сфера из частиц с крестом здоровья внутри.
//
// Плотность точек растёт к краю — силуэт читается как шар, а не как диск.
// Крест — контуром и точками, без заливки: это эмблема, а не иконка аптечки.
import { sphere } from './particles'

const SIZE = 400
const C = SIZE / 2
const R = 148

const CLOUD = sphere(150, 4417, C, C, R)
const HALO = sphere(44, 9021, C, C, R + 22)

// Крест: стойка 26×120, перекладина 120×26. Крупный — эмблема живёт
// на экране 112 px, мелкий крест в таком масштабе сливается с точками.
const CROSS = 'M187 140h26v47h47v26h-47v47h-26v-47h-47v-26h47z'

// Пять ярких точек по кресту — «созвездие здоровья».
const CROSS_DOTS: [number, number][] = [
  [200, 148],
  [200, 200],
  [200, 252],
  [148, 200],
  [252, 200],
]

export default function AssistantEmblem({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      aria-hidden
      focusable="false"
      className={className}
      preserveAspectRatio="xMidYMid meet"
    >
      <defs>
        <radialGradient id="emblem-body" cx="42%" cy="36%" r="68%">
          <stop offset="0%" stopColor="#1e3a8a" stopOpacity="0.85" />
          <stop offset="62%" stopColor="#4a67d0" stopOpacity="0.6" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0.1" />
        </radialGradient>
        <radialGradient id="emblem-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#1e3a8a" stopOpacity="0.28" />
          <stop offset="70%" stopColor="#1e3a8a" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>

      <circle cx={C} cy={C} r={R + 34} fill="url(#emblem-glow)" />
      <circle cx={C} cy={C} r={R} fill="url(#emblem-body)" />

      {/* Внешний контур: держит силуэт, когда точек мало на печати */}
      <circle cx={C} cy={C} r={R} fill="none" stroke="#172554" strokeOpacity="0.18" strokeWidth="0.9" />
      <circle cx={C} cy={C} r={R + 14} fill="none" stroke="#172554" strokeOpacity="0.08" strokeWidth="0.8" />

      {/* Оболочка из частиц */}
      <g fill="#4a67d0">
        {HALO.map((d, i) => (
          <circle key={`h${i}`} cx={d.x} cy={d.y} r={d.r * 0.8} opacity={d.o * 0.55} />
        ))}
      </g>
      <g fill="#172554">
        {CLOUD.map((d, i) => (
          <circle key={`c${i}`} cx={d.x} cy={d.y} r={d.r} opacity={d.o} />
        ))}
      </g>

      {/* Крест здоровья */}
      <path d={CROSS} fill="none" stroke="#ffffff" strokeOpacity="0.6" strokeWidth="1.8" strokeLinejoin="round" />
      <g fill="#e62a7b">
        {CROSS_DOTS.map(([x, y]) => (
          <circle key={`x${x}-${y}`} cx={x} cy={y} r="4.2" />
        ))}
      </g>
      <g fill="#172554" opacity="0.8">
        <circle cx="200" cy="174" r="1.7" />
        <circle cx="200" cy="226" r="1.7" />
        <circle cx="174" cy="200" r="1.7" />
        <circle cx="226" cy="200" r="1.7" />
      </g>

      {/* Ядро — единственная светлая точка в центре */}
      <circle cx={C} cy={C} r="6" fill="#e62a7b" opacity="0.92" />
    </svg>
  )
}
