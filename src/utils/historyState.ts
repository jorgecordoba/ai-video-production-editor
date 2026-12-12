import type { SetStateAction } from 'react';

export type HistoryState<T> = {
  past: T[];
  present: T;
  future: T[];
  /**
   * Gesture batch (e.g. dragging a clip): 'open' = started, nothing changed
   * yet; 'dirty' = the first change was recorded, later changes replace the
   * present so the whole gesture is one undo step.
   */
  batch?: 'open' | 'dirty';
};

/** Oldest entries are dropped beyond this many undo steps. */
export const HISTORY_LIMIT = 200;

export const createHistoryState = <T>(initialState: T): HistoryState<T> => ({
  past: [],
  present: initialState,
  future: [],
});

const resolveHistoryUpdate = <T>(current: T, update: SetStateAction<T>): T => {
  if (typeof update === 'function') {
    return (update as (current: T) => T)(current);
  }
  return update;
};

export const pushHistoryState = <T>(
  state: HistoryState<T>,
  update: SetStateAction<T>,
): HistoryState<T> => {
  const next = resolveHistoryUpdate(state.present, update);
  if (Object.is(next, state.present)) {
    return state;
  }
  if (state.batch === 'dirty') {
    return { ...state, present: next, future: [] };
  }
  const past = [...state.past, state.present];
  return {
    past: past.length > HISTORY_LIMIT ? past.slice(past.length - HISTORY_LIMIT) : past,
    present: next,
    future: [],
    ...(state.batch === 'open' ? { batch: 'dirty' as const } : {}),
  };
};

/** Starts a gesture batch: the following changes become one undo step. */
export const beginHistoryBatch = <T>(state: HistoryState<T>): HistoryState<T> =>
  state.batch ? state : { ...state, batch: 'open' };

/** Ends the gesture batch (no-op when none is open). */
export const endHistoryBatch = <T>(state: HistoryState<T>): HistoryState<T> => {
  if (!state.batch) return state;
  const { batch: _batch, ...rest } = state;
  return rest;
};

/** Change the present without an undo step (state that undo must not touch, e.g. pending tasks). */
export const replaceHistoryPresent = <T>(state: HistoryState<T>, update: SetStateAction<T>): HistoryState<T> => {
  const next = resolveHistoryUpdate(state.present, update);
  return Object.is(next, state.present) ? state : { ...state, present: next };
};

/**
 * Change every state of the history, past and future included, without an undo step: for facts
 * that undo and redo must not take back, such as a paid Runway result that arrived (review 4, #6).
 */
export const applyToWholeHistory = <T>(state: HistoryState<T>, update: (value: T) => T): HistoryState<T> => {
  const present = update(state.present);
  const past = state.past.map(update);
  const future = state.future.map(update);
  const same = Object.is(present, state.present)
    && past.every((value, index) => Object.is(value, state.past[index]))
    && future.every((value, index) => Object.is(value, state.future[index]));
  return same ? state : { ...state, past, present, future };
};

/**
 * carry(from, to): what the restored state keeps from the state being left (e.g. which Runway
 * tasks are still pending, a fact about the outside world that undo cannot change).
 */
export type HistoryCarry<T> = (from: T, to: T) => T;

export const undoHistoryState = <T>(state: HistoryState<T>, carry?: HistoryCarry<T>): HistoryState<T> => {
  if (state.past.length === 0) {
    return state;
  }
  // Undo always closes a running gesture batch (result has no `batch`).
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: carry ? carry(state.present, previous) : previous,
    future: [state.present, ...state.future],
  };
};

export const redoHistoryState = <T>(state: HistoryState<T>, carry?: HistoryCarry<T>): HistoryState<T> => {
  if (state.future.length === 0) {
    return state;
  }
  // Like undo, the result has no `batch`.
  const next = state.future[0];
  return {
    past: [...state.past, state.present],
    present: carry ? carry(state.present, next) : next,
    future: state.future.slice(1),
  };
};

export const resetHistoryState = <T>(nextState: T): HistoryState<T> => createHistoryState(nextState);
