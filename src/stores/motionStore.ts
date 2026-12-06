import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface MotionState {
  /** The player's own "reduce motion" switch, saved for this browser. */
  reduceMotion: boolean;
  toggleReduceMotion: () => void;
}

export const useMotionStore = create<MotionState>()(
  persist(
    (set) => ({
      reduceMotion: false,
      toggleReduceMotion: () => set((state) => ({ reduceMotion: !state.reduceMotion })),
    }),
    { name: 'tempest-motion-settings' }
  )
);

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

const systemPrefersReducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia(REDUCED_MOTION_QUERY).matches;

/**
 * For code that animates outside React (canvas tweens, audio-synced effects).
 * True when either the operating system or the in-app switch asks for less motion.
 */
export const shouldReduceMotion = () =>
  useMotionStore.getState().reduceMotion || systemPrefersReducedMotion();

export { REDUCED_MOTION_QUERY };
