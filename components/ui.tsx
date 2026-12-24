// The basic Ink pieces from DESIGN.md: buttons, cards, pills and tags.
// Sizes are minimums, so they grow with the Text size setting.
// Nothing here has a border: surfaces are told apart by fill, space and radius.

import { Circle, X } from 'lucide-react';
import type { ButtonHTMLAttributes, ComponentProps, ComponentType, HTMLAttributes, ReactNode } from 'react';
import { focusFell } from '@/app/focus';
import { focusAndShow } from '@/app/said';

export type Icon = ComponentType<{ size?: number; strokeWidth?: number; className?: string; 'aria-hidden'?: boolean }>;

/** Joins class names, skipping anything empty. */
export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

const PRESSABLE =
  'inline-flex cursor-pointer items-center justify-center gap-2 rounded-pill transition-[transform,background-color,opacity] duration-150 ease-out-quint active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45';

type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'destructive';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'min-h-10 bg-inverse px-5 text-inverse-foreground type-button',
  secondary: 'min-h-10 bg-card-nested px-5 text-foreground type-button hover:brightness-95',
  quiet: 'min-h-9 bg-transparent px-1 type-button underline-offset-4 hover:underline',
  // Rose means "can't be undone". It is a fill behind black text, never red text.
  destructive: 'on-tint min-h-10 bg-tint-rose-deep px-5 type-button hover:brightness-95',
};

interface ButtonProps extends ComponentProps<'button'> {
  variant?: ButtonVariant;
  icon?: Icon;
}

/** One primary button per view (DESIGN.md). Everything else is secondary or quiet. */
export function Button({ variant = 'secondary', icon: IconGlyph, className, children, type = 'button', ...props }: ButtonProps) {
  return (
    <button type={type} className={cx(PRESSABLE, BUTTON_VARIANTS[variant], className)} {...props}>
      {IconGlyph && <IconGlyph size={16} strokeWidth={1.75} aria-hidden />}
      {children}
    </button>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: Icon;
  /** Read by screen readers and shown as a tooltip. */
  label: string;
}

export function IconButton({ icon: IconGlyph, label, className, type = 'button', ...props }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cx(PRESSABLE, 'size-10 shrink-0 bg-card-nested text-foreground hover:brightness-95 active:scale-95', className)}
      {...props}
    >
      <IconGlyph size={18} strokeWidth={1.75} aria-hidden />
    </button>
  );
}

/**
 * A card's fill. `inverse` is the one card a screen is about. A tint is used
 * only for its meaning (DESIGN.md, Tints), and always with a mark and a word.
 */
export type CardTone = 'plain' | 'inverse' | 'lime' | 'peach' | 'lilac' | 'rose';

export const SURFACES: Record<CardTone, string> = {
  plain: 'bg-card text-foreground',
  inverse: 'on-inverse',
  lime: 'on-tint bg-tint-lime',
  peach: 'on-tint bg-tint-peach',
  lilac: 'on-tint bg-tint-lilac',
  rose: 'on-tint bg-tint-rose',
};

interface CardProps extends HTMLAttributes<HTMLElement> {
  tone?: CardTone;
  as?: 'section' | 'article' | 'div' | 'aside';
}

/** Cards are told apart by their fill. They have no border and no shadow. */
export function Card({ tone = 'plain', as: Tag = 'section', className, ...props }: CardProps) {
  return <Tag className={cx('rounded-card p-card', SURFACES[tone], className)} {...props} />;
}

/** An icon that carries meaning sits in a squircle tile. The tile's fill carries the tint. */
export function IconTile({ icon: IconGlyph, className }: { icon: Icon; className?: string }) {
  return (
    <span aria-hidden className={cx('flex size-9 shrink-0 items-center justify-center rounded-tile', className ?? 'bg-card-nested')}>
      <IconGlyph size={18} strokeWidth={1.75} aria-hidden />
    </span>
  );
}

/** A group name, or a count in a row: 11px, uppercase, tracked. */
export function Eyebrow({ as: Tag = 'p', className, children }: { as?: 'p' | 'h2' | 'h3' | 'span'; className?: string; children: ReactNode }) {
  return <Tag className={cx('text-ink-2 type-eyebrow', className)}>{children}</Tag>;
}

/** The one dot that means "needs you now". It always sits beside a label or a number. */
export function SignalDot({ pulsing, className }: { pulsing?: boolean; className?: string }) {
  return <span aria-hidden className={cx('size-2 shrink-0 rounded-pill bg-signal', pulsing && 'animate-signal-dot', className)} />;
}

