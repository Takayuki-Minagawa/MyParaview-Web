/** Color/lookup-table application for geometry and image scenes. */
import vtkColorTransferFunction from "@kitware/vtk.js/Rendering/Core/ColorTransferFunction";
import vtkPiecewiseFunction from "@kitware/vtk.js/Common/DataModel/PiecewiseFunction";
import type { ColorMapName, ScalarSelection, VolumeOpacityPoint } from "../../types";
import { colorMapStops, sampleColorMap } from "../colormap";
import { DEFAULT_VOLUME_OPACITY_POINTS, isRuntimeImageScalar } from "../imageData";
import type { Scene, VtkDataArrayLike, VtkDataSet } from "./vtkTypes";

const LOG_LUT_SAMPLES = 64;
const VECTOR_AXIS_LABELS = ["X", "Y", "Z"] as const;

export interface LutOptions {
  inverted?: boolean;
  logScale?: boolean;
  /** -1 (or omitted) = vector magnitude; 0..N-1 = specific component. */
  vectorComponent?: number;
}

export function canUseLogScale(range: [number, number] | null | undefined): range is [number, number] {
  return !!range
    && Number.isFinite(range[0])
    && Number.isFinite(range[1])
    && range[0] > 0
    && range[1] > range[0];
}

export function logScaleMidpoint(range: [number, number]): number {
  return 10 ** ((Math.log10(range[0]) + Math.log10(range[1])) / 2);
}

export function resolvedScalarComponent(
  selection: ScalarSelection | null | undefined,
  numComponents: number,
): number {
  if (numComponents <= 1) return 0;
  const requested = selection?.component;
  if (
    requested !== undefined
    && Number.isInteger(requested)
    && requested >= 0
    && requested < numComponents
  ) {
    return requested;
  }
  return -1;
}

export function scalarComponentLabel(
  component: number | undefined,
  numComponents: number,
  magnitudeLabel: string,
): string | null {
  if (numComponents <= 1) return null;
  if (component === undefined || component < 0 || component >= numComponents) {
    return magnitudeLabel;
  }
  if (numComponents <= 3 && component < VECTOR_AXIS_LABELS.length) {
    return VECTOR_AXIS_LABELS[component];
  }
  return `C${component}`;
}

export function sameScalarSelection(
  left: ScalarSelection | null | undefined,
  right: ScalarSelection | null | undefined,
): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return left.name === right.name
    && left.association === right.association
    && (left.component ?? -1) === (right.component ?? -1);
}

export function selectedDataArray(
  output: VtkDataSet | null | undefined,
  selection: ScalarSelection | null | undefined,
): VtkDataArrayLike | null {
  if (!output || !selection) return null;
  const attributes =
    selection.association === "cell" ? output.getCellData?.() : output.getPointData();
  return attributes?.getArrayByName?.(selection.name) ?? null;
}

export function createLut(
  range: [number, number],
  colorMap: ColorMapName,
  options: LutOptions = {},
) {
  const { inverted = false, logScale = false, vectorComponent } = options;
  const width = range[1] - range[0];
  const epsilon = Math.max(Math.abs(range[0]) * 1e-6, 1e-6);
  const mappingRange: [number, number] =
    width > 0 ? range : [range[0] - epsilon, range[1] + epsilon];
  const lut = vtkColorTransferFunction.newInstance();
  if (vectorComponent !== undefined && Number.isInteger(vectorComponent) && vectorComponent >= 0) {
    lut.setVectorModeToComponent();
    lut.setVectorComponent(vectorComponent);
  } else {
    lut.setVectorModeToMagnitude();
  }
  if (logScale && canUseLogScale(range)) {
    const logMin = Math.log10(range[0]);
    const logMax = Math.log10(range[1]);
    // Sample densely in log10 space with linear LUT segments so both geometry
    // (PolyDataMapper) and image/volume mappers apply consistent log scaling
    // without triggering vtk.js Scale.LOG10 range quirks on values < 1.
    // Note: cell-data and ImageData/Volume texture paths still index a linear
    // GPU texture, so ranges spanning > ~3-4 decades quantize the lowest decade.
    for (let index = 0; index <= LOG_LUT_SAMPLES; index += 1) {
      const t = index / LOG_LUT_SAMPLES;
      const value = index === 0
        ? range[0]
        : index === LOG_LUT_SAMPLES
          ? range[1]
          : 10 ** (logMin + t * (logMax - logMin));
      lut.addRGBPoint(value, ...sampleColorMap(colorMap, t, inverted));
    }
  } else {
    for (const stop of colorMapStops(colorMap, inverted)) {
      const value = mappingRange[0] + stop.position * (mappingRange[1] - mappingRange[0]);
      lut.addRGBPoint(value, ...stop.rgb);
    }
  }
  return lut;
}

