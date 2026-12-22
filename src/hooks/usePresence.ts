import { useEffect, useRef, useState } from 'react';

/**
 * Lightweight presence hook for silky GPU open & close transitions.
 * - Mounts immediately when `isOpen` becomes true.
 * - Flips `isVisible` to true on the next painted frame so CSS transitions always fire.
 * - Keeps the node mounted for `durationMs` when closing so exit transitions complete smoothly.
 */
export function usePresence(isOpen: boolean, durationMs = 240) {
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isVisible, setIsVisible] = useState(false);
  const raf1Ref = useRef<number | null>(null);
  const raf2Ref = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const clearScheduled = () => {
      if (raf1Ref.current !== null) {
        cancelAnimationFrame(raf1Ref.current);
        raf1Ref.current = null;
      }
      if (raf2Ref.current !== null) {
        cancelAnimationFrame(raf2Ref.current);
        raf2Ref.current = null;
      }
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };

    clearScheduled();

    if (isOpen) {
      setShouldRender(true);
      raf1Ref.current = requestAnimationFrame(() => {
        raf2Ref.current = requestAnimationFrame(() => {
          setIsVisible(true);
        });
      });
    } else {
      setIsVisible(false);
      closeTimerRef.current = window.setTimeout(() => {
        setShouldRender(false);
      }, durationMs);
    }

    return clearScheduled;
  }, [isOpen, durationMs]);

  return { shouldRender, isVisible };
}
