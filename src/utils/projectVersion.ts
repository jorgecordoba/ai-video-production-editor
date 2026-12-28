/** The format of project.json (#96). The local server has the same number in server/services/project-file.js, and refuses the write itself. */
export const SUPPORTED_PROJECT_VERSION = 3;

/** The format of a project this app may only read, as it is newer than its own; null for the others. */
export const newerProjectVersion = (project: unknown): number | null => {
  const saved = (project as { version?: unknown } | null | undefined)?.version;
  const version = typeof saved === 'string' ? Number.parseFloat(saved) : saved;
  return typeof version === 'number' && version > SUPPORTED_PROJECT_VERSION ? version : null;
};

export const readOnlyMessage = (version: number) =>
  `This project was saved by a newer version of this app (project format ${version}; this one writes ${SUPPORTED_PROJECT_VERSION}), so it is open read-only. Nothing you change or generate here can be saved. Update the app to work on it.`;

/** What the user has to know when the previous save was opened instead of project.json (#84). */
export const recoveredMessage = (reason: string | null | undefined, unreadableKept: boolean) => [
  `project.json could not be used: ${reason || 'unknown error'}. The save before it was opened instead. Changes made after that save may be missing.`,
  unreadableKept && 'The damaged file is kept in the project folder as project.unreadable.json.',
].filter(Boolean).join(' ');