export function arrayRange(
  output: VtkDataSet | null,
  selection: ScalarSelection,
): [number, number] | null {
  const array = selectedDataArray(output, selection);
  if (!array) return null;
  const component = resolvedScalarComponent(selection, array.getNumberOfComponents?.() ?? 1);
  const range = array.getRange?.(component);
  if (!range || range.length < 2 || !range.every(Number.isFinite) || range[0] > range[1]) {
    return null;
  }
  return [range[0], range[1]];
}

export function applyGeometryColor(
  scene: Scene,
  selection: ScalarSelection | null,
  range: [number, number] | null,
  map: ColorMapName,
  inverted = false,
  logScale = false,
) {
  scene.lut?.delete?.();
  scene.lut = null;
  if (!scene.mapper) return;
  if (!selection || !range) {
    scene.mapper.setScalarVisibility(false);
    return;
  }
  const array = selectedDataArray(scene.output, selection);
  const numComponents = array?.getNumberOfComponents?.() ?? 1;
  const vectorComponent = resolvedScalarComponent(selection, numComponents);
  const lut = createLut(range, map, { inverted, logScale, vectorComponent });
  scene.lut = lut;
  scene.mapper.setLookupTable(lut);
  scene.mapper.setColorModeToMapScalars();
  if (selection.association === "cell") scene.mapper.setScalarModeToUseCellFieldData();
  else scene.mapper.setScalarModeToUsePointFieldData();
  scene.mapper.setColorByArrayName(selection.name);
  scene.mapper.setScalarVisibility(true);
  scene.mapper.setUseLookupTableScalarRange(true);
}

export function applyImageColor(
  scene: Scene,
  selection: ScalarSelection | null,
  range: [number, number] | null,
  map: ColorMapName,
  opacity: number,
  volumeOpacityPoints: VolumeOpacityPoint[],
  inverted = false,
  logScale = false,
): boolean {
  if (!scene.output || !scene.prop || !scene.mapper) return false;
  if (!selection || selection.association !== "point" || !range) return false;
  const selectedArray = scene.output.getPointData().getArrayByName?.(selection.name);
  if (!isRuntimeImageScalar(selectedArray)) return false;
  scene.output.getPointData().setActiveScalars(selection.name);
  scene.lut?.delete?.();
  scene.opacityFunction?.delete?.();
  scene.lut = createLut(range, map, { inverted, logScale });
  const property = scene.prop.getProperty();
  property.setRGBTransferFunction(0, scene.lut);
  if (scene.kind === "slice") {
    property.setColorWindow(Math.max(range[1] - range[0], Number.EPSILON));
    property.setColorLevel((range[0] + range[1]) / 2);
    property.setOpacity(opacity);
  } else {
    const epsilon = Math.max(Math.abs(range[0]) * 1e-6, 1e-6);
    const opacityRange: [number, number] = range[0] < range[1]
      ? range
      : [range[0] - epsilon, range[1] + epsilon];
    const opacityFunction = vtkPiecewiseFunction.newInstance();
    const points = volumeOpacityPoints.length >= 2
      ? volumeOpacityPoints
      : DEFAULT_VOLUME_OPACITY_POINTS;
    const span = opacityRange[1] - opacityRange[0];
    // vtkPiecewiseFunction replaces (not stacks) nodes with an equal x, so two
    // control points clamped to the same value would silently drop one —
    // typically the alpha=0 endpoint. Nudge duplicates apart instead.
    let previousX = Number.NEGATIVE_INFINITY;
    for (const point of [...points].sort((a, b) => a.value - b.value)) {
      const x = opacityRange[0] + Math.max(0, Math.min(1, point.value)) * span;
      const distinctX = x <= previousX ? previousX + Math.max(span * 1e-6, 1e-9) : x;
      previousX = distinctX;
      opacityFunction.addPoint(
        distinctX,
        Math.max(0, Math.min(1, point.alpha)) * Math.max(0, opacity),
      );
    }
    scene.opacityFunction = opacityFunction;
    property.setScalarOpacity(0, opacityFunction);
    property.setInterpolationTypeToLinear();
    property.setShade(true);
    const spacing = scene.output.getSpacing().map((value) => Math.abs(value)).filter(Boolean);
    scene.mapper.setSampleDistance(Math.max(Math.min(...spacing, 1) * 0.7, 1e-6));
  }
  return true;
}
