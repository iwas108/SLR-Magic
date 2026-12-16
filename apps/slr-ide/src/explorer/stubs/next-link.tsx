'use client';

import React from 'react';
import { useWorkbenchMode, workbenchNavigate } from '@/ui/lib/workbench-mode';

export interface NextLinkStubProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  readonly href: string;
}

export default function NextLinkStub({
  href,
  onClick,
  children,
  ...rest
}: NextLinkStubProps): React.ReactElement {
  const { navigate } = useWorkbenchMode();
  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented) return;
    e.preventDefault();
    if (navigate) navigate(href);
    else workbenchNavigate(href);
  };
  return (
    <a href={href} onClick={handleClick} {...rest}>
      {children}
    </a>
  );
}