/** A soft signal, such as "Pay unknown". */
export function Tag({ icon: IconGlyph, children }: { icon?: Icon; children: ReactNode }) {
  return (
    <span className="inline-flex min-h-7 items-center gap-1.5 rounded-pill bg-card-nested px-3 text-foreground type-small">
      {IconGlyph && <IconGlyph size={14} strokeWidth={1.75} aria-hidden />}
      {children}
    </span>
  );
}

/**
 * Something the app could not check. It has no tint: the hollow circle and the
 * words carry the meaning (DESIGN.md, Tints).
 */
export function UnverifiedTag({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex min-h-7 items-center gap-1.5 rounded-pill bg-card-nested px-3 text-ink-2 type-small">
      <Circle size={14} strokeWidth={1.75} aria-hidden />
      {children}
    </span>
  );
}

/** A fact about a lead: an icon chip, the value, and its name under it. */
export function StatPill({ icon: IconGlyph, value, name }: { icon: Icon; value: ReactNode; name: string }) {
  return (
    <div className="flex min-h-12 items-center gap-2.5 rounded-pill bg-card-nested py-1 pr-4 pl-1.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-pill bg-background">
        <IconGlyph size={18} strokeWidth={1.75} aria-hidden />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="type-body-strong tabular">{value}</span>
        <span className="text-ink-2 type-small">{name}</span>
      </span>
    </div>
  );
}

/** A readout pill with an optional signal dot, such as "HUNTED 08:12". */
export function StatusPill({ dot, pulsing, children }: { dot?: boolean; pulsing?: boolean; children: ReactNode }) {
  return (
    <span className="inline-flex min-h-8 items-center gap-2 rounded-pill bg-card-nested px-3 type-readout">
      {dot && <SignalDot pulsing={pulsing} />}
      {children}
    </span>
  );
}

type BannerTone = 'info' | 'warning' | 'failure';

// A banner often sits inside a card, so its plain fill is the nested step.
const BANNER_TONES: Record<BannerTone, string> = {
  info: 'bg-card-nested text-foreground',
  warning: 'on-tint bg-tint-peach',
  failure: 'on-tint bg-tint-rose',
};

const BANNER_TILES: Record<BannerTone, string> = {
  info: 'bg-background',
  warning: 'bg-tint-peach-deep',
  failure: 'bg-tint-rose-deep',
};

export function Banner({
  tone = 'info',
  icon: IconGlyph,
  children,
  action,
}: {
  tone?: BannerTone;
  icon: Icon;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={cx('flex flex-wrap items-center gap-3 rounded-card px-4 py-3', BANNER_TONES[tone])}>
      <IconTile icon={IconGlyph} className={BANNER_TILES[tone]} />
      <p className="min-w-0 flex-1 basis-56 type-body">{children}</p>
      {action}
    </div>
  );
}

/**
 * A Reason's ref with `takeLostFocus`: one function for every line, so React attaches it once per line drawn, not
 * again on each render of its holder. A user who went on since the press stays where they are (app/said.ts).
 */
function focusIfFell(node: HTMLParagraphElement | null) {
  if (node && focusFell(document.activeElement, document.body)) focusAndShow(node, node);
}

/**
 * One line of Small text under anything refused, starting with the cause
 * (DESIGN.md, Reason line). `alert` is for a refusal that answers a button the
 * user pressed: focus stays on the button, so a screen reader is told this way
 * (WCAG 4.1.3). A line tied to a field by `aria-describedby` needs none.
 * `takeLostFocus`: when the focus has fallen to the page as the line appears, the
 * line takes it. A change drawn and then taken back may have taken the control
 * that was used with it, or a button went disabled while the change ran and
 * dropped the focus. It never moves a focus that is somewhere. `focusable`: it takes
 * none by itself, and its holder can give it one.
 */
export function Reason({ id, alert, takeLostFocus, focusable, children }: { id?: string; alert?: boolean; takeLostFocus?: boolean; focusable?: boolean; children: ReactNode }) {
  return (
    <p
      id={id}
      role={alert ? 'alert' : undefined}
      tabIndex={takeLostFocus || focusable ? -1 : undefined}
      ref={takeLostFocus ? focusIfFell : undefined}
      className="flex items-start gap-1.5 type-small wrap-anywhere"
    >
      <X size={14} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />
      {children}
    </p>
  );
}

/** A centred message for a screen with nothing to show. It never shows invented leads. */
export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-[360px] flex-col items-center gap-3 rounded-card bg-card px-6 py-10 text-center">
      <IconTile icon={Circle} className="size-12 bg-card-nested text-ink-2" />
      <h2 className="type-card-title">{title}</h2>
      {body && <p className="text-ink-2 type-body">{body}</p>}
      {action}
    </div>
  );
}
