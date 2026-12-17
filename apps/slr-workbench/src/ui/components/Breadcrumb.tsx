'use client';

import * as React from 'react';
import { ChevronRight } from 'lucide-react';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/ui/components/Tooltip';
import { cn } from '@/ui/lib/utils';

export interface BreadcrumbItem {
  readonly label: string;
  readonly href?: string;
  readonly onClick?: () => void;
  readonly isIdentifier?: boolean;
}

export interface BreadcrumbProps {
  readonly items: ReadonlyArray<BreadcrumbItem>;
  readonly className?: string;
}

export function Breadcrumb({ items, className }: BreadcrumbProps): React.ReactElement | null {
  if (!items || items.length === 0) return null;

  const fullPathText = items.map((it) => it.label).join(' › ');
  const canCollapse = items.length > 3;

  return (
    <nav aria-label="Breadcrumb" title={fullPathText} className={cn('flex items-center text-xs text-muted select-none py-0.5 overflow-hidden max-w-full', className)}>
      <ol className="flex items-center gap-1 flex-nowrap whitespace-nowrap overflow-hidden max-w-full">
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          const isMiddle = canCollapse && idx > 0 && idx < items.length - 2;

          return (
            <React.Fragment key={idx}>
              {idx > 0 && (
                <li aria-hidden="true" className={cn('flex items-center shrink-0', isMiddle && 'max-xl:hidden')}>
                  <ChevronRight className="h-3 w-3 text-muted/60" />
                </li>
              )}

              {canCollapse && idx === 1 && (
                <li className="hidden max-xl:inline-flex items-center shrink-0">
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="px-1 py-0.5 rounded text-muted hover:text-primary cursor-default font-mono">
                          …
                        </span>
                      </TooltipTrigger>
                      <TooltipContent side="bottom" align="start">
                        <span className="text-xs">{fullPathText}</span>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                  <ChevronRight className="h-3 w-3 text-muted/60 ml-1" />
                </li>
              )}

              <li
                className={cn(
                  'flex items-center font-medium truncate max-w-[160px] min-w-0 shrink',
                  isMiddle && 'max-xl:hidden',
                  isLast ? 'text-primary font-semibold' : 'text-muted hover:text-primary'
                )}
                aria-current={isLast ? 'page' : undefined}
                title={item.label}
                data-identifier={item.isIdentifier || /^[0-9A-Z]{4,}$/.test(item.label.trim()) ? 'true' : undefined}
              >
                {isLast || (!item.href && !item.onClick) ? (
                  <span className="truncate">{item.label}</span>
                ) : item.onClick ? (
                  <button
                    type="button"
                    onClick={item.onClick}
                    className="hover:underline cursor-pointer focus:outline-none focus:ring-1 focus:ring-accent rounded px-0.5 truncate max-w-full"
                  >
                    {item.label}
                  </button>
                ) : (
                  <a
                    href={item.href}
                    className="hover:underline focus:outline-none focus:ring-1 focus:ring-accent rounded px-0.5 truncate max-w-full"
                  >
                    {item.label}
                  </a>
                )}
              </li>
            </React.Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
