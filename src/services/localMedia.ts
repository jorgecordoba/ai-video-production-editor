import { backend } from '../backend/client.ts';

/** A result that a local program serves. The page of the local server shows nothing from other ports, so there it gets a copy. */
export const playableHere = async (address: string): Promise<string> => {
  if (!backend().mediaRoot) return address;
  const response = await fetch(address);
  if (!response.ok) throw new Error(`The result could not be read (HTTP ${response.status}).`);
  return URL.createObjectURL(await response.blob());
};
