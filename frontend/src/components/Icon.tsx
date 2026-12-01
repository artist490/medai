// Единый компонент иконок на базе Lucide (ISC, lucide.dev).
// Публичный API прежний: IconName + <Icon name size className />, поэтому
// все вызовы в приложении остаются как были. Иконки наследуют currentColor,
// плитки и статусы работают без отдельных раскрасок.
import type { LucideIcon } from 'lucide-react'
import {
  Activity,
  ArrowRight,
  Bell,
  Bot,
  CalendarDays,
  ChartColumn,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock,
  Copy,
  Cross,
  Download,
  Droplet,
  FileText,
  Footprints,
  Gauge,
  HeartPulse,
  House,
  Lightbulb,
  Paperclip,
  Lock,
  LogIn,
  Mars,
  MessageSquare,
  Moon,
  Pencil,
  Plus,
  PersonStanding,
  Salad,
  Search,
  Send,
  Siren,
  Sparkles,
  Stethoscope,
  Thermometer,
  Trash2,
  TriangleAlert,
  UserPlus,
  UserRound,
  Venus,
  Weight,
  Wind,
  X,
} from 'lucide-react'

export type IconName =
  | 'home' | 'stethoscope' | 'chart' | 'profile'
  | 'search' | 'bell' | 'help'
  | 'pressure' | 'pulse' | 'temperature' | 'lungs'
  | 'scale' | 'sleep' | 'steps' | 'water'
  | 'robot' | 'warning'
  | 'cross' | 'check' | 'alarm' | 'trash'
  | 'bulb' | 'run' | 'salad' | 'clock' | 'paperclip'
  | 'lock' | 'login' | 'arrow' | 'send' | 'sparkle'
  | 'user-plus' | 'male' | 'female' | 'care'
  | 'close' | 'chevron' | 'chevron-left' | 'doc' | 'download' | 'calendar'
  | 'edit' | 'copy' | 'plus' | 'message'

// Смысл иконки приложения → иконка набора Lucide.
// Медицинские смыслы: Gauge (тонометр), Activity (пульс), Thermometer,
// Wind (дыхание), Weight (вес), HeartPulse (забота о здоровье).
const MAP: Record<IconName, LucideIcon> = {
  home: House,
  stethoscope: Stethoscope,
  chart: ChartColumn,
  profile: UserRound,
  search: Search,
  bell: Bell,
  help: CircleHelp,
  pressure: Gauge,
  pulse: Activity,
  temperature: Thermometer,
  lungs: Wind,
  scale: Weight,
  sleep: Moon,
  steps: Footprints,
  water: Droplet,
  robot: Bot,
  warning: TriangleAlert,
  cross: Cross,
  check: Check,
  copy: Copy,
  alarm: Siren,
  trash: Trash2,
  bulb: Lightbulb,
  paperclip: Paperclip,
  run: PersonStanding,
  salad: Salad,
  clock: Clock,
  lock: Lock,
  login: LogIn,
  arrow: ArrowRight,
  send: Send,
  sparkle: Sparkles,
  'user-plus': UserPlus,
  male: Mars,
  female: Venus,
  care: HeartPulse,
  close: X,
  chevron: ChevronRight,
  'chevron-left': ChevronLeft,
  doc: FileText,
  download: Download,
  edit: Pencil,
  calendar: CalendarDays,
  plus: Plus,
  message: MessageSquare,
}

export function Icon({ name, size = 20, className, strokeWidth = 1.75 }: {
  name: IconName
  size?: number
  className?: string
  strokeWidth?: number
}) {
  const Glyph = MAP[name]
  return (
    <Glyph
      size={size}
      strokeWidth={strokeWidth}
      className={`inline-block select-none shrink-0 ${className ?? ''}`}
      aria-hidden
      focusable="false"
      style={{ verticalAlign: 'middle' }}
    />
  )
}
