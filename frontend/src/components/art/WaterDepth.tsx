// Слот «doctor-summary» (2:1): «глубина воды» — концентрические тиловые слои
// на светлой подложке с маркером.
//
// Блок сводки широкий и низкий, поэтому слои нарисованы дугами с центром
// далеко за верхней границей: в кадр попадает только их нижняя часть.
// В середине слои гаснут — там лежит текст сводки.
const W = 1200
const H = 240

// Дуги уровней: радиус, вертикальный сдвиг центра, прозрачность обводки.
const LEVELS = Array.from({ length: 11 }, (_, i) => {
  const t = i / 10
  return {
    r: 300 + t * 640,
    cy: -140 + t * 46,
    o: 0.42 - t * 0.3,
  }
})

export default function WaterDepth({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      aria-hidden
      focusable="false"
      className={className}
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <linearGradient id="depth-water" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f1f8f8" stopOpacity="1" />
          <stop offset="55%" stopColor="#e9f4f4" stopOpacity="1" />
          <stop offset="100%" stopColor="#dff0ef" stopOpacity="1" />
        </linearGradient>
        <radialGradient id="depth-marker" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#e62a7b" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#e62a7b" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="depth-fade" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.5" />
          <stop offset="46%" stopColor="#ffffff" stopOpacity="0.72" />
          <stop offset="80%" stopColor="#ffffff" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0.38" />
        </linearGradient>
      </defs>

      <rect x="0" y="0" width={W} height={H} fill="url(#depth-water)" />

      {/* Уровни глубины */}
      <g fill="none" stroke="#7cc9c5" strokeWidth="0.9">
        {LEVELS.map((l, i) => (
          <path
            key={`l${i}`}
            d={`M${-80} ${l.cy + l.r} A ${l.r} ${l.r} 0 0 1 ${W + 80} ${l.cy + l.r}`}
            opacity={l.o}
          />
        ))}
      </g>

      {/* Поверхность воды */}
      <path
        d="M0 34 C 190 18 380 46 600 30 S 1010 14 1200 36"
        fill="none"
        stroke="#0e9e99"
        strokeOpacity="0.22"
        strokeWidth="1"
      />

      {/* Маркер внимания */}
      <circle cx="952" cy="104" r="24" fill="url(#depth-marker)" />
      <circle cx="952" cy="104" r="3.6" fill="#e62a7b" opacity="0.85" />
      <circle cx="952" cy="104" r="11" fill="none" stroke="#e62a7b" strokeOpacity="0.28" strokeWidth="0.9" />

      {/* Редкая взвесь */}
      <g fill="#7cc9c5" opacity="0.5">
        <circle cx="128" cy="150" r="1.6" />
        <circle cx="246" cy="188" r="1.2" />
        <circle cx="86" cy="104" r="1.4" />
        <circle cx="392" cy="212" r="1.1" />
        <circle cx="700" cy="170" r="1.5" />
        <circle cx="836" cy="204" r="1.2" />
        <circle cx="1094" cy="176" r="1" />
        <circle cx="560" cy="96" r="1.3" />
      </g>

      {/* Середина гасится под текст */}
      <rect x="0" y="0" width={W} height={H} fill="url(#depth-fade)" />
    </svg>
  )
}
