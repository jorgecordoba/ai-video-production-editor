import { allowOutsideFiles } from '../services/localAgentsService';
import { mayLeadOutside } from '../services/projectService';

/**
 * Before an agent uses a Library item, once it is found: the question before its call only knows the
 * outside files of the projects already read, and the Library may have been loading (#80).
 */
export const allowLibraryItem = (url: string | null | undefined) => allowOutsideFiles(url && mayLeadOutside(url) ? [url] : []);
