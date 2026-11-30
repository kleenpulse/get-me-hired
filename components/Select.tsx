// A dropdown in Ink: shadcn's Select pattern, on Base UI. A native <select>
// can't be styled once open, because the browser draws its list. This one opens
// an Ink float, works by keyboard (arrows, a letter to jump, Enter, Escape) and
// by touch. Base UI's popup would add a <style> element to hide its own
// scrollbar, which the style policy blocks, so `disableStyleElements` turns it
// off. Radix's select was not used: its list injects one with no way to stop it.

import { CSPProvider } from '@base-ui/react/csp-provider';
import { Select as Base } from '@base-ui/react/select';
import { Check, ChevronDown } from 'lucide-react';
import { cx } from './ui';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

interface SelectProps<T extends string> {
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  /** Names the open list. Names the button too, unless a `<label htmlFor={id}>` does. */
  label: string;
  /** For a `<label htmlFor>` outside. */
  id?: string;
  'aria-describedby'?: string;
  disabled?: boolean;
  /** Width only, such as `w-full` or `w-56`. */
  className?: string;
}

export function Select<T extends string>({ value, options, onChange, label, id, disabled, className, ...aria }: SelectProps<T>) {
  return (
    <CSPProvider disableStyleElements>
      <Base.Root
        items={options}
        value={value}
        onValueChange={(next) => {
          if (next !== null) onChange(next as T);
        }}
        disabled={disabled}
        modal={false}
      >
        <Base.Trigger
          id={id}
          aria-label={id ? undefined : label}
          {...aria}
          className={cx(
            'inline-flex min-h-10 min-w-0 cursor-pointer items-center justify-between gap-2 rounded-pill bg-card-nested pr-3 pl-4 text-left type-body',
            'transition-[filter] duration-150 ease-out-quint hover:brightness-95 data-disabled:cursor-not-allowed data-disabled:opacity-60',
            className,
          )}
        >
          {/* The label comes from our own options, so the trigger never shows a raw value (once seen: an entry id). */}
          <Base.Value className="min-w-0 truncate">{(selected: string) => options.find((option) => option.value === selected)?.label ?? ''}</Base.Value>
          <Base.Icon className="flex shrink-0 text-ink-2">
            <ChevronDown size={16} strokeWidth={1.75} aria-hidden />
          </Base.Icon>
        </Base.Trigger>
        <Base.Portal>
          <Base.Positioner sideOffset={6} collisionPadding={8} alignItemWithTrigger={false} className="z-50">
            <Base.Popup
              aria-label={label}
              className={cx(
                'on-float flex max-h-[min(var(--available-height),20rem)] min-w-(--anchor-width) flex-col gap-0.5 overflow-y-auto rounded-card p-1.5',
                'origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-out-quint motion-reduce:transition-none',
                'data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0',
              )}
            >
              {options.map((option) => (
                <Base.Item
                  key={option.value}
                  value={option.value}
                  label={option.label}
                  className={cx(
                    'flex min-h-10 cursor-pointer items-center gap-2 rounded-pill pr-4 pl-3 type-body select-none',
                    // Selected turns inverse, as in every Ink menu. The highlight is one step on the fill ladder.
                    'data-highlighted:bg-card-nested data-selected:bg-inverse data-selected:text-inverse-foreground',
                  )}
                >
                  <span className="flex size-4 shrink-0">
                    <Base.ItemIndicator>
                      <Check size={16} strokeWidth={1.75} aria-hidden />
                    </Base.ItemIndicator>
                  </span>
                  <Base.ItemText>{option.label}</Base.ItemText>
                </Base.Item>
              ))}
            </Base.Popup>
          </Base.Positioner>
        </Base.Portal>
      </Base.Root>
    </CSPProvider>
  );
}
