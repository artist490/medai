import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import * as api from '../api';
import type { MeasurementInput } from '../api';
import { Icon } from '../components/Icon';
import { LiquidSlider } from '../components/LiquidSlider';
import type { Goals, Measurement } from '../types';
import '../styles/patient-measurements.css';

export type MeasurementRepeatState = {
  repeatFrom: Measurement;
  period?: NonNullable<Measurement['period']>;
};

type Period = NonNullable<Measurement['period']>;
const emptyForm = {
  systolic: '',
  diastolic: '',
  pulse: '',
  temperature: '',
  spo2: '',
  sleep_hours: '',
  steps: '',
  water_ml: '',
  weight_kg: '',
};
type FieldKey = keyof typeof emptyForm;

type FieldConfig = {
  key: FieldKey;
  label: string;
  unit: string;
  reference?: string;
  step?: string;
  wholeNumber?: boolean;
  min: number;
  max: number;
  goal?: keyof Goals;
  norm?: [number, number];
  sliderStep?: number;
};

const mainFields: FieldConfig[] = [
  {
    key: 'systolic',
    label: 'Систолическое',
    unit: 'мм рт. ст.',
    reference: 'до 120',
    min: 50,
    max: 280,
    norm: [100, 120],
  },
  {
    key: 'diastolic',
    label: 'Диастолическое',
    unit: 'мм рт. ст.',
    reference: 'до 80',
    min: 30,
    max: 200,
    norm: [60, 80],
  },
  {
    key: 'pulse',
    label: 'Пульс',
    unit: 'уд/мин',
    reference: '60–100',
    min: 30,
    max: 250,
    norm: [60, 100],
  },
];
const temperatureFields: FieldConfig[] = [
  {
    key: 'temperature',
    label: 'Температура',
    unit: '°C',
    reference: '36,1–37,0',
    min: 33,
    max: 43,
    norm: [36.1, 37],
  },
  {
    key: 'spo2',
    label: 'SpO₂',
    unit: '%',
    reference: '95–100',
    min: 50,
    max: 100,
    norm: [95, 100],
  },
];
const weightFields: FieldConfig[] = [
  {
    key: 'weight_kg',
    label: 'Вес',
    unit: 'кг',
    step: '0.1',
    min: 20,
    max: 400,
    goal: 'weight',
    sliderStep: 0.1,
  },
];
const lifestyleFields: FieldConfig[] = [
  {
    key: 'sleep_hours',
    label: 'Сон',
    unit: 'ч',
    reference: '7–9',
    step: '0.5',
    min: 0,
    max: 24,
    goal: 'sleep',
    norm: [7, 9],
    sliderStep: 0.5,
  },
  {
    key: 'steps',
    label: 'Шаги',
    unit: 'шагов',
    reference: '8 000–10 000',
    min: 0,
    max: 200000,
    goal: 'steps',
    norm: [8000, 10000],
    sliderStep: 100,
  },
  {
    key: 'water_ml',
    label: 'Вода',
    unit: 'мл',
    reference: 'около 2 000',
    min: 0,
    max: 10000,
    goal: 'water',
    norm: [2000, 2000],
    sliderStep: 50,
  },
];
const extraFields = [...temperatureFields, ...weightFields, ...lifestyleFields];
const formKeys = Object.keys(emptyForm) as FieldKey[];
const dateTime = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
const numberFormat = new Intl.NumberFormat('ru-RU');

