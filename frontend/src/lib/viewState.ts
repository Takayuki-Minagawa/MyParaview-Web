import type {
  CameraState,
  ColorMapName,
  DisplayStyle,
  ImageMode,
  Representation,
  ScalarSelection,
  SliceAxis,
  TableCoordinates,
  ViewState,
  VolumeOpacityPoint,
} from "../types";
import { MAX_SCALAR_COMPONENT, REPRESENTATION_NAMES } from "../types";
import {
  customColorMapDefinition,
  customColorMapDefinitionsEqual,
  hasColorMap,
  parseCustomColorMapDefinition,
  registerCustomColorMap,
} from "./colormap";

const REPRESENTATIONS = new Set<Representation>(REPRESENTATION_NAMES);

function finiteTuple(value: unknown, length: number): value is number[] {
  return Array.isArray(value) && value.length === length && value.every(Number.isFinite);
}

export function parseViewState(value: unknown): ViewState | null {
  if (!value || typeof value !== "object") return null;
  const state = value as Record<string, unknown>;
  if (state.schema_version !== 1 || !REPRESENTATIONS.has(state.representation as Representation)) {
    return null;
  }
  if (typeof state.color_map !== "string") return null;
  const embeddedWasProvided = state.custom_color_map !== undefined
    && state.custom_color_map !== null;
  const embeddedColorMap = embeddedWasProvided
    ? parseCustomColorMapDefinition(state.custom_color_map)
    : null;
  if (embeddedWasProvided && !embeddedColorMap) return null;
  const isCustomColorMap = state.color_map.startsWith("custom:");
  if (embeddedColorMap) {
    if (!isCustomColorMap || embeddedColorMap.id !== state.color_map) return null;
    const registered = customColorMapDefinition(embeddedColorMap.id);
    if (registered && !customColorMapDefinitionsEqual(registered, embeddedColorMap)) return null;
  } else if (!hasColorMap(state.color_map)) {
    // Backward compatibility: a legacy custom ViewState without an embedded
    // definition remains valid while that preset is already registered.
    return null;
  }
  if (typeof state.opacity !== "number" || !Number.isFinite(state.opacity) || state.opacity < 0 || state.opacity > 1) return null;
  if (typeof state.legend_visible !== "boolean") return null;
  if (state.color_map_inverted !== undefined && typeof state.color_map_inverted !== "boolean") {
    return null;
  }
  if (state.log_scale !== undefined && typeof state.log_scale !== "boolean") {
    return null;
  }
  if (state.outline_visible !== undefined && typeof state.outline_visible !== "boolean") {
    return null;
  }

  let displayStyle: DisplayStyle | undefined;
  if (state.display_style !== undefined) {
    if (!state.display_style || typeof state.display_style !== "object") return null;
    const style = state.display_style as Record<string, unknown>;
    if (typeof style.solid_color !== "string" || !/^#[0-9a-f]{6}$/i.test(style.solid_color)
      || typeof style.edge_color !== "string" || !/^#[0-9a-f]{6}$/i.test(style.edge_color)
      || typeof style.point_size !== "number" || !Number.isFinite(style.point_size)
      || style.point_size < 1 || style.point_size > 30
      || typeof style.line_width !== "number" || !Number.isFinite(style.line_width)
      || style.line_width < 1 || style.line_width > 10) return null;
    displayStyle = {
      solid_color: style.solid_color, edge_color: style.edge_color,
      point_size: style.point_size, line_width: style.line_width,
    };
  }

  let colorBy: ScalarSelection | null = null;
  if (state.color_by !== null) {
    if (!state.color_by || typeof state.color_by !== "object") return null;
    const selection = state.color_by as Record<string, unknown>;
    if (
      typeof selection.name !== "string" ||
      selection.name.length === 0 ||
      (selection.association !== "point" && selection.association !== "cell")
    ) return null;
    let component: number | undefined;
    if (selection.component !== undefined && selection.component !== null) {
      if (
        typeof selection.component !== "number" ||
        !Number.isInteger(selection.component) ||
        selection.component < -1 ||
        selection.component > MAX_SCALAR_COMPONENT
      ) return null;
      component = selection.component;
    }
    colorBy = {
      name: selection.name,
      association: selection.association,
      ...(component !== undefined ? { component } : {}),
    };
  }

  const colorRange = state.color_range === null
    ? null
    : finiteTuple(state.color_range, 2)
      ? [state.color_range[0], state.color_range[1]] as [number, number]
      : null;
  if (state.color_range !== null && colorRange === null) return null;
  if (colorRange !== null && colorRange[0] >= colorRange[1]) return null;

  let camera: CameraState | null = null;
  if (state.camera !== null) {
    if (!state.camera || typeof state.camera !== "object") return null;
    const candidate = state.camera as Record<string, unknown>;
    if (
      !finiteTuple(candidate.position, 3) ||
      !finiteTuple(candidate.focal_point, 3) ||
      !finiteTuple(candidate.view_up, 3) ||
      typeof candidate.parallel_scale !== "number" ||
      !Number.isFinite(candidate.parallel_scale) ||
      candidate.parallel_scale <= 0 ||
      (candidate.parallel_projection !== undefined && typeof candidate.parallel_projection !== "boolean")
    ) return null;
    camera = {
      position: [...candidate.position] as CameraState["position"],
      focal_point: [...candidate.focal_point] as CameraState["focal_point"],
      view_up: [...candidate.view_up] as CameraState["view_up"],
      parallel_scale: candidate.parallel_scale,
      ...(candidate.parallel_projection !== undefined
        ? { parallel_projection: candidate.parallel_projection as boolean } : {}),
    };
  }

  let tableCoordinates: TableCoordinates | null | undefined;
  if (state.table_coordinates === null) tableCoordinates = null;
  else if (state.table_coordinates !== undefined) {
    if (!state.table_coordinates || typeof state.table_coordinates !== "object") return null;
    const coordinates = state.table_coordinates as Record<string, unknown>;
    if (
      typeof coordinates.x !== "string" ||
      typeof coordinates.y !== "string" ||
      typeof coordinates.z !== "string" ||
      new Set([coordinates.x, coordinates.y, coordinates.z]).size !== 3
    ) return null;
    tableCoordinates = { x: coordinates.x, y: coordinates.y, z: coordinates.z };
  }
  if (state.image_mode !== undefined && state.image_mode !== "slice" && state.image_mode !== "volume") {
    return null;
  }
  if (state.slice_axis !== undefined && !["X", "Y", "Z"].includes(state.slice_axis as string)) {
    return null;
  }
  // VTK WholeExtent may start below zero, so sign is dataset-dependent. App
  // clamps the restored integer against the active dataset's actual extent.
  if (state.slice_index !== undefined && (!Number.isInteger(state.slice_index))) return null;
  if (
    state.timestep_index !== undefined &&
    (!Number.isInteger(state.timestep_index) || (state.timestep_index as number) < 0)
  ) return null;

  let volumeOpacityPoints: VolumeOpacityPoint[] | undefined;
  if (state.volume_opacity_points !== undefined) {
    const points = state.volume_opacity_points;
    if (
      !Array.isArray(points) ||
      points.length < 2 ||
      points.length > 4 ||
      !points.every(
        (point) =>
          point &&
          typeof point === "object" &&
          typeof (point as VolumeOpacityPoint).value === "number" &&
          typeof (point as VolumeOpacityPoint).alpha === "number" &&
          (point as VolumeOpacityPoint).value >= 0 &&
          (point as VolumeOpacityPoint).value <= 1 &&
          (point as VolumeOpacityPoint).alpha >= 0 &&
          (point as VolumeOpacityPoint).alpha <= 1,
      )
    ) return null;
    volumeOpacityPoints = points.map((point) => ({
      value: (point as VolumeOpacityPoint).value,
      alpha: (point as VolumeOpacityPoint).alpha,
    }));
  }

  // Register only after every other ViewState field has passed validation, so
  // an otherwise malformed saved view cannot mutate the browser session.
  if (embeddedColorMap) {
    const registered = registerCustomColorMap(
      embeddedColorMap.id,
      embeddedColorMap.label,
      embeddedColorMap.stops,
    );
    // A registry whose entries are all retained must preserve the mounted
    // viewers. Reject this saved view instead of restoring an unavailable map.
    if (!registered) return null;
  }

  return {
    schema_version: 1,
    representation: state.representation as Representation,
    ...(displayStyle ? { display_style: displayStyle } : {}),
    color_by: colorBy,
    color_range: colorRange,
    opacity: state.opacity,
    color_map: state.color_map as ColorMapName,
    ...(embeddedColorMap !== null
      ? { custom_color_map: embeddedColorMap }
      : {}),
    ...(state.color_map_inverted !== undefined
      ? { color_map_inverted: state.color_map_inverted }
      : {}),
    ...(state.log_scale !== undefined
      ? { log_scale: state.log_scale }
      : {}),
    ...(state.outline_visible !== undefined
      ? { outline_visible: state.outline_visible }
      : {}),
    legend_visible: state.legend_visible,
    camera,
    ...(state.table_coordinates !== undefined ? { table_coordinates: tableCoordinates } : {}),
    ...(state.image_mode !== undefined ? { image_mode: state.image_mode as ImageMode } : {}),
    ...(state.slice_axis !== undefined ? { slice_axis: state.slice_axis as SliceAxis } : {}),
    ...(state.slice_index !== undefined ? { slice_index: state.slice_index as number } : {}),
    ...(state.timestep_index !== undefined
      ? { timestep_index: state.timestep_index as number }
      : {}),
    ...(volumeOpacityPoints !== undefined
      ? { volume_opacity_points: volumeOpacityPoints }
      : {}),
  };
}

export function clampSliceIndex(index: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(index, maximum));
}
