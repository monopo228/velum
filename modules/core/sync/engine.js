// Merging without a server. Pure functions, no browser.
//
// A record is {v, t, d}: value, time of the change and the device that made it;
// a record without v was deleted. The later change wins, on every device the
// same one. Every device writes only its own files with all records it knows,
// so two of them never write to the same place.
//
// State of a category on a device: {records: {[id]: record}, seen: {[id]: tag}}.
// `seen` is what this device really had after the last run. Only what was seen
// and is gone counts as deleted: if something could not be stored here, it must
// not disappear everywhere else.
import {SyncError} from './crypto.js';

export const KEEP_DELETED = 365 * 24 * 3600 * 1000;

const later = (a, b) => a.t !== b.t ? a.t > b.t : a.d > b.d;

/** A time after everything known, even if the clock of this computer is behind. */
export const nextTime = (records, now = Date.now()) =>
  Object.values(records).reduce((time, record) => Math.max(time, record.t + 1), now);

/**
 * Notes what the user has changed here since the last run.
 * local: {[id]: value}; tagOf(value): string that differs for different values;
 * timeOf(value): when it was changed, for things that exist on both sides at
 * the first run.
 */
export function noteLocal(state, local, {tagOf, timeOf = () => 1, device, now, allowMassDelete = false}) {
  const records = {...state.records}, seen = {...state.seen};
  const time = nextTime(records, now);
  const gone = Object.keys(seen).filter(id => !(id in local));
  if (!allowMassDelete && gone.length > 20 && gone.length > Object.keys(seen).length / 2) {
    throw Object.assign(new SyncError('mass-delete'), {count: gone.length});
  }
  for (const [id, v] of Object.entries(local)) {
    const tag = tagOf(v), known = records[id];
    if (seen[id] === tag) continue;
    if (!(known && 'v' in known && tagOf(known.v) === tag)) {
      const record = {v, t: time, d: device};
      if (!(id in seen) && known && 'v' in known) record.t = Math.min(timeOf(v), time);
      if (!known || record.t === time || later(record, known)) records[id] = record;
    }
    seen[id] = tag;
  }
  for (const id of gone) {
    if (records[id] && 'v' in records[id]) records[id] = {t: time, d: device};
    delete seen[id];
  }
  return {records, seen};
}

export function mergeRecords(a, b) {
  const merged = {...a};
  for (const [id, record] of Object.entries(b)) {
    if (typeof record?.t !== 'number' || typeof record.d !== 'string') continue;
    if (!merged[id] || later(record, merged[id])) merged[id] = record;
  }
  return merged;
}

/** What has to be done here: {[id]: value, or null to delete}. */
export function wanted(records, local, tagOf) {
  const changes = {};
  for (const [id, record] of Object.entries(records)) {
    if (!('v' in record)) {
      if (id in local) changes[id] = null;
    } else if (!(id in local) || tagOf(local[id]) !== tagOf(record.v)) {
      changes[id] = record.v;
    }
  }
  return changes;
}

/**
 * Notes what is here after the changes were applied. A value that is neither
 * the old one nor the wanted one was changed by the user meanwhile: it is left
 * for the next run.
 */
export function noteApplied(state, changes, local, tagOf) {
  const seen = {...state.seen};
  for (const [id, value] of Object.entries(changes)) {
    const tag = id in local ? tagOf(local[id]) : undefined;
    if (tag === (value === null ? undefined : tagOf(value))) {
      if (tag === undefined) delete seen[id]; else seen[id] = tag;
    }
  }
  return {...state, seen};
}

export const dropOld = (records, now = Date.now()) => Object.fromEntries(
    Object.entries(records).filter(([, record]) => 'v' in record || now - record.t < KEEP_DELETED));
