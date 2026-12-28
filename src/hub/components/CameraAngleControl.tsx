import React from 'react';
import { useEffect, useRef } from 'react';
import { getCameraViewLabel } from '../prompts/references.ts';

export const drawWireframePreview = (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    yaw: number,
    pitch: number
) => {
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, width, height);

    const centerX = width / 2;
    const centerY = height / 2;
    const scale = Math.min(width, height) * 0.35;
    const yawRad = (yaw * Math.PI) / 180;
    const pitchRad = (pitch * Math.PI) / 180;

    const rotate = (x: number, y: number, z: number) => {
        const cosY = Math.cos(yawRad);
        const sinY = Math.sin(yawRad);
        const cosP = Math.cos(pitchRad);
        const sinP = Math.sin(pitchRad);

        const x1 = x * cosY + z * sinY;
        const z1 = -x * sinY + z * cosY;
        const y1 = y * cosP - z1 * sinP;
        const z2 = y * sinP + z1 * cosP;

        const perspective = 2.6 / (2.6 + z2);
        return {
            x: centerX + x1 * scale * perspective,
            y: centerY + y1 * scale * perspective,
            depth: z2
        };
    };

    const vertices = [
        [-1, -1, -1],
        [1, -1, -1],
        [1, 1, -1],
        [-1, 1, -1],
        [-1, -1, 1],
        [1, -1, 1],
        [1, 1, 1],
        [-1, 1, 1],
    ];

    const projected = vertices.map(([x, y, z]) => rotate(x, y, z));
    const edges = [
        [0, 1], [1, 2], [2, 3], [3, 0],
        [4, 5], [5, 6], [6, 7], [7, 4],
        [0, 4], [1, 5], [2, 6], [3, 7],
    ];

    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    edges.forEach(([a, b]) => {
        ctx.moveTo(projected[a].x, projected[a].y);
        ctx.lineTo(projected[b].x, projected[b].y);
    });
    ctx.stroke();

    const nose = rotate(0, 0, 1.35);
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(nose.x, nose.y, 3, 0, Math.PI * 2);
    ctx.fill();

    const up = rotate(0, 1.4, 0);
    ctx.strokeStyle = '#22c55e';
    ctx.beginPath();
    ctx.moveTo(centerX, centerY);
    ctx.lineTo(up.x, up.y);
    ctx.stroke();
};

export const CameraAngleControl: React.FC<{
    yaw?: number;
    pitch?: number;
    onChange: (next: { cameraYaw: number; cameraPitch: number }) => void;
}> = ({ yaw, pitch, onChange }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const yawValue = yaw ?? 0;
    const pitchValue = pitch ?? 0;

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const size = 120;
        const dpr = window.devicePixelRatio || 1;
        canvas.width = size * dpr;
        canvas.height = size * dpr;
        canvas.style.width = `${size}px`;
        canvas.style.height = `${size}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        drawWireframePreview(ctx, size, size, yawValue, pitchValue);
    }, [yawValue, pitchValue]);

    const update = (nextYaw: number, nextPitch: number) => {
        onChange({ cameraYaw: nextYaw, cameraPitch: nextPitch });
    };

    return (
        <div className="space-y-2">
            <div className="text-[10px] uppercase tracking-wide text-gray-500">Camera Angle</div>
            <div className="flex items-center gap-3">
                <canvas ref={canvasRef} className="rounded-lg border border-gray-700 bg-gray-950" />
                <div className="flex-1 space-y-2">
                    <div className="text-[11px] text-gray-300 font-semibold">{getCameraViewLabel(yawValue)}</div>
                    <div>
                        <label className="text-[10px] uppercase tracking-wide text-gray-500">Yaw {Math.round(yawValue)}°</label>
                        <input
                            type="range"
                            min={-180}
                            max={180}
                            value={yawValue}
                            onChange={(e) => update(Number(e.target.value), pitchValue)}
                            className="w-full"
                        />
                    </div>
                    <div>
                        <label className="text-[10px] uppercase tracking-wide text-gray-500">Pitch {Math.round(pitchValue)}°</label>
                        <input
                            type="range"
                            min={-45}
                            max={45}
                            value={pitchValue}
                            onChange={(e) => update(yawValue, Number(e.target.value))}
                            className="w-full"
                        />
                    </div>
                </div>
            </div>
            <div className="flex flex-wrap gap-2">
                <button
                    type="button"
                    onClick={() => update(0, 0)}
                    className="px-2 py-1 rounded bg-gray-800 text-[10px] text-gray-200 hover:bg-gray-700"
                >
                    Front
                </button>
                <button
                    type="button"
                    onClick={() => update(45, 0)}
                    className="px-2 py-1 rounded bg-gray-800 text-[10px] text-gray-200 hover:bg-gray-700"
                >
                    3/4 Right
                </button>
                <button
                    type="button"
                    onClick={() => update(90, 0)}
                    className="px-2 py-1 rounded bg-gray-800 text-[10px] text-gray-200 hover:bg-gray-700"
                >
                    Right
                </button>
                <button
                    type="button"
                    onClick={() => update(180, 0)}
                    className="px-2 py-1 rounded bg-gray-800 text-[10px] text-gray-200 hover:bg-gray-700"
                >
                    Back
                </button>
                <button
                    type="button"
                    onClick={() => update(-90, 0)}
                    className="px-2 py-1 rounded bg-gray-800 text-[10px] text-gray-200 hover:bg-gray-700"
                >
                    Left
                </button>
            </div>
        </div>
    );
};
