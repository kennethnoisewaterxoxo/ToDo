import { useCallback, useEffect, useRef, useState } from "react";
import { changeKitchen, fetchKitchen } from "../github";
import type { Kitchen } from "../types";

export function useKitchen() {
  const [kitchen, setKitchen] = useState<Kitchen | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Saves run one at a time, so quick taps don't conflict with each other.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const pending = useRef(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      await queue.current;
      setKitchen(await fetchKitchen());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load the pantry");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Show the change straight away; it is re-applied to the latest saved file, so
  // items Claude added in the meantime are kept.
  const update = useCallback((change: (k: Kitchen) => Kitchen, message: string) => {
    setKitchen((k) => k && change(k));
    pending.current++;
    setSaving(true);
    queue.current = queue.current.then(async () => {
      let saved: Kitchen | null = null;
      try {
        saved = await changeKitchen(change, message);
        setError(null);
      } catch (e) {
        setError(`Your last change wasn't saved (${e instanceof Error ? e.message : "unknown error"}).`);
        saved = await fetchKitchen().catch(() => null);
      }
      // Later taps are still queued: leave their optimistic state on screen.
      if (--pending.current === 0) {
        if (saved) setKitchen(saved);
        setSaving(false);
      }
    });
  }, []);

  return { kitchen, loading, saving, error, reload: load, update };
}
