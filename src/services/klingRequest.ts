/**
 * What fal's Kling O3 and v3 take beside a text (#150). Their published rules: a text or segments, never both; segments
 * are "customize", add up to the take and leave no room for an end frame; an element is a set of images or one clip, and
 * the text calls it @Element1, @Element2 …
 */
export type KlingSegment = { prompt: string; duration?: number };
type Payload = { base64: string; mimeType: string };
export type KlingElement = { name: string; image: Payload };

export const KLING_SHOT_TYPES = ['customize', 'intelligent'] as const;
export type KlingShotType = (typeof KLING_SHOT_TYPES)[number];
export const KLING_SHOT_TYPE_LABELS: Record<KlingShotType, string> = { customize: 'As written', intelligent: 'Kling decides the cuts' };

const SEGMENT_CHARACTERS = 512;
/** Elements in a request, the clip to follow included. */
export const KLING_ELEMENTS = 4;

/** The segments with their seconds: the ones without share what the others leave. */
export const klingSegments = (segments: readonly KlingSegment[], seconds: number): Array<{ prompt: string; duration: number }> => {
  const open = segments.filter(({ duration }) => !duration).length;
  const left = seconds - segments.reduce((sum, { duration }) => sum + (duration || 0), 0);
  let given = 0;
  return segments.map(({ prompt, duration }) => {
    if (duration) return { prompt, duration };
    given += 1;
    return { prompt, duration: Math.floor((left * given) / open) - Math.floor((left * (given - 1)) / open) };
  });
};

/** Why Kling would refuse the segments, or null. */
export const klingSegmentsProblem = (segments: readonly KlingSegment[] | undefined, seconds: number, hasEndFrame: boolean): string | null => {
  if (!segments?.length) return null;
  if (hasEndFrame) return 'Kling takes no end frame with multi-shot segments: take out one of them. Nothing was sent.';
  const long = segments.findIndex(({ prompt }) => prompt.length > SEGMENT_CHARACTERS);
  if (long >= 0) return `Multi-shot segment ${long + 1} has more than the ${SEGMENT_CHARACTERS} characters that Kling reads. Nothing was sent.`;
  const timed = klingSegments(segments, seconds);
  if (timed.some(({ duration }) => !Number.isInteger(duration) || duration < 1)) return `The multi-shot segments do not fit in ${seconds} s: each one needs a whole number of seconds, 1 or more. Nothing was sent.`;
  const total = timed.reduce((sum, { duration }) => sum + duration, 0);
  return total === seconds ? null : `The multi-shot segments add up to ${total} s and the take has ${seconds} s. Nothing was sent.`;
};

/** The part of the body that says what happens. */
export const klingStory = (prompt: string, segments: readonly KlingSegment[] | undefined, seconds: number, shotType?: string) => (segments?.length
  ? { multi_prompt: klingSegments(segments, seconds).map((segment) => ({ prompt: segment.prompt, duration: String(segment.duration) })), shot_type: 'customize' }
  : { prompt, ...(shotType === 'intelligent' ? { shot_type: 'intelligent' } : {}) });

/** The sentence that tells the text which element is which. */
export const klingElementsText = (names: readonly string[], followsVideo = false): string => [
  ...names.map((name, index) => `@Element${index + 1} is ${name}.`),
  ...(followsVideo ? [`@Element${names.length + 1} is the reference video: follow its movement.`] : []),
].join(' ');

/** An element needs its main image and one more: with one image, it is both. */
export const klingElementInputs = (elements: readonly KlingElement[] | undefined, asUrl: (image: Payload) => string, video?: Payload) => {
  const inputs = [
    ...(elements ?? []).slice(0, video ? KLING_ELEMENTS - 1 : KLING_ELEMENTS).map(({ image }) => ({ frontal_image_url: asUrl(image), reference_image_urls: [asUrl(image)] })),
    ...(video ? [{ video_url: asUrl(video) }] : []),
  ];
  return inputs.length ? inputs : undefined;
};
