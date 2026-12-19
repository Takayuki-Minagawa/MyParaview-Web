import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import type {
  CameraState,
  ColorMapName,
  DisplayStyle,
  ImageMode,
  Representation,
  ScalarSelection,
  SliceAxis,
  TableCoordinates,
  VolumeOpacityPoint,
} from "../types";
import { retainColorMap } from "../lib/colormap";
import { triggerBlobDownload } from "../lib/download";
import { useMessages } from "../i18n-context";
import type {
  CameraPreset,
  DisplaySettings,
  Scene,
  VtkGenericRenderWindow,
  VtkOrientationWidget,
  VtkRenderer,
} from "../lib/viewer/vtkTypes";
import { SLICE_MODE } from "../lib/viewer/vtkTypes";
import {
  applyGeometryColor,
  applyImageColor,
  arrayRange,
  scalarComponentLabel,
  selectedDataArray,
} from "../lib/viewer/color";
import {
  applyCameraPreset,
  applyRepresentation,
  applySavedCamera,
  readCamera,
  toggleProjection,
} from "../lib/viewer/camera";
import {
  buildImageScene,
  buildPolyDataScene,
  buildStructuredScene,
  buildTableScene,
  buildUnstructuredScene,
} from "../lib/viewer/scenes";
import { createScreenshotBlob } from "../lib/viewer/screenshot";
import {
  createClientPlaneController,
  type ClientPlaneController,
  type ClientPlaneSettings,
  type PlaneDefinition,
} from "../lib/viewer/planeTool";
import { summarizeScene } from "../lib/viewer/sceneSummary";
import type { SceneSummary } from "../lib/localDataset";
import {
  createProbeController,
  type ProbeController,
  type ProbeResult,
} from "../lib/viewer/probe";
import {
  createMeasurementController,
  type MeasurementController,
  type MeasurementResult,
  type MeasurementSettings,
} from "../lib/viewer/measurementTool";
import {
  createVectorGlyphController,
  pointVectorArrayNames,
  type VectorGlyphController,
  type VectorGlyphSettings,
  type VectorGlyphSummary,
} from "../lib/viewer/vectorGlyph";
import { viewerContextPool } from "../lib/viewer/contextPool";
import { createOutlineController, type OutlineController } from "../lib/viewer/outline";
import {
  readSpreadsheetPage,
  spreadsheetToCsv,
  summarizeSpreadsheet,
  type AttributeDomain,
  type PageQuery,
  type SortDirection,
  type SpreadsheetSummary,
} from "../lib/viewer/spreadsheet";
import type { ViewerLoadState } from "../hooks/useTimestepPlayback";
import { ViewerToolbars, type PlaneDraft } from "./viewer/ViewerToolbars";
import { ViewerOverlays } from "./viewer/ViewerOverlays";
import { DataInspectorDrawer } from "./viewer/DataInspectorDrawer";

import "@kitware/vtk.js/Rendering/Profiles/Geometry";
import "@kitware/vtk.js/Rendering/Profiles/Volume";
import vtkGenericRenderWindow from "@kitware/vtk.js/Rendering/Misc/GenericRenderWindow";
import vtkXMLPolyDataWriter from "@kitware/vtk.js/IO/XML/XMLPolyDataWriter";
import vtkAxesActor from "@kitware/vtk.js/Rendering/Core/AxesActor";
import vtkOrientationMarkerWidget from "@kitware/vtk.js/Interaction/Widgets/OrientationMarkerWidget";
import vtkImageMapper from "@kitware/vtk.js/Rendering/Core/ImageMapper";

type SurfaceDatasetType = "PolyData" | "UnstructuredGrid" | "StructuredGrid" | "RectilinearGrid";

function isSurfaceDatasetType(value: string | null | undefined): value is SurfaceDatasetType {
  return value === "PolyData" || value === "UnstructuredGrid"
    || value === "StructuredGrid" || value === "RectilinearGrid";
}

/** Imperative commands the parent can send without nonce-state plumbing. */
export interface VtkViewerHandle {
  /** Capture the current frame; downloads and reports via onScreenshotCaptured. */
  screenshot: () => void;
  /** Export the loaded geometry as VTP. Returns false when nothing exportable. */
  exportGeometry: () => boolean;
  resetCamera: () => void;
}

