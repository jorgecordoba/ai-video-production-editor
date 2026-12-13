import React, { useEffect, useMemo, useRef, useState } from 'react';
import { filterLibraryImages, groupLibraryImages, type LibraryImage } from '../utils/libraryImages';

export type { LibraryImage } from '../utils/libraryImages';

const LABEL = 'text-[10px] uppercase tracking-wider text-gray-500';

/**
 * Inline grid of library images under an image slot; picking one calls onPick. Escape or Close
 * hides it. With more than a few images it has a search box.
 */
export const LibraryImagePicker: React.FC<{
  images: readonly LibraryImage[];
  onPick: (image: LibraryImage) => void;
  onClose: () => void;
  /** Shown when there is no image at all. */
  emptyText?: string;
  testId?: string;
  /** Header text, e.g. "Pick the start frame". */
  title?: string;
}> = ({ images, onPick, onClose, emptyText = 'No images in the project or the Library yet.', testId = 'library-image-picker', title = 'Pick from library' }) => {
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => groupLibraryImages(filterLibraryImages(images, query)), [images, query]);
  const hasSearch = images.length > 8;
  useEffect(() => {
    rootRef.current?.scrollIntoView?.({ block: 'nearest' });
    // Focus inside the picker so Escape closes it (and not a window that holds it).
    if (!hasSearch) rootRef.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      className="rounded-lg border border-indigo-500/30 bg-gray-950 p-2 space-y-2 outline-none"
      data-testid={testId}
      onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); } }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={LABEL}>{title}</span>
        <button type="button" className="text-[10px] text-gray-400 hover:text-white" onClick={onClose}>Close</button>
      </div>
      {hasSearch && (
        <input
          type="search"
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search images…"
          aria-label="Search library images"
          className="w-full bg-gray-900 text-white text-xs p-1.5 rounded border border-gray-700 focus:border-indigo-500"
        />
      )}
      {images.length === 0 && <div className="text-[10px] text-gray-500">{emptyText}</div>}
      {images.length > 0 && groups.length === 0 && <div className="text-[10px] text-gray-500">No image matches “{query}”.</div>}
      <div className="max-h-56 overflow-y-auto space-y-2">
        {groups.map(({ group, images: groupImages }) => (
          <div key={group}>
            <div className="text-[10px] text-gray-400 mb-1">{group}</div>
            <div className="grid grid-cols-6 gap-1">
              {groupImages.map((image, index) => (
                <button key={`${image.url}-${index}`} type="button" title={image.label} onClick={() => onPick(image)} className="rounded border border-gray-700 hover:border-indigo-400 overflow-hidden">
                  <img src={image.url} alt={image.label} loading="lazy" className="h-12 w-full object-cover" />
                  <div className="truncate px-1 text-[9px] text-gray-300">{image.label}</div>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const readAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error || new Error('Could not read the file.'));
  reader.readAsDataURL(file);
});

/** Larger uploads are refused: they are read into memory and sent base64 to the provider. */
export const MAX_REFERENCE_UPLOAD_BYTES = 20 * 1024 * 1024;

/**
 * "From library" and "Upload" for a list of reference images (several files at once). Uploads
 * beyond `remaining` free slots are not read; non-images and files over 20 MB are refused with a
 * message. The caller keeps its own duplicate check.
 */
export const ReferenceImageAdder: React.FC<{
  images: readonly LibraryImage[];
  remaining: number;
  onAdd: (items: { url: string; name: string }[]) => void;
  testIdPrefix: string;
}> = ({ images, remaining, onAdd, testIdPrefix }) => {
  const [picking, setPicking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const full = remaining <= 0;
  const upload = async (files: File[]) => {
    const problems: string[] = [];
    const usable = files.filter((file) => {
      if (!file.type.startsWith('image/')) { problems.push(`${file.name} is not an image`); return false; }
      if (file.size > MAX_REFERENCE_UPLOAD_BYTES) { problems.push(`${file.name} is over 20 MB`); return false; }
      return true;
    });
    if (usable.length > remaining) problems.push(`only ${remaining} more image${remaining === 1 ? '' : 's'} fit${remaining === 1 ? 's' : ''}`);
    const items: { url: string; name: string }[] = [];
    for (const file of usable.slice(0, Math.max(0, remaining))) {
      try {
        items.push({ url: await readAsDataUrl(file), name: file.name.replace(/\.[^.]+$/, '') || 'Upload' });
      } catch {
        problems.push(`${file.name} could not be read`);
      }
    }
    setProblem(problems.length > 0 ? `Not added: ${problems.join('; ')}.` : null);
    if (items.length > 0) onAdd(items);
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={`app-button text-xs ${picking ? 'app-primary' : 'app-secondary'}`}
          onClick={() => setPicking((value) => !value)}
          disabled={full && !picking}
          data-testid={`${testIdPrefix}.library`}
        >
          From library
        </button>
        <label className={`app-button app-secondary text-xs inline-flex items-center gap-2 ${full ? 'opacity-50 pointer-events-none' : 'cursor-pointer'}`} aria-disabled={full}>
          Upload
          <input
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            disabled={full}
            data-testid={`${testIdPrefix}.upload`}
            onChange={(event) => {
              const files = Array.from(event.target.files || []);
              event.currentTarget.value = '';
              void upload(files);
            }}
          />
        </label>
        {full && <span className="text-[10px] text-gray-500">Limit reached</span>}
      </div>
      {problem && <p className="text-[11px] text-amber-300" role="alert">{problem}</p>}
      {picking && (
        <LibraryImagePicker
          images={images}
          testId={`${testIdPrefix}.library-picker`}
          title={full ? 'Limit reached: remove one to add another' : 'Pick from library'}
          onClose={() => setPicking(false)}
          onPick={(image) => { if (!full) onAdd([{ url: image.url, name: image.label }]); }}
        />
      )}
    </div>
  );
};

export default LibraryImagePicker;
