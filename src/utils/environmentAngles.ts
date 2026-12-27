import type { AngleMetadata, ReferenceItem } from '../types';

export const yawDistance = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

/** The location view a shot at this yaw renders against, with its metadata (null = the default view). */
export const pickReferenceAngleForYaw = (
  reference: Pick<ReferenceItem, 'multiAngleMeta' | 'multiAngleUrls'>,
  yaw?: number | null,
): { url: string; angle: AngleMetadata } | null => {
  if (typeof yaw !== 'number' || yaw === 0) return null;
  let best: { url: string; angle: AngleMetadata; distance: number } | null = null;
  (reference.multiAngleMeta || []).forEach((angle, index) => {
    // multiAngleUrls runs parallel to the metadata and holds the copy saved in the project
    // folder; the metadata URL is often the provider's temporary link.
    const url = reference.multiAngleUrls?.[index] || angle.url;
    if (!url || typeof angle.yaw !== 'number' || Math.abs(angle.pitch ?? 0) > 25) return;
    const distance = yawDistance(angle.yaw, yaw);
    // Ties go to the later view: a view rendered again for the same angle supersedes the old one.
    if (distance <= 45 && (!best || distance <= best.distance)) best = { url, angle, distance };
  });
  return best ? { url: (best as { url: string }).url, angle: (best as { angle: AngleMetadata }).angle } : null;
};

/** Prompt text for the background of a shot rendered against a turned location view. */
export const describeLocationView = (name: string, picked: { angle: AngleMetadata } | null) => {
  if (!picked) return '';
  const yaw = picked.angle.yaw ?? 0;
  const side = Math.abs(yaw) >= 135 ? 'from the reverse side (what is behind the camera in the main view)' : `turned ${yaw > 0 ? 'right' : 'left'} by ${Math.abs(Math.round(yaw))}°`;
  return `Background: ${name} seen ${side}${picked.angle.description ? ` — ${picked.angle.description}` : ''}; match the location image for this view, not the main view`;
};

/** The reference image for a camera yaw: the eye-level angle within 45° of it, else the base image. */
export const pickReferenceImageForYaw = (
  reference: Pick<ReferenceItem, 'imageUrl' | 'multiAngleMeta' | 'multiAngleUrls'>,
  yaw?: number | null,
): string | null => pickReferenceAngleForYaw(reference, yaw)?.url || reference.imageUrl || null;

const CROWD_WORDS = /\b(guests?|crowds?|party|partygoers|audience|spectators|patrons|diners|dancers|extras|people|passers-?by|commuters|shoppers|staff|waiters|reporters|press|onlookers|congregation|mourners|soldiers|workers|students|fans)\b/i;

/** Whether a location is meant to be populated (a party, a press pit) rather than an empty set. */
export const environmentHasCrowd = (text: string | null | undefined) => CROWD_WORDS.test(text || '');

/** The people line for a new view of a location: keep the background crowd, never the leads. */
export const environmentPeopleClause = (text: string | null | undefined) => (environmentHasCrowd(text)
  ? 'keep the same background crowd as the reference (same kind of people, wardrobe and density) filling this side of the space too — extras only, no main characters'
  : 'empty set, no people');
