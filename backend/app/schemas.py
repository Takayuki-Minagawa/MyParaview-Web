"""Pydantic request/response models."""

from __future__ import annotations

import math
from datetime import datetime
from typing import Annotated, Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---- Project ---- #
class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)


class ProjectOut(ORMModel):
    id: str
    name: str
    created_at: datetime


class ProjectMemberCreate(BaseModel):
    user_id: str = Field(min_length=1, max_length=255)
    role: str = Field(pattern="^(viewer|editor|admin)$")
    email: Optional[str] = None
    display_name: Optional[str] = None


class ProjectMemberOut(ORMModel):
    id: str
    project_id: str
    user_id: str
    role: str
    created_at: datetime


class AuditEventOut(ORMModel):
    id: str
    actor_id: Optional[str] = None
    project_id: Optional[str] = None
    action: str
    resource_type: str
    resource_id: Optional[str] = None
    status_code: int
    detail: Optional[dict[str, Any]] = None
    created_at: datetime


# ---- Dataset ---- #
class DatasetOut(ORMModel):
    id: str
    project_id: str
    filename: str
    ext: str
    size_bytes: int
    status: str
    error: Optional[str] = None
    dataset_type: Optional[str] = None
    num_points: Optional[int] = None
    num_cells: Optional[int] = None
    num_blocks: Optional[int] = None
    bounds: Optional[list[float]] = None
    timesteps: Optional[list[float]] = None
    arrays: Optional[list[dict[str, Any]]] = None
    extra: Optional[dict[str, Any]] = None
    tags: list[str] = Field(default_factory=list)
    created_at: datetime


class DatasetTagsUpdate(BaseModel):
    tags: list[str]

    @field_validator("tags")
    @classmethod
    def normalize_tags(cls, tags: list[str]) -> list[str]:
        normalized: list[str] = []
        seen: set[str] = set()
        for tag in tags:
            value = tag.strip()
            if not value:
                continue
            if len(value) > 50:
                raise ValueError("dataset tags must be at most 50 characters")
            identity = value.casefold()
            if identity in seen:
                continue
            seen.add(identity)
            normalized.append(value)
        if len(normalized) > 20:
            raise ValueError("datasets may have at most 20 tags")
        return normalized


class CollectionStepOut(BaseModel):
    index: int
    time: float
    parts: list[int]
    files: list[str]


# ---- Pipeline ---- #
class PipelineNodeCreate(BaseModel):
    node_type: str = Field(pattern="^(reader|filter|representation)$")
    name: str
    params: dict[str, Any] = {}
    # client-assigned temporary id used to express edges within a batch;
    # `input_id` references another node's `local_id`, remapped to real ids
    # on persist.
    local_id: Optional[str] = None
    input_id: Optional[str] = None
    dataset_id: Optional[str] = None


class ScalarSelectionState(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1)
    association: str = Field(pattern="^(point|cell)$")
    component: Optional[int] = Field(default=None, ge=-1, le=31)

    @field_validator("component", mode="before")
    @classmethod
    def require_strict_int_component(cls, value: Any) -> Any:
        if value is not None and (isinstance(value, bool) or not isinstance(value, int)):
            raise ValueError("component must be an integer")
        return value


