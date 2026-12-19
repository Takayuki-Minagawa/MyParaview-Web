import { describe, expect, it } from "vitest";
import { sampleColorMap } from "../colormap";
import {
  arrayRange,
  canUseLogScale,
  createLut,
  resolvedScalarComponent,
  sameScalarSelection,
  scalarComponentLabel,
} from "./color";
import type { VtkDataSet } from "./vtkTypes";

describe("color mapping helpers", () => {
  it("validates strictly positive ranges for logarithmic scale", () => {
    expect(canUseLogScale([0.01, 100])).toBe(true);
    expect(canUseLogScale([0, 10])).toBe(false);
    expect(canUseLogScale([-1, 10])).toBe(false);
    expect(canUseLogScale([5, 5])).toBe(false);
    expect(canUseLogScale(null)).toBe(false);
  });

  it("resolves vector components and labels cleanly", () => {
    expect(resolvedScalarComponent({ name: "t", association: "point", component: 1 }, 1)).toBe(0);
    expect(resolvedScalarComponent({ name: "v", association: "point" }, 3)).toBe(-1);
    expect(resolvedScalarComponent({ name: "v", association: "point", component: 2 }, 3)).toBe(2);
    expect(resolvedScalarComponent({ name: "v", association: "point", component: 9 }, 3)).toBe(-1);

    expect(scalarComponentLabel(0, 1, "Magnitude")).toBeNull();
    expect(scalarComponentLabel(undefined, 3, "Magnitude")).toBe("Magnitude");
    expect(scalarComponentLabel(-1, 3, "Magnitude")).toBe("Magnitude");
    expect(scalarComponentLabel(0, 3, "Magnitude")).toBe("X");
    expect(scalarComponentLabel(1, 3, "Magnitude")).toBe("Y");
    expect(scalarComponentLabel(2, 3, "Magnitude")).toBe("Z");
    expect(scalarComponentLabel(3, 6, "Magnitude")).toBe("C3");
  });

  it("compares ScalarSelection including component identity", () => {
    expect(sameScalarSelection(
      { name: "v", association: "point" },
      { name: "v", association: "point", component: -1 },
    )).toBe(true);
    expect(sameScalarSelection(
      { name: "v", association: "point", component: 0 },
      { name: "v", association: "point", component: 1 },
    )).toBe(false);
  });

  it("configures LUT vector mode, inversion, and logarithmic mapping accurately", () => {
    const compLut = createLut([0, 10], "cool-to-warm", { vectorComponent: 1, inverted: true });
    expect(compLut.getVectorComponent()).toBe(1);
    const lowRgb: number[] = [];
    const highRgb: number[] = [];
    compLut.getColor(0, lowRgb);
    compLut.getColor(10, highRgb);
    expect(lowRgb[0]).toBeGreaterThan(lowRgb[2]);
    expect(highRgb[2]).toBeGreaterThan(highRgb[0]);

    const logLut = createLut([1, 100], "viridis", { logScale: true });
    const midRgb: number[] = [];
    logLut.getColor(10, midRgb);
    const expectedMid = sampleColorMap("viridis", 0.5);
    expect(midRgb[0]).toBeCloseTo(expectedMid[0], 2);
    expect(midRgb[1]).toBeCloseTo(expectedMid[1], 2);
    expect(midRgb[2]).toBeCloseTo(expectedMid[2], 2);
  });

  it("reads per-component ranges from vtkDataArray", () => {
    const fakeOutput = {
      getPointData: () => ({
        getArrayByName: () => ({
          getNumberOfComponents: () => 3,
          getRange: (component?: number) => (component === 1 ? [-5, 5] : [0, 12]),
        }),
        setActiveScalars: () => undefined,
        addArray: () => undefined,
      }),
      getSpacing: () => [1, 1, 1],
      getBounds: () => [0, 1, 0, 1, 0, 1],
      getNumberOfPoints: () => 2,
    } as unknown as VtkDataSet;

    expect(arrayRange(fakeOutput, { name: "velocity", association: "point" })).toEqual([0, 12]);
    expect(arrayRange(fakeOutput, { name: "velocity", association: "point", component: 1 })).toEqual([-5, 5]);
  });
});
