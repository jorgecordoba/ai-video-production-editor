import { useSyncExternalStore } from 'react';
import { getFilmState, subscribeFilm } from '../services/filmExport';

/** The settings of the film and how its export goes, for the pages that show them. */
export const useFilmState = () => useSyncExternalStore(subscribeFilm, getFilmState, getFilmState);
