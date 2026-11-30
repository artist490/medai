import { brand } from '../brand'
import '../styles/auth.css'

export default function BrandLockup({ compact = false }: { compact?: boolean }) {
  return (
    <span className={`clinic-lockup${compact ? ' clinic-lockup--compact' : ''}`}>
      <span className="clinic-lockup-mark" aria-hidden="true">
        <img src={brand.logo} alt="" width="867" height="95" />
      </span>
      <span>{compact ? 'Спектр' : brand.name}</span>
    </span>
  )
}
