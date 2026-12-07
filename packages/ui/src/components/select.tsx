import type { ComponentProps } from 'react';

import { cn } from '../lib/cn.js';

/** Native select: best on mid-range Android phones and fully accessible without JS widgets. */
export function Select({ className, ...props }: ComponentProps<'select'>) {
  return (
    <select
      data-slot="select"
      className={cn(
        'h-11 w-full rounded-md border border-input bg-background px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 md:text-sm',
        className,
      )}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'min-h-20 w-full rounded-md border border-input bg-transparent px-3 py-2 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm',
        className,
      )}
      {...props}
    />
  );
}

/** Large tappable checkbox row. */
export function CheckRow({
  label,
  className,
  ...props
}: ComponentProps<'input'> & { label: string }) {
  return (
    <label
      className={cn(
        'flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3 text-sm has-[:checked]:border-primary',
        className,
      )}
    >
      <input type="checkbox" className="size-5 accent-primary" {...props} />
      <span>{label}</span>
    </label>
  );
}
