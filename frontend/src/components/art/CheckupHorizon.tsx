// Слот «medcard-checkup» (21:9): светлый «горизонт» — тонкие тиловые волокна
// и частицы на белой карточке.
//
// Левая треть остаётся почти пустой — поверх арта лежит текст промо-полосы.
// Никаких тёмных заливок: промо-плитка белая, арт живёт как графика, а не как фон.
import { scatter } from './particles'

const W = 840
const H = 360
const HORIZON = 252

// Пыль у горизонта: слева почти пусто, к правой трети плотнее.
const NEAR = scatter(150, 1207, { x0: 250, y0: 236, x1: 830, y1: 300 }, [0.6, 2.1], [0.18, 0.62])
const FAR = scatter(90, 3319, { x0: 300, y0: 150, x1: 838, y1: 250 }, [0.5, 1.6], [0.12, 0.4])
const DEEP = scatter(60, 5521, { x0: 280, y0: 300, x1: 838, y1: 352 }, [0.5, 1.4], [0.08, 0.24])

// Волокна: горизонтальные линии с небольшим подъёмом вправо.
const FIBRES = Array.from({ length: 22 }, (_, i) => {
  const t = i / 21
  const y = HORIZON - 4 - t * 96
  return {
    y,
    amp: 2.2 + t * 5,
    opacity: 0.1 + (1 - t) * 0.5,
  }
})

export default function CheckupHorizon({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      aria-hidden
      focusable="false"
      className={className}
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <linearGradient id="horizon-aurora" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#13b5b0" stopOpacity="0" />
          <stop offset="26%" stopColor="#13b5b0" stopOpacity="0.55" />
          <stop offset="62%" stopColor="#0e9e99" stopOpacity="0.8" />
          <stop offset="86%" stopColor="#5fd3ce" stopOpacity="0.7" />
          <stop offset="100%" stopColor="#e62a7b" stopOpacity="0.35" />
        </linearGradient>
        <linearGradient id="horizon-depth" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#e4f5f4" stopOpacity="0.2" />
          <stop offset="40%" stopColor="#e4f5f4" stopOpacity="0.7" />
          <stop offset="100%" stopColor="#e4f5f4" stopOpacity="0.95" />
        </linearGradient>
        <linearGradient id="horizon-fade-left" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
          <stop offset="34%" stopColor="#ffffff" stopOpacity="0.8" />
          <stop offset="52%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="horizon-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#13b5b0" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#13b5b0" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Мягкая «глубина» под горизонтом — очень светлый тил */}
      <rect x="0" y={HORIZON} width={W} height={H - HORIZON} fill="url(#horizon-depth)" />

      {/* Пятно света у горизонта */}
      <ellipse cx="620" cy={HORIZON} rx="240" ry="52" fill="url(#horizon-glow)" />

      {/* Волокна, гаснущие к левому краю */}
      <g stroke="url(#horizon-aurora)" fill="none" strokeWidth="1.1" strokeLinecap="round">
        {FIBRES.map((f, i) => (
          <path
            key={`f${i}`}
            d={`M300 ${f.y} C 430 ${f.y - f.amp} 560 ${f.y + f.amp} 700 ${f.y - f.amp * 0.6} S 800 ${f.y + f.amp * 0.4} 840 ${f.y - f.amp * 0.2}`}
            opacity={f.opacity}
          />
        ))}
      </g>

      {/* Горизонт */}
      <line x1="250" y1={HORIZON} x2={W} y2={HORIZON} stroke="url(#horizon-aurora)" strokeWidth="1.2" opacity="0.7" />

      {/* Частицы */}
      <g fill="#0e9e99">
        {NEAR.map((d, i) => (
          <circle key={`n${i}`} cx={d.x} cy={d.y} r={d.r} opacity={d.o} />
        ))}
      </g>
      <g fill="#5fd3ce">
        {FAR.map((d, i) => (
          <circle key={`f${i}`} cx={d.x} cy={d.y} r={d.r} opacity={d.o} />
        ))}
      </g>
      <g fill="#9fd6d3">
        {DEEP.map((d, i) => (
          <circle key={`p${i}`} cx={d.x} cy={d.y} r={d.r} opacity={d.o} />
        ))}
      </g>

      {/* Один розовый акцент над горизонтом */}
      <circle cx="742" cy="196" r="3.2" fill="#e62a7b" opacity="0.7" />

      {/* Левая треть гасится в белое: там живёт текст */}
      <rect x="0" y="0" width={W * 0.62} height={H} fill="url(#horizon-fade-left)" />
    </svg>
  )
}
