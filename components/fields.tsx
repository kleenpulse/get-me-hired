// Form fields from DESIGN.md: a 40px pill input with its label always above
// it, a caption for help, and lists of items shown as chips (FR-3.4).

import { Check, Plus, X } from 'lucide-react';
import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { addItems, splitItems } from '@/core/profile';
import { strings } from '@/app/strings';
import { cx } from './ui';

const c = strings.profile.chips;

export const INPUT =
  'min-h-10 w-full min-w-0 rounded-pill bg-card-nested px-4 text-foreground placeholder:text-ink-3 type-body aria-[invalid=true]:bg-tint-rose aria-[invalid=true]:text-on-tint';

/**
 * The label line: the label, and "Required" beside it when it is. Without
 * `htmlFor` it names a group of fields (through `id`), so it isn't a `<label>`.
 */
export function FieldLabel({ htmlFor, id, required, children }: { htmlFor?: string; id?: string; required?: boolean; children: ReactNode }) {
  const Tag = htmlFor ? 'label' : 'span';
  return (
    <span className="flex flex-wrap items-baseline gap-x-2">
      <Tag htmlFor={htmlFor} id={id} className="type-body-strong">
        {children}
      </Tag>
      {required && <span className="text-ink-2 type-small">{strings.profile.required}</span>}
    </span>
  );
}

interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  label: string;
  help?: string;
  error?: string;
  value: string;
  onChange: (value: string) => void;
}

export function TextField({ label, help, error, required, value, onChange, className, ...props }: TextFieldProps) {
  const id = useId();
  const described = [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <FieldLabel htmlFor={id} required={required}>
        {label}
      </FieldLabel>
      <input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={described}
        className={INPUT}
        {...props}
      />
      {error && (
        <p id={`${id}-error`} className="flex items-start gap-1.5 type-small">
          <X size={14} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}
      {help && (
        <p id={`${id}-help`} className="max-w-[68ch] text-ink-2 type-small">
          {help}
        </p>
      )}
    </div>
  );
}

interface ChipFieldProps {
  label: string;
  help: string;
  required?: boolean;
  values: string[];
  onChange: (values: string[]) => void;
  /** Tap to add (FR-3.4). Ideas already in the list are hidden. */
  examples?: readonly string[];
}

/**
 * A list of short items. Type one and press Enter, or type a comma between
 * items. Each chip has its own remove button, so it works by keyboard.
 */
export function ChipField({ label, help, required, values, onChange, examples = [] }: ChipFieldProps) {
  const id = useId();
  const [text, setText] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const has = (item: string) => values.some((value) => value.toLowerCase() === item.toLowerCase());
  const ideas = examples.filter((example) => !has(example));

  const add = (raw: string) => {
    const items = splitItems(raw).filter((item) => !has(item));
    if (items.length === 0) return;
    onChange(addItems(values, items));
    setAnnouncement(items.map(c.added).join(' '));
  };

  const remove = (item: string) => {
    onChange(values.filter((value) => value !== item));
    setAnnouncement(c.removed(item));
  };

  return (
    <div className="flex flex-col gap-1.5">
      <FieldLabel htmlFor={id} required={required}>
        {label}
      </FieldLabel>

      {values.length > 0 && (
        <ul aria-label={label} className="flex flex-wrap gap-2">
          {values.map((value) => (
            <li key={value} className="inline-flex min-h-9 items-center gap-1 rounded-pill bg-card-nested py-1 pr-1 pl-3.5 type-button">
              {value}
              <button
                type="button"
                aria-label={c.remove(value)}
                title={c.remove(value)}
                onClick={() => remove(value)}
                className="flex size-7 cursor-pointer items-center justify-center rounded-pill hover:bg-background"
              >
                <X size={14} strokeWidth={1.75} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      <input
        id={id}
        value={text}
        aria-required={required || undefined}
        aria-describedby={`${id}-help`}
        enterKeyHint="done"
        onChange={(event) => {
          // A comma ends an item, so pasting "React, Vue" adds both.
          const parts = event.target.value.split(',');
          if (parts.length > 1) {
            add(parts.slice(0, -1).join(','));
            setText(parts.at(-1) ?? '');
          } else {
            setText(event.target.value);
          }
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          add(text);
          setText('');
        }}
        onBlur={() => {
          add(text);
          setText('');
        }}
        className={INPUT}
      />
      <p id={`${id}-help`} className="max-w-[68ch] text-ink-2 type-small">
        {help}
      </p>

      {ideas.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-ink-2 type-small">{c.examples}</span>
          {ideas.map((idea) => (
            <button
              key={idea}
              type="button"
              aria-label={c.add(idea)}
              onClick={() => add(idea)}
              className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-pill bg-card-nested px-3 type-small transition-transform duration-150 hover:brightness-95 active:scale-[0.98]"
            >
              <Plus size={14} strokeWidth={1.75} aria-hidden />
              {idea}
            </button>
          ))}
        </div>
      )}

      <p role="status" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}

interface ChoicePillsProps<T extends string> {
  label: string;
  name: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}

/**
 * One pick from a few options (DESIGN.md, Pill tabs). Real radio inputs, so
 * arrow keys move the choice. The picked one turns inverse and carries a check
 * icon, so it never rests on colour alone.
 */
export function ChoicePills<T extends string>({ label, name, options, labels, value, onChange }: ChoicePillsProps<T>) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 type-body-strong">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option}
            className={cx(
              'inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-pill px-4 type-button transition-[background-color,color] duration-150 ease-out-quint',
              'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
              value === option ? 'bg-inverse text-inverse-foreground' : 'text-ink-2 hover:bg-card-nested hover:text-foreground',
            )}
          >
            <input type="radio" name={name} value={option} checked={value === option} onChange={() => onChange(option)} className="sr-only" />
            {value === option && <Check size={16} strokeWidth={1.75} aria-hidden />}
            {labels[option]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
