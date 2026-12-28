import type { ShotPrompt } from '../../types';
import React from 'react';
import { useEffect, useRef, useState } from 'react';
import { inpaintWithFlux2Pro, inpaintWithNanoBanana, inpaintWithZTurboInpaint } from '../../services/replicateService';
import { editImageWithFalGrokImagine, editImageWithFalNanoBanana2 } from '../../services/falAiService';

export const ShotInpaintModal: React.FC<{
    shot: ShotPrompt | null;
    onClose: () => void;
    onApply: (url: string, shotId: number) => void;
    /** Inpaint started or ended on this shot (the dialog can close while it runs). */
    onRunning?: (shotId: number, running: boolean) => void;
}> = ({ shot, onClose, onApply, onRunning }) => {
    const baseCanvasRef = useRef<HTMLCanvasElement>(null);
    const maskCanvasRef = useRef<HTMLCanvasElement>(null);
    const [maskMode, setMaskMode] = useState<'paint' | 'erase'>('paint');
    const [brushSize, setBrushSize] = useState(28);
    const [maskHasPaint, setMaskHasPaint] = useState(false);
    const [inpaintPrompt, setInpaintPrompt] = useState('');
    const [inpaintModel, setInpaintModel] = useState<'nano-banana-pro' | 'nano-banana-2-fal' | 'flux-2-pro' | 'z-turbo-inpaint' | 'grok-imagine-edit-fal'>('nano-banana-pro');
    const [resolution, setResolution] = useState<'1K' | '2K' | '4K' | 'match_input_image' | '0.5 MP' | '1 MP' | '2 MP' | '4 MP'>('2K');
    const [isInpainting, setIsInpainting] = useState(false);
    const [status, setStatus] = useState('');
    const [canvasSize, setCanvasSize] = useState({ width: 16, height: 9 });
    const isDrawingRef = useRef(false);

    useEffect(() => {
        if (inpaintModel === 'nano-banana-pro' || inpaintModel === 'nano-banana-2-fal') {
            setResolution('2K');
        } else if (inpaintModel === 'flux-2-pro') {
            setResolution('match_input_image');
        } else {
            setResolution('2K');
        }
    }, [inpaintModel]);

    const clearMask = () => {
        const maskCanvas = maskCanvasRef.current;
        const ctx = maskCanvas?.getContext('2d');
        if (!maskCanvas || !ctx) return;
        ctx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
        setMaskHasPaint(false);
    };

    const loadImageToCanvas = (url: string) => {
        const img = new Image();
        img.onload = () => {
            const baseCanvas = baseCanvasRef.current;
            const maskCanvas = maskCanvasRef.current;
            if (!baseCanvas || !maskCanvas) return;
            const ctx = baseCanvas.getContext('2d');
            if (!ctx) return;
            baseCanvas.width = img.width;
            baseCanvas.height = img.height;
            ctx.clearRect(0, 0, img.width, img.height);
            ctx.drawImage(img, 0, 0);
            maskCanvas.width = img.width;
            maskCanvas.height = img.height;
            setCanvasSize({ width: img.width, height: img.height });
            clearMask();
        };
        img.src = url;
    };

    useEffect(() => {
        if (shot?.imageUrl) {
            loadImageToCanvas(shot.imageUrl);
            setStatus('');
        }
    }, [shot?.imageUrl]);

    if (!shot || !shot.imageUrl) return null;

    const getCanvasPoint = (event: React.PointerEvent<HTMLCanvasElement>) => {
        const canvas = maskCanvasRef.current;
        if (!canvas) return { x: 0, y: 0 };
        const rect = canvas.getBoundingClientRect();
        const scaleX = canvas.width / rect.width;
        const scaleY = canvas.height / rect.height;
        return {
            x: (event.clientX - rect.left) * scaleX,
            y: (event.clientY - rect.top) * scaleY
        };
    };

    const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
        const canvas = maskCanvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) return;
        const point = getCanvasPoint(event);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.7)';
        ctx.lineWidth = brushSize;
        ctx.globalCompositeOperation = maskMode === 'erase' ? 'destination-out' : 'source-over';
        ctx.beginPath();
        ctx.moveTo(point.x, point.y);
        setMaskHasPaint(true);
        isDrawingRef.current = true;
        canvas.setPointerCapture(event.pointerId);
    };

    const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
        if (!isDrawingRef.current) return;
        const canvas = maskCanvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) return;
        const point = getCanvasPoint(event);
        ctx.lineTo(point.x, point.y);
        ctx.stroke();
        setMaskHasPaint(true);
    };

    const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
        if (!isDrawingRef.current) return;
        isDrawingRef.current = false;
        maskCanvasRef.current?.releasePointerCapture(event.pointerId);
    };

    const buildMaskedImageDataUrl = () => {
        const baseCanvas = baseCanvasRef.current;
        const maskCanvas = maskCanvasRef.current;
        if (!baseCanvas || !maskCanvas) return null;
        const offscreen = document.createElement('canvas');
        offscreen.width = baseCanvas.width;
        offscreen.height = baseCanvas.height;
        const ctx = offscreen.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(baseCanvas, 0, 0);
        ctx.globalCompositeOperation = 'destination-out';
        ctx.drawImage(maskCanvas, 0, 0);
        return offscreen.toDataURL('image/png');
    };

    /** The painted area in white on black, for a model that takes the mask apart. */
    const buildMaskDataUrl = () => {
        const maskCanvas = maskCanvasRef.current;
        const offscreen = document.createElement('canvas');
        const ctx = offscreen.getContext('2d');
        if (!maskCanvas || !ctx) return null;
        offscreen.width = maskCanvas.width;
        offscreen.height = maskCanvas.height;
        // The brush is translucent: drawn a few times, its strokes are solid.
        for (let pass = 0; pass < 6; pass += 1) ctx.drawImage(maskCanvas, 0, 0);
        ctx.globalCompositeOperation = 'source-in';
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, offscreen.width, offscreen.height);
        ctx.globalCompositeOperation = 'destination-over';
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, offscreen.width, offscreen.height);
        return offscreen.toDataURL('image/png');
    };

    const handleInpaint = async () => {
        if (!maskHasPaint) {
            setStatus('Paint a mask before inpainting.');
            return;
        }
        const maskedDataUrl = buildMaskedImageDataUrl();
        if (!maskedDataUrl) return;
        setIsInpainting(true);
        setStatus('Inpainting...');
        const inpaintShot = shot.shot;
        onRunning?.(inpaintShot, true);
        try {
            const prompt = inpaintPrompt || 'Reconstruct the masked area seamlessly.';
            const toInlineImage = (dataUrl: string) => {
                const match = dataUrl.match(/^data:(.*?);base64,(.*)$/);
                if (match && match[1] && match[2]) {
                    return { mimeType: match[1], base64: match[2] };
                }
                const [, fallbackBase64 = ''] = dataUrl.split(',');
                return { mimeType: 'image/png', base64: fallbackBase64 };
            };
            const item = inpaintModel === 'nano-banana-pro'
                ? await inpaintWithNanoBanana(prompt, maskedDataUrl, resolution as '1K' | '2K' | '4K')
                : inpaintModel === 'nano-banana-2-fal'
                    ? await editImageWithFalNanoBanana2(prompt, toInlineImage(maskedDataUrl), {
                        resolution: resolution as '1K' | '2K' | '4K',
                    }).then((images) => {
                        if (!images.length) throw new Error('FAL Nano Banana 2 Edit returned no images.');
                        return images[0];
                    })
                    : inpaintModel === 'flux-2-pro'
                        ? await inpaintWithFlux2Pro(prompt, maskedDataUrl, resolution as 'match_input_image' | '0.5 MP' | '1 MP' | '2 MP' | '4 MP')
                        : inpaintModel === 'grok-imagine-edit-fal'
                            ? await editImageWithFalGrokImagine(prompt, toInlineImage(maskedDataUrl))
                            : await inpaintWithZTurboInpaint(prompt, baseCanvasRef.current!.toDataURL('image/png'), buildMaskDataUrl()!);
            onApply(item.url, shot.shot);
            loadImageToCanvas(item.url);
            setStatus('Inpaint applied to shot.');
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            setStatus(`Inpaint failed: ${msg}`);
        } finally {
            onRunning?.(inpaintShot, false);
            setIsInpainting(false);
        }
    };

    const aspectRatioStyle = canvasSize.width && canvasSize.height ? { aspectRatio: `${canvasSize.width} / ${canvasSize.height}` } : undefined;

    return (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-6">
            <div className="bg-gray-900 border border-gray-700 rounded-2xl shadow-2xl w-full max-w-5xl overflow-hidden">
                <div className="p-4 border-b border-gray-800 flex items-center justify-between">
                    <div>
                        <h3 className="text-lg font-bold text-white">Inpaint Shot {shot.shot}</h3>
                        <p className="text-xs text-gray-400">Paint a mask over the area you want to replace.</p>
                    </div>
                    <button onClick={onClose} className="text-gray-400 hover:text-white text-xl font-bold">&times;</button>
                </div>
                <div className="p-4 grid grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-4">
                    <div className="bg-black rounded-xl border border-gray-800 p-3">
                        <div className="relative w-full" style={aspectRatioStyle}>
                            <canvas ref={baseCanvasRef} className="absolute inset-0 w-full h-full rounded-lg" />
                            <canvas
                                ref={maskCanvasRef}
                                className="absolute inset-0 w-full h-full rounded-lg cursor-crosshair"
                                onPointerDown={handlePointerDown}
                                onPointerMove={handlePointerMove}
                                onPointerUp={handlePointerUp}
                                onPointerLeave={handlePointerUp}
                            />
                        </div>
                    </div>
                    <div className="space-y-3">
                        <div className="flex items-center gap-2">
                            <button onClick={() => setMaskMode('paint')} className={`px-3 py-2 rounded-lg text-xs font-bold ${maskMode === 'paint' ? 'bg-indigo-600 text-white' : 'bg-gray-800 text-gray-300 hover:bg-gray-700'}`}>
                                Paint
                            </button>
                            <button onClick={() => setMaskMode('erase')} className={`px-3 py-2 rounded-lg text-xs font-bold ${maskMode === 'erase' ? 'bg-indigo-600 text-white' : 'bg-gray-800 text-gray-300 hover:bg-gray-700'}`}>
                                Erase
                            </button>
                            <button onClick={clearMask} className="px-3 py-2 rounded-lg text-xs font-bold bg-gray-800 text-gray-300 hover:bg-gray-700">
                                Clear Mask
                            </button>
                        </div>
                        <div>
                            <label className="text-[10px] uppercase tracking-wide text-gray-500">Brush Size</label>
                            <input
                                type="range"
                                min={6}
                                max={120}
                                value={brushSize}
                                onChange={(e) => setBrushSize(Number(e.target.value))}
                                className="w-full"
                            />
                        </div>
                        <div>
                            <label className="text-[10px] uppercase tracking-wide text-gray-500">Prompt</label>
                            <textarea
                                value={inpaintPrompt}
                                onChange={(e) => setInpaintPrompt(e.target.value)}
                                className="w-full bg-gray-800 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                                rows={3}
                                placeholder="Replace with..."
                            />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="text-[10px] uppercase tracking-wide text-gray-500">Model</label>
                                <select
                                    value={inpaintModel}
                                    onChange={(e) => setInpaintModel(e.target.value as 'nano-banana-pro' | 'nano-banana-2-fal' | 'flux-2-pro' | 'z-turbo-inpaint' | 'grok-imagine-edit-fal')}
                                    className="w-full bg-gray-800 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                                >
                                    <option value="nano-banana-pro">Nano Banana Pro</option>
                                    <option value="nano-banana-2-fal">Nano Banana 2 Edit (FAL)</option>
                                    <option value="flux-2-pro">Flux 2 Pro</option>
                                    <option value="z-turbo-inpaint">Z-Turbo Inpaint</option>
                                    <option value="grok-imagine-edit-fal">Grok Imagine Edit (FAL)</option>
                                </select>
                            </div>
                            <div>
                                <label className="text-[10px] uppercase tracking-wide text-gray-500">Resolution</label>
                                {inpaintModel === 'z-turbo-inpaint' || inpaintModel === 'grok-imagine-edit-fal' ? (
                                    <div className="w-full bg-gray-800 text-gray-300 text-xs p-2 rounded border border-gray-700">
                                        Auto
                                    </div>
                                ) : (
                                    <select
                                        value={resolution}
                                        onChange={(e) => setResolution(e.target.value as any)}
                                        className="w-full bg-gray-800 text-white text-xs p-2 rounded border border-gray-700 focus:border-indigo-500"
                                    >
                                        {inpaintModel === 'nano-banana-pro' || inpaintModel === 'nano-banana-2-fal' ? (
                                            <>
                                                <option value="1K">1K</option>
                                                <option value="2K">2K</option>
                                                <option value="4K">4K</option>
                                            </>
                                        ) : (
                                            <>
                                                <option value="match_input_image">Match Input</option>
                                                <option value="0.5 MP">0.5 MP</option>
                                                <option value="1 MP">1 MP</option>
                                                <option value="2 MP">2 MP</option>
                                                <option value="4 MP">4 MP</option>
                                            </>
                                        )}
                                    </select>
                                )}
                            </div>
                        </div>
                        <button
                            onClick={handleInpaint}
                            disabled={!maskHasPaint || isInpainting}
                            className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-700 text-white font-bold py-2 rounded-lg text-sm"
                        >
                            {isInpainting ? 'Inpainting...' : 'Run Inpaint'}
                        </button>
                        {status && <p className="text-xs text-gray-400">{status}</p>}
                    </div>
                </div>
            </div>
        </div>
    );
};
