import { useEffect, useState } from 'react';
import { MODEL_TOGGLES_EVENT, MODEL_TOGGLES_STORAGE_KEY } from '../services/modelToggles';

/** A counter that changes when Settings → Models changes (this window or another one), to re-render pickers. */
export const useModelTogglesVersion = (): number => {
    const [version, setVersion] = useState(0);
    useEffect(() => {
        const bump = () => setVersion((value) => value + 1);
        const onStorage = (event: StorageEvent) => { if (event.key === MODEL_TOGGLES_STORAGE_KEY) bump(); };
        window.addEventListener(MODEL_TOGGLES_EVENT, bump);
        window.addEventListener('storage', onStorage);
        return () => {
            window.removeEventListener(MODEL_TOGGLES_EVENT, bump);
            window.removeEventListener('storage', onStorage);
        };
    }, []);
    return version;
};
