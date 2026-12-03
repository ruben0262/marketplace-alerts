import { createContext, useContext } from 'react';

export const Session = createContext(null);
export const useSession = () => useContext(Session);
export const displayName = user => user?.email?.split('@')[0] || user?.username || 'there';
