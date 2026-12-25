/**
 * What to show when project.json changed on disk. An update that cannot be read is still an incoming one:
 * autosave stops for "incoming", and any other state would let it overwrite the update (#20).
 */
export const readIncomingUpdate = async (
  load: () => Promise<{ collaboration?: { lastModifiedBy?: string; lastModifiedAt?: string } }>,
): Promise<{ message: string; incoming: { by?: string; at?: string } }> => {
  try {
    const { collaboration } = await load();
    return { message: 'Incoming update detected.', incoming: { by: collaboration?.lastModifiedBy, at: collaboration?.lastModifiedAt } };
  } catch (error) {
    return { message: `Incoming update detected. ${error instanceof Error ? error.message : 'It could not be read.'}`, incoming: {} };
  }
};
