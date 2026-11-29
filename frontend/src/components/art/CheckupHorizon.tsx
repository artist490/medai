// Слот «medcard-checkup» (21:9): горизонт биолюминесцентных частиц
// с аврора-градиентом.
//
// Левая треть остаётся тёмной — поверх арта лежит текст промо-полосы.
// Аврора сделана не заливкой, а пучком тонких линий: градиент внутри
// иллюстрации не должен спорить с единственным градиентом страницы на CTA.
import { scatter } from './particles'

const W = 840
const H = 360
const HORIZON = 252

// Пыль у горизонта: слева почти пусто, к правой трети плотнее.
const NEAR = scatter(150, 1207, { x0: 250, y0: 236, x1: 830, y1: 300 }, [0.6, 2.1], [0.18, 0.62])
const FAR = scatter(90, 3319, { x0: 300, y0: 150, x1: 838, y1: 250 }, [0.5, 1.6], [0.12, 0.4])
const DEEP = scatter(60, 5521, { x0: 280, y0: 300, x1: 838, y1: 352 }, [0.5, 1.4], [0.08, 0.24])

// Волокна авроры: горизонтальные линии с небольшим подъёмом вправо.
const FIBRES = Array.from({ length: 22 }, (_, i) => {
  const t = i / 21
  const y = HORIZON - 4 - t * 96
  return {
    y,
    amp: 2.2 + t * 5,
    opacity: 0.05 + (1 - t) * 0.16,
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
          <stop offset="0%" stopColor="#00827c" stopOpacity="0" />
          <stop offset="26%" stopColor="#00827c" stopOpacity="0.9" />
          <stop offset="62%" stopColor="#35bfb2" stopOpacity="1" />
          <stop offset="86%" stopColor="#9fe9e1" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#fde9ff" stopOpacity="0.75" />
        </linearGradient>
        <linearGradient id="horizon-depth" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#003734" stopOpacity="0" />
          <stop offset="34%" stopColor="#003734" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#011d1c" stopOpacity="0.96" />
        </linearGradient>
        <linearGradient id="horizon-fade-left" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#012624" stopOpacity="1" />
          <stop offset="34%" stopColor="#012624" stopOpacity="0.55" />
          <stop offset="52%" stopColor="#012624" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="horizon-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#4fd8ca" stopOpacity="0.3" />
          <stop offset="100%" stopColor="#4fd8ca" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Глубина под горизонтом */}
      <rect x="0" y={HORIZON} width={W} height={H - HORIZON} fill="url(#horizon-depth)" />

      {/* Пятно света у горизонта */}
      <ellipse cx="620" cy={HORIZON} rx="240" ry="52" fill="url(#horizon-glow)" />

      {/* Аврора: пучок волокон, гаснущий к левому краю */}
      <g stroke="url(#horizon-aurora)" fill="none" strokeWidth="1.1" strokeLinecap="round">
        {FIBRES.map((f, i) => (
          <path
            key={`f${i}`}
            d={`M300 ${f.y} C 430 ${f.y - f.amp} 560 ${f.y + f.amp} 700 ${f.y - f.amp * 0.6} S 800 ${f.y + f.amp * 0.4} 840 ${f.y - f.amp * 0.2}`}
            opacity={f.opacity}
          />
        ))}
      </g>

      {/* Сам горизонт — светлая линия */}
      <line x1="250" y1={HORIZON} x2={W} y2={HORIZON} stroke="url(#horizon-aurora)" strokeWidth="1.2" opacity="0.55" />

      {/* Частицы: ближний слой, дальний план и глубина */}
      <g fill="#cbfffc">
        {NEAR.map((d, i) => (
          <circle key={`n${i}`} cx={d.x} cy={d.y} r={d.r} opacity={d.o} />
        ))}
      </g>
      <g fill="#9fe9e1">
        {FAR.map((d, i) => (
          <circle key={`f${i}`} cx={d.x} cy={d.y} r={d.r} opacity={d.o} />
        ))}
      </g>
      <g fill="#7fb3ad">
        {DEEP.map((d, i) => (
          <circle key={`p${i}`} cx={d.x} cy={d.y} r={d.r} opacity={d.o} />
        ))}
      </g>

      {/* Один лавандовый акцент над горизонтом */}
      <circle cx="742" cy="196" r="3.2" fill="#fde9ff" opacity="0.85" />

      {/* Левая треть гасится в канвас: там живёт текст */}
      <rect x="0" y="0" width={W * 0.62} height={H} fill="url(#horizon-fade-left)" />
    </svg>
  )
}
