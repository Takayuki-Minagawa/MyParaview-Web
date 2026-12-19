import { describe, expect, it, vi } from "vitest";
import vtkImageData from "@kitware/vtk.js/Common/DataModel/ImageData";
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

  it("returns null for empty PolyData, empty ImageData, and null", () => {
    const renderer = { addActor: vi.fn(), removeActor: vi.fn() } as unknown as VtkRenderer;
    const emptyPoly = vtkPolyData.newInstance() as unknown as VtkDataSet;
    const emptyImage = vtkImageData.newInstance() as unknown as VtkDataSet;
    expect(createOutlineController(renderer, emptyPoly)).toBeNull();
    expect(createOutlineController(renderer, emptyImage)).toBeNull();
    expect(createOutlineController(renderer, null)).toBeNull();
  });

  it("supports non-empty ImageData and creates a non-pickable actor", () => {
    const addActor = vi.fn();
    const renderer = { addActor, removeActor: vi.fn() } as unknown as VtkRenderer;
    const image = vtkImageData.newInstance();
    image.setDimensions(3, 3, 3);
    const controller = createOutlineController(renderer, image as unknown as VtkDataSet);
    expect(controller).not.toBeNull();
    controller!.apply(true, [0, 0, 0]);
    expect(addActor).toHaveBeenCalledTimes(1);
    const attachedActor = addActor.mock.calls[0][0] as { getPickable?: () => boolean };
    expect(attachedActor.getPickable?.()).toBe(false);
    controller!.delete();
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