export interface VtkViewerProps {
  datasetId: string | null;
  url: string | null;
  datasetType?: string | null;
  emptyMessage?: string;
  representation: Representation;
  displayStyle?: DisplayStyle;
  colorBy: ScalarSelection | null;
  colorRange: [number, number] | null;
  opacity: number;
  colorMap: ColorMapName;
  colorMapInverted?: boolean;
  logScale?: boolean;
  legendVisible: boolean;
  axesVisible: boolean;
  outlineVisible?: boolean;
  tableCoordinates: TableCoordinates | null;
  imageMode: ImageMode;
  sliceAxis: SliceAxis;
  sliceIndex: number;
  volumeOpacityPoints: VolumeOpacityPoint[];
  onColorRangeResolved?: (selection: ScalarSelection, range: [number, number]) => void;
  onLoadStateChange?: (url: string, state: ViewerLoadState) => void;
  /** Metadata extracted from the parsed data (used for browser-local files). */
  onSceneSummary?: (datasetId: string | null, summary: SceneSummary) => void;
  cameraState: CameraState | null;
  onCameraChange: (camera: CameraState) => void;
  onScreenshotCaptured?: (blob: Blob, datasetId: string | null) => void;
  onGeometryExported?: (blob: Blob, datasetId: string | null) => void;
  viewerBackground: [number, number, number];
  /** Identifies the WebGL-context lease in diagnostics. */
  contextOwner?: string;
  /** Accessible label for comparison panes. */
  viewerLabel?: string;
}

