import React from 'react';
import { ModelPicker, type ModelPickerOption } from '../ModelPicker';
import { groupVideoModels, type VideoHostEnv } from '../../utils/videoModelHosts';

/** Filming video model picker: the shared ModelPicker with the Filming routing. */
export function VideoModelPicker<T extends ModelPickerOption>({ options, value, onChange, getEnv }: {
    options: readonly T[];
    value: string;
    onChange: (id: T['id']) => void;
    getEnv: () => VideoHostEnv;
}) {
    return (
        <ModelPicker
            options={options}
            value={value}
            onChange={onChange}
            group={(list, selected) => groupVideoModels(list, selected, getEnv())}
            testId="filming-model-picker"
        />
    );
}
