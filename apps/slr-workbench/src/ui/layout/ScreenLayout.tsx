'use client';

import * as React from 'react';
import { MoreHorizontal } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/ui/components/DropdownMenu';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/ui/components/Tooltip';
import { Breadcrumb, type BreadcrumbItem } from '@/ui/components/Breadcrumb';
import { cn } from '@/ui/lib/utils';

export type { BreadcrumbItem };

export interface PrimaryActionDef {
  readonly label: string;
  readonly icon?: React.ReactNode;
  readonly onClick: () => void;
  readonly disabled?: boolean;
}

export interface MoreActionDef {
  readonly label: string;
  readonly icon?: React.ReactNode;
  readonly onSelect: () => void;
  readonly disabled?: boolean;
}

export interface ScreenLayoutProps {
  /**
   * Breadcrumbs rendered above the title.
   */
  readonly breadcrumbs?: ReadonlyArray<BreadcrumbItem>;
  /**
   * Title of the screen. Never truncated; wraps or stays full width.
   */
  readonly title: React.ReactNode;
  /**
   * Description shown in a tooltip when hovering over the title.
   */
  readonly description?: string;
  /**
   * Single badge shown next to title.
   */
  readonly badge?: React.ReactNode;
  /**
   * Filter controls (up to 2 controls).
   */
  readonly filters?: [React.ReactNode] | [React.ReactNode, React.ReactNode];
  /**
   * Search input slot.
   */
  readonly search?: React.ReactNode;
  /**
   * Single primary action button or custom action node.
   */
  readonly primaryAction?: PrimaryActionDef | React.ReactNode;
  /**
   * Overflow action items rendered inside the "More" (ellipsis) dropdown menu.
   */
  readonly moreActions?: ReadonlyArray<MoreActionDef>;
  /**
   * Screen content.
   */
  readonly children: React.ReactNode;
  readonly className?: string;
  readonly contentClassName?: string;
}

export function ScreenLayout({
  breadcrumbs,
  title,
  description,
  badge,
  filters,
  search,
  primaryAction,
  moreActions,
  children,
  className,
  contentClassName,
}: ScreenLayoutProps): React.ReactElement {
  return (
    <div className={cn('flex flex-col h-full w-full overflow-hidden', className)}>
      <header className={cn(
        'shrink-0 border-b border-default bg-surface px-5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 select-none min-h-11 py-1.5',
      )}>
        <div className="flex flex-col justify-center min-w-0">
          {breadcrumbs && breadcrumbs.length > 0 && (
            <Breadcrumb items={breadcrumbs} className="mb-0.5" />
          )}
          <div className="flex items-center gap-2.5 min-w-0">
            <TooltipProvider>
              {description ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <h1 className="text-[15px] font-semibold tracking-tight text-primary shrink-0 whitespace-nowrap leading-tight cursor-default">
                      {title}
                    </h1>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" align="start">
                    {description}
                  </TooltipContent>
                </Tooltip>
              ) : (
                <h1 className="text-[15px] font-semibold tracking-tight text-primary shrink-0 whitespace-nowrap leading-tight cursor-default">
                  {title}
                </h1>
              )}
            </TooltipProvider>
            {badge}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {filters && (
            <div className="flex items-center gap-1.5">
              {filters.map((f, i) => (
                <div key={i}>{f}</div>
              ))}
            </div>
          )}
          {search && <div className="w-48 lg:w-60">{search}</div>}
          {primaryAction && (
            React.isValidElement(primaryAction) ? (
              primaryAction
            ) : (
              <Button
                size="sm"
                onClick={(primaryAction as PrimaryActionDef).onClick}
                disabled={(primaryAction as PrimaryActionDef).disabled}
                className="text-xs h-8 gap-1.5 font-semibold"
              >
                {(primaryAction as PrimaryActionDef).icon}
                <span>{(primaryAction as PrimaryActionDef).label}</span>
              </Button>
            )
          )}
          {moreActions && moreActions.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" aria-label="More actions">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {moreActions.map((action, idx) => (
                  <DropdownMenuItem
                    key={idx}
                    onClick={action.onSelect}
                    disabled={action.disabled}
                    className="flex items-center gap-2 cursor-pointer text-xs"
                  >
                    {action.icon}
                    <span>{action.label}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </header>

      <main className={cn('flex-1 min-h-0 overflow-hidden relative flex flex-col', contentClassName)}>
        {children}
      </main>
    </div>
  );
}
