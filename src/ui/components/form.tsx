import { useId, type ReactNode } from 'react';
import { cn } from '../../lib/cn';

export function Field({ label, error, hint, children, className, htmlFor }: { label: ReactNode; error?: string; hint?: ReactNode; children: ReactNode; className?: string; htmlFor?: string }) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
        {label}
      </label>
      {children}
      {hint && !error && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
      {error && (
        <p className="mt-1 text-xs text-red-600 dark:text-red-400" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function TextField({ label, value, onChange, error, hint, className, list, placeholder, type = 'text', required, autoFocus }: { label: string; value: string; onChange: (v: string) => void; error?: string; hint?: ReactNode; className?: string; list?: string; placeholder?: string; type?: 'text' | 'time' | 'date' | 'search'; required?: boolean; autoFocus?: boolean }) {
  const id = useId();
  return (
    <Field label={required ? `${label} *` : label} error={error} hint={hint} className={className} htmlFor={id}>
      <input id={id} type={type} className={cn('input', error && 'border-red-500')} value={value} onChange={(e) => onChange(e.target.value)} list={list} placeholder={placeholder} aria-invalid={!!error} autoFocus={autoFocus} />
    </Field>
  );
}

export function TextArea({ label, value, onChange, className, rows = 3 }: { label: string; value: string; onChange: (v: string) => void; className?: string; rows?: number }) {
  const id = useId();
  return (
    <Field label={label} className={className} htmlFor={id}>
      <textarea id={id} className="input" rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

/** Number input. When `nullable`, an empty box means null. */
export function NumberField({ label, value, onChange, min, max, step = 1, error, hint, className, nullable, placeholder }: { label: string; value: number | null; onChange: (v: number | null) => void; min?: number; max?: number; step?: number; error?: string; hint?: ReactNode; className?: string; nullable?: boolean; placeholder?: string }) {
  const id = useId();
  return (
    <Field label={label} error={error} hint={hint} className={className} htmlFor={id}>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        className={cn('input', error && 'border-red-500')}
        value={value ?? ''}
        min={min}
        max={max}
        step={step}
        placeholder={placeholder}
        onChange={(e) => {
          const raw = e.target.value;
          if (raw === '') onChange(nullable ? null : 0);
          else onChange(Number(raw));
        }}
      />
    </Field>
  );
}

export function SelectField<T extends string>({ label, value, onChange, options, className, error }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; className?: string; error?: string }) {
  const id = useId();
  return (
    <Field label={label} className={className} htmlFor={id} error={error}>
      <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function Toggle({ label, checked, onChange, hint, disabled }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; hint?: ReactNode; disabled?: boolean }) {
  return (
    <label className={cn('flex cursor-pointer items-start gap-3', disabled && 'cursor-not-allowed opacity-60')}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn('relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full transition-colors', checked ? 'bg-brand-600' : 'bg-slate-300 dark:bg-slate-700')}
      >
        <span className={cn('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-4.5' : 'translate-x-0.5')} />
      </button>
      <span className="text-sm">
        <span className="font-medium text-slate-700 dark:text-slate-200">{label}</span>
        {hint && <span className="block text-xs text-slate-500 dark:text-slate-400">{hint}</span>}
      </span>
    </label>
  );
}

/** 1–5 scale picker used for difficulty and importance. */
export function LevelPicker({ label, value, onChange, labels }: { label: string; value: number; onChange: (v: number) => void; labels: string[] }) {
  return (
    <Field label={label}>
      <div role="radiogroup" aria-label={label} className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            title={labels[n - 1]}
            onClick={() => onChange(n)}
            className={cn(
              'h-9 flex-1 rounded-lg border text-sm font-medium',
              value === n
                ? 'border-brand-600 bg-brand-700 text-white'
                : 'border-slate-300 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800',
            )}
          >
            {n}
          </button>
        ))}
      </div>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{labels[value - 1]}</p>
    </Field>
  );
}

export function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-4 border-t border-slate-200 pt-4 first:border-t-0 first:pt-0 dark:border-slate-800">
      <legend className="sr-only">{title}</legend>
      <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{title}</h3>
      {children}
    </fieldset>
  );
}
