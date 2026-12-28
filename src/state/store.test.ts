import test from 'node:test';
import assert from 'node:assert/strict';
import { createReader, createStore, derived, latest, readsChanged, rememberStart, subscribeToStores, track } from './store.ts';

const people = () => createStore({ name: 'Ana', age: 30, tags: ['a'] });

test('a setter takes a value or a function, and says nothing when nothing changed', () => {
  const store = people();
  let notices = 0;
  const stop = subscribeToStores(() => { notices += 1; });
  const setAge = store.setter('age');
  setAge(31);
  setAge((age) => age + 1);
  setAge(32);
  assert.equal(store.get().age, 32);
  assert.equal(notices, 2);
  store.patch({ name: 'Eva', age: 1 });
  assert.equal(notices, 3);
  stop();
  setAge(5);
  assert.equal(notices, 3);
});

test('values taken before a change stay as they were', () => {
  const store = people();
  const { age } = store.get();
  const before = store.get();
  store.setter('age')(40);
  assert.equal(age, 30);
  assert.equal(before.age, 30);
});

test('only what was read counts as changed, also when a function in the middle read it', () => {
  const store = people();
  const greeting = () => `Hi ${store.get().name}`;
  const { value, reads } = track(() => greeting());
  assert.equal(value, 'Hi Ana');
  store.setter('age')(99);
  assert.equal(readsChanged(reads), false);
  store.setter('name')('Eva');
  assert.equal(readsChanged(reads), true);
  store.setter('name')('Ana');
  assert.equal(readsChanged(reads), false);
});

test('a derived value is calculated again only for what it read, and keeps its identity', () => {
  const store = people();
  let runs = 0;
  const tags = derived(() => { runs += 1; return store.get().tags.map((tag) => tag.toUpperCase()); });
  const first = tags();
  store.setter('age')(1);
  assert.equal(tags(), first);
  assert.equal(runs, 1);
  store.setter('tags')(['b']);
  assert.deepEqual(tags(), ['B']);
  assert.equal(runs, 2);
});

test('who reads a derived value depends on its result, not on what it was made of', () => {
  const store = people();
  const adult = derived(() => store.get().age >= 18);
  const label = derived(() => (adult() ? 'adult' : 'child'));
  const { reads } = track(() => label());
  store.setter('age')(50);
  assert.equal(readsChanged(reads), false);
  store.setter('age')(3);
  assert.equal(readsChanged(reads), true);
  assert.equal(label(), 'child');
});

test('a calculation that fails leaves nothing recorded and is tried again', () => {
  const store = people();
  const risky = derived(() => { if (store.get().age < 0) throw new Error('no'); return store.get().age; });
  store.setter('age')(-1);
  assert.throws(() => track(() => risky()), /no/);
  assert.equal(Object.getPrototypeOf(store.get()), Object.prototype);
  store.setter('age')(2);
  assert.equal(risky(), 2);
});

test('work that lasts keeps the values it started with; now() and setters do not', async () => {
  const store = people();
  const doubled = derived(() => store.get().age * 2);
  const report = () => `${store.get().name} ${doubled()} ${store.now().name}`;
  const task = async () => {
    const asStarted = rememberStart();
    await Promise.resolve();
    store.patch({ name: 'Eva', age: 1 });
    const before = asStarted(report);
    asStarted(() => store.setter('age')((age) => age + 1));
    return [before, asStarted(() => rememberStart())(report), report()];
  };
  assert.deepEqual(await task(), ['Ana 60 Eva', 'Ana 60 Eva', 'Eva 4 Eva']);
});

test('the start is forgotten after each part, also when it fails', () => {
  const store = people();
  const asStarted = rememberStart();
  store.setter('age')(5);
  assert.throws(() => asStarted(() => { throw new Error('no'); }), /no/);
  assert.equal(store.get().age, 5);
  assert.equal(asStarted(() => store.get().age), 30);
});

test('a change made by work that lasts wakes up who shows the value with the one of now', () => {
  const store = people();
  const doubled = derived(() => store.get().age * 2);
  const shown = track(() => doubled());
  const asStarted = rememberStart();
  store.setter('age')(40);
  let changed: boolean | null = null;
  const stop = subscribeToStores(() => { changed = readsChanged(shown.reads); });
  asStarted(() => store.setter('age')(50));
  stop();
  assert.equal(changed, true);
  assert.equal(doubled(), 100);
  assert.equal(asStarted(() => doubled()), 60);
});

test('a component is told of a change until a render that read it reaches the screen (#112 review)', () => {
  const store = createStore({ a: 1, b: 1 });
  const readA = () => track(() => store.get().a).reads;
  const reader = createReader();
  assert.equal(reader.shown(readA()), false);
  const start = reader.version();
  // A render that is dropped read something else: what is on the screen still counts.
  track(() => store.get().b);
  store.setter('a')(2);
  assert.equal(reader.version(), start + 1);
  assert.equal(reader.version(), start + 1, 'counted once, or React would render for ever');
  // Changed between the render and the screen.
  const reads = readA();
  store.setter('a')(3);
  assert.equal(reader.shown(reads), true);
  reader.shown(readA());
  const now = reader.version();
  store.setter('b')(9);
  assert.equal(reader.version(), now);
});

test('spreading a store, or asking whether it has a value, sees the values and depends on them', () => {
  const store = people();
  const { value, reads } = track(() => ({ copy: { ...store.get() }, has: 'name' in store.get() }));
  assert.deepEqual(value, { copy: { name: 'Ana', age: 30, tags: ['a'] }, has: true });
  store.setter('age')(31);
  assert.equal(readsChanged(reads), true);
});

test('latest() reads the values of now inside work that keeps to its start', () => {
  const store = people();
  const label = derived(() => `${store.get().name} ${store.get().age}`);
  const asStarted = rememberStart();
  store.setter('age')(31);
  assert.deepEqual(asStarted(() => [label(), latest(label), store.get().age]), ['Ana 30', 'Ana 31', 30]);
});
