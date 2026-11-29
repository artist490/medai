// Слот иллюстрации: держит пропорцию и обрезку, пока арта нет — показывает
// тихую заглушку с подписью. Готовый арт подставляется через `src` или `children`.
//
// Варианты:
//   frame — самостоятельный блок с пропорцией из манифеста;
//   band  — слой на всю площадь родителя (фон полосы или блока).
import type { ReactNode } from 'react'
import { ART_SLOTS } from './slots'
import type { ArtSlotId } from './slots'

export default function ArtSlot({ slot, variant = 'frame', src, className = '', children }: {
  slot: ArtSlotId
  variant?: 'frame' | 'band'
  src?: string
  className?: string
  children?: ReactNode
}) {
  const spec = ART_SLOTS[slot]
  const art = src ? <img src={src} alt={spec.alt} loading="lazy" decoding="async" /> : children
  const empty = !art

  return (
    <div
      className={[
        'art-slot',
        `art-slot--${variant}`,
        empty ? 'art-slot--empty' : '',
        className,
      ].filter(Boolean).join(' ')}
      style={variant === 'frame' ? { aspectRatio: spec.ratio } : undefined}
      data-art-slot={slot}
    >
      {art ?? (
        <span className="art-slot-ph" aria-hidden>
          <span className="art-slot-ph-label">{spec.label}</span>
          <span className="art-slot-ph-ratio">{spec.ratioLabel}</span>
        </span>
      )}
    </div>
  )
}
