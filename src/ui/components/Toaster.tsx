import { CheckCircle2, Info, XCircle } from 'lucide-react';
import { useToasts } from '../../state/toast';
import { cn } from '../../lib/cn';

export function Toaster() {
  const { toasts, dismiss } = useToasts();
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4 lg:bottom-6 lg:items-end" aria-live="polite">
      {toasts.map((t) => {
        const Icon = t.kind === 'success' ? CheckCircle2 : t.kind === 'error' ? XCircle : Info;
        return (
          <button
            key={t.id}
            onClick={() => dismiss(t.id)}
            className={cn(
              'pointer-events-auto flex max-w-md items-start gap-2 rounded-lg px-4 py-3 text-left text-sm text-white shadow-lg',
              t.kind === 'success' && 'bg-brand-700',
              t.kind === 'error' && 'bg-red-600',
              t.kind === 'info' && 'bg-slate-800',
            )}
          >
            <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>{t.message}</span>
          </button>
        );
      })}
    </div>
  );
}
