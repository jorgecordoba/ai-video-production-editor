import { useState, useCallback, type Dispatch, type SetStateAction } from 'react';
import {
  applyToWholeHistory,
  beginHistoryBatch,
  createHistoryState,
  endHistoryBatch,
  pushHistoryState,
  redoHistoryState,
  replaceHistoryPresent,
  resetHistoryState,
  undoHistoryState,
  type HistoryCarry,
  type HistoryState,
} from '../utils/historyState';

export const useHistoryState = <T>(
  initialState: T,
  options?: { carry?: HistoryCarry<T> },
): [T, Dispatch<SetStateAction<T>>, () => void, () => void, boolean, boolean, (newState: T) => void, (phase: 'begin' | 'end') => void, Dispatch<SetStateAction<T>>, (update: (value: T) => T) => void] => {
  const carry = options?.carry;
  const [state, setState] = useState<HistoryState<T>>(() => createHistoryState(initialState));

  const set = useCallback<Dispatch<SetStateAction<T>>>((newState) => {
    setState((currentState) => pushHistoryState(currentState, newState));
  }, []);

  const undo = useCallback(() => {
    setState((currentState) => undoHistoryState(currentState, carry));
  }, [carry]);

  const redo = useCallback(() => {
    setState((currentState) => redoHistoryState(currentState, carry));
  }, [carry]);

  /** Change the present without an undo step. */
  const setWithoutHistory = useCallback<Dispatch<SetStateAction<T>>>((newState) => {
    setState((currentState) => replaceHistoryPresent(currentState, newState));
  }, []);

  /** Change every state of the history (undo and redo keep the change). */
  const setInWholeHistory = useCallback((update: (value: T) => T) => {
    setState((currentState) => applyToWholeHistory(currentState, update));
  }, []);

  const reset = useCallback((newState: T) => {
    setState(resetHistoryState(newState));
  }, []);

  /** Groups the changes of one gesture (begin on pointer down, end on pointer up) into one undo step. */
  const batch = useCallback((phase: 'begin' | 'end') => {
    setState((currentState) => (phase === 'begin' ? beginHistoryBatch(currentState) : endHistoryBatch(currentState)));
  }, []);

  const canUndo = state.past.length > 0;
  const canRedo = state.future.length > 0;

  return [state.present, set, undo, redo, canUndo, canRedo, reset, batch, setWithoutHistory, setInWholeHistory];
};
