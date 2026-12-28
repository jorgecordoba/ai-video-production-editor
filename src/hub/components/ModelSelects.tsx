import type { AngleImageModel, OutfitImageModel } from '../models.ts';
import { HostGroupedSelect } from '../../components/HostGroupedSelect';
import { groupImageModelsByHost } from '../../utils/imageModelHosts';
import { liveImageModelEnv } from '../../services/modelAvailability';
import React from 'react';
import { ANGLE_MODEL_OPTIONS, OUTFIT_MODEL_OPTIONS } from '../models.ts';

export function EditModelSelect<T extends string>({ value, onChange, options, sameLabel, title, className }: {
    value: T;
    onChange: (model: T) => void;
    options: Array<{ id: T; label: string; group: 'Cloud' | 'Local' | '' }>;
    sameLabel: string;
    title: string;
    className?: string;
}) {
    return (
        <HostGroupedSelect
            options={options}
            value={value}
            onChange={(id) => onChange(id as T)}
            group={(list, selected) => groupImageModelsByHost(list, selected, liveImageModelEnv())}
            leading={[{ id: 'same', label: sameLabel }]}
            groupLabel={(host, label) => (host === 'local' ? 'Local (download in Local AI)' : label)}
            className={className || 'bg-gray-800 text-white text-xs px-2 py-1.5 rounded border border-gray-700 max-w-[15rem]'}
            title={title}
        />
    );
}

export const OutfitModelSelect: React.FC<{
    value: OutfitImageModel;
    onChange: (model: OutfitImageModel) => void;
    sameLabel: string;
    className?: string;
}> = (props) => <EditModelSelect {...props} options={OUTFIT_MODEL_OPTIONS} title="Model used for outfits and garment pieces" />;

export const AngleModelSelect: React.FC<{
    value: AngleImageModel;
    onChange: (model: AngleImageModel) => void;
    sameLabel: string;
    className?: string;
}> = (props) => <EditModelSelect {...props} options={ANGLE_MODEL_OPTIONS} title="Model used for angles and coverage" />;
