import { useState, type ComponentProps, type ReactNode } from 'react'
import * as Popup from '@radix-ui/react-dialog'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { Check, CircleAlert, Copy, Inbox, LoaderCircle, X } from 'lucide-react'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-lg text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground shadow-xs hover:bg-primary/90 disabled:bg-muted disabled:text-muted-foreground disabled:shadow-none disabled:opacity-100',
        secondary: 'bg-muted text-foreground hover:bg-muted/70',
        outline: 'border bg-card text-foreground shadow-xs hover:bg-muted',
        ghost: 'hover:bg-muted',
        destructive: 'bg-destructive text-white hover:bg-destructive/90',
      },
      size: { default: 'h-9 px-4', sm: 'h-8 px-3 text-xs', icon: 'size-9' },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)
export function Button({
  variant,
  size,
  className,
  asChild = false,
  ...props
}: ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Tag = asChild ? Slot : 'button'
  return <Tag className={cn(buttonVariants({ variant, size }), className)} {...props} />
}
const control =
  'min-w-0 w-full rounded-lg border border-input bg-card px-3 text-sm shadow-xs placeholder:text-muted-foreground disabled:opacity-60'
export function Input({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input className={cn(control, 'h-9 file:mr-3 file:font-medium file:py-2', className)} {...props} />
  )
}
export function Select({ className, ...props }: ComponentProps<'select'>) {
  return <select className={cn(control, 'h-9', className)} {...props} />
}
export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return <textarea className={cn(control, 'min-h-24 py-2', className)} {...props} />
}
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm">
      <span className="font-medium">{label}</span>
      {children}
      {hint && <span className="muted">{hint}</span>}
    </label>
  )
}
export function Badge({
  children,
  variant = 'secondary',
  className,
}: {
  children: ReactNode
  variant?: 'default' | 'success' | 'destructive' | 'secondary'
  className?: string
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium',
        {
          secondary: 'bg-muted text-foreground',
          default: 'bg-primary/10 text-brand',
          success: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
          destructive: 'bg-destructive/10 text-destructive',
        }[variant],
        className,
      )}
    >
      {children}
    </span>
  )
}
export function Card({ children, className, ...props }: ComponentProps<'div'>) {
  return (
    <div className={cn('min-w-0 rounded-xl border bg-card shadow-xs', className)} {...props}>
      {children}
    </div>
  )
}
export function Dialog({
  title,
  open,
  onOpenChange,
  children,
  description,
  className,
}: {
  title: string
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
  description?: string
  className?: string
}) {
  return (
    <Popup.Root open={open} onOpenChange={onOpenChange}>
      <Popup.Portal>
        <Popup.Overlay className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[2px]" />
        <Popup.Content
          {...(!description && { 'aria-describedby': undefined })}
          className={cn(
            'fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[min(94vw,34rem)] -translate-1/2 overflow-auto rounded-2xl border bg-card p-6 shadow-xl',
            className,
          )}
        >
          <Popup.Title className="mb-4 pr-8 text-lg font-semibold tracking-tight">{title}</Popup.Title>
          {description && <Popup.Description className="muted mb-5">{description}</Popup.Description>}
          {children}
          <Popup.Close
            className="absolute top-5 right-5 rounded-md p-1.5 text-muted-foreground hover:bg-muted"
            aria-label="Close dialog"
          >
            <X size={18} />
          </Popup.Close>
        </Popup.Content>
      </Popup.Portal>
    </Popup.Root>
  )
}
export function Empty({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="grid justify-items-center gap-1 px-5 py-14 text-center">
      <Inbox className="mb-2 text-muted-foreground" />
      <p className="font-medium">{title}</p>
      {description && <p className="muted">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}
export function Alert({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-destructive/25 bg-destructive/5 p-3 text-sm text-destructive"
    >
      <CircleAlert className="mt-0.5 size-4 shrink-0" />
      {children}
    </div>
  )
}
export function Loading() {
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground"
    >
      <LoaderCircle size={16} className="animate-spin" /> Loading…
    </div>
  )
}
export function Secret({ value, onClose }: { value: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setError(false)
    } catch {
      setError(true)
    }
  }
  return (
    <Dialog
      title="Save this secret"
      description="Copy it now and store it securely. It won’t be shown again."
      open={!!value}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <div className="stack">
        <code className="select-all break-all rounded-lg bg-muted p-4">{value}</code>
        {error && <Alert>Select the secret and copy it manually.</Alert>}
        <div className="actions">
          <Button variant="outline" onClick={onClose}>
            Done
          </Button>
          <Button onClick={copy}>
            {copied ? <Check /> : <Copy />}
            {copied ? 'Copied' : 'Copy secret'}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
