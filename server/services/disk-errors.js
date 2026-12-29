// What the disk says, in words for the user (#158): "ENOSPC: no space left on device, write" is not.
const REASONS = {
  ENOSPC: 'The disk is full. Free some space and try again.',
  EDQUOT: 'The space this disk gives you is used up. Free some space and try again.',
  EACCES: 'This computer does not let the app write or read there. Check the permissions of the folder.',
  EPERM: 'This computer does not let the app write or read there. Check the permissions of the folder.',
  EROFS: 'This disk can only be read, not written.',
  EMFILE: 'Too many files are open on this computer. Close some programs and try again.',
  EIO: 'The disk failed while it was used. Check that it is connected and healthy.',
};

/** The message of an error: with the reason in words, and the place, when the disk is the one that failed. */
const messageOfError = (error) => {
  const message = error instanceof Error ? error.message : String(error);
  const reason = error && typeof error === 'object' && typeof error.syscall === 'string' && Object.hasOwn(REASONS, error.code) ? REASONS[error.code] : undefined;
  return reason ? `${reason}${error.path ? ` (${error.dest || error.path})` : ''}` : message;
};

module.exports = { messageOfError };
