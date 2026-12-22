import { lazy, Suspense, type ComponentType } from 'react';

type ChartsModule = typeof import('./Charts');
type PropsOf<C> = C extends ComponentType<infer P> ? P : never;

/** A chart from ./Charts, loaded (with Recharts) the first time it renders. */
function lazyChart<K extends keyof ChartsModule>(name: K, height: number) {
  type P = PropsOf<ChartsModule[K]>;
  const Inner = lazy(() => import('./Charts').then((m) => ({ default: m[name] as ComponentType<P> })));
  return function LazyChart(props: P & object) {
    return (
      <Suspense fallback={<div style={{ height }} className="animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" aria-hidden />}>
        <Inner {...(props as P & React.JSX.IntrinsicAttributes)} />
      </Suspense>
    );
  };
}

export const LazyCoverageChart = lazyChart('CoverageChart', 220);
export const LazyMonthlyChart = lazyChart('MonthlyChart', 240);
export const LazyCategoryTotalsChart = lazyChart('CategoryTotalsChart', 160);
export const LazyRestChart = lazyChart('RestChart', 200);
