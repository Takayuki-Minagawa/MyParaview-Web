import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useErrorBanners } from "./useErrorBanners";

describe("useErrorBanners", () => {
  it("deduplicates messages and bounds the queue to three entries", () => {
    const { result } = renderHook(() => useErrorBanners());

    act(() => {
      result.current.pushError("err-1");
      result.current.pushError("err-1");
      result.current.pushError("err-2");
      result.current.pushError("err-3");
      result.current.pushError("err-4");
    });

    expect(result.current.errors).toEqual(["err-2", "err-3", "err-4"]);
  });

  it("clears by prefix, dismisses by index, and guards async errors", async () => {
    const { result } = renderHook(() => useErrorBanners());

    act(() => {
      result.current.pushError("Dataset: timeout");
      result.current.pushError("Job: failed");
    });
    act(() => result.current.clearErrorsByPrefix("Dataset"));
    expect(result.current.errors).toEqual(["Job: failed"]);

    act(() => result.current.dismissError(0));
    expect(result.current.errors).toEqual([]);

    await act(async () => {
      await result.current.guard(async () => {
        throw new Error("boom");
      });
    });
    expect(result.current.errors).toEqual(["Error: boom"]);
  });
});
