import { useState } from 'react';
import type { CSSProperties } from 'react';
import '../styles/liquid-slider.css';

export type LiquidSliderMarker = {
  value: number;
  tone?: 'norm' | 'goal';
  title?: string;
};

type LiquidSliderProps = {
  id: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  ariaLabel?: string;
  markers?: LiquidSliderMarker[];
  onChange: (value: number) => void;
};

/**
 * Liquid Glass Slider: стеклянная линза-ручка, под которой «переливается» заливка.
 * Управление — нативный input[type=range] (клавиатура, скролл, скринридер),
 * вся графика — слой CSS поверх него.
 */
export function LiquidSlider({
  id,
  value,
  min,
  max,
  step = 1,
  disabled = false,
  ariaLabel,
  markers,
  onChange,
}: LiquidSliderProps) {
  const [active, setActive] = useState(false);
  const safeMin = Math.min(min, max);
  const safeMax = Math.max(min, max);
  const clamped = Number.isFinite(value) ? Math.min(Math.max(value, safeMin), safeMax) : safeMin;
  const percent = safeMax === safeMin ? 0 : ((clamped - safeMin) / (safeMax - safeMin)) * 100;

  const style = { '--lg-complete': percent } as CSSProperties;

  return (
    <div
      className="lg-slider"
      style={style}
      data-active={active ? 'true' : 'false'}
      data-disabled={disabled ? 'true' : 'false'}
    >
      <div className="lg-track">
        {markers?.map((marker, index) => {
          const markerPercent =
            safeMax === safeMin ? 0 : ((marker.value - safeMin) / (safeMax - safeMin)) * 100;
          if (markerPercent < 0 || markerPercent > 100) return null;
          return (
            <span
              key={`${marker.value}-${index}`}
              className={`lg-marker lg-marker--${marker.tone ?? 'norm'}`}
              style={{ left: `${markerPercent}%` }}
              title={marker.title}
              aria-hidden
            />
          );
        })}
        <div className="lg-fill" />
        <div className="lg-knob">
          <div className="lg-knob-inner">
            <div className="lg-strip">
              <div className="lg-strip-fill" />
            </div>
          </div>
          <div className="lg-gloss" />
        </div>
        <input
          className="lg-input"
          type="range"
          id={id}
          min={safeMin}
          max={safeMax}
          step={step}
          value={clamped}
          disabled={disabled}
          aria-label={ariaLabel}
          onPointerDown={() => setActive(true)}
          onPointerUp={() => setActive(false)}
          onPointerCancel={() => setActive(false)}
          onBlur={() => setActive(false)}
          onChange={event => onChange(Number(event.currentTarget.value))}
        />
      </div>
    </div>
  );
}
