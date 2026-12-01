// The offer to clear a linked folder's copies after "Delete a person" (FR-9.5, FRD D24). Drawn by the lead card
// while it stays on screen, and by Today when the delete took the card off Today's list (app/card-leave.ts).

import { useEffect, useState } from 'react';
import type { LinkedFolder } from '@/app/folder';
import type { PersonToFind } from '@/core/person-in-files';

/** A person just deleted, while a folder is linked: the offer to clear its copies. */
export interface ClearOffer {
  person: PersonToFind;
  folder: LinkedFolder;
}

/** The clear-copies dialog, loaded only when an offer is made, so the first page load doesn't carry the folder code. */
export function ClearOfferDialog({ offer, onClose }: { offer: ClearOffer; onClose: () => void }) {
  const [module, setModule] = useState<typeof import('./ClearCopies') | null>(null);
  useEffect(() => {
    let active = true;
    void import('./ClearCopies').then((loaded) => active && setModule(loaded));
    return () => {
      active = false;
    };
  }, []);
  return module ? <module.ClearCopiesDialog person={offer.person} folder={offer.folder} onClose={onClose} /> : null;
}
