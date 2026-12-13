/**
 * Inspector status line for the DepthMap node (model download, backend,
 * timing, errors) and a hint line for the 3D nodes.
 */
import React, { useEffect, useState } from 'react';
import type { CompNode, Composition } from '../fusion-shared/compModel';
import { onCompInvalidate } from '../fusion-shared/compAsync';
import { DEPTH_MODEL, getDepthStatus, onDepthStatus, prepareDepthModel } from '../fusion-shared/depthEstimator';
import { clearDepthCache, depthNodeState } from '../fusion-shared/depthNode';

const HINTS: Partial<Record<CompNode['type'], string>> = {
  text3d: 'Connect Text3D to a Renderer3D (object input). Font file: path to a .ttf/.otf, e.g. ~/Library/Fonts/… (full path).',
  card3d: 'Image plane in 3D space: input = any 2D branch, output to an object input of the Renderer3D.',
  camera3d: 'Connect the camera to the camera input of the Renderer3D. With “depth displacement”, the rest pose (without keyframes) projects the plate.',
  render3d: 'Plate → background, DepthMap → depth. Occlusion: objects disappear where the plate is closer. Match depth near/far to the scene (use the “Depth” output to check).',
};

export const Node3dHint: React.FC<{ node: CompNode }> = ({ node }) => (HINTS[node.type] ? <p className="pe-hint">{HINTS[node.type]}</p> : null);

export const DepthStatusPanel: React.FC<{ comp: Composition; node: CompNode; time: number; automationId: string }> = ({ comp, node, time, automationId }) => {
  const [status, setStatus] = useState(getDepthStatus);
  const [, setTick] = useState(0);
  useEffect(() => onDepthStatus(setStatus), []);
  useEffect(() => onCompInvalidate(() => setTick((value) => value + 1)), []);
  const state = depthNodeState(comp, node, time);
  const mb = Math.round(DEPTH_MODEL.bytes / 1e6);
  let text: string;
  if (state.engine === 'gradient') text = 'Gradient – no model needed.';
  else if (status.state === 'downloading') text = `Downloading model (${mb} MB, one-time, free) … ${Math.round(status.progress * 100)} %`;
  else if (status.state === 'loading') text = 'Initialising model …';
  else if (state.error) text = `Error: ${state.error}`;
  else if (state.computing) text = 'Computing depth …';
  else if (state.ready) text = `Ready (${status.backend ?? '–'}${status.lastInferenceMs ? `, ${status.lastInferenceMs} ms/frame` : ''}).`;
  else text = `${DEPTH_MODEL.label}, local. Downloaded when needed (${mb} MB, one-time).`;
  return (
    <div className="pe-group" data-automation-id={`${automationId}-depth-status`}>
      <div className="pe-group__title">Depth estimation</div>
      <p className="pe-hint">{text}</p>
      <div style={{ display: 'flex', gap: 6 }}>
        <button type="button" className="pe-select" onClick={() => void prepareDepthModel().catch(() => undefined)} data-automation-id={`${automationId}-depth-prepare`}>
          Load model
        </button>
        <button type="button" className="pe-select" onClick={() => clearDepthCache(node.id)} data-automation-id={`${automationId}-depth-clear`}>
          Recompute
        </button>
      </div>
    </div>
  );
};
