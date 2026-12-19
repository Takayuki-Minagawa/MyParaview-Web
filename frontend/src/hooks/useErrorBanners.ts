import { useCallback, useMemo, useState } from "react";

const MAX_VISIBLE_ERRORS = 3;

/** Bounded, deduplicated error banner queue so concurrent failures remain visible. */
export function useErrorBanners() {
  const [errors, setErrors] = useState<string[]>([]);

  const pushError = useCallback((message: string) => {
    setErrors((previous) =>
      previous.includes(message)
        ? previous
        : [...previous.slice(-(MAX_VISIBLE_ERRORS - 1)), message],
    );
  }, []);

  const clearErrorsByPrefix = useCallback((prefix: string) => {
    setErrors((previous) => {
      const next = previous.filter((entry) => !entry.startsWith(`${prefix}:`));
      return next.length === previous.length ? previous : next;
    });
  }, []);

  const clearErrors = useCallback(() => {
    setErrors((previous) => (previous.length === 0 ? previous : []));
  }, []);

  const dismissError = useCallback((index: number) => {
    setErrors((previous) => previous.filter((_, position) => position !== index));
  }, []);

  const guard = useCallback(async (fn: () => Promise<void>) => {
    try {
      clearErrors();
      await fn();
    } catch (error) {
      pushError(String(error));
    }
  }, [clearErrors, pushError]);

  return useMemo(() => ({
    errors,
    pushError,
    clearErrorsByPrefix,
    clearErrors,
    dismissError,
    guard,
  }), [errors, pushError, clearErrorsByPrefix, clearErrors, dismissError, guard]);
}
