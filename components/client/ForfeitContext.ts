import { createContext } from 'react';

export const ForfeitContext = createContext<(() => void) | undefined>(undefined);
