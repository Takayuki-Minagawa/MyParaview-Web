/** Bounding-box wireframe outline actor backed by vtkOutlineFilter. */
import vtkOutlineFilter from "@kitware/vtk.js/Filters/General/OutlineFilter";
import vtkActor from "@kitware/vtk.js/Rendering/Core/Actor";
import vtkMapper from "@kitware/vtk.js/Rendering/Core/Mapper";
import type { VtkDataSet, VtkObject, VtkProp, VtkRenderer } from "./vtkTypes";

export interface OutlineController {
  apply: (visible: boolean, background: [number, number, number]) => void;
  delete: () => void;
}

export function hasFiniteBounds(bounds: readonly number[] | null | undefined): boolean {
  return Array.isArray(bounds)
    && bounds.length === 6
    && bounds.every(Number.isFinite)
    && bounds[0] <= bounds[1]
    && bounds[2] <= bounds[3]
    && bounds[4] <= bounds[5];
}

/** Pick a contrasting wireframe RGB color for dark vs light viewer backgrounds. */
export function outlineColorForBackground(
  background: [number, number, number],
): [number, number, number] {
  const luminance = 0.2126 * background[0] + 0.7152 * background[1] + 0.0722 * background[2];
  return luminance > 0.5 ? [0.18, 0.22, 0.28] : [0.82, 0.86, 0.92];
}

export function createOutlineController(
  renderer: VtkRenderer,
  output: VtkDataSet | null,
): OutlineController | null {
  if (
    !output
    || (output.getNumberOfPoints?.() ?? 0) <= 0
    || !hasFiniteBounds(output.getBounds?.())
  ) return null;

  let filter: VtkObject | null = null;
  let mapper: VtkObject | null = null;
  let actor: VtkProp | null = null;
  let attached = false;
  let deleted = false;

  const ensureActor = () => {
    if (actor) return actor;
    const outlineFilter = vtkOutlineFilter.newInstance();
    outlineFilter.setInputData(output);
    const outlineMapper = vtkMapper.newInstance();
    outlineMapper.setInputConnection(outlineFilter.getOutputPort());
    const outlineActor = vtkActor.newInstance();
    outlineActor.setMapper(outlineMapper);
    outlineActor.setPickable(false);
    outlineActor.getProperty().setLineWidth(1.5);
    filter = outlineFilter;
    mapper = outlineMapper;
    actor = outlineActor as unknown as VtkProp;
    return actor;
  };

  return {
    apply: (visible, background) => {
      if (deleted) return;
      if (visible) {
        const prop = ensureActor();
        prop.getProperty().setColor(...outlineColorForBackground(background));
        if (!attached) {
          renderer.addActor(prop);
          attached = true;
        }
      } else if (attached && actor) {
        renderer.removeActor(actor);
        attached = false;
      }
    },
    delete: () => {
      if (deleted) return;
      deleted = true;
      if (attached && actor) {
        renderer.removeActor(actor);
        attached = false;
      }
      actor?.delete?.();
      mapper?.delete?.();
      filter?.delete?.();
      actor = null;
      mapper = null;
      filter = null;
    },
  };
}
