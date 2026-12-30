import { useRef, type ReactNode } from 'react';

/** A button that picks images of the computer. */
export const UploadButton = ({ children, label, multiple, disabled, onFiles }: { children: ReactNode; /** For who does not see it. */ label?: string; multiple?: boolean; disabled?: boolean; onFiles: (files: FileList) => Promise<unknown> }) => {
    const input = useRef<HTMLInputElement>(null);
    return (
        <>
            <input ref={input} type="file" accept="image/*" multiple={multiple} className="hidden" aria-label={label ?? 'Image file'} onChange={async (event) => {
                const field = event.currentTarget;
                try {
                    if (field.files?.length) await onFiles(field.files);
                } finally {
                    field.value = ''; // the same file can be picked again
                }
            }} />
            <button type="button" className="edit-text-btn edit-text-btn--outline" aria-label={label} disabled={disabled} onClick={() => input.current?.click()}>{children}</button>
        </>
    );
};
