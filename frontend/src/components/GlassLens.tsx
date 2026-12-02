/**
 * Стеклянная линза: SVG-фильтр преломления для круглых стеклянных кнопок.
 * Порт демо freefrontend «Liquid Glass Lens Button with SVG Backdrop Filter»:
 * карта смещения (карта нормалей сферы) лежит в public/liquid-glass/lens-map.png.
 *
 * В демо усиление преломления при наведении сделано через SMIL-анимацию
 * <animate>, но она поддерживается не везде, поэтому здесь два фильтра:
 * обычный и «усиленный» — они переключаются по наведению в CSS.
 */
export function GlassLensDefs() {
  return (
    <svg className="lg-lens__filter" aria-hidden="true" focusable="false">
      {/* Обычная линза */}
      <filter id="frosted" primitiveUnits="objectBoundingBox">
        <feImage href="/liquid-glass/lens-map.png" x="0" y="0" width="1" height="1" result="map" />
        <feGaussianBlur in="SourceGraphic" stdDeviation="0.02" result="blur" />
        <feDisplacementMap
          in="blur"
          in2="map"
          scale="1"
          xChannelSelector="R"
          yChannelSelector="G"
        />
      </filter>

      {/* Линза с усиленным преломлением (наведение) */}
      <filter id="frosted-hot" primitiveUnits="objectBoundingBox">
        <feImage href="/liquid-glass/lens-map.png" x="0" y="0" width="1" height="1" result="map" />
        <feGaussianBlur in="SourceGraphic" stdDeviation="0.02" result="blur" />
        <feDisplacementMap
          in="blur"
          in2="map"
          scale="1.7"
          xChannelSelector="R"
          yChannelSelector="G"
        />
      </filter>
    </svg>
  );
}
