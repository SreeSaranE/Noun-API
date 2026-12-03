import { useCallback, useEffect, useRef, useState } from "react";

export function useCopyToClipboard<T extends string = string>(
  resetMs = 1800
): {
  copiedKey: T | null;
  copy: (text: string, key: T) => Promise<boolean>;
} {
  const [copiedKey, setCopiedKey] = useState<T | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const copy = useCallback(
    async (text: string, key: T): Promise<boolean> => {
      try {
        await navigator.clipboard.writeText(text);
        setCopiedKey(key);
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
        }
        timerRef.current = window.setTimeout(() => {
          setCopiedKey(null);
          timerRef.current = null;
        }, resetMs);
        return true;
      } catch {
        return false;
      }
    },
    [resetMs]
  );

  return { copiedKey, copy };
}