export const VtkViewer = forwardRef<VtkViewerHandle, VtkViewerProps>(function VtkViewer(props, ref) {
  const {
    datasetId, url, datasetType, emptyMessage, representation, displayStyle, colorBy, colorRange, opacity, colorMap,
    colorMapInverted = false, logScale = false,
    legendVisible, axesVisible, outlineVisible = false, tableCoordinates, imageMode, sliceAxis, sliceIndex,
    volumeOpacityPoints,
    onColorRangeResolved, onLoadStateChange, onSceneSummary, cameraState, onCameraChange,
    onScreenshotCaptured, onGeometryExported, viewerBackground, contextOwner = "primary",
    viewerLabel,
  } = props;
  const messages = useMessages();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const ctx = useRef<Scene | null>(null);
  const planeControllerRef = useRef<ClientPlaneController | null>(null);
  const probeControllerRef = useRef<ProbeController | null>(null);
  const measurementControllerRef = useRef<MeasurementController | null>(null);
  const vectorGlyphControllerRef = useRef<VectorGlyphController | null>(null);
  const outlineControllerRef = useRef<OutlineController | null>(null);
  const [status, setStatus] = useState("");
  const [probeEnabled, setProbeEnabled] = useState(false);
  const [probeResult, setProbeResult] = useState<ProbeResult | null>(null);
  const probeEnabledRef = useRef(probeEnabled);
  probeEnabledRef.current = probeEnabled;
  const [measurementSettings, setMeasurementSettings] = useState<MeasurementSettings>({
    enabled: false,
    mode: "distance",
  });
  const [measurementResult, setMeasurementResult] = useState<MeasurementResult | null>(null);
  const measurementSettingsRef = useRef(measurementSettings);
  measurementSettingsRef.current = measurementSettings;
  const [vectorArrays, setVectorArrays] = useState<string[]>([]);
  const [vectorGlyphSettings, setVectorGlyphSettings] = useState<VectorGlyphSettings>({
    enabled: false,
    arrayName: null,
    scale: 1,
  });
  const [vectorGlyphSummary, setVectorGlyphSummary] = useState<VectorGlyphSummary | null>(null);
  const vectorGlyphSettingsRef = useRef(vectorGlyphSettings);
  vectorGlyphSettingsRef.current = vectorGlyphSettings;
  const [planeDefinition, setPlaneDefinition] = useState<PlaneDefinition | null>(null);
  const [planeDraft, setPlaneDraft] = useState<PlaneDraft>({
    origin: ["", "", ""], normal: ["", "", ""],
  });
  const [planeDraftInvalid, setPlaneDraftInvalid] = useState(false);
  const [copyNotice, setCopyNotice] = useState<string | null>(null);
  const [selectedArrayComponents, setSelectedArrayComponents] = useState(1);
  const [spreadsheetSummary, setSpreadsheetSummary] = useState<SpreadsheetSummary | null>(null);
  const [dataInspectorOpen, setDataInspectorOpen] = useState(false);

  useEffect(() => retainColorMap(colorMap), [colorMap]);

  const [planeSettings, setPlaneSettings] = useState<ClientPlaneSettings>({
    enabled: false,
    mode: "clip",
    axis: "X",
    inverted: false,
  });
  const planeSettingsRef = useRef(planeSettings);
  planeSettingsRef.current = planeSettings;
  const rangeCallbackRef = useRef(onColorRangeResolved);
  rangeCallbackRef.current = onColorRangeResolved;
  const loadCallbackRef = useRef(onLoadStateChange);
  loadCallbackRef.current = onLoadStateChange;
  const summaryCallbackRef = useRef(onSceneSummary);
  summaryCallbackRef.current = onSceneSummary;
  const cameraCallbackRef = useRef(onCameraChange);
  cameraCallbackRef.current = onCameraChange;
  const screenshotCallbackRef = useRef(onScreenshotCaptured);
  screenshotCallbackRef.current = onScreenshotCaptured;
  const exportCallbackRef = useRef(onGeometryExported);
  exportCallbackRef.current = onGeometryExported;
  const datasetIdRef = useRef(datasetId);
  datasetIdRef.current = datasetId;
  // The scene-building effect must not rebuild (and re-fetch the dataset) when
  // only display settings, translations, or theme background change — those are
  // read through refs / applied by light effects instead.
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const backgroundRef = useRef(viewerBackground);
  backgroundRef.current = viewerBackground;
  const axesVisibleRef = useRef(axesVisible);
  axesVisibleRef.current = axesVisible;
  const outlineVisibleRef = useRef(outlineVisible);
  outlineVisibleRef.current = outlineVisible;
  const displayRef = useRef<DisplaySettings>({
    representation, displayStyle, colorBy, colorRange, opacity, colorMap,
    colorMapInverted, logScale, cameraState, legendVisible,
    sliceAxis, sliceIndex, volumeOpacityPoints,
  });
  displayRef.current = {
    representation, displayStyle, colorBy, colorRange, opacity, colorMap,
    colorMapInverted, logScale, cameraState, legendVisible,
    sliceAxis, sliceIndex, volumeOpacityPoints,
  };

  const supported = datasetType === "ImageData" || datasetType === "Table"
    || isSurfaceDatasetType(datasetType);
  const tableReady = datasetType !== "Table" || (
    !!tableCoordinates && new Set(Object.values(tableCoordinates)).size === 3
  );
  const renderable = !!url && supported && tableReady;
  const planeToolAvailable = renderable && isSurfaceDatasetType(datasetType);

  useImperativeHandle(ref, () => ({
    screenshot: () => {
      const scene = ctx.current;
      if (!scene) return;
      const capturedDatasetId = datasetIdRef.current;
      const settings = displayRef.current;
      const array = selectedDataArray(scene.output, settings.colorBy);
      const componentLabel = scalarComponentLabel(
        settings.colorBy?.component,
        array?.getNumberOfComponents?.() ?? 1,
        messagesRef.current.properties.magnitude,
      );
      scene.renderWindow.captureImages().forEach((promise) =>
        promise
          .then((dataUrl) => createScreenshotBlob(dataUrl, { ...settings, componentLabel }))
          .then((blob) => {
            triggerBlobDownload(blob, "screenshot.png");
            screenshotCallbackRef.current?.(blob, capturedDatasetId);
          })
          .catch((error: unknown) =>
            setStatus(`${messagesRef.current.viewer.screenshotError}: ${String(error)}`),
          ),
      );
    },
    exportGeometry: () => {
      const scene = ctx.current;
      if (!scene?.output || scene.kind !== "geometry") return false;
      const capturedDatasetId = datasetIdRef.current;
      try {
        const writer = vtkXMLPolyDataWriter.newInstance();
        const xml: string = writer.write(scene.output);
        writer.delete?.();
        const blob = new Blob([xml], { type: "application/xml" });
        triggerBlobDownload(blob, "geometry.vtp");
        exportCallbackRef.current?.(blob, capturedDatasetId);
        return true;
      } catch (error) {
        setStatus(`${messagesRef.current.viewer.exportError}: ${String(error)}`);
        return false;
      }
    },
    resetCamera: () => {
      const scene = ctx.current;
      if (!scene) return;
      scene.renderer.resetCamera();
      scene.renderWindow.render();
      scene.emitCamera?.();
    },
  }), []);

  useEffect(() => {
    if (!containerRef.current || !renderable || !url || !datasetType) {
      setStatus("");
      setVectorArrays([]);
      setVectorGlyphSummary(null);
      setPlaneDefinition(null);
      setProbeResult(null);
      setMeasurementResult(null);
      setSelectedArrayComponents(1);
      setSpreadsheetSummary(null);
      setDataInspectorOpen(false);
      return;
    }
    let disposed = false;
    const isDisposed = () => disposed;
    const abortController = new AbortController();
    const strings = messagesRef.current;
    loadCallbackRef.current?.(url, "loading");
    setStatus(strings.viewer.loading);
    setVectorArrays([]);
    setVectorGlyphSummary(null);
    setPlaneDefinition(null);
    setProbeResult(null);
    setMeasurementResult(null);
    setSpreadsheetSummary(null);
    const contextLease = viewerContextPool.tryAcquire(contextOwner);
    if (!contextLease) {
      setStatus(strings.viewer.webglContextLimit);
      loadCallbackRef.current?.(url, "error");
      return;
    }
    let grw: ReturnType<typeof vtkGenericRenderWindow.newInstance> | null = null;
    try {
      grw = vtkGenericRenderWindow.newInstance({ background: backgroundRef.current });
      grw.setContainer(containerRef.current);
      grw.resize();
    } catch (error) {
      grw?.delete?.();
      contextLease.release();
      setStatus(`${strings.viewer.renderError}: ${String(error)}`);
      loadCallbackRef.current?.(url, "error");
      return;
    }
    const renderer = grw.getRenderer();
    const renderWindow = grw.getRenderWindow();
    const axes = vtkAxesActor.newInstance();
    const orientationWidget = vtkOrientationMarkerWidget.newInstance({
      actor: axes,
      interactor: renderWindow.getInteractor(),
    });
    orientationWidget.setEnabled(axesVisibleRef.current);
    orientationWidget.setViewportCorner(vtkOrientationMarkerWidget.Corners.BOTTOM_LEFT);
    orientationWidget.setViewportSize(0.14);
    orientationWidget.setMinPixelSize(48);
    orientationWidget.setMaxPixelSize(110);
    const resizeObserver = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (disposed || !box || box.width <= 0 || box.height <= 0) return;
      grw.resize();
      renderWindow.render();
    });
    resizeObserver.observe(containerRef.current);

    // The concrete vtk.js classes carry partial upstream typings that do not
    // structurally match our minimal interfaces; cast once at this boundary.
    const scene: Scene = {
      kind: "geometry",
      grw: grw as unknown as VtkGenericRenderWindow,
      renderer: renderer as unknown as VtkRenderer,
      renderWindow,
      axes,
      orientationWidget: orientationWidget as unknown as VtkOrientationWidget,
      resizeObserver,
      mapper: null, prop: null, reader: null, output: null, createdOutput: false,
      glyphSource: null, pointGlyph: false,
      lut: null, opacityFunction: null, cameraSubscription: null, emitCamera: () => {},
    };
    let planeController: ClientPlaneController | null = null;
    let probeController: ProbeController | null = null;
    let measurementController: MeasurementController | null = null;
    let vectorGlyphController: VectorGlyphController | null = null;
    let outlineController: OutlineController | null = null;
    scene.emitCamera = () => cameraCallbackRef.current(readCamera(scene));
    ctx.current = scene;
    const interactor = renderWindow.getInteractor();
    const interactionEvents = typeof interactor.onEndInteractionEvent === "function"
      ? interactor
      : interactor.getInteractorStyle?.();
    scene.cameraSubscription = interactionEvents?.onEndInteractionEvent?.(scene.emitCamera) ?? null;

    const finish = () => {
      if (disposed || !scene.prop) return;
      const display = displayRef.current;
      const resolvedRange = display.colorRange ?? (
        display.colorBy ? arrayRange(scene.output, display.colorBy) : null
      );
      if (!display.colorRange && display.colorBy && resolvedRange) {
        rangeCallbackRef.current?.(display.colorBy, resolvedRange);
      }
      const array = selectedDataArray(scene.output, display.colorBy);
      setSelectedArrayComponents(array?.getNumberOfComponents?.() ?? 1);
      let displayDiagnostic = scene.dataDiagnostic ?? "";
      if (scene.kind === "geometry") {
        applyRepresentation(scene, display.representation, display.displayStyle);
        applyGeometryColor(
          scene,
          display.colorBy,
          resolvedRange,
          display.colorMap,
          display.colorMapInverted,
          display.logScale,
        );
        scene.prop.getProperty().setOpacity(display.opacity);
        scene.renderer.addActor(scene.prop);
        if (isSurfaceDatasetType(datasetType)) {
          const vectorNames = pointVectorArrayNames(scene.output);
          const currentGlyphSettings = vectorGlyphSettingsRef.current;
          const nextGlyphSettings = {
            ...currentGlyphSettings,
            arrayName: currentGlyphSettings.arrayName
              && vectorNames.includes(currentGlyphSettings.arrayName)
              ? currentGlyphSettings.arrayName
              : vectorNames[0] ?? null,
          };
          vectorGlyphSettingsRef.current = nextGlyphSettings;
          setVectorArrays(vectorNames);
          setVectorGlyphSettings(nextGlyphSettings);
          vectorGlyphController = createVectorGlyphController(scene);
          vectorGlyphControllerRef.current = vectorGlyphController;
          setVectorGlyphSummary(vectorGlyphController?.apply(nextGlyphSettings) ?? null);
          planeController = createClientPlaneController(scene);
          planeControllerRef.current = planeController;
          planeController?.apply(planeSettingsRef.current);
          if (planeController) {
            setPlaneDefinition(planeController.getPlane());
            planeController.onPlaneChange((definition) => {
              if (!disposed) setPlaneDefinition(definition);
            });
          }
          if (scene.output) {
            probeController = createProbeController(
              scene.renderer,
              interactor,
              scene.output,
              setProbeResult,
            );
            probeControllerRef.current = probeController;
            probeController?.setEnabled(probeEnabledRef.current);
            measurementController = createMeasurementController(
              scene.renderer,
              scene.output.getBounds(),
              setMeasurementResult,
            );
            measurementControllerRef.current = measurementController;
            measurementController.apply(measurementSettingsRef.current);
          }
        }
      } else {
        if (scene.kind === "slice") {
          scene.mapper?.setSlicingMode(vtkImageMapper.SlicingMode[SLICE_MODE[display.sliceAxis]]);
          scene.mapper?.setSlice(display.sliceIndex);
        }
        const pointArrays = scene.output?.getPointData().getArrays?.() ?? [];
        const pointArrayCount = pointArrays.length;
        const pointScalarCount = pointArrays.filter(
          (array) => array.getNumberOfComponents?.() === 1,
        ).length;
        const cellArrayCount = scene.output?.getCellData?.()?.getNumberOfArrays?.() ?? 0;
        const applied = applyImageColor(
          scene, display.colorBy, resolvedRange, display.colorMap, display.opacity,
          display.volumeOpacityPoints, display.colorMapInverted, display.logScale,
        );
        if (!applied) {
          displayDiagnostic = pointArrayCount === 0 && cellArrayCount > 0
            ? strings.viewer.imageNoPointData
            : pointArrayCount === 0
              ? strings.viewer.imageNoDisplayableArrays
              : pointScalarCount === 0
                ? strings.viewer.imageNeedsScalar
                : strings.viewer.imageSelectScalar;
        }
        if (scene.kind === "slice") scene.renderer.addActor(scene.prop);
        else scene.renderer.addVolume(scene.prop);
      }
      outlineController = createOutlineController(scene.renderer, scene.output);
      outlineControllerRef.current = outlineController;
      outlineController?.apply(outlineVisibleRef.current, backgroundRef.current);
      setSpreadsheetSummary(summarizeSpreadsheet(scene.output, datasetType));
      renderer.resetCamera();
      if (display.cameraState) applySavedCamera(scene, display.cameraState);
      renderWindow.render();
      scene.emitCamera();
      setStatus(displayDiagnostic);
      loadCallbackRef.current?.(url, "ready");
      const summary = summarizeScene(scene.output);
      if (summary) summaryCallbackRef.current?.(datasetIdRef.current, summary);
    };

    const load = async () => {
      if (datasetType === "PolyData") {
        await buildPolyDataScene(scene, url, abortController.signal, isDisposed);
      } else if (datasetType === "UnstructuredGrid") {
        await buildUnstructuredScene(scene, url, strings, abortController.signal, isDisposed);
      } else if (datasetType === "StructuredGrid" || datasetType === "RectilinearGrid") {
        await buildStructuredScene(
          scene, url, datasetType, strings, abortController.signal, isDisposed,
        );
      } else if (datasetType === "Table" && tableCoordinates) {
        await buildTableScene(
          scene, url, tableCoordinates, strings, abortController.signal, isDisposed,
        );
      } else if (datasetType === "ImageData") {
        const display = displayRef.current;
        await buildImageScene(
          scene, url, imageMode, display.sliceAxis, display.sliceIndex,
          abortController.signal, isDisposed,
        );
      }
      finish();
    };
    void load().catch((error: unknown) => {
      if (!disposed && !(error instanceof DOMException && error.name === "AbortError")) {
        setStatus(`${messagesRef.current.viewer.renderError}: ${String(error)}`);
        loadCallbackRef.current?.(url, "error");
      }
    });

    return () => {
      disposed = true;
      abortController.abort();
      try {
        resizeObserver.disconnect();
        scene.cameraSubscription?.unsubscribe?.();
        measurementController?.delete();
        if (measurementControllerRef.current === measurementController) {
          measurementControllerRef.current = null;
        }
        probeController?.delete();
        if (probeControllerRef.current === probeController) probeControllerRef.current = null;
        planeController?.delete();
        if (planeControllerRef.current === planeController) planeControllerRef.current = null;
        vectorGlyphController?.delete();
        if (vectorGlyphControllerRef.current === vectorGlyphController) {
          vectorGlyphControllerRef.current = null;
        }
        outlineController?.delete();
        if (outlineControllerRef.current === outlineController) {
          outlineControllerRef.current = null;
        }
        orientationWidget.setEnabled(false);
        if (scene.prop) {
          if (scene.kind === "volume") scene.renderer.removeVolume(scene.prop);
          else scene.renderer.removeActor(scene.prop);
        }
        scene.lut?.delete?.();
        scene.opacityFunction?.delete?.();
        scene.reader?.delete?.();
        scene.glyphSource?.delete?.();
        scene.mapper?.delete?.();
        scene.prop?.delete?.();
        if (scene.createdOutput) scene.output?.delete?.();
        orientationWidget.delete?.();
        axes.delete?.();
        grw.delete();
      } catch {
        /* already torn down */
      } finally {
        contextLease.release();
      }
      if (ctx.current === scene) ctx.current = null;
    };
    // Intentionally keyed on rebuild-worthy primitives only. sliceAxis /
    // sliceIndex are read for the initial slice placement; later changes are
    // applied in place by the dedicated slice effect below without a scene
    // rebuild. tableCoordinates is keyed by its x/y/z values (not identity)
    // so parent re-renders don't tear down the scene.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    url, datasetType, renderable, imageMode,
    tableCoordinates?.x, tableCoordinates?.y, tableCoordinates?.z,
  ]);

  useEffect(() => {
    planeControllerRef.current?.apply(planeSettings);
  }, [planeSettings]);

  useEffect(() => {
    const fmt = (value: number) => String(Number(value.toPrecision(7)));
    setPlaneDraft(planeDefinition
      ? { origin: planeDefinition.origin.map(fmt), normal: planeDefinition.normal.map(fmt) }
      : { origin: ["", "", ""], normal: ["", "", ""] });
    setPlaneDraftInvalid(false);
  }, [planeDefinition]);

  const applyPlaneDraft = useCallback(() => {
    const parse = (values: string[]) => values.map((value) => (
      value.trim() === "" ? NaN : Number(value)
    ));
    const origin = parse(planeDraft.origin);
    const normal = parse(planeDraft.normal);
    const applied = origin.every(Number.isFinite) && normal.every(Number.isFinite)
      && !!planeControllerRef.current?.setPlane({
        origin: origin as [number, number, number],
        normal: normal as [number, number, number],
      });
    setPlaneDraftInvalid(!applied);
  }, [planeDraft]);

  const mountedRef = useRef(true);
  const copyNoticeTimerRef = useRef<number | null>(null);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyNoticeTimerRef.current !== null) {
        window.clearTimeout(copyNoticeTimerRef.current);
        copyNoticeTimerRef.current = null;
      }
    };
  }, []);

  const showCopyNotice = useCallback((notice: string) => {
    if (!mountedRef.current) return;
    setCopyNotice(notice);
    if (copyNoticeTimerRef.current !== null) window.clearTimeout(copyNoticeTimerRef.current);
    copyNoticeTimerRef.current = window.setTimeout(() => {
      copyNoticeTimerRef.current = null;
      if (mountedRef.current) setCopyNotice(null);
    }, 2000);
  }, []);

  const copyText = useCallback((text: string) => {
    const writeText = navigator.clipboard?.writeText;
    if (typeof writeText !== "function") {
      showCopyNotice(messagesRef.current.viewer.copyFailed);
      return;
    }
    void writeText.call(navigator.clipboard, text)
      .then(() => showCopyNotice(messagesRef.current.viewer.resultCopied))
      .catch(() => showCopyNotice(messagesRef.current.viewer.copyFailed));
  }, [showCopyNotice]);

  const onToggleProjection = useCallback(() => toggleProjection(ctx.current), []);
  const onCameraPreset = useCallback((preset: CameraPreset) => {
    applyCameraPreset(ctx.current, preset);
  }, []);
  const onToggleProbe = useCallback(() => {
    const next = !probeEnabledRef.current;
    setProbeEnabled(next);
    if (next) {
      setPlaneSettings((current) => (current.enabled ? { ...current, enabled: false } : current));
      setMeasurementSettings((current) => (
        current.enabled ? { ...current, enabled: false } : current
      ));
    }
  }, []);
  const onSelectPlaneMode = useCallback((mode: "clip" | "slice") => {
    setProbeEnabled(false);
    setMeasurementSettings((current) => (
      current.enabled ? { ...current, enabled: false } : current
    ));
    setPlaneSettings((current) => ({
      ...current,
      enabled: current.mode !== mode || !current.enabled,
      mode,
    }));
  }, []);
  const onPlaneAxis = useCallback((axis: "X" | "Y" | "Z") => {
    setPlaneSettings((current) => ({ ...current, axis }));
  }, []);
  const onPlaneFlip = useCallback(() => {
    setPlaneSettings((current) => ({ ...current, inverted: !current.inverted }));
  }, []);
  const onPlaneReset = useCallback(() => {
    planeControllerRef.current?.reset();
  }, []);
  const onSelectMeasurementMode = useCallback((mode: "distance" | "angle") => {
    setProbeEnabled(false);
    setPlaneSettings((current) => (current.enabled ? { ...current, enabled: false } : current));
    setMeasurementSettings((current) => ({
      enabled: current.mode !== mode || !current.enabled,
      mode,
    }));
  }, []);
  const onMeasurementReset = useCallback(() => {
    measurementControllerRef.current?.reset();
  }, []);
  const onCloseProbe = useCallback(() => setProbeResult(null), []);
  const onToggleDataInspector = useCallback(() => {
    setDataInspectorOpen((open) => !open);
  }, []);
  const onCloseDataInspector = useCallback(() => setDataInspectorOpen(false), []);
  const readInspectorPage = useCallback(
    (query: PageQuery) => readSpreadsheetPage(ctx.current?.output, query, datasetType),
    [datasetType],
  );
  const onExportInspectorCsv = useCallback(
    (domain: AttributeDomain, sortKey: string | null, sortDir: SortDirection) => {
      const { csv } = spreadsheetToCsv(ctx.current?.output, domain, { sortKey, sortDir });
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      triggerBlobDownload(blob, `${domain}-data.csv`);
    },
    [],
  );

  useEffect(() => {
    probeControllerRef.current?.setEnabled(probeEnabled);
    if (!probeEnabled) setProbeResult(null);
  }, [probeEnabled]);

  useEffect(() => {
    measurementControllerRef.current?.apply(measurementSettings);
    if (!measurementSettings.enabled) setMeasurementResult(null);
  }, [measurementSettings]);

  useEffect(() => {
    setVectorGlyphSummary(vectorGlyphControllerRef.current?.apply(vectorGlyphSettings) ?? null);
  }, [vectorGlyphSettings]);

  useEffect(() => {
    const scene = ctx.current;
    if (!scene) return;
    scene.renderer.setBackground(...viewerBackground);
    outlineControllerRef.current?.apply(outlineVisibleRef.current, viewerBackground);
    scene.renderWindow.render();
  }, [viewerBackground]);

  useEffect(() => {
    const scene = ctx.current;
    if (!scene) return;
    outlineControllerRef.current?.apply(outlineVisible, backgroundRef.current);
    if (outlineVisible) scene.renderer.resetCameraClippingRange();
    scene.renderWindow.render();
  }, [outlineVisible]);

  useEffect(() => {
    const scene = ctx.current;
    if (!scene) return;
    scene.orientationWidget.setEnabled(axesVisible);
    scene.renderWindow.render();
  }, [axesVisible]);

  useEffect(() => {
    if (!ctx.current) return;
    applyRepresentation(ctx.current, representation, displayStyle);
    ctx.current.renderWindow.render();
  }, [representation, displayStyle]);

  useEffect(() => {
    const scene = ctx.current;
    if (!scene?.output) {
      setSelectedArrayComponents(1);
      return;
    }
    const array = selectedDataArray(scene.output, colorBy);
    setSelectedArrayComponents(array?.getNumberOfComponents?.() ?? 1);
    const range = colorRange ?? (colorBy ? arrayRange(scene.output, colorBy) : null);
    if (!colorRange && colorBy && range) rangeCallbackRef.current?.(colorBy, range);
    if (scene.kind === "geometry") {
      applyGeometryColor(scene, colorBy, range, colorMap, colorMapInverted, logScale);
      scene.prop?.getProperty().setOpacity(Math.max(0, Math.min(1, opacity)));
    }
    else {
      const applied = applyImageColor(
        scene, colorBy, range, colorMap, opacity, volumeOpacityPoints, colorMapInverted, logScale,
      );
      if (applied) setStatus("");
    }
    scene.renderWindow.render();
  }, [colorBy, colorRange, colorMap, colorMapInverted, logScale, opacity, volumeOpacityPoints]);

  useEffect(() => {
    const scene = ctx.current;
    if (!scene || scene.kind !== "slice" || !scene.mapper) return;
    scene.mapper.setSlicingMode(vtkImageMapper.SlicingMode[SLICE_MODE[sliceAxis]]);
    scene.mapper.setSlice(sliceIndex);
    scene.renderer.resetCameraClippingRange();
    scene.renderWindow.render();
  }, [sliceAxis, sliceIndex]);

  useEffect(() => {
    if (!ctx.current || !cameraState) return;
    applySavedCamera(ctx.current, cameraState);
  }, [cameraState]);

  return (
    <div className="viewer" aria-label={viewerLabel}>
      <div ref={containerRef} className="viewer-canvas" />
      <ViewerToolbars
        renderable={renderable}
        planeToolAvailable={planeToolAvailable}
        parallelProjection={cameraState?.parallel_projection ?? false}
        onToggleProjection={onToggleProjection}
        onCameraPreset={onCameraPreset}
        dataInspectorAvailable={!!spreadsheetSummary && (spreadsheetSummary.pointCount > 0 || spreadsheetSummary.cellCount > 0)}
        dataInspectorOpen={dataInspectorOpen}
        onToggleDataInspector={onToggleDataInspector}
        probeEnabled={probeEnabled}
        onToggleProbe={onToggleProbe}
        planeSettings={planeSettings}
        onSelectPlaneMode={onSelectPlaneMode}
        onPlaneAxis={onPlaneAxis}
        onPlaneFlip={onPlaneFlip}
        onPlaneReset={onPlaneReset}
        planeDraft={planeDraft}
        onPlaneDraftChange={setPlaneDraft}
        planeDraftInvalid={planeDraftInvalid}
        onApplyPlaneDraft={applyPlaneDraft}
        measurementSettings={measurementSettings}
        onSelectMeasurementMode={onSelectMeasurementMode}
        onMeasurementReset={onMeasurementReset}
        vectorArrays={vectorArrays}
        vectorGlyphSettings={vectorGlyphSettings}
        onVectorGlyphSettingsChange={setVectorGlyphSettings}
        vectorGlyphSummary={vectorGlyphSummary}
      />
      <ViewerOverlays
        renderable={renderable}
        planeToolAvailable={planeToolAvailable}
        url={url}
        datasetType={datasetType}
        tableReady={tableReady}
        emptyMessage={emptyMessage}
        status={status}
        probeEnabled={probeEnabled}
        probeResult={probeResult}
        onCloseProbe={onCloseProbe}
        measurementSettings={measurementSettings}
        measurementResult={measurementResult}
        copyNotice={copyNotice}
        onCopyText={copyText}
        colorBy={colorBy}
        colorRange={colorRange}
        colorMap={colorMap}
        colorMapInverted={colorMapInverted}
        logScale={logScale}
        componentLabel={scalarComponentLabel(
          colorBy?.component,
          selectedArrayComponents,
          messages.properties.magnitude,
        )}
        legendVisible={legendVisible}
      />
      <DataInspectorDrawer
        open={dataInspectorOpen && renderable}
        summary={spreadsheetSummary}
        readPage={readInspectorPage}
        onExportCsv={onExportInspectorCsv}
        onClose={onCloseDataInspector}
      />
    </div>
  );
});
