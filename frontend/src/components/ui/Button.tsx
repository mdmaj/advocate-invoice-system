import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Loader2 } from 'lucide-react'

type Variant = 'primary' | 'secondary' | 'subtle' | 'danger' | 'dangerOutline' | 'ghost'
type Size = 'sm' | 'md'

const variants: Record<Variant, string> = {
  primary:
    'bg-[#172746] text-white shadow-sm shadow-slate-900/10 hover:bg-[#24395f] border border-transparent',
  secondary: 'border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50',
  subtle: 'border border-transparent bg-slate-100 text-slate-700 hover:bg-slate-200',
  danger: 'border border-transparent bg-rose-600 text-white hover:bg-rose-700',
  dangerOutline: 'border border-rose-200 bg-white text-rose-700 hover:bg-rose-50',
  ghost: 'border border-transparent text-slate-600 hover:bg-slate-100',
}

const sizes: Record<Size, string> = {
  sm: 'px-3 py-1.5 text-xs gap-1.5',
  md: 'px-4 py-2.5 text-sm gap-2',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  loading?: boolean
  icon?: ReactNode
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  children,
  className = '',
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-lg font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${sizes[size]} ${className}`}
      {...rest}
    >
      {loading ? (
        <Loader2 size={size === 'sm' ? 14 : 16} className="shrink-0 animate-spin" aria-hidden="true" />
      ) : (
        icon && <span className="inline-flex shrink-0 items-center" aria-hidden="true">{icon}</span>
      )}
      {children}
    </button>
  )
}
