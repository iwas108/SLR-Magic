'use client';

import React, { useEffect, useState } from 'react';

type DynamicLoader<P> = () => Promise<{ default?: React.ComponentType<P> } | React.ComponentType<P>>;

export default function dynamic<P extends object>(
  loader: DynamicLoader<P>,
  _options?: unknown,
): React.ComponentType<P> {
  return function DynamicWrapper(props: P): React.ReactElement | null {
    const [Comp, setComp] = useState<React.ComponentType<P> | null>(null);

    useEffect(() => {
      let cancelled = false;
      void loader().then((mod) => {
        if (cancelled) return;
        const resolved =
          typeof mod === 'function'
            ? mod
            : (mod as { default?: React.ComponentType<P> }).default ?? null;
        if (resolved) setComp(() => resolved);
      });
      return () => {
        cancelled = true;
      };
    }, []);

    if (!Comp) return null;
    return <Comp {...props} />;
  };
}
