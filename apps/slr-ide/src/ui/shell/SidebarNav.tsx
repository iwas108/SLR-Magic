'use client';

import * as React from 'react';
import {
  READONLY_ALLOWED_SCREENS,
  useWorkbenchMode,
  WorkbenchLink,
} from '@/ui/lib/workbench-mode';
import {
  FolderKanban,
  FileText,
  Search,
  Copy,
  Database,
  FileCheck,
  Play,
  CheckSquare,
  ShieldCheck,
  Scale,
  Tag,
  Network,
  GitBranch,
  BarChart3,
  Box,
  Cpu,
  FlaskConical,
  ChevronLeft,
  ChevronRight,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/ui/components/Button';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/ui/components/Tooltip';
import { cn } from '@/ui/lib/utils';

export interface NavGroup {
  readonly label: string;
  readonly items: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly href: string;
    readonly icon: LucideIcon;
  }>;
}

export const NAV_GROUPS: ReadonlyArray<NavGroup> = [
  {
    label: 'Setup',
    items: [
      { id: 'projects', label: 'Projects', href: '/', icon: FolderKanban },
      { id: 'protocol', label: 'Protocol', href: '/?screen=protocol', icon: FileText },
      { id: 'models', label: 'Models & Providers', href: '/?screen=models', icon: Cpu },
      { id: 'prompt-lab', label: 'Prompt Lab', href: '/?screen=prompt-lab', icon: FlaskConical },
    ],
  },
  {
    label: 'Identification',
    items: [
      { id: 'searches', label: 'Searches & Import', href: '/?screen=searches', icon: Search },
      { id: 'duplicates', label: 'Duplicates', href: '/?screen=duplicates', icon: Copy },
      { id: 'records', label: 'Records', href: '/?screen=records', icon: Database },
    ],
  },
  {
    label: 'Screening',
    items: [
      { id: 'fulltexts', label: 'Full texts', href: '/?screen=fulltexts', icon: FileCheck },
      { id: 'runs', label: 'Runs', href: '/?screen=runs', icon: Play },
      { id: 'review', label: 'Review', href: '/?screen=review', icon: CheckSquare },
      { id: 'validation', label: 'Validation', href: '/?screen=validation', icon: ShieldCheck },
      { id: 'consistency', label: 'Consistency & QC', href: '/?screen=consistency', icon: Scale },
    ],
  },
  {
    label: 'Extraction',
    items: [
      { id: 'coding', label: 'Coding', href: '/?screen=coding', icon: Tag },
      { id: 'snowballing', label: 'Snowballing', href: '/?screen=snowballing', icon: Network },
    ],
  },
  {
    label: 'Output',
    items: [
      { id: 'journey', label: 'Record journey', href: '/?screen=journey', icon: GitBranch },
      { id: 'reports', label: 'Reports & Export', href: '/?screen=reports', icon: BarChart3 },
      { id: 'anatomy', label: '3D & Visual Studio', href: '/?screen=anatomy', icon: Box },
    ],
  },
];

export interface SidebarNavProps {
  readonly activeNavId: string;
  readonly collapsed: boolean;
  readonly onToggleCollapse: () => void;
}

export function SidebarNav({
  activeNavId,
  collapsed,
  onToggleCollapse,
}: SidebarNavProps): React.ReactElement {
  const { isReadOnly } = useWorkbenchMode();
  const visibleGroups = isReadOnly
    ? NAV_GROUPS.map((g) => ({
        ...g,
        items: g.items.filter((it) =>
          (READONLY_ALLOWED_SCREENS as readonly string[]).includes(it.id)
        ),
      })).filter((g) => g.items.length > 0)
    : NAV_GROUPS;

  return (
    <nav
      aria-label="Primary workbench navigation"
      className={cn(
        'border-r border-default bg-surface flex flex-col justify-between shrink-0 select-none transition-[width] duration-150',
        collapsed ? 'w-12' : 'w-48'
      )}
    >
      <div className="overflow-y-auto py-2.5 px-2 flex flex-col gap-3.5">
        {visibleGroups.map((group) => (
          <div key={group.label} className="flex flex-col gap-0.5">
            {!collapsed && (
              <span className="px-2 pb-0.5 text-xs font-semibold uppercase tracking-[0.06em] text-muted">
                {group.label}
              </span>
            )}
            {group.items.map((item) => {
              const isActive = item.id === activeNavId;
              const Icon = item.icon;

              const linkNode = (
                <WorkbenchLink
                  href={item.href}
                  className={cn(
                    'flex items-center gap-2 rounded-md px-2 py-1 text-xs font-medium cursor-pointer transition-colors',
                    isActive
                      ? 'bg-accent text-accent-contrast'
                      : 'text-primary hover:bg-subtle',
                    collapsed && 'justify-center px-0'
                  )}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  {!collapsed && (
                    <span className="truncate">
                      {item.label}
                    </span>
                  )}
                </WorkbenchLink>
              );

              if (collapsed) {
                return (
                  <TooltipProvider key={item.id}>
                    <Tooltip>
                      <TooltipTrigger asChild>{linkNode}</TooltipTrigger>
                      <TooltipContent side="right">{item.label}</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                );
              }

              return <div key={item.id}>{linkNode}</div>;
            })}
          </div>
        ))}
      </div>

      <div className="p-2 border-t border-default shrink-0">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onToggleCollapse}
          className={cn(
            'w-full text-xs text-muted hover:text-primary justify-start gap-2 h-8',
            collapsed && 'justify-center px-0'
          )}
          aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
        >
          {collapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <>
              <ChevronLeft className="h-4 w-4" />
              <span>Collapse</span>
            </>
          )}
        </Button>
      </div>
    </nav>
  );
}
