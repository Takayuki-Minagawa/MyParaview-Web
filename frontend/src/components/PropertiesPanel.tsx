import { memo } from "react";
import type {
  Artifact,
  Dataset,
  Job,
  MovieParams,
  RenderSession,
  ServerFilterParams,
  SliceAxis,
} from "../types";
import type { DisplayState } from "../hooks/useDisplayState";
import { useMessages } from "../i18n-context";
import { MetadataTable } from "./properties/MetadataTable";
import { DisplaySection } from "./properties/DisplaySection";
import { TimeSection } from "./properties/TimeSection";
import { TableCoordinatesSection } from "./properties/TableCoordinatesSection";
import { ImageSection } from "./properties/ImageSection";
import { ScalarColorSection } from "./properties/ScalarColorSection";
import { ServerFilterSection } from "./properties/ServerFilterSection";
import { AssistantSection } from "./properties/AssistantSection";
import { RemoteSessionSection } from "./properties/RemoteSessionSection";
import { ArtifactsSection } from "./properties/ArtifactsSection";
import { StatsSection } from "./properties/StatsSection";
import { CameraSection } from "./properties/CameraSection";
import { LocalActionsSection } from "./properties/LocalActionsSection";
import { isLocalDataset } from "../lib/localDataset";
import type { CameraState } from "../types";

/** Derived view values and camera commands the raw display state does not
 * carry (clamped slice index, slice bounds, wrapped handlers). */
export interface ViewControls {
  dataColorRange: [number, number] | null;
  /** Clamped to the current dataset's extent. */
  sliceIndex: number;
  sliceMin: number;
  sliceMax: number;
  onSliceAxis: (axis: SliceAxis) => void;
  onTimestepIndex: (index: number) => void;
  playbackSpeed: number;
  onPlaybackSpeed: (speed: number) => void;
  playbackLoop: boolean;
  onPlaybackLoop: (loop: boolean) => void;
  playbackAvailable: boolean;
  onTogglePlayback: () => void;
  onScreenshot: () => void;
  onResetCamera: () => void;
  onApplyCamera: (camera: CameraState) => void;
}

/** Job-producing actions plus their pending flags (from useDatasetJobs). */
export interface DatasetJobControls {
  onExport: () => void;
  exportPending: boolean;
  onConvert: () => void;
  convertPending: boolean;
  onRunStats: () => void;
  statsPending: boolean;
  onPromoteArtifact: (artifact: Artifact) => void;
  promotePendingIds: ReadonlySet<string>;
  onClientExport: () => void;
  clientExportPending: boolean;
  filterPending: boolean;
  serverFilterAvailable: boolean;
  videoExportAvailable: boolean;
  onMovieExport: (params: MovieParams) => void;
  moviePending: boolean;
  onRunFilter: (params: ServerFilterParams) => void;
  onJobCreated: (job: Job) => void;
  onDownloadTimestep: (index: number) => void;
}

export interface RemoteControls {
  available: boolean;
  session: RenderSession | null;
  pending: boolean;
  onStart: () => void;
  onStop: () => void;
}

interface Props {
  dataset: Dataset | null;
  display: DisplayState;
  view: ViewControls;
  jobs: DatasetJobControls;
  remote: RemoteControls;
  artifacts: Artifact[];
  onDownloadOriginal: () => void;
  onError: (message: string) => void;
}

