import { useEffect, useState, useRef } from 'react';

export const usePollTimer = (initialTime: number, isActive: boolean, onEnd?: () => void) => {
  const [timeLeft, setTimeLeft] = useState(initialTime);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const onEndRef = useRef(onEnd);

  // Keep callback ref in sync so interval closure always uses latest callback
  useEffect(() => {
    onEndRef.current = onEnd;
  }, [onEnd]);

  // When poll starts or time changes, reset the local countdown
  useEffect(() => {
    setTimeLeft(initialTime);
  }, [initialTime, isActive]);

  // Main timer loop — counts down every 1s if poll is active
  // Note: This is for UI only; server enforces the real deadline.
  useEffect(() => {
    if (!isActive || timeLeft <= 0) {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (timeLeft <= 0 && onEndRef.current) {
        onEndRef.current();
      }
      return;
    }

    // Clear any existing timer to avoid double-tick bugs
    if (timerRef.current) {
      clearInterval(timerRef.current);
    }

    // Tick down every second
    timerRef.current = setInterval(() => {
      setTimeLeft((prev) => {
        const nextTime = prev - 1;
        if (nextTime <= 0) {
          if (timerRef.current) {
            clearInterval(timerRef.current);
            timerRef.current = null;
          }
          onEndRef.current?.();
        }
        return Math.max(0, nextTime);
      });
    }, 1000);

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isActive, timeLeft]);

  return timeLeft;
};
