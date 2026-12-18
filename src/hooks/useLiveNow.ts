import { useEffect, useState } from 'react';

export function useLiveNow(serverTimeOffsetMs = 0, intervalMs = 60_000): number {
  const [nowMs, setNowMs] = useState<number>(() => Date.now() + serverTimeOffsetMs);

  useEffect(() => {
    setNowMs(Date.now() + serverTimeOffsetMs);
    const id = window.setInterval(() => {
      setNowMs(Date.now() + serverTimeOffsetMs);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [serverTimeOffsetMs, intervalMs]);

  return nowMs;
}
