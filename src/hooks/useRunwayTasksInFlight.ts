import { useSyncExternalStore } from 'react';
import { runwayTasksInFlight } from '../utils/runwayPendingTasks';

/** Re-renders when the set of Runway tasks this session is still waiting for changes. */
export const useRunwayTasksInFlight = () => {
  useSyncExternalStore(runwayTasksInFlight.subscribe, runwayTasksInFlight.version);
  return runwayTasksInFlight;
};
