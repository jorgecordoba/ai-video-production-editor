import { memo, useLayoutEffect, useReducer, useState, useSyncExternalStore, type FunctionComponent, type NamedExoticComponent } from 'react';
import { createReader, subscribeToStores, track } from './store.ts';

/**
 * A component that renders again when its props change or when a store value it read while it
 * rendered changes, also when a function it called read it. Handlers run later and depend on nothing.
 */
export const observer = <P extends object>(component: FunctionComponent<P>): NamedExoticComponent<P> => {
  const Observed: FunctionComponent<P> = (props) => {
    const [reader] = useState(createReader);
    const [, renderAgain] = useReducer((count: number) => count + 1, 0);
    useSyncExternalStore(subscribeToStores, reader.version);
    const { value, reads } = track(() => component(props));
    // An effect of a child may have changed something between the render and now.
    useLayoutEffect(() => { if (reader.shown(reads)) renderAgain(); });
    return value as ReturnType<FunctionComponent<P>>;
  };
  Observed.displayName = component.displayName || component.name;
  return memo(Observed) as unknown as NamedExoticComponent<P>;
};
