import { useLayoutEffect, useState, useSyncExternalStore } from 'react';

/** An element's width in pixels, for charts whose layout depends on it. `initial` counts until it's measured. */
export function useWidth(initial: number): [ref: (el: HTMLElement | null) => void, width: number] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(initial);
  useLayoutEffect(() => {
    if (!el) return;
    const measure = () => setWidth(el.clientWidth || initial);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el, initial]);
  return [setEl, width];
}

const phone = () => window.matchMedia('(max-width: 640px)');
const onPhoneChange = (changed: () => void) => {
  const query = phone();
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
};
/** Whether the page is as narrow as the stylesheet's phone layout. */
export const usePhone = () => useSyncExternalStore(onPhoneChange, () => phone().matches, () => false);

/** Seconds between time labels: every half minute, or as often as fits. */
export const tickEvery = (maxDur: number, px: number) => [30, 60, 120, 300].find((s) => (s / maxDur) * px >= 50) ?? 600;
