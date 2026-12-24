import { useEffect, useState } from 'react';
import { REDUCED_MOTION_QUERY, useMotionStore } from '../stores/motionStore';

/** True when the OS setting or the in-app "reduce motion" switch is on. */
export function useReducedMotion() {
  const appSetting = useMotionStore((state) => state.reduceMotion);
  const [systemSetting, setSystemSetting] = useState(
    () => typeof matchMedia === 'function' && matchMedia(REDUCED_MOTION_QUERY).matches
  );

  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const query = matchMedia(REDUCED_MOTION_QUERY);
    const update = () => setSystemSetting(query.matches);
    query.addEventListener('change', update);
    update();
    return () => query.removeEventListener('change', update);
  }, []);

  return appSetting || systemSetting;
}

/**
 * Mirrors the in-app switch onto <html data-reduce-motion> so plain CSS
 * (index.css) can switch animations off without every component opting in.
 */
export function useSyncReducedMotionAttribute() {
  const appSetting = useMotionStore((state) => state.reduceMotion);
  useEffect(() => {
    document.documentElement.dataset.reduceMotion = appSetting ? 'true' : 'false';
  }, [appSetting]);
}
