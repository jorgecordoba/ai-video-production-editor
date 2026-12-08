/**
 * Prompts for "Generate Angles": the base image is the only source of look and identity.
 * No visual style, director persona or text description is added, because those let the
 * edit model restyle or reinterpret the subject instead of just moving the camera.
 * Consistency locks stay: they name details the user wants held across views.
 */

export const ANGLE_PRESERVE_INSTRUCTION =
  'keep the exact identity, wardrobe, art style, rendering, lighting and materials of the input image; only the camera position changes';

export const buildAngleEditPrompt = (parts: {
  /** e.g. "Camera angle: left side view, yaw 90°, level" */
  cameraHint?: string;
  /** Framing or view instructions, e.g. "full-body framing, keep full silhouette visible". */
  framing?: string[];
  /** Consistency locks from the reference (e.g. "scar on left cheek"). */
  locks?: string[];
}): string => {
  const locks = (parts.locks || []).map((lock) => lock.trim()).filter(Boolean);
  return [
    'use the input image as the strict reference',
    parts.cameraHint,
    ...(parts.framing || []),
    locks.length > 0 ? `Must keep consistent: ${locks.join(', ')}` : '',
    ANGLE_PRESERVE_INSTRUCTION,
  ].filter(Boolean).join('. ');
};
