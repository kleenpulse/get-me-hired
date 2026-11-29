// The house motion constants (DESIGN.md, Motion). Every spring and ease in the
// app comes from here, so a pill moves the same way everywhere.

/** The inverse pill sliding between items in a pill row and in the rail. */
export const TAB_SPRING = { type: 'spring', stiffness: 350, damping: 30 } as const;

/** A dialog growing from its trigger. */
export const DIALOG_SPRING = { type: 'spring', stiffness: 320, damping: 34, mass: 0.8 } as const;

/** A toast arriving. */
export const BANNER_SPRING = { type: 'spring', stiffness: 420, damping: 34 } as const;

/** Entrances and popovers. The same curve as `ease-out-quint` in the CSS. */
export const EASE_OUT = [0.22, 1, 0.36, 1] as const;
