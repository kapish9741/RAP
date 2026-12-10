import type { ComponentProps } from 'react';

import { cn } from '../lib/cn.js';

/** Native select: best on mid-range Android phones and fully accessible without JS widgets. */
export function Select({ className, ...props }: ComponentProps<'select'>) {
  return (
    <select
      data-slot="select"
      className={cn(
        'h-12 w-full rounded-xl border-[1.5px] border-input bg-muted px-3.5 text-base outline-none transition-[background-color,border-color,box-shadow] focus-visible:border-ring focus-visible:bg-background focus-visible:ring-4 focus-visible:ring-ring/15 disabled:opacity-50 md:text-sm',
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
        'min-h-20 w-full rounded-xl border-[1.5px] border-input bg-muted px-3.5 py-2.5 text-base outline-none transition-[background-color,border-color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:bg-background focus-visible:ring-4 focus-visible:ring-ring/15 md:text-sm',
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
        'pressable flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border-[1.5px] px-3.5 text-sm has-[:checked]:border-primary has-[:checked]:bg-accent',
        className,
      )}
    >
      <input type="checkbox" className="size-5 accent-primary" {...props} />
      <span>{label}</span>
    </label>
  );
}
