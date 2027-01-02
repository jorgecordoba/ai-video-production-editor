import { allowOutsideFiles } from '../services/localAgentsService';
import { askToUse, mayLeadOutside } from '../services/projectService';

/**
 * Before an agent uses a Library item, once it is found: the question before its call only knows the
 * outside files of the projects already read, and the Library may have been loading (#80).
 */
export const allowLibraryItem = async (url: string | null | undefined) => {
  await allowOutsideFiles(url && mayLeadOutside(url) ? [url] : []);
  // That yes is to let the agent see it. To send it somewhere, the user accepts this one.
  if (url && !askToUse(url)) throw new Error('The user left this file where it is, outside the project: it is not used.');
};
