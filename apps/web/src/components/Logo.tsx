// The mark: a dragon head in profile, breathing sound instead of fire.

type MarkProps = { size?: number; waves?: boolean; className?: string }

const HEAD =
  'M10 46 L22 40 L30 36 L44 31 L33 28.5 L46 24 L44 20 L34 17 L31 15.6 L25 5 L27.6 14 L13 3 L21.5 15 ' +
  'L16 18 L7 17 L14 23 L5 28 L13 30 L5 38 L12 38 Z ' +
  'M28.6 20 L35.2 19.4 L31.6 22.6 Z M41 21.4 L43.6 21 L42 23 Z'

export function DragonMark({ size = 28, waves = true, className }: MarkProps) {
  return (
    <svg
      viewBox={waves ? '2 0 59 48' : '3 1 45 46'}
      height={size}
      width={waves ? (size * 59) / 48 : size}
      className={className}
      aria-hidden
    >
      <path fill="currentColor" fillRule="evenodd" d={HEAD} />
      {waves && (
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth={3}
          strokeLinecap="round"
          d="M50 23.5 Q52.6 27.5 50 31.5 M55 19.5 Q59.5 27.5 55 35.5"
        />
      )}
    </svg>
  )
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2 select-none">
      <DragonMark size={size} className="text-teal-700 dark:text-teal-400" />
      <span className="text-[17px] leading-none font-semibold tracking-tight">
        drgn<span className="text-teal-700 dark:text-teal-400"> voice</span>
      </span>
    </span>
  )
}
