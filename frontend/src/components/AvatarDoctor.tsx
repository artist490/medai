// Аватар врача: фигура в белом халате со стетоскопом на тиловой плитке.
// Пациенты остаются с силуэтом (AvatarPatient) или инициалами (avatar-circle).
export default function AvatarDoctor({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <span
      className={`doctor-avatar ${className ?? ''}`}
      style={{ width: size, height: size }}
      aria-hidden
    >
      <svg viewBox="0 0 32 32" width={Math.round(size * 0.86)} height={Math.round(size * 0.86)} focusable="false">
        {/* волосы */}
        <path d="M9.6 10.6c0-3.6 2.9-6.2 6.4-6.2s6.4 2.6 6.4 6.2c0 1-.2 1.9-.6 2.7-.4-2.4-2.6-3.9-5.8-3.9s-5.4 1.5-5.8 3.9c-.4-.8-.6-1.7-.6-2.7z" fill="#0b2b45" />
        {/* лицо */}
        <circle cx="16" cy="11.4" r="5" fill="#f6d3bb" />
        {/* халат с плечами */}
        <path d="M6 32c.7-7 4.5-12 10-12s9.3 5 10 12z" fill="#ffffff" />
        {/* V-вырез халата + стетоскоп */}
        <path d="M12.6 21.6 16 26.6l3.4-5" fill="none" stroke="#13b5b0" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M16 26.6v2.4" fill="none" stroke="#13b5b0" strokeWidth="1.7" strokeLinecap="round" />
        <circle cx="16" cy="30.4" r="1.5" fill="none" stroke="#13b5b0" strokeWidth="1.5" />
      </svg>
    </span>
  )
}
