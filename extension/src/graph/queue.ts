import { cryptoRandom } from "../reputation/lookup";
import { openDatabase, put, requestToPromise, STORE_NAMES } from "../storage/database";
import type { ContributionEdge } from "./edge";

const MIN_DELAY_MS = 60 * 60 * 1000;
const MAX_DELAY_MS = 6 * 60 * 60 * 1000;

// a service that stays down must not grow the queue without bound
export const QUEUE_CAP = 20_000;

interface QueuedContribution {
  id: number;
  edge: ContributionEdge;
  readyAt: number;
}

export async function enqueueContributionEdges(
  edges: readonly ContributionEdge[],
  now: () => number = Date.now,
  // the hold is a timing defence, and a modelled prng is one an observer can undo
  random: () => number = cryptoRandom,
  cap: number = QUEUE_CAP,
): Promise<void> {
  if (edges.length === 0) {
    return;
  }
  const db = await openDatabase();
  const store = db
    .transaction(STORE_NAMES.graphContributionQueue, "readwrite")
    .objectStore(STORE_NAMES.graphContributionQueue);
  const queued = await requestToPromise<number>(store.count());
  // requests on one store run in the order they were made, so nothing waits on the one before
  await Promise.all(
    edges.slice(0, Math.max(0, cap - queued)).map((edge) => {
      const readyAt = now() + MIN_DELAY_MS + random() * (MAX_DELAY_MS - MIN_DELAY_MS);
      return put(store, { edge, readyAt } satisfies Omit<QueuedContribution, "id">);
    }),
  );
}

export async function listDueContributions(now: number): Promise<QueuedContribution[]> {
  const db = await openDatabase();
  const store = db
    .transaction(STORE_NAMES.graphContributionQueue, "readonly")
    .objectStore(STORE_NAMES.graphContributionQueue);
  const all = await requestToPromise<QueuedContribution[]>(store.getAll());
  return all.filter((item) => item.readyAt <= now).sort((a, b) => a.readyAt - b.readyAt);
}

export async function deleteContributions(ids: readonly number[]): Promise<void> {
  if (ids.length === 0) {
    return;
  }
  const db = await openDatabase();
  const store = db
    .transaction(STORE_NAMES.graphContributionQueue, "readwrite")
    .objectStore(STORE_NAMES.graphContributionQueue);
  await Promise.all(ids.map((id) => requestToPromise(store.delete(id))));
}

// a service that asked for a pause gets one, rather than the same queue arriving again on
// the next flush. nothing is dropped, it is only held
export async function deferContributions(until: number): Promise<number> {
  const db = await openDatabase();
  const store = db
    .transaction(STORE_NAMES.graphContributionQueue, "readwrite")
    .objectStore(STORE_NAMES.graphContributionQueue);
  const all = await requestToPromise<QueuedContribution[]>(store.getAll());
  const early = all.filter((item) => item.readyAt < until);
  await Promise.all(early.map((item) => put(store, { ...item, readyAt: until })));
  return early.length;
}

export async function countQueuedContributions(): Promise<number> {
  const db = await openDatabase();
  const store = db
    .transaction(STORE_NAMES.graphContributionQueue, "readonly")
    .objectStore(STORE_NAMES.graphContributionQueue);
  return requestToPromise<number>(store.count());
}

// the soonest a queued edge could leave, so the options page can say when
export async function nextContributionDueAt(): Promise<number | null> {
  const db = await openDatabase();
  const store = db
    .transaction(STORE_NAMES.graphContributionQueue, "readonly")
    .objectStore(STORE_NAMES.graphContributionQueue);
  const all = await requestToPromise<QueuedContribution[]>(store.getAll());
  if (all.length === 0) {
    return null;
  }
  return Math.min(...all.map((item) => item.readyAt));
}

export async function clearContributionQueue(): Promise<void> {
  const db = await openDatabase();
  const store = db
    .transaction(STORE_NAMES.graphContributionQueue, "readwrite")
    .objectStore(STORE_NAMES.graphContributionQueue);
  await requestToPromise(store.clear());
}
