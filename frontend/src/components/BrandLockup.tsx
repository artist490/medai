// Логотип-связка: знак + название. Знак — биолюминесцентная частица-орб
// в фирменной геометрии; свечение читается только цветом, без теней.
import { brand } from '../brand'

export default function BrandLockup({ compact = false }: { compact?: boolean }) {
  const size = compact ? 26 : 32
  return (
    <span className="flex items-center gap-2.5 min-w-0">
      <span
        aria-hidden
        className="brand-mark shrink-0"
        style={{ width: size, height: size }}
      />
      <span className="min-w-0">
        <span className={`block ${compact ? 'text-[14px]' : 'wordmark'} truncate`}>
          {brand.name}
        </span>
        {!compact && (
          <span className="block wordmark-sub truncate">{brand.subtitle}</span>
        )}
      </span>
    </span>
  )
}
