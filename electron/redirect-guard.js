/**
 * A public web address must not lead a request of the page to this computer or its network: the
 * answer would be refused, but the local service would already have got it (#78). `isLocal` says
 * whether an address is local. Page navigations are left out (a sign-in returns to localhost).
 */
const createRedirectGuard = (isLocal) => {
  const publicRequests = new Set();
  return {
    allows: ({ id, url, resourceType }) => {
      if (resourceType === 'mainFrame' || resourceType === 'subFrame') return true;
      const local = isLocal(url);
      if (local) return !publicRequests.has(id); // a redirect keeps the id of its request
      publicRequests.add(id);
      return true;
    },
    done: ({ id }) => publicRequests.delete(id),
  };
};

module.exports = { createRedirectGuard };
