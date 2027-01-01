/**
 * The address of a paid job, asked with the user's key. It may come from a project somebody else made or
 * from an answer, so only the provider's own hosts are taken; for any other the address made from the
 * job's id is used, and the key never leaves for a computer the file names.
 */
export const isProviderAddress = (url: unknown, hosts: readonly string[]): url is string => {
  if (typeof url !== 'string') return false;
  try {
    const { protocol, host, username, password } = new URL(url);
    return protocol === 'https:' && !username && !password && hosts.includes(host);
  } catch {
    return false;
  }
};

/** What names the job at the end of an address: "/requests/ab12/status". */
const jobIn = (url: string) => /\/(?:requests|predictions)\/[^/?#]+(?:\/\w+)?$/.exec(url)?.[0];

/** `fromId`: the address made from the id of the job. A given one is only taken when it names the same job, as others of that host could do or cost something (#270). */
export const providerJobUrl = (url: unknown, hosts: readonly string[], fromId: string): string => {
  // The model and the id may also be of that project: they name a job, never another place of the provider.
  const isOdd = (address: string) => /\.\.|[?#\\\s%]/.test(address);
  const job = jobIn(fromId);
  if (job && !isOdd(job) && isProviderAddress(url, hosts)) {
    const given = url.replace(/[?#].*$/s, '');
    if (!isOdd(given) && given.endsWith(job)) return given;
  }
  if (isOdd(fromId)) throw new Error('This task does not name a job of its provider. Nothing was asked.');
  return fromId;
};
