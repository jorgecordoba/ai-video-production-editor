/**
 * Fields of a project.json that this version does not know: written by a newer version, or by a
 * part of the app that was removed (#95). They are kept as they are and written back at each save.
 */
import { isRecord } from './savedLists.ts';

/** The fields of a saved record that are not in `known`. A known one with a damaged value is not among them. */
export const unknownFieldsOf = (value: unknown, known: readonly string[]): Record<string, unknown> =>
  (isRecord(value) ? Object.fromEntries(Object.entries(value).filter(([key]) => !known.includes(key) && key !== '__proto__')) : {});

/** What a project keeps for the next save: its own unknown fields and those of its project hub. */
export type KeptProjectFields = { project: Record<string, unknown>; projectHub: Record<string, unknown> };
export const NO_KEPT_FIELDS: KeptProjectFields = { project: {}, projectHub: {} };
