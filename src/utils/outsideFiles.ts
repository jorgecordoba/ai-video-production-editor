import { asFileUrl, fileAddress, projectRelativePath } from './fileUrl.ts';

/*
 * The files that a project names outside its folder and the user has not copied into the open one ("Leave them where
 * they are"). A project may come from someone else: they are shown, but not read to be sent, nor to make another file
 * of them, since one can be a file of another project, which this page can read. `projectService` fills the lists.
 */

/** Without the spaces and control characters at its ends. Not a pattern: one takes minutes for a text with a million spaces inside. */
const withoutEnds = (text: string) => {
  let [start, end] = [0, text.length];
  while (start < end && text.charCodeAt(start) <= 32) start += 1;
  while (end > start && text.charCodeAt(end - 1) <= 32) end -= 1;
  return text.slice(start, end);
};

/**
 * One text for one file, however its address is written: whoever wrote the project chose the letters, and the app trims
 * some addresses before it uses them. What is not a file keeps its query, which says which one it is.
 */
const keyOf = (url: string): string => {
  const text = withoutEnds(url.replace(/[\t\r\n]/g, '')).trim();
  const file = asFileUrl(fileAddress(text));
  if (!/^file:/i.test(file)) return file;
  const bare = file.replace(/[?#].*$/s, '');
  try {
    const { host, pathname } = new URL(bare);
    const path = decodeURIComponent(pathname).replace(/\/{2,}/g, '/');
    // Windows ignores the case of its paths: a drive, or another computer.
    return host || /^\/[a-z][:|]/i.test(path) ? `file://${host}${path}`.toLowerCase() : `file://${path}`;
  } catch { return bare; }
};

/** Addresses as they are written, which is how a save compares them, and the files they are. */
export class AddressList extends Set<string> {
  private files = new Set<string>();
  constructor(urls: Iterable<string> = []) { super(); for (const url of urls) this.add(url); }
  add(url: string) { this.files.add(keyOf(url)); return super.add(url); }
  clear() { super.clear(); this.files.clear(); }
  /** Also by its text: one listed before its project was served has the key of then. */
  names(url: string) { return this.has(url) || this.files.has(keyOf(url)); }
}

/** Of the open project. */
export let outsideFiles = new AddressList();
export const setOutsideFiles = (files: Iterable<string>) => { outsideFiles = new AddressList(files); };
/** Of other projects, read for the Library. */
export const libraryOutsideFiles = new AddressList();
/** Addresses the user has accepted, also if a project read later names them again. */
export const acceptedFiles = new AddressList();
let openFolder = '';
/** The folder of the open project, as a file URL: another project may name its files, and they are still its own. */
export const setOpenFolder = (folderUrl: string) => { openFolder = folderUrl; };

/** A project keeps it outside its folder, and the user has not accepted it. */
export const isLeftOutside = (url: string): boolean => !acceptedFiles.names(url) && (outsideFiles.names(url) || libraryOutsideFiles.names(url));

/** The same, without the files of the open project. */
export const staysOutsideProject = (url: string): boolean => isLeftOutside(url)
  && (outsideFiles.names(url) || !openFolder || !projectRelativePath(fileAddress(url.trim()), openFolder));

export class LeftOutsideError extends Error {
  constructor() { super('This file is outside the project folder and was left where it is, so it is not sent or copied. Open the project again and choose “Copy into the project”, or remove it and add the file yourself.'); }
}

/** The address, when its file may be read to send it or to make another file of it. Every reader of that kind asks here first. */
export const readableToSend = (url: string): string => {
  if (staysOutsideProject(url)) throw new LeftOutsideError();
  return url;
};
