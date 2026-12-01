// The animation features motion needs: the tile that slides between nav items
// (layoutId, so domMax), and the confirm dialog growing from its trigger
// (components/ConfirmDialog.tsx). Loaded after the first paint by LazyMotion in
// App.tsx, so the first page load doesn't pay for them. Until they arrive the
// tile just moves without sliding, and the dialog shows and closes with no motion.

import { domMax } from 'motion/react';

export default domMax;
