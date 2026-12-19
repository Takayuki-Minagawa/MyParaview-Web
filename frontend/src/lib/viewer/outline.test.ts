import { describe, expect, it, vi } from "vitest";
import vtkPolyData from "@kitware/vtk.js/Common/DataModel/PolyData";
import vtkPoints from "@kitware/vtk.js/Common/Core/Points";
import {
  createOutlineController,
  hasFiniteBounds,
  outlineColorForBackground,
} from "./outline";
import type { VtkDataSet, VtkRenderer } from "./vtkTypes";

function makePolyData(): VtkDataSet {
  const poly = vtkPolyData.newInstance();
  const points = vtkPoints.newInstance();
  points.setData(Float32Array.from([0, 0, 0, 2, 3, 4]), 3);
  poly.setPoints(points);
  return poly as unknown as VtkDataSet;
}

describe("outline controller", () => {
  it("validates finite bounds and picks contrasting colors for dark vs light backgrounds", () => {
    expect(hasFiniteBounds([0, 1, 0, 1, 0, 1])).toBe(true);
    expect(hasFiniteBounds([1, 0, 0, 1, 0, 1])).toBe(false);
    expect(hasFiniteBounds([0, Infinity, 0, 1, 0, 1])).toBe(false);
    expect(hasFiniteBounds(null)).toBe(false);

    const onDark = outlineColorForBackground([0.05, 0.05, 0.08]);
    const onLight = outlineColorForBackground([0.96, 0.97, 0.99]);
    expect(onDark[0]).toBeGreaterThan(0.7);
    expect(onLight[0]).toBeLessThan(0.3);
  });

  it("returns null when dataset bounds are empty or non-finite", () => {
    const renderer = { addActor: vi.fn(), removeActor: vi.fn() } as unknown as VtkRenderer;
    const empty = vtkPolyData.newInstance() as unknown as VtkDataSet;
    expect(createOutlineController(renderer, empty)).toBeNull();
    expect(createOutlineController(renderer, null)).toBeNull();
  });

  it("lazily attaches, updates color, detaches, and deletes idempotently", () => {
    const renderer = { addActor: vi.fn(), removeActor: vi.fn() } as unknown as VtkRenderer;
    const controller = createOutlineController(renderer, makePolyData());
    expect(controller).not.toBeNull();

    // Turning off while detached is a no-op and does not allocate an actor.
    controller!.apply(false, [0, 0, 0]);
    expect(renderer.addActor).not.toHaveBeenCalled();

    controller!.apply(true, [0, 0, 0]);
    controller!.apply(true, [1, 1, 1]);
    expect(renderer.addActor).toHaveBeenCalledTimes(1);

    controller!.apply(false, [1, 1, 1]);
    expect(renderer.removeActor).toHaveBeenCalledTimes(1);

    controller!.apply(true, [0, 0, 0]);
    expect(renderer.addActor).toHaveBeenCalledTimes(2);

    controller!.delete();
    controller!.delete();
    expect(renderer.removeActor).toHaveBeenCalledTimes(2);

    // Calls after delete are ignored.
    controller!.apply(true, [0, 0, 0]);
    expect(renderer.addActor).toHaveBeenCalledTimes(2);
  });
});
