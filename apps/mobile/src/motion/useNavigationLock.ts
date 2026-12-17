import React from 'react';

export function useNavigationLock() {
  const until = React.useRef(0);
  return React.useCallback((action: () => void, durationMs = 400) => {
    const now = Date.now();
    if (now < until.current) return;
    until.current = now + durationMs;
    action();
  }, []);
}
