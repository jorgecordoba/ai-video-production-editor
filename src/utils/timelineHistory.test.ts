import assert from 'node:assert/strict';
import test from 'node:test';
import type { TimelineClip, TimelineTrack } from '../types';
import { createHistoryState, pushHistoryState, redoHistoryState, replaceHistoryPresent, undoHistoryState } from './historyState.ts';
import type { SequenceMarker } from './markers.ts';
import { carryMarkers, type TimelineState } from './timelineHistory.ts';

const marks = (...ids: string[]) => ids.map((id) => ({ id })) as SequenceMarker[];
const clip = { id: 'c' } as TimelineClip;
const track = { id: 'v2' } as TimelineTrack;
const names = (state: { present: TimelineState }) => state.present.markers.map(({ id }) => id);

test('an undo brings a clip back with its track, and leaves the markers as they are', () => {
  let state = createHistoryState<TimelineState>({ clips: [clip], tracks: [track], markers: marks('a'), montage: 0 });
  state = pushHistoryState(state, (now) => ({ ...now, clips: [], tracks: [] }));
  state = replaceHistoryPresent(state, (now) => ({ ...now, markers: marks('a', 'b') }));
  state = undoHistoryState(state, carryMarkers);
  assert.deepEqual([state.present.clips, state.present.tracks, names(state)], [[clip], [track], ['a', 'b']]);
});

test('undoing an import brings the markers of before back too, and a redo those of the file', () => {
  let state = createHistoryState<TimelineState>({ clips: [clip], tracks: [track], markers: marks('mine'), montage: 0 });
  state = pushHistoryState(state, (now) => ({ clips: [], tracks: [], markers: marks('file'), montage: now.montage + 1 }));
  state = undoHistoryState(state, carryMarkers);
  assert.deepEqual([names(state), state.present.clips], [['mine'], [clip]]);
  assert.deepEqual(names(redoHistoryState(state, carryMarkers)), ['file']);
});
