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

export const providerJobUrl = (url: unknown, hosts: readonly string[], fromId: string): string => (isProviderAddress(url, hosts) ? url : fromId);
