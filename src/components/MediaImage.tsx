/** <img> for a media item. An OpenEXR file, which the window cannot show, gets its name instead: exports still read it. */
import React from 'react';
import { isOnTheWeb } from '../utils/projectSites.ts';

type MediaLike = { url?: string | null; sourceUrl?: string | null; name?: string | null };

type Props = Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> & { item: MediaLike };

export const isExrName = (value?: string | null) => Boolean(value && (/\.exr(?:$|[?#])/i.test(value) || /^data:image\/(?:x-)?exr[;,]/i.test(value)));
export const isExrMedia = (item: MediaLike | null | undefined) => Boolean(item && (isExrName(item.sourceUrl) || isExrName(item.url) || isExrName(item.name)));

/** Where it came from stands in for a missing file only on this computer: the user is not asked about that site (#269). */
const shownAddress = ({ url, sourceUrl }: MediaLike) => url || (sourceUrl && !isOnTheWeb(sourceUrl) ? sourceUrl : '');

const MediaImage: React.FC<Props> = ({ item, className, alt, ...rest }) => (isExrMedia(item)
  ? (
    <span className={className} role="img" aria-label={alt} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, letterSpacing: 0.4, opacity: 0.6 }}>
      EXR
    </span>
  )
  : <img src={shownAddress(item)} className={className} alt={alt} {...rest} />);

export default MediaImage;