export const PropertiesPanel = memo(function PropertiesPanel({
  dataset,
  display,
  view,
  jobs,
  remote,
  artifacts,
  onDownloadOriginal,
  onError,
}: Props) {
  const messages = useMessages();

  if (!dataset) {
    return (
      <aside className="panel panel-right" id="properties-panel" aria-label={messages.properties.title}>
        <h2>{messages.properties.title}</h2>
        <p className="muted">{messages.properties.selectDataset}</p>
      </aside>
    );
  }

  const renderType = dataset.dataset_type === "Collection"
    ? String(dataset.extra?.inner_type ?? "")
    : dataset.dataset_type;
  const isImageData = renderType === "ImageData";
  // Grid formats render as extracted PolyData surfaces, which export as VTP too.
  const isClientExportable =
    renderType === "PolyData" || renderType === "Table" || renderType === "UnstructuredGrid"
    || renderType === "StructuredGrid" || renderType === "RectilinearGrid";

  const local = isLocalDataset(dataset);

  return (
    <aside className="panel panel-right" id="properties-panel" aria-label={messages.properties.title}>
      <h2>{messages.properties.title}</h2>
      <p className="muted">
        {local ? messages.connection.processingBrowser : messages.connection.processingServer}
      </p>

      <MetadataTable dataset={dataset} />

      <DisplaySection
        isImageData={isImageData}
        representation={display.representation}
        onRepresentation={display.setRepresentation}
        displayStyle={display.displayStyle}
        onDisplayStyle={display.setDisplayStyle}
        scalarColoring={display.colorBy !== null}
        opacity={display.opacity}
        onOpacity={display.setOpacity}
        axesVisible={display.axesVisible}
        onAxesVisible={display.setAxesVisible}
        outlineVisible={display.outlineVisible}
        onOutlineVisible={display.setOutlineVisible}
        canUndo={display.canUndo}
        canRedo={display.canRedo}
        onUndo={display.undo}
        onRedo={display.redo}
        onScreenshot={view.onScreenshot}
        onResetCamera={view.onResetCamera}
      />

      {dataset.dataset_type === "Collection" && (
        <TimeSection
          dataset={dataset}
          timestepIndex={display.timestepIndex}
          onTimestepIndex={view.onTimestepIndex}
          playing={display.playing}
          onTogglePlayback={view.onTogglePlayback}
          playbackAvailable={view.playbackAvailable}
          speed={view.playbackSpeed}
          onSpeed={view.onPlaybackSpeed}
          loop={view.playbackLoop}
          onLoop={view.onPlaybackLoop}
          onDownloadTimestep={jobs.onDownloadTimestep}
        />
      )}

      {dataset.dataset_type === "Table" && display.tableCoordinates && (
        <TableCoordinatesSection
          dataset={dataset}
          tableCoordinates={display.tableCoordinates}
          onTableCoordinates={display.setTableCoordinates}
        />
      )}

      {isImageData && (
        <ImageSection
          imageMode={display.imageMode}
          onImageMode={display.setImageMode}
          sliceAxis={display.sliceAxis}
          onSliceAxis={view.onSliceAxis}
          sliceIndex={view.sliceIndex}
          onSliceIndex={display.setSliceIndex}
          sliceMin={view.sliceMin}
          sliceMax={view.sliceMax}
          volumeOpacityPoints={display.volumeOpacityPoints}
          onVolumeOpacityPoints={display.setVolumeOpacityPoints}
        />
      )}

      <CameraSection
        cameraState={display.cameraState}
        onApply={view.onApplyCamera}
        onResetCamera={view.onResetCamera}
      />

      <ScalarColorSection
        dataset={dataset}
        isImageData={isImageData}
        colorBy={display.colorBy}
        onColorBy={display.setColorBy}
        dataColorRange={view.dataColorRange}
        customColorRange={display.customColorRange}
        onCustomColorRange={display.setCustomColorRange}
        colorMap={display.colorMap}
        onColorMap={display.setColorMap}
        colorMapInverted={display.colorMapInverted}
        onColorMapInverted={display.setColorMapInverted}
        logScale={display.logScale}
        onLogScale={display.setLogScale}
        legendVisible={display.legendVisible}
        onLegendVisible={display.setLegendVisible}
      />

      {local ? (
        <LocalActionsSection
          isClientExportable={isClientExportable}
          onScreenshot={view.onScreenshot}
          onClientExport={jobs.onClientExport}
          clientExportPending={jobs.clientExportPending}
          onDownloadOriginal={onDownloadOriginal}
        />
      ) : (
        <>
          <ServerFilterSection
            dataset={dataset}
            sliceAxis={display.sliceAxis}
            filterPending={jobs.filterPending}
            serverFilterAvailable={jobs.serverFilterAvailable}
            onRunFilter={jobs.onRunFilter}
          />

          <AssistantSection
            dataset={dataset}
            serverFilterAvailable={jobs.serverFilterAvailable}
            filterPending={jobs.filterPending}
            onColorBy={display.setColorBy}
            onColorMap={display.setColorMap}
            onJobCreated={jobs.onJobCreated}
            onError={onError}
          />

          <StatsSection artifacts={artifacts} onError={onError} />

          <RemoteSessionSection
            dataset={dataset}
            remoteAvailable={remote.available}
            remoteSession={remote.session}
            remotePending={remote.pending}
            onStartRemote={remote.onStart}
            onStopRemote={remote.onStop}
          />

          <ArtifactsSection
            dataset={dataset}
            isClientExportable={isClientExportable}
            artifacts={artifacts}
            onExport={jobs.onExport}
            exportPending={jobs.exportPending}
            onConvert={jobs.onConvert}
            convertPending={jobs.convertPending}
            serverFilterAvailable={jobs.serverFilterAvailable}
            videoExportAvailable={jobs.videoExportAvailable}
            onRunStats={jobs.onRunStats}
            statsPending={jobs.statsPending}
            onClientExport={jobs.onClientExport}
            clientExportPending={jobs.clientExportPending}
            onMovieExport={jobs.onMovieExport}
            moviePending={jobs.moviePending}
            onPromoteArtifact={jobs.onPromoteArtifact}
            promotePendingIds={jobs.promotePendingIds}
            onError={onError}
          />
        </>
      )}
    </aside>
  );
});
