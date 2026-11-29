import { KeyboardEvent, ReactNode, useRef } from 'react'

// Выбор одного из вариантов — часть документа: текст с подчёркиванием активного,
// без пилюли-заливки и без перетекающего индикатора.
export default function FlowTabs<T extends string>({ items, value, onChange, ariaLabel }: {
  items: Array<{ id: T; label: ReactNode; icon?: ReactNode }>
  value: T
  onChange: (id: T) => void
  ariaLabel?: string
}) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number
    switch (event.key) {
      case 'ArrowLeft':
        nextIndex = (index - 1 + items.length) % items.length
        break
      case 'ArrowRight':
        nextIndex = (index + 1) % items.length
        break
      case 'Home':
        nextIndex = 0
        break
      case 'End':
        nextIndex = items.length - 1
        break
      default:
        return
    }
    event.preventDefault()
    const nextItem = items[nextIndex]
    if (!nextItem) return
    onChange(nextItem.id)
    tabRefs.current[nextIndex]?.focus()
  }

  return (
    <div className="text-choice" role="tablist" aria-label={ariaLabel}>
      {items.map((it, index) => (
        <button
          key={it.id}
          ref={(element) => { tabRefs.current[index] = element }}
          type="button"
          role="tab"
          aria-selected={value === it.id}
          tabIndex={value === it.id ? 0 : -1}
          onClick={() => onChange(it.id)}
          onKeyDown={(event) => handleKeyDown(event, index)}
          className={`text-choice-item ${value === it.id ? 'is-active' : ''}`}
        >
          {it.icon}
          {it.label}
        </button>
      ))}
    </div>
  )
}