function Field({
  config,
  value,
  goal,
  onChange,
}: {
  config: FieldConfig;
  value: string;
  goal?: number | null;
  onChange: (value: string) => void;
}) {
  const id = `measurement-${config.key}`;
  const hasHelp = config.reference != null || goal != null;
  const numeric = Number(value.replace(',', '.'));
  const sliderValue = value.trim() === '' || !Number.isFinite(numeric) ? config.min : numeric;
  const markers = [
    ...(config.norm
      ? config.norm.map(bound => ({
          value: bound,
          tone: 'norm' as const,
          title: `Норма: ${bound} ${config.unit}`,
        }))
      : []),
    ...(goal != null
      ? [
          {
            value: goal,
            tone: 'goal' as const,
            title: `Личная цель: ${numberFormat.format(goal)} ${config.unit}`,
          },
        ]
      : []),
  ];
  return (
    <div className="pm-field">
      <label className="flip-label" htmlFor={id}>
        {config.label}
      </label>
      <div className="pm-input-row">
        <input
          id={id}
          type="number"
          inputMode={config.step ? 'decimal' : 'numeric'}
          step={config.step ?? '1'}
          min={config.min}
          max={config.max}
          className="flip-input"
          value={value}
          aria-describedby={`${id}-unit${hasHelp ? ` ${id}-info` : ''}`}
          onChange={event => onChange(event.target.value)}
        />
        <span id={`${id}-unit`} className="pm-unit">
          {config.unit}
        </span>
      </div>
      <LiquidSlider
        id={`${id}-slider`}
        value={sliderValue}
        min={config.min}
        max={config.max}
        step={config.sliderStep ?? 1}
        markers={markers}
        ariaLabel={`${config.label}, ${config.unit}`}
        onChange={next => onChange(String(next))}
      />
      {hasHelp && (
        <div id={`${id}-info`} className="pm-field-info">
          {config.reference && (
            <span>
              Справочно: {config.reference} {config.unit}
            </span>
          )}
          {goal != null && (
            <span className="pm-goal">
              Личная цель: {numberFormat.format(goal)} {config.unit}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function initialForm(source?: Measurement): typeof emptyForm {
  const values = { ...emptyForm };
  for (const key of formKeys) {
    const value = source?.[key];
    if (typeof value === 'number' && Number.isFinite(value)) values[key] = String(value);
  }
  return values;
}

export default function NewMeasurement() {
  const location = useLocation();
  const state = location.state as MeasurementRepeatState | null;
  return (
    <MeasurementForm
      key={location.key}
      repeatFrom={state?.repeatFrom}
      periodOverride={state?.period}
    />
  );
}

function MeasurementForm({
  repeatFrom,
  periodOverride,
}: {
  repeatFrom?: Measurement;
  periodOverride?: Period;
}) {
  const [form, setForm] = useState(() => initialForm(repeatFrom));
  const [period, setPeriod] = useState<Period>(
    () => periodOverride ?? (new Date().getHours() < 12 ? 'morning' : 'evening')
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [goals, setGoals] = useState<Goals | null>(null);
  const [goalsFailed, setGoalsFailed] = useState(false);
  const [moreOpen, setMoreOpen] = useState(() => extraFields.some(({ key }) => form[key] !== ''));
  const navigate = useNavigate();
  const hasValues = formKeys.some(key => form[key].trim() !== '');
  const sourceDate = repeatFrom?.recorded_at.replace(' ', 'T');
  const sourceTime = sourceDate ? Date.parse(sourceDate) : NaN;

  useEffect(() => {
    let active = true;
    api
      .fetchGoals()
      .then(value => {
        if (active) setGoals(value);
      })
      .catch(() => {
        if (active) setGoalsFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !hasValues) return;
    setError('');
    setBusy(true);
    try {
      const input: MeasurementInput = { period };
      for (const key of formKeys) {
        const value = form[key].trim();
        input[key] = value === '' ? null : Number(value.replace(',', '.'));
      }
      const created = await api.createMeasurement(input);
      navigate(`/result/${created.id}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Не удалось сохранить замер. Попробуйте ещё раз.'
      );
      setBusy(false);
    }
  }

  function renderFields(configs: FieldConfig[]) {
    return (
      <div className="pm-field-grid">
        {configs.map(config => (
          <Field
            key={config.key}
            config={config}
            value={form[config.key]}
            goal={config.goal ? goals?.[config.goal] : null}
            onChange={value => setForm(previous => ({ ...previous, [config.key]: value }))}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="pm-page pm-form-page">
      <header className="pm-page-heading">
        <div>
          <h1>Новый замер</h1>
          <p className="pm-meta">
            Введите хотя бы один измеренный показатель. Остальные поля можно оставить пустыми.
          </p>
        </div>
      </header>

      {repeatFrom && (
        <aside className="pm-prefill" aria-label="Источник значений">
          <h2>Значения из предыдущего замера</h2>
          <p className="pm-meta">
            Исходная запись:{' '}
            <time dateTime={sourceDate}>
              {Number.isFinite(sourceTime) ? dateTime.format(sourceTime) : repeatFrom.recorded_at}
            </time>
            . Обновите поля по новому замеру. Запись появится в истории после сохранения.
          </p>
          <Link className="pm-link" to="/new" replace>
            Начать с пустой формы
          </Link>
        </aside>
      )}

      <form onSubmit={submit} className="pm-panel pm-form" aria-busy={busy}>
        <fieldset className="pm-form-fields" disabled={busy}>
          <fieldset className="pm-period">
            <legend>Период дня</legend>
            <div>
              {(['morning', 'evening'] as const).map(option => (
                <label key={option}>
                  <input
                    type="radio"
                    name="period"
                    value={option}
                    checked={period === option}
                    onChange={() => setPeriod(option)}
                  />
                  <span>{option === 'morning' ? 'Утро' : 'Вечер'}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <section className="pm-form-group" aria-labelledby="measurement-main">
            <h2 id="measurement-main">Давление и пульс</h2>
            {renderFields(mainFields)}
          </section>

          <details
            className="pm-extra"
            open={moreOpen}
            onToggle={event => setMoreOpen(event.currentTarget.open)}
            onInvalid={() => setMoreOpen(true)}
          >
            <summary>
              <span>Дополнительные показатели</span>
              <Icon name="chevron" size={16} />
            </summary>
            <div className="pm-extra-content">
              {goalsFailed && (
                <p className="pm-meta" role="status">
                  Не удалось загрузить личные цели.
                </p>
              )}
              <section className="pm-form-group" aria-labelledby="measurement-oxygen">
                <h3 id="measurement-oxygen">Температура и сатурация</h3>
                {renderFields(temperatureFields)}
              </section>
              <section className="pm-form-group" aria-labelledby="measurement-weight">
                <h3 id="measurement-weight">Вес</h3>
                {renderFields(weightFields)}
                <p className="pm-meta">
                  ИМТ рассчитывается автоматически, если в профиле указан рост.
                </p>
              </section>
              <section className="pm-form-group" aria-labelledby="measurement-lifestyle">
                <h3 id="measurement-lifestyle">Образ жизни за сегодня</h3>
                {renderFields(lifestyleFields)}
              </section>
            </div>
          </details>
        </fieldset>

        {error && (
          <p className="pm-error" role="alert">
            {error}
          </p>
        )}
        <div className="pm-form-footer">
          <button
            type="submit"
            className="btn btn-primary pm-primary"
            disabled={busy || !hasValues}
          >
            {busy ? 'Сохраняем замер…' : 'Сохранить и разобрать'}
            {!busy && <Icon name="arrow" size={16} />}
          </button>
          {busy && (
            <span className="sr-only" role="status">
              Сохраняем замер
            </span>
          )}
        </div>
      </form>
    </div>
  );
}
