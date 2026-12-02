import { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import '../styles/liquid-switcher.css';

/**
 * SVG-фильтр преломления для «жидкого стекла».
 * Карта смещения лежит в public/liquid-glass/switcher-map.webp —
 * тот же normal map, что и в оригинальной демонстрации.
 */
export function GlassFilterDefs() {
  return (
    <svg className="lg-switcher__filter" aria-hidden="true" focusable="false">
      <filter id="switcher" primitiveUnits="objectBoundingBox">
        <feImage
          result="map"
          width="100%"
          height="100%"
          x="0"
          y="0"
          href="/liquid-glass/switcher-map.webp"
        />
        <feGaussianBlur in="SourceGraphic" stdDeviation="0.04" result="blur" />
        <feDisplacementMap
          in="blur"
          in2="map"
          scale="0.5"
          xChannelSelector="R"
          yChannelSelector="G"
        />
      </filter>
    </svg>
  );
}

type LiquidSwitcherProps = {
  children: ReactNode;
  className?: string;
};

/**
 * Меню-«переключатель» из жидкого стекла: стеклянная пилюля с преломлением,
 * а под активной вкладкой скользит стеклянная «таблетка».
 * Позиция считается по реальному элементу, поэтому работает с любым
 * количеством пунктов и любыми подписями.
 */
export function LiquidSwitcher({ children, className = '' }: LiquidSwitcherProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const lastRef = useRef<{ x: number; w: number } | null>(null);
  const [thumb, setThumb] = useState({ x: 0, w: 0 });
  const [pulse, setPulse] = useState(0);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const measure = () => {
      const active = root.querySelector<HTMLElement>('[aria-current="page"], .is-active');
      if (!active) return;
      const w = active.offsetWidth;
      const x = active.offsetLeft;
      if (!w) return;
      const last = lastRef.current;
      if (last && Math.abs(last.x - x) < 0.5 && Math.abs(last.w - w) < 0.5) return;
      if (last) setPulse(value => value + 1);
      lastRef.current = { x, w };
      setThumb({ x, w });
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    document.fonts?.ready.then(measure).catch(() => {});
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', onResize);
    };
  });

  return (
    <div
      ref={rootRef}
      className={`lg-switcher ${className}`.trim()}
      style={{ '--thumb-x': `${thumb.x}px`, '--thumb-w': `${thumb.w}px` } as CSSProperties}
      data-pulse={pulse % 2}
    >
      <span className="lg-switcher__thumb" aria-hidden="true" />
      {children}
    </div>
  );
}
