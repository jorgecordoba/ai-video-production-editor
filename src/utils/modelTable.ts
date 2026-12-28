/** A table by model id. A plain object also answers to "toString" or "constructor", and an id can come from a project file or an agent. */
export const modelTable = <T extends object>(entries: T): T => Object.assign(Object.create(null), entries);
