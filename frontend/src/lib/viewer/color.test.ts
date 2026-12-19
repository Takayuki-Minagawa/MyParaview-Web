import { describe, expect, it, vi } from "vitest";
import { sampleColorMap } from "../colormap";
import {
  applyGeometryColor,
  arrayRange,
  canUseLogScale,
  createLut,
  logScaleMidpoint,
  resolvedScalarComponent,
  sameScalarSelection,
  scalarComponentLabel,
} from "./color";
import type { Scene, VtkDataSet } from "./vtkTypes";

describe("color mapping helpers", () => {
  it("validates strictly positive ranges and computes overflow-safe log midpoints", () => {
    expect(canUseLogScale([0.01, 100])).toBe(true);
    expect(canUseLogScale([0, 10])).toBe(false);
    expect(canUseLogScale([-1, 10])).toBe(false);
    expect(canUseLogScale([5, 5])).toBe(false);
    expect(canUseLogScale(null)).toBe(false);

    expect(logScaleMidpoint([1, 100])).toBeCloseTo(10, 6);
    const largeMid = logScaleMidpoint([1e200, 1e300]);
    expect(Number.isFinite(largeMid)).toBe(true);
    expect(Math.log10(largeMid)).toBeCloseTo(250, 6);
    const tinyMid = logScaleMidpoint([1e-300, 1e-200]);
    expect(tinyMid).toBeGreaterThan(0);
    expect(Math.log10(tinyMid)).toBeCloseTo(-250, 6);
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

  it("configures LUT vector mode, inversion, log mapping, and linear fallbacks", () => {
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

    const invertedLogLut = createLut([1, 100], "cool-to-warm", { logScale: true, inverted: true });
    const invLow: number[] = [];
    invertedLogLut.getColor(1, invLow);
    expect(invLow[0]).toBeGreaterThan(invLow[2]);

    // Non-positive and constant ranges fall back cleanly to linear LUTs.
    const nonPositiveLog = createLut([0, 10], "grayscale", { logScale: true });
    const linearMid: number[] = [];
    nonPositiveLog.getColor(5, linearMid);
    expect(linearMid[0]).toBeCloseTo(sampleColorMap("grayscale", 0.5)[0], 2);

    const constantLog = createLut([5, 5], "grayscale", { logScale: true });
    const constRgb: number[] = [];
    constantLog.getColor(5, constRgb);
    expect(constRgb.every(Number.isFinite)).toBe(true);
  });

  it("reads per-component ranges and applies/cleans up geometry LUTs", () => {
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

    const prevDelete = vi.fn();
    const mapper = {
      setLookupTable: vi.fn(),
      setColorModeToMapScalars: vi.fn(),
      setScalarModeToUseCellFieldData: vi.fn(),
      setScalarModeToUsePointFieldData: vi.fn(),
      setColorByArrayName: vi.fn(),
      setScalarVisibility: vi.fn(),
      setUseLookupTableScalarRange: vi.fn(),
    };
    const scene = {
      output: fakeOutput,
      mapper,
      lut: { delete: prevDelete },
    } as unknown as Scene;

    applyGeometryColor(scene, { name: "velocity", association: "point", component: 2 }, [1, 100], "viridis", true, true);
    expect(prevDelete).toHaveBeenCalledTimes(1);
    expect(mapper.setScalarVisibility).toHaveBeenCalledWith(true);
    expect(mapper.setColorByArrayName).toHaveBeenCalledWith("velocity");
    expect((scene.lut as { getVectorComponent?: () => number } | null)?.getVectorComponent?.()).toBe(2);

    const createdLut = scene.lut as { isDeleted?: () => boolean } | null;
    expect(createdLut?.isDeleted?.()).toBe(false);
    applyGeometryColor(scene, null, null, "viridis");
    expect(createdLut?.isDeleted?.()).toBe(true);
    expect(scene.lut).toBeNull();
    expect(mapper.setScalarVisibility).toHaveBeenLastCalledWith(false);
  });
});
