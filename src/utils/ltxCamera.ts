/** The camera moves that LTX 2.3 Pro names (`camera_motion`). */
export const LTX_CAMERA_MOTIONS = ['none', 'static', 'dolly_in', 'dolly_out', 'dolly_left', 'dolly_right', 'jib_up', 'jib_down', 'focus_shift'] as const;
export type LtxCameraMotion = (typeof LTX_CAMERA_MOTIONS)[number];
export const ltxCameraLabel = (motion: string): string => (motion === 'none' ? 'From the text' : motion[0].toUpperCase() + motion.slice(1).replaceAll('_', ' '));
/** A project saved before 2026-12 can have "low", "medium" or "high", which LTX never took. */
export const ltxCameraMotionOrNone = (value: unknown): LtxCameraMotion => (LTX_CAMERA_MOTIONS.includes(value as LtxCameraMotion) ? value as LtxCameraMotion : 'none');
