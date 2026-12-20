import { createContext } from 'react';

/** Name of the deck the viewing player brought, shown above Hoarder's deck on phones. */
export const DeckNameContext = createContext<string | null>(null);
