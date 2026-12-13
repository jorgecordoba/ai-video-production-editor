import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { filterLibraryImages, groupLibraryImages, type LibraryImage } from '../utils/libraryImages';

export type { LibraryImage } from '../utils/libraryImages';

/**
 * The Library image picker: a large floating window over the page (rendered in document.body, so a
 * narrow slot or a floating panel does not clip it). Picking an image calls onPick; for a single
 * slot the caller closes it, for a list (`multi`) it stays open, marks images already in the list
 * (`selectedUrls`) and stops at `remaining`. Escape, the backdrop, × or Done close it.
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
  /** A list slot: the window stays open after a pick and shows a Done button. */
  multi?: boolean;
  /** Images already in the list (shown as added, not picked again). */
  selectedUrls?: readonly string[];
  /** Free places in the list; at 0 nothing more can be picked. */
  remaining?: number;
}> = ({ images, onPick, onClose, emptyText = 'No images in the project or the Library yet.', testId = 'library-image-picker', title = 'Pick from library', multi = false, selectedUrls = [], remaining }) => {
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const groups = useMemo(() => groupLibraryImages(filterLibraryImages(images, query)), [images, query]);
  const selected = useMemo(() => new Set(selectedUrls), [selectedUrls]);
  const shownCount = groups.reduce((sum, group) => sum + group.images.length, 0);
  const full = remaining !== undefined && remaining <= 0;
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    searchRef.current?.focus({ preventScroll: true });
    // Capture phase on window: Escape closes only this picker, even when a parent window (the
    // Filming Advanced window) listens for Escape itself; Tab stays inside the dialog; other keys
    // do not reach the app's window shortcuts.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        onCloseRef.current();
        return;
      }
      // No app shortcut acts on the page behind while the picker is open (typing and Enter/Space on
      // a tile still work: their default actions are not cancelled).
      event.stopImmediatePropagation();
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input, [tabindex]:not([tabindex="-1"])'));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const inside = dialogRef.current.contains(document.activeElement);
      if (event.shiftKey && (!inside || document.activeElement === first)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (!inside || document.activeElement === last)) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, []);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      ref={dialogRef}
      className="fixed inset-0 z-[210] bg-black/70 backdrop-blur-sm flex items-center justify-center p-6"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
      data-testid={testId}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="bg-gray-900 border border-gray-700 rounded-2xl shadow-2xl w-[min(90vw,1600px)] max-w-full h-[85vh] flex flex-col overflow-hidden">
        <div className="p-4 border-b border-gray-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-bold text-white truncate">{title}</div>
            <div className="text-xs text-gray-400">
              {multi
                ? (full ? 'The list is full: remove an image to add another.' : `Click images to add them${remaining !== undefined ? ` (${remaining} more fit)` : ''}.`)
                : 'Click an image to use it.'}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {multi && <button type="button" className="app-button app-primary text-xs" onClick={onClose} data-testid={`${testId}.done`}>Done</button>}
            <button type="button" onClick={onClose} className="text-gray-400 hover:text-white text-xl font-bold px-2" aria-label="Close">&times;</button>
          </div>
        </div>
        <div className="p-4 border-b border-gray-800 flex items-center gap-3">
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search images or projects…"
            aria-label="Search library images"
            className="w-full bg-gray-800 border border-gray-700 rounded-lg p-2 text-sm text-white focus:border-indigo-500"
          />
          <span className="text-xs text-gray-500 whitespace-nowrap">{query.trim() ? `${shownCount} of ${images.length}` : `${images.length} image${images.length === 1 ? '' : 's'}`}</span>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-5 custom-scrollbar">
          {images.length === 0 && <div className="text-sm text-gray-500">{emptyText}</div>}
          {images.length > 0 && groups.length === 0 && <div className="text-sm text-gray-500">No image matches “{query}”.</div>}
          {groups.map(({ group, images: groupImages }) => (
            <section key={group}>
              <div className="text-xs font-semibold uppercase tracking-wider text-gray-400 mb-2">{group}</div>
              <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
                {groupImages.map((image, index) => {
                  const added = selected.has(image.url);
                  const disabled = added || full;
                  return (
                    <button
                      key={`${image.url}-${index}`}
                      type="button"
                      title={image.label}
                      disabled={disabled}
                      onClick={() => onPick(image)}
                      className={`relative text-left rounded-xl overflow-hidden border bg-gray-800 transition-colors ${added ? 'border-emerald-500/70' : 'border-gray-700 hover:border-indigo-400 disabled:hover:border-gray-700'} ${disabled && !added ? 'opacity-50' : ''}`}
                    >
                      <div className="aspect-video bg-black">
                        <img src={image.url} alt={image.label} loading="lazy" className="w-full h-full object-contain" />
                      </div>
                      <div className="px-2 py-1.5 text-xs text-gray-200 truncate">{image.label}</div>
                      {added && <span className="absolute top-2 right-2 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">Added</span>}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>,
    document.body,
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
  /** URLs already in the list, marked "Added" in the picker. */
  selectedUrls: readonly string[];
  onAdd: (items: { url: string; name: string }[]) => void;
  testIdPrefix: string;
  /** Picker title, e.g. "Add storyboard references". */
  pickerTitle?: string;
}> = ({ images, remaining, selectedUrls, onAdd, testIdPrefix, pickerTitle = 'Add reference images' }) => {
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
          disabled={full}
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
          multi
          selectedUrls={selectedUrls}
          remaining={remaining}
          testId={`${testIdPrefix}.library-picker`}
          title={pickerTitle}
          onClose={() => setPicking(false)}
          onPick={(image) => { if (!full) onAdd([{ url: image.url, name: image.label }]); }}
        />
      )}
    </div>
  );
};

export default LibraryImagePicker;
