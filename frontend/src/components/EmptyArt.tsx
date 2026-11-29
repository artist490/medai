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
      <rect x="26" y="14" width="108" height="92" rx="4" fill="#003734" stroke="#0c4a45" />
      <rect x="26" y="14" width="108" height="20" rx="4" fill="#004440" />
      <rect x="26" y="30" width="108" height="4" fill="#004440" />

      <rect x="38" y="44" width="34" height="3" rx="1.5" fill="#17635c" />
      <rect x="38" y="54" width="84" height="2" rx="1" fill="#0c4a45" />
      <rect x="38" y="62" width="72" height="2" rx="1" fill="#0c4a45" />

      {/* пульс-линия */}
      <path
        d="M38 82h14l5-9 7 18 6-13 4 4h48"
        fill="none"
        stroke="#4fd8ca"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="122" cy="82" r="2.5" fill="#4fd8ca" />
    </svg>
  )
}