class CameraState(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    position: list[float] = Field(min_length=3, max_length=3)
    focal_point: list[float] = Field(min_length=3, max_length=3)
    view_up: list[float] = Field(min_length=3, max_length=3)
    parallel_scale: float = Field(gt=0)
    parallel_projection: bool = Field(default=False, strict=True)


class TableCoordinatesState(BaseModel):
    x: str = Field(min_length=1)
    y: str = Field(min_length=1)
    z: str = Field(min_length=1)

    @model_validator(mode="after")
    def validate_distinct_axes(self):
        if len({self.x, self.y, self.z}) != 3:
            raise ValueError("table coordinate columns must be distinct")
        return self


class VolumeOpacityPointState(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    value: float = Field(ge=0, le=1)
    alpha: float = Field(ge=0, le=1)


UnitInterval = Annotated[float, Field(ge=0, le=1)]


class ColorMapStopState(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")
    position: UnitInterval
    rgb: tuple[UnitInterval, UnitInterval, UnitInterval]


class CustomColorMapDefinitionState(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")
    id: str = Field(
        min_length=1,
        max_length=1024,
        pattern="^custom:[A-Za-z0-9_.!~*'()%-]+:[a-z0-9]{1,16}$",
    )
    label: str = Field(min_length=1, max_length=200)
    stops: list[ColorMapStopState] = Field(min_length=2, max_length=4096)

    @field_validator("label", mode="before")
    @classmethod
    def normalize_label(cls, label: Any) -> Any:
        if not isinstance(label, str):
            return label
        normalized = label.strip()
        if not normalized:
            raise ValueError("custom colormap label must not be blank")
        return normalized

    @model_validator(mode="after")
    def validate_stop_order(self):
        positions = [stop.position for stop in self.stops]
        if positions[0] != 0 or positions[-1] != 1:
            raise ValueError("custom colormap stops must start at 0 and end at 1")
        if any(positions[index + 1] <= position for index, position in enumerate(positions[:-1])):
            raise ValueError("custom colormap stop positions must be strictly increasing")
        return self


class DisplayStyleState(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")
    solid_color: str = Field(pattern="^#[0-9A-Fa-f]{6}$")
    edge_color: str = Field(pattern="^#[0-9A-Fa-f]{6}$")
    point_size: float = Field(ge=1, le=30)
    line_width: float = Field(ge=1, le=10)


class ViewState(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")
    schema_version: int = Field(default=1, ge=1, le=1)
    representation: str = Field(pattern="^(surface|surface-with-edges|wireframe|points)$")
    display_style: DisplayStyleState = Field(default_factory=lambda: DisplayStyleState(
        solid_color="#ffffff", edge_color="#000000", point_size=7, line_width=1,
    ))
    color_by: Optional[ScalarSelectionState] = None
    color_range: Optional[list[float]] = Field(default=None, min_length=2, max_length=2)
    opacity: float = Field(ge=0, le=1)
    color_map: str = Field(
        min_length=1,
        max_length=1024,
        pattern=(
            "^(cool-to-warm|viridis|grayscale|plasma|turbo|"
            "custom:[A-Za-z0-9_.!~*'()%-]+:[a-z0-9]{1,16})$"
        ),
    )
    custom_color_map: Optional[CustomColorMapDefinitionState] = None
    color_map_inverted: bool = Field(default=False, strict=True)
    log_scale: bool = Field(default=False, strict=True)
    outline_visible: bool = Field(default=False, strict=True)
    legend_visible: bool
    camera: Optional[CameraState] = None
    table_coordinates: Optional[TableCoordinatesState] = None
    image_mode: Optional[str] = Field(default=None, pattern="^(slice|volume)$")
    slice_axis: Optional[str] = Field(default=None, pattern="^(X|Y|Z)$")
    slice_index: Optional[int] = None
    timestep_index: Optional[int] = Field(default=None, ge=0)
    volume_opacity_points: Optional[list[VolumeOpacityPointState]] = Field(
        default=None,
        min_length=2,
        max_length=4,
    )

    @model_validator(mode="after")
    def validate_color_range_and_custom_map(self):
        if self.color_range is not None and self.color_range[0] >= self.color_range[1]:
            raise ValueError("color_range minimum must be less than maximum")
        if self.custom_color_map is not None:
            if not self.color_map.startswith("custom:"):
                raise ValueError("custom_color_map requires a custom color_map id")
            if self.custom_color_map.id != self.color_map:
                raise ValueError("custom_color_map id must match color_map")
        return self


class PipelineNodeOut(ORMModel):
    id: str
    pipeline_id: str
    node_type: str
    name: str
    params: dict[str, Any]
    input_id: Optional[str] = None
    dataset_id: Optional[str] = None


class PipelineCreate(BaseModel):
    project_id: str
    name: str = Field(min_length=1, max_length=200)
    nodes: list[PipelineNodeCreate] = []


class PipelineUpdate(BaseModel):
    name: Optional[str] = None
    nodes: Optional[list[PipelineNodeCreate]] = None


class PipelineOut(ORMModel):
    id: str
    project_id: str
    name: str
    created_at: datetime
    nodes: list[PipelineNodeOut] = []


# ---- Job ---- #
class JobOut(ORMModel):
    id: str
    project_id: Optional[str] = None
    kind: str
    status: str
    progress: float
    log: str
    result: Optional[dict[str, Any]] = None
    params: dict[str, Any] = Field(default_factory=dict)
    target_id: Optional[str] = None
    created_at: datetime
    updated_at: datetime


def _finite_number(params: dict[str, Any], name: str) -> float:
    value = params.get(name)
    try:
        converted = float(value)
    except (TypeError, ValueError, OverflowError):
        raise ValueError(f"{name} must be a finite number") from None
    if (
        isinstance(value, bool)
        or not isinstance(value, (int, float))
        or not math.isfinite(converted)
    ):
        raise ValueError(f"{name} must be a finite number")
    return converted


FilterName = Literal[
    "slice",
    "clip",
    "contour",
    "threshold",
    "cell_to_point",
    "resample",
    "decimate",
    "warp_by_vector",
]
JobKind = Literal["convert", "filter", "export", "render", "stats", "movie"]
MAX_RESAMPLE_SAMPLE_COUNT = 16_777_216
MAX_WARP_SCALE_FACTOR = 1_000_000.0


def _integer_value(value: Any, name: str) -> int:
    """Return an integer value without silently truncating fractions."""
    if isinstance(value, bool):
        raise ValueError(f"{name} must be an integer")
    if isinstance(value, float) and (
        not math.isfinite(value) or not value.is_integer()
    ):
        raise ValueError(f"{name} must be an integer")
    try:
        return int(value)
    except (TypeError, ValueError, OverflowError):
        raise ValueError(f"{name} must be an integer") from None


def validate_filter_params(params: dict[str, Any]) -> dict[str, Any]:
    """Validate parameters for all supported ParaView server filters.

    Shared by ad-hoc filter jobs and stored pipeline execution so both paths
    enforce the same contract. Returns normalized params.
    """
    operation = str(params.get("filter", "")).lower()
    if operation not in {
        "slice",
        "clip",
        "contour",
        "threshold",
        "cell_to_point",
        "resample",
        "decimate",
        "warp_by_vector",
    }:
        raise ValueError(
            "filter must be slice, clip, contour, threshold, cell_to_point, "
            "resample, decimate, or warp_by_vector"
        )

    if operation == "cell_to_point":
        return {**params, "filter": operation}

    if operation == "resample":
        dimensions = params.get("dimensions")
        if not isinstance(dimensions, list) or len(dimensions) != 3:
            raise ValueError("dimensions must contain three integers")
        normalized_dimensions = [
            _integer_value(value, "dimensions values") for value in dimensions
        ]
        if any(value < 2 or value > 512 for value in normalized_dimensions):
            raise ValueError("dimensions values must be between 2 and 512")
        sample_count = math.prod(normalized_dimensions)
        if sample_count > MAX_RESAMPLE_SAMPLE_COUNT:
            raise ValueError(
                "dimensions product must not exceed "
                f"{MAX_RESAMPLE_SAMPLE_COUNT} samples"
            )
        return {
            **params,
            "filter": operation,
            "dimensions": normalized_dimensions,
        }

    if operation == "decimate":
        target_reduction = _finite_number(params, "target_reduction")
        if not 0 <= target_reduction < 1:
            raise ValueError(
                "target_reduction must be greater than or equal to 0 and less than 1"
            )
        return {
            **params,
            "filter": operation,
            "target_reduction": target_reduction,
        }

    if operation == "warp_by_vector":
        array_name = params.get("array")
        if not isinstance(array_name, str) or not array_name.strip():
            raise ValueError("array is required")
        raw_association = params.get("association", "POINTS")
        if not isinstance(raw_association, str):
            raise ValueError("association must be POINTS or CELLS")
        association = raw_association.upper()
        if association not in {"POINTS", "CELLS"}:
            raise ValueError("association must be POINTS or CELLS")
        scale_factor = _finite_number(params, "scale_factor")
        if abs(scale_factor) > MAX_WARP_SCALE_FACTOR:
            raise ValueError(
                f"scale_factor must be between -{MAX_WARP_SCALE_FACTOR:g} and {MAX_WARP_SCALE_FACTOR:g}"
            )
        return {
            **params,
            "filter": operation,
            "array": array_name,
            "association": association,
            "scale_factor": scale_factor,
        }

    if operation in {"slice", "clip"}:
        for name in ("origin", "normal"):
            vector = params.get(name)
            if not isinstance(vector, list) or len(vector) != 3:
                raise ValueError(f"{name} must contain three finite numbers")
            try:
                converted = [float(value) for value in vector]
            except (TypeError, ValueError, OverflowError):
                raise ValueError(f"{name} must contain three finite numbers") from None
            if any(
                isinstance(value, bool)
                or not isinstance(value, (int, float))
                or not math.isfinite(number)
                for value, number in zip(vector, converted, strict=True)
            ):
                raise ValueError(f"{name} must contain three finite numbers")
        if not any(float(value) != 0 for value in params["normal"]):
            raise ValueError("normal must be non-zero")
        return {**params, "filter": operation}

    array_name = params.get("array")
    if not isinstance(array_name, str) or not array_name.strip():
        raise ValueError("array is required")
    raw_association = params.get("association", "POINTS")
    if not isinstance(raw_association, str):
        raise ValueError("association must be POINTS or CELLS")
    association = raw_association.upper()
    if association not in {"POINTS", "CELLS"}:
        raise ValueError("association must be POINTS or CELLS")
    if operation == "contour":
        _finite_number(params, "value")
    else:
        minimum = _finite_number(params, "minimum")
        maximum = _finite_number(params, "maximum")
        if minimum > maximum:
            raise ValueError("minimum must be less than or equal to maximum")
    return {**params, "filter": operation, "array": array_name, "association": association}


def array_num_components(array: dict[str, Any]) -> Optional[int]:
    """Return a positive integer component count, or None for malformed metadata."""
    if "num_components" not in array:
        return 1
    raw = array.get("num_components")
    if isinstance(raw, bool) or not isinstance(raw, int) or raw <= 0:
        return None
    return raw


def validate_filter_dataset_arrays(
    params: dict[str, Any],
    arrays: Optional[list[dict[str, Any]]],
) -> None:
    """Verify array-targeting filters match ingested dataset array metadata."""
    operation = params.get("filter")
    if operation in {"contour", "threshold"}:
        required_components = 1
        message = "filter array must match an ingested scalar array and association"
    elif operation == "warp_by_vector":
        required_components = 3
        message = "warp_by_vector array must match an ingested 3-component vector array and association"
    else:
        return

    expected_association = (
        "cell" if params.get("association") == "CELLS" else "point"
    )
    selected_array = next(
        (
            array
            for array in (arrays or [])
            if isinstance(array, dict)
            and array.get("name") == params.get("array")
            and array.get("association") == expected_association
            and array_num_components(array) == required_components
        ),
        None,
    )
    if selected_array is None:
        raise ValueError(message)


def validate_filter_chain_dataset_arrays(
    filters: list[dict[str, Any]],
    arrays: Optional[list[dict[str, Any]]],
) -> None:
    """Validate an ordered pipeline filter chain against ingested dataset arrays.

    Accounts for ``cell_to_point`` and ``resample`` promoting existing cell
    arrays into point arrays for downstream filters.
    """
    if arrays is None:
        return
    available: list[dict[str, Any]] = [
        dict(array) for array in arrays if isinstance(array, dict)
    ]
    for step in filters:
        validate_filter_dataset_arrays(step, available)
        if step.get("filter") in {"cell_to_point", "resample"}:
            promoted = [
                {**array, "association": "point"}
                for array in available
                if array.get("association") == "cell"
            ]
            available.extend(promoted)


def _integer_param(params: dict[str, Any], name: str, default: int) -> int:
    """Return an integer job parameter without silently truncating values."""
    return _integer_value(params.get(name, default), name)


def validate_render_params(params: dict[str, Any]) -> dict[str, Any]:
    width = _integer_param(params, "width", 1280)
    height = _integer_param(params, "height", 960)
    if not (16 <= width <= 4096 and 16 <= height <= 4096):
        raise ValueError("width and height must be between 16 and 4096")
    normalized: dict[str, Any] = {**params, "width": width, "height": height}
    array = params.get("array")
    if array is not None:
        if not str(array).strip():
            raise ValueError("array must not be empty")
        association = str(params.get("association", "POINTS")).upper()
        if association not in {"POINTS", "CELLS"}:
            raise ValueError("association must be POINTS or CELLS")
        normalized["association"] = association
    return normalized


def validate_stats_params(params: dict[str, Any]) -> dict[str, Any]:
    bins = _integer_param(params, "bins", 32)
    if not (1 <= bins <= 256):
        raise ValueError("bins must be between 1 and 256")
    return {**params, "bins": bins}


def validate_movie_params(params: dict[str, Any]) -> dict[str, Any]:
    """Validate movie rendering and encoding parameters.

    Omitting ``format`` intentionally preserves the historical frame-PNG ZIP
    artifact.  Video codecs and quality knobs are not client-controlled; the
    worker maps the two video containers to fixed, interoperable codecs.
    """
    normalized = validate_render_params(params)
    output_format = params.get("format", "zip")
    if not isinstance(output_format, str) or output_format not in {
        "zip",
        "mp4",
        "webm",
    }:
        raise ValueError("format must be zip, mp4, or webm")
    fps = _integer_param(params, "fps", 24)
    if not (1 <= fps <= 120):
        raise ValueError("fps must be between 1 and 120")
    # This internal field is injected from PVWEB_FFMPEG by app.worker.  Never
    # retain a client-provided executable path in a persisted Job.
    normalized.pop("ffmpeg_executable", None)
    return {**normalized, "format": output_format, "fps": fps}


class JobCreate(BaseModel):
    project_id: str
    kind: JobKind
    target_id: str
    params: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="after")
    def validate_operation_params(self):
        if self.kind == "filter":
            self.params = validate_filter_params(self.params)
        elif self.kind == "render":
            self.params = validate_render_params(self.params)
        elif self.kind == "movie":
            self.params = validate_movie_params(self.params)
        elif self.kind == "stats":
            self.params = validate_stats_params(self.params)
        return self


# ---- Artifact ---- #
class ArtifactOut(ORMModel):
    id: str
    dataset_id: Optional[str] = None
    job_id: Optional[str] = None
    kind: str
    filename: str
    size_bytes: int
    content_type: str
    created_at: datetime


# ---- Interactive render session ---- #
class RenderSessionCreate(BaseModel):
    project_id: str
    dataset_id: str
    mode: str = Field(default="remote", pattern="^(remote|local)$")


class RenderSessionOut(ORMModel):
    id: str
    project_id: str
    dataset_id: str
    mode: str
    status: str
    expires_at: datetime
    created_at: datetime


class RenderSessionCreated(RenderSessionOut):
    websocket_path: str
    websocket_protocol: str


# ---- Safe assistant proposals (never execute directly) ---- #
class AssistProposalCreate(BaseModel):
    dataset_id: str
    prompt: str = Field(min_length=1, max_length=2000)


class AssistProposalOut(BaseModel):
    id: Optional[str] = None
    action: str
    params: dict[str, Any]
    reason: str
    requires_confirmation: bool = True
    status: str = "proposed"


class AssistProposalRecordOut(ORMModel):
    id: str
    project_id: str
    dataset_id: str
    actor_id: Optional[str] = None
    prompt: str
    action: str
    params: dict[str, Any]
    reason: str
    status: str
    applied_job_id: Optional[str] = None
    created_at: datetime
