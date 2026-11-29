// Слот «doctor-summary» (2:1): «глубина воды» — концентрические тил-слои
// с маркером.
//
// Блок сводки широкий и низкий (≈8:1), поэтому слои нарисованы дугами
// с центром далеко за верхней границей: в кадр попадает только их нижняя
// часть, и она читается как горизонтальные уровни глубины. В середине
// слои гаснут — там лежит текст сводки.
const W = 1200
const H = 240

// Дуги уровней: радиус, вертикальный сдвиг центра, прозрачность обводки.
const LEVELS = Array.from({ length: 11 }, (_, i) => {
  const t = i / 10
  return {
    r: 300 + t * 640,
    cy: -140 + t * 46,
    o: 0.5 - t * 0.34,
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
          <stop offset="0%" stopColor="#003734" stopOpacity="0.9" />
          <stop offset="55%" stopColor="#012d2b" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#011d1c" stopOpacity="0.95" />
        </linearGradient>
        <radialGradient id="depth-marker" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fde9ff" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#fde9ff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="depth-fade" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#012624" stopOpacity="0.42" />
          <stop offset="46%" stopColor="#012624" stopOpacity="0.66" />
          <stop offset="80%" stopColor="#012624" stopOpacity="0.2" />
          <stop offset="100%" stopColor="#012624" stopOpacity="0.34" />
        </linearGradient>
      </defs>

      <rect x="0" y="0" width={W} height={H} fill="url(#depth-water)" />

      {/* Уровни глубины: дуги, уходящие вниз от невидимого центра */}
      <g fill="none" stroke="#7fb3ad" strokeWidth="0.9">
        {LEVELS.map((l, i) => (
          <path
            key={`l${i}`}
            d={`M${-80} ${l.cy + l.r} A ${l.r} ${l.r} 0 0 1 ${W + 80} ${l.cy + l.r}`}
            opacity={l.o}
          />
        ))}
      </g>

      {/* Поверхность: светлая линия сверху, как у воды в разрезе */}
      <path
        d="M0 34 C 190 18 380 46 600 30 S 1010 14 1200 36"
        fill="none"
        stroke="#cbfffc"
        strokeOpacity="0.13"
        strokeWidth="1"
      />

      {/* Маркер: единственная точка внимания. Держим у вертикального центра —
          блок низкий, всё выше и ниже уходит за кадр при обрезке. */}
      <circle cx="952" cy="104" r="24" fill="url(#depth-marker)" />
      <circle cx="952" cy="104" r="3.6" fill="#fde9ff" opacity="0.9" />
      <circle cx="952" cy="104" r="11" fill="none" stroke="#fde9ff" strokeOpacity="0.3" strokeWidth="0.9" />

      {/* Редкая взвесь — чтобы глубина не была пустой заливкой */}
      <g fill="#9fe9e1" opacity="0.5">
        <circle cx="128" cy="150" r="1.6" />
        <circle cx="246" cy="188" r="1.2" />
        <circle cx="86" cy="104" r="1.4" />
        <circle cx="392" cy="212" r="1.1" />
        <circle cx="700" cy="170" r="1.5" />
        <circle cx="836" cy="204" r="1.2" />
        <circle cx="1094" cy="176" r="1" />
        <circle cx="560" cy="96" r="1.3" />
      </g>

      {/* Середина гасится: поверх лежит текст сводки */}
      <rect x="0" y="0" width={W} height={H} fill="url(#depth-fade)" />
    </svg>
  )
}
