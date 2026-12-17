'use client';

import * as React from 'react';
import { Toaster as Sonner, toast } from 'sonner';

type ToasterProps = React.ComponentProps<typeof Sonner>;

export const Toaster = ({ ...props }: ToasterProps): React.ReactElement => {
  return (
    <Sonner
      className="toaster group"
      style={{
        '--normal-bg': 'var(--bg-surface)',
        '--normal-text': 'var(--text-primary)',
        '--normal-border': 'var(--border-default)',
      } as React.CSSProperties}
      toastOptions={{
        style: {
          '--normal-bg': 'var(--bg-surface)',
          '--normal-text': 'var(--text-primary)',
          '--normal-border': 'var(--border-default)',
          color: 'var(--text-primary)',
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-default)',
        } as React.CSSProperties,
        classNames: {
          toast:
            'group toast group-[.toaster]:bg-surface group-[.toaster]:text-primary group-[.toaster]:border-default group-[.toaster]:shadow-lg',
          title: '!text-primary font-medium text-xs',
          description: '!text-muted text-xs',
          actionButton:
            'group-[.toast]:bg-accent group-[.toast]:text-accent-contrast',
          cancelButton:
            'group-[.toast]:bg-subtle group-[.toast]:text-primary',
        },
      }}
      {...props}
    />
  );
};

export { toast };
