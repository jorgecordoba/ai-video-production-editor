import React from 'react';
import { ModelPicker, type ModelPickerOption } from '../ModelPicker';
import type { PriceOptions } from '../../utils/cheaperModels.ts';
import { groupVideoModels, type VideoHostEnv } from '../../utils/videoModelHosts';

/** Filming video model picker: the shared ModelPicker with the Filming routing. */
export function VideoModelPicker<T extends ModelPickerOption>({ options, value, onChange, getEnv, prices }: {
    options: readonly T[];
    value: string;
    onChange: (id: T['id']) => void;
    getEnv: () => VideoHostEnv;
    prices?: PriceOptions;
}) {
    return (
        <ModelPicker
            options={options}
            value={value}
            onChange={onChange}
            group={(list, selected) => groupVideoModels(list, selected, getEnv())}
            prices={prices}
            testId="filming-model-picker"
        />
    );
}
