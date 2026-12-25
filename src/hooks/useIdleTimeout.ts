import { useCallback, useEffect, useRef, useState } from 'react';

const DEFAULT_IDLE_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes
const DEFAULT_WARNING_WINDOW_MS = 60 * 1000; // 60 seconds
const ACTIVITY_THROTTLE_MS = 1000;

interface UseIdleTimeoutOptions {
  enabled: boolean;
  onTimeout: () => void | Promise<void>;
  onExtend?: () => void | Promise<void>;
  timeoutMs?: number;
  warningWindowMs?: number;
}

export function useIdleTimeout({
  enabled,
  onTimeout,
  onExtend,
  timeoutMs = DEFAULT_IDLE_TIMEOUT_MS,
  warningWindowMs = DEFAULT_WARNING_WINDOW_MS,
}: UseIdleTimeoutOptions) {
  const [showWarning, setShowWarning] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(
    Math.ceil(warningWindowMs / 1000)
  );

  const lastActivityRef = useRef<number>(Date.now());
  const warningShownRef = useRef<boolean>(false);
  const timedOutRef = useRef<boolean>(false);
  const lastThrottleRef = useRef<number>(0);

  const onTimeoutRef = useRef(onTimeout);
  const onExtendRef = useRef(onExtend);
  onTimeoutRef.current = onTimeout;
  onExtendRef.current = onExtend;

  const resetTimer = useCallback(() => {
    lastActivityRef.current = Date.now();
    warningShownRef.current = false;
    timedOutRef.current = false;
    setShowWarning(false);
    setRemainingSeconds(Math.ceil(warningWindowMs / 1000));
  }, [warningWindowMs]);

  const staySignedIn = useCallback(() => {
    resetTimer();
    void onExtendRef.current?.();
  }, [resetTimer]);

  useEffect(() => {
    if (!enabled) {
      warningShownRef.current = false;
      timedOutRef.current = false;
      setShowWarning(false);
      return;
    }

    resetTimer();

    const handleActivity = () => {
      // Once the 60-second warning modal is visible, require clicking "Stay Signed In"
      // (or let active interaction before warning reset the 15-min timer smoothly).
      if (warningShownRef.current || timedOutRef.current) return;
      const now = Date.now();
      if (now - lastThrottleRef.current < ACTIVITY_THROTTLE_MS) return;
      lastThrottleRef.current = now;
      lastActivityRef.current = now;
    };

    const events: (keyof WindowEventMap)[] = [
      'mousemove',
      'keydown',
      'click',
      'scroll',
      'touchstart',
    ];

    for (const eventName of events) {
      window.addEventListener(eventName, handleActivity, { passive: true });
    }

    const intervalId = window.setInterval(() => {
      if (timedOutRef.current) return;
      const elapsed = Date.now() - lastActivityRef.current;
      const remaining = timeoutMs - elapsed;

      if (remaining <= 0) {
        timedOutRef.current = true;
        setShowWarning(false);
        setRemainingSeconds(0);
        void onTimeoutRef.current();
        return;
      }

      if (remaining <= warningWindowMs) {
        warningShownRef.current = true;
        setShowWarning(true);
        setRemainingSeconds(Math.max(1, Math.ceil(remaining / 1000)));
      } else if (warningShownRef.current) {
        warningShownRef.current = false;
        setShowWarning(false);
      }
    }, 1000);

    return () => {
      for (const eventName of events) {
        window.removeEventListener(eventName, handleActivity);
      }
      window.clearInterval(intervalId);
    };
  }, [enabled, resetTimer, timeoutMs, warningWindowMs]);

  return {
    showWarning,
    remainingSeconds,
    staySignedIn,
  };
}
