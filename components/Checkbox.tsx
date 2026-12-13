// Ink's checkbox (DESIGN.md, Checkbox): a glyph, not a border. An empty rounded square at icon stroke weight in
// `ink-2`, or an inverse filled square with a tick. The real input stays on top of the glyph, see-through, so the
// label, Space and screen readers work as they always did, and the focus ring is drawn around it with the glyph's
// own 5px corners.
//
// It is controlled only: the glyph follows the `checked` prop, so a box without one can't draw a stale tick.
// In forced colours the browser's own box comes back and the glyph goes, so the system colours draw both states.
// There is no disabled look yet, so `disabled` is left out of the props until one is designed.

import type { ChangeEvent, InputHTMLAttributes } from 'react';
import { cx } from './ui';

type Native = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className' | 'style' | 'disabled' | 'checked' | 'defaultChecked' | 'onChange'>;

export interface CheckboxProps extends Native {
  checked: boolean;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  /** For a row that aligns its items to the top: the box sits level with the first line of text. */
  top?: boolean;
}

export function Checkbox({ checked, onChange, onKeyDown, top = false, ...rest }: CheckboxProps) {
  return (
    <span className={cx('relative grid size-5 shrink-0 place-items-center', top && 'mt-0.5')}>
      <input
        {...rest}
        type="checkbox"
        checked={checked}
        onChange={onChange}
        // Chrome submits the form on Enter in a checkbox and leaves the box as it was. Enter does nothing here, inside
        // a form or not; Space ticks it.
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.preventDefault();
          onKeyDown?.(event);
        }}
        className="absolute inset-0 m-0 size-full cursor-pointer appearance-none rounded-[5px] forced-colors:appearance-auto"
      />
      <svg viewBox="0 0 20 20" aria-hidden className={cx('pointer-events-none size-5 forced-colors:hidden', checked ? 'text-inverse' : 'text-ink-2')}>
        {checked ? (
          <>
            <rect width="20" height="20" rx="5" fill="currentColor" />
            <path d="M5.5 10.25l3 3 6-6.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="text-inverse-foreground" />
          </>
        ) : (
          <rect x="0.875" y="0.875" width="18.25" height="18.25" rx="4.125" fill="none" stroke="currentColor" strokeWidth="1.75" />
        )}
      </svg>
    </span>
  );
}
