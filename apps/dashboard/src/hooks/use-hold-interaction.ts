import { useState, useEffect, useRef, useCallback } from 'react';

interface HoldInteractionOptions {
  delay?: number; // Time in ms to consider it a "hold"
  onHoldStart?: () => void;
  onHoldEnd?: (isHeld: boolean) => void;
  onTap?: () => void;
}

export function useHoldInteraction<T extends HTMLElement>(
  options?: HoldInteractionOptions
) {
  const { delay = 300, onHoldStart, onHoldEnd, onTap } = options || {};
  const [isHolding, setIsHolding] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const elementRef = useRef<T>(null);

  const startHold = useCallback(() => {
    timerRef.current = setTimeout(() => {
      setIsHolding(true);
      onHoldStart?.();
    }, delay);
  }, [delay, onHoldStart]);

  const endHold = useCallback(
    (event: MouseEvent | TouchEvent) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }

      if (isHolding) {
        onHoldEnd?.(true);
        setIsHolding(false);
      } else {
        // If not holding, it's a tap
        onTap?.();
      }
    },
    [isHolding, onHoldEnd, onTap]
  );

  const handleMouseDown = useCallback(
    (event: MouseEvent) => {
      startHold();
    },
    [startHold]
  );

  const handleMouseUp = useCallback(
    (event: MouseEvent) => {
      endHold(event);
    },
    [endHold]
  );

  const handleTouchStart = useCallback(
    (event: TouchEvent) => {
      startHold();
    },
    [startHold]
  );

  const handleTouchEnd = useCallback(
    (event: TouchEvent) => {
      endHold(event);
    },
    [endHold]
  );

  useEffect(() => {
    const element = elementRef.current;
    if (element) {
      element.addEventListener('mousedown', handleMouseDown);
      element.addEventListener('mouseup', handleMouseUp);
      element.addEventListener('mouseleave', handleMouseUp); // End hold if mouse leaves element
      element.addEventListener('touchstart', handleTouchStart);
      element.addEventListener('touchend', handleTouchEnd);
      element.addEventListener('touchcancel', handleTouchEnd); // End hold if touch is cancelled

      return () => {
        element.removeEventListener('mousedown', handleMouseDown);
        element.removeEventListener('mouseup', handleMouseUp);
        element.removeEventListener('mouseleave', handleMouseUp);
        element.removeEventListener('touchstart', handleTouchStart);
        element.removeEventListener('touchend', handleTouchEnd);
        element.removeEventListener('touchcancel', handleTouchEnd);
        if (timerRef.current) {
          clearTimeout(timerRef.current);
        }
      };
    }
  }, [handleMouseDown, handleMouseUp, handleTouchStart, handleTouchEnd]);

  return { elementRef, isHolding };
}
