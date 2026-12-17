'use client';

import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/ui/lib/utils';

export const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs leading-tight font-medium border focus:outline-none focus:ring-1 focus:ring-accent',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-accent text-accent-contrast',
        secondary: 'border-default bg-subtle text-primary',
        outline: 'border-default text-primary bg-transparent',
        include:
          'bg-status-include-bg text-status-include-text border-status-include-border',
        exclude:
          'bg-status-exclude-bg text-status-exclude-text border-status-exclude-border',
        review:
          'bg-status-review-bg text-status-review-text border-status-review-border',
        error:
          'bg-status-error-bg text-status-error-text border-status-error-border',
        neutral: 'bg-subtle text-muted border-default',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({
  className,
  variant,
  ...props
}: BadgeProps): React.ReactElement {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}
