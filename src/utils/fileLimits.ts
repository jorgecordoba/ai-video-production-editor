/** The largest file that the page can give to the server: a request has 2 GB at most, and a few words go with the file (#158). */
export const MOST_FILE_BYTES = 2000 * 1024 * 1024;

export const tooLargeMessage = (name: string, size: number) =>
  `${name} is ${(size / 1024 ** 3).toFixed(1)} GB, and a file added from the browser can have ${(MOST_FILE_BYTES / 1024 ** 3).toFixed(1)} GB at most. Make a smaller version of it (a proxy) or cut it in parts first.`;
