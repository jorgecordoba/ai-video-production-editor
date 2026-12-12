import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';

import { createCollaborativeProjectSession } from './collaborativeProjectService.ts';

const reviewData = { reviewSets: [], variants: [], comments: [], decisions: [], tasks: [], directorFeedback: [], changeRequests: [], shotTasks: [] };
const shot = (n: number, description: string) => ({ shot: n, description, prompt: description, characters: [], environment: null, products: [] });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const snapshot = (shots: any[]) => ({ shotPrompts: shots, reviewData, timelineClips: [], timelineTracks: [], selectedClipId: null }) as any;

test('our own writes are not echoed back as snapshot changes (they used to wipe the shot undo history)', () => {
    const session = createCollaborativeProjectSession({ projectId: 'local-test' });
    const seen: number[] = [];
    session.onSnapshotChange((doc) => seen.push(doc.storyboard.length));
    session.seedFromSnapshot(snapshot([shot(2, 'b'), shot(1, 'a')]));
    session.syncLocalSnapshot(snapshot([shot(2, 'b'), shot(1, 'a'), shot(3, 'c')]));
    session.syncLocalSnapshot(snapshot([shot(1, 'a')]));
    assert.deepEqual(seen, []);
    assert.equal(session.readSnapshot().storyboard.length, 1, 'the doc itself is still updated');
    session.disconnect();
});

test('a change from another collaborator is reported', () => {
    const session = createCollaborativeProjectSession({ projectId: 'local-test' });
    session.seedFromSnapshot(snapshot([shot(1, 'a')]));
    const seen: string[] = [];
    session.onSnapshotChange((doc) => seen.push(doc.storyboard.map((entry) => entry.description).join(',')));

    // A peer with the same document edits shot 1; its update arrives with the provider as origin.
    const peer = new Y.Doc();
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(session.doc));
    const peerShots = peer.getMap<Record<string, unknown>>('storyboard');
    const [key, value] = [...peerShots.entries()][0];
    peerShots.set(key, { ...value, description: 'edited by peer' });
    Y.applyUpdate(session.doc, Y.encodeStateAsUpdate(peer), { remote: true });

    assert.deepEqual(seen, ['edited by peer']);
    session.disconnect();
});

test('the shot-number high-water mark is shared and only ever raised (review 5, R5-6)', () => {
    const session = createCollaborativeProjectSession({ projectId: 'local-test' });
    session.seedFromSnapshot({ ...snapshot([shot(1, 'a')]), lastShotNumber: 8 });
    assert.equal(session.readSnapshot().lastShotNumber, 8);
    session.syncLocalSnapshot({ ...snapshot([shot(1, 'a')]), lastShotNumber: 5 });
    assert.equal(session.readSnapshot().lastShotNumber, 8, 'a lower value never lowers it');
    // A peer that used shot 12 raises it for everyone.
    const peer = new Y.Doc();
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(session.doc));
    peer.getMap('storyboard-meta').set('lastShotNumber', 12);
    Y.applyUpdate(session.doc, Y.encodeStateAsUpdate(peer), { remote: true });
    assert.equal(session.readSnapshot().lastShotNumber, 12);
    session.disconnect();
});
