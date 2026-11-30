// Иллюстрация пустого состояния: разлинованная страница дневника.
// Плоская, в два цвета — без градиентов, звёздочек и «мягких теней».
export default function EmptyArt({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 160 120"
      width="160"
      height="120"
      aria-hidden
      focusable="false"
      className={className}
    >
      <rect x="26" y="14" width="108" height="92" rx="8" fill="#f8fbfb" stroke="#cfe0df" />
      <rect x="26" y="14" width="108" height="20" rx="4" fill="#e4f5f4" />
      <rect x="26" y="30" width="108" height="4" fill="#e4f5f4" />

      <rect x="38" y="44" width="34" height="3" rx="1.5" fill="#13b5b0" />
      <rect x="38" y="54" width="84" height="2" rx="1" fill="#e1ebea" />
      <rect x="38" y="62" width="72" height="2" rx="1" fill="#e1ebea" />

      {/* пульс-линия */}
      <path
        d="M38 82h14l5-9 7 18 6-13 4 4h48"
        fill="none"
        stroke="#13b5b0"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="122" cy="82" r="2.5" fill="#13b5b0" />
    </svg>
  )
}
