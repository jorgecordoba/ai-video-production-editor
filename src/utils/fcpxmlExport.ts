/**
 * Final Cut Pro XML 1.10 of a sequence (#99), the way DaVinci Resolve reads it best. Every time is a fraction of whole
 * frames. The lowest video track is the storyline; the others hang from it on lanes, pictures above and sounds below.
 */
import { sequenceRate, type Sequence, type SequenceClip, type SequenceMarker, type SequenceRate } from './sequence.ts';

type Fraction = { n: number; d: number };
type FileUrl = (clip: Pick<SequenceClip, 'path' | 'url'>) => string;

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a));
const add = (a: Fraction, b: Fraction): Fraction => {
  const d = (a.d / gcd(a.d, b.d)) * b.d;
  return { n: a.n * (d / a.d) + b.n * (d / b.d), d };
};
const time = ({ n, d }: Fraction) => {
  const by = gcd(n, d) || 1;
  return n === 0 ? '0s' : d / by === 1 ? `${n / by}s` : `${n / by}/${d / by}s`;
};

// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
const NAMED: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;', '\n': '&#10;', '\r': '&#13;', '\t': '&#9;' };
const escape = (value: string | number) => String(value).replace(FORBIDDEN, '').replace(/[&<>"'\n\r\t]/g, (mark) => NAMED[mark]);
type Attributes = Record<string, string | number | undefined>;
const tag = (name: string, attributes: Attributes, children: string[] = []) => {
  const open = `<${name}${Object.entries(attributes).filter(([, value]) => value !== undefined).map(([key, value]) => ` ${key}="${escape(value!)}"`).join('')}`;
  return children.length ? `${open}>\n${children.map((child) => child.replace(/^/gm, '  ')).join('\n')}\n</${name}>` : `${open}/>`;
};

/** The rate of a file. A phone can record at any: then it is written as measured. */
const fileRate = (fps: number | undefined): SequenceRate | null => {
  if (!fps || !Number.isFinite(fps) || fps <= 0 || fps > 1000) return null;
  try { return sequenceRate(fps); } catch { return { num: Math.round(fps * 1000), den: 1000 }; }
};
/** Only 29.97 and 59.94 leave numbers out; at 23.976 a ";" means nothing. */
const isDropFrame = (timecode: string | undefined, rate: SequenceRate | null) => Boolean(timecode?.includes(';') && rate?.den === 1001 && rate.num % 30000 === 0);
/** Where the timecode of a file starts. Editors look for the frames of a clip by it. */
export const timecodeStart = (timecode: string | undefined, rate: SequenceRate | null): Fraction => {
  const parts = /^(\d\d):(\d\d):(\d\d)([:;])(\d\d)$/.exec(timecode ?? '');
  if (!parts || !rate) return { n: 0, d: 1 };
  const [hours, minutes, seconds, frames] = [parts[1], parts[2], parts[3], parts[5]].map(Number);
  const whole = Math.round(rate.num / rate.den);
  const minute = hours * 60 + minutes;
  // Drop frame: numbers left out every minute but the tenth.
  const dropped = isDropFrame(timecode, rate) ? (whole / 15) * (minute - Math.floor(minute / 10)) : 0;
  return { n: ((minute * 60 + seconds) * whole + frames - dropped) * rate.den, d: rate.num };
};
/** The rates the format can name for a clip that is not at the rate of its sequence. */
const SOURCE_RATES: Record<string, string> = { '24000/1001': '23.98', '24/1': '24', '25/1': '25', '30000/1001': '29.97', '30/1': '30', '60/1': '60', '48000/1001': '47.95', '48/1': '48', '50/1': '50', '60000/1001': '59.94' };

type Asset = { id: string; format?: string; start: Fraction; rate: SequenceRate | null; dropFrame: boolean };
/** A place of the storyline. `local` is the time its own clock shows where it starts. */
type Place = { start: number; duration: number; local: Fraction; clip?: SequenceClip };

export const buildFcpxml = (sequence: Sequence, fileUrl: FileUrl): string => {
  const { rate } = sequence;
  const at = (frames: number): Fraction => ({ n: frames * rate.den, d: rate.num });
  /** Parts of a frame, to a thousandth: a longer fraction would not fit the times of the format. */
  const near = (frames: number): Fraction => ({ n: Math.round(frames * 1000) * rate.den, d: rate.num * 1000 });
  const formats = new Map<string, string>();
  const assets = new Map<string, Asset>();
  const resources: string[] = [];
  const formatOf = (own: SequenceRate | null, width?: number, height?: number, still = false) => {
    const key = JSON.stringify([own, width, height, still]);
    const known = formats.get(key);
    if (known) return known;
    const id = `r${formats.size + assets.size + 1}`;
    formats.set(key, id);
    resources.push(tag('format', { id, name: still ? 'FFVideoFormatRateUndefined' : undefined, frameDuration: own && !still ? time({ n: own.den, d: own.num }) : undefined, width, height }));
    return id;
  };
  const main = formatOf(rate, sequence.width, sequence.height);
  const keyOf = (clip: SequenceClip) => `${clip.kind} ${clip.path ?? clip.url}`;
  /** How far the clips read each file. A retimed one needs its last picture only to begin: its map stops with the file. */
  const read = new Map<string, number>();
  for (const clip of [...sequence.video, ...sequence.audio].flatMap((track) => track.clips)) read.set(keyOf(clip), Math.max(read.get(keyOf(clip)) ?? 0, clip.sourceIn + (clip.speed === 1 ? clip.duration : (clip.duration - 1) * clip.speed)));
  /** As long as the file says, in its own frames. Rounded up to those of the sequence when a clip uses that last part. */
  const lengthOf = (clip: SequenceClip, own: SequenceRate | null): Fraction => {
    const { duration, audioRate } = clip.file;
    const unit = own ?? (clip.kind === 'audio' && audioRate ? { num: audioRate, den: 1 } : null);
    const real = unit && duration ? { n: Math.round((duration * unit.num) / unit.den) * unit.den, d: unit.num } : null;
    return real && real.n / real.d >= (read.get(keyOf(clip))! * rate.den) / rate.num - 1e-6 ? real : at(clip.mediaDuration ?? 0);
  };
  const assetOf = (clip: SequenceClip): Asset => {
    const key = keyOf(clip);
    const known = assets.get(key);
    if (known) return known;
    const { file } = clip;
    const still = clip.kind === 'image';
    const own = clip.kind === 'video' ? fileRate(file.fps) : null;
    const format = clip.kind === 'audio' ? undefined : formatOf(own ?? (still ? null : rate), file.width ?? sequence.width, file.height ?? sequence.height, still);
    const sound = clip.kind === 'audio' || (!still && file.hasAudio !== false);
    const asset: Asset = { id: `r${formats.size + assets.size + 1}`, format, start: still ? at(0) : timecodeStart(file.timecode, own ?? rate), rate: own, dropFrame: !still && isDropFrame(file.timecode, own ?? rate) };
    assets.set(key, asset);
    resources.push(tag('asset', {
      id: asset.id, name: clip.name, start: time(asset.start), duration: time(lengthOf(clip, own)),
      hasVideo: clip.kind === 'audio' ? undefined : 1, format, videoSources: clip.kind === 'audio' ? undefined : 1,
      ...(sound ? { hasAudio: 1, audioSources: file.audioStreams ?? 1, audioChannels: file.audioChannels ?? 2, audioRate: file.audioRate ?? 48000 } : {}),
    }, [tag('media-rep', { kind: 'original-media', src: fileUrl(clip) })]));
    return asset;
  };
  /** The clock of a retimed clip starts at 0 and counts whole frames at the new speed; this is the last before its first picture. */
  const retimedStart = (clip: SequenceClip) => Math.floor(clip.sourceIn / clip.speed + 1e-6);
  const localStart = (clip: SequenceClip): Fraction => (clip.speed === 1 ? add(assetOf(clip).start, at(clip.sourceIn)) : at(retimedStart(clip)));
  /** The line through the first picture it shows, at its exact speed, as far as the file goes. */
  const timeMap = (clip: SequenceClip) => {
    const first = retimedStart(clip);
    const from = Math.max(0, clip.sourceIn - first * clip.speed);
    // As the file says, not rounded up to a frame of the sequence.
    const length = Math.min(clip.mediaDuration ?? 0, Math.floor((clip.file.duration! * rate.num * 1000) / rate.den + 1e-3) / 1000);
    const whole = Math.max(1, Math.floor((length - from) / clip.speed + 1e-6));
    const point = (frame: number) => tag('timept', { time: time(at(frame)), value: time(add(assetOf(clip).start, near(Math.min(length, from + frame * clip.speed)))), interp: 'linear' });
    // The last picture can last less than a frame at the new speed: the map stops with the file.
    return tag('timeMap', {}, [point(0), point(whole), ...(first + clip.duration > whole ? [point(first + clip.duration)] : [])]);
  };
  const clipTag = (clip: SequenceClip, offset: Fraction, lane: number | undefined, children: string[]) => {
    const asset = assetOf(clip);
    const common = { ref: asset.id, lane, offset: time(offset), name: clip.name };
    if (clip.kind === 'image') return tag('video', { ...common, start: '0s', duration: time(at(clip.duration)) }, children);
    const own = asset.rate && `${asset.rate.num}/${asset.rate.den}`;
    const differs = own && own !== `${rate.num}/${rate.den}` && SOURCE_RATES[own];
    const onlySound = clip.kind === 'video' && lane !== undefined && lane < 0;
    const sounds = clip.kind === 'audio' || clip.file.hasAudio !== false;
    return tag('asset-clip', { ...common, start: time(localStart(clip)), duration: time(at(clip.duration)), tcFormat: asset.dropFrame ? 'DF' : 'NDF', srcEnable: onlySound ? 'audio' : undefined }, [
      ...(differs ? [tag('conform-rate', { scaleEnabled: 0, srcFrameRate: differs })] : []),
      ...(clip.speed !== 1 ? [timeMap(clip)] : []),
      ...(clip.volume !== 1 && sounds ? [tag('adjust-volume', { amount: `${clip.volume > 0 ? Math.max(-96, 20 * Math.log10(clip.volume)).toFixed(2).replace(/\.?0+$/, '') : -96}dB` })] : []),
      ...children,
    ]);
  };

  const places: Place[] = [];
  let end = 0;
  const gap = (until: number) => { if (until > end) places.push({ start: end, duration: until - end, local: at(0) }); };
  for (const clip of sequence.video[0]?.clips ?? []) {
    gap(clip.start);
    places.push({ start: clip.start, duration: clip.duration, local: clip.kind === 'image' ? at(0) : localStart(clip), clip });
    end = clip.start + clip.duration;
  }
  gap(sequence.duration);

  const hanging = places.map(() => ({ clips: [] as string[], markers: [] as string[] }));
  const placeAt = (frame: number) => {
    let low = 0; let high = places.length - 1;
    while (low < high) { const middle = (low + high + 1) >> 1; if (places[middle].start <= frame) low = middle; else high = middle - 1; }
    return low;
  };
  const inPlace = (index: number, frame: number) => add(places[index].local, at(frame - places[index].start));
  const hang = (clip: SequenceClip, lane: number) => {
    const index = placeAt(clip.start);
    hanging[index].clips.push(clipTag(clip, inPlace(index, clip.start), lane, []));
  };
  sequence.video.slice(1).forEach((track, index) => track.clips.forEach((clip) => hang(clip, index + 1)));
  sequence.audio.forEach((track, index) => track.clips.forEach((clip) => hang(clip, -index - 1)));
  sequence.markers.forEach((marker: SequenceMarker) => {
    const index = placeAt(marker.frame);
    hanging[index].markers.push(tag('marker', { start: time(inPlace(index, marker.frame)), duration: time(at(marker.duration ?? 1)), value: marker.name, note: marker.comment }));
  });
  const storyline = places.map((place, index) => {
    const children = [...hanging[index].clips, ...hanging[index].markers];
    return place.clip ? clipTag(place.clip, at(place.start), undefined, children)
      : tag('gap', { name: 'Gap', offset: time(at(place.start)), start: '0s', duration: time(at(place.duration)) }, children);
  });

  const film = tag('sequence', { format: main, duration: time(at(sequence.duration)), tcStart: '0s', tcFormat: 'NDF', audioLayout: 'stereo', audioRate: '48k' }, [tag('spine', {}, storyline)]);
  const document = tag('fcpxml', { version: '1.10' }, [
    tag('resources', {}, resources),
    tag('library', {}, [tag('event', { name: 'AI Video Production Editor' }, [tag('project', { name: sequence.name }, [film])])]),
  ]);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n${document}\n`;
};

export const downloadTextFile = (filename: string, contents: string, mimeType = 'application/xml') => {
  const blob = new Blob([contents], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
