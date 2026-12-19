from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from workers import pv_worker  # noqa: E402


class Proxy:
    def __init__(self, kind: str, source=None) -> None:
        self.kind = kind
        self.source = source


class FakeSimple:
    def __init__(self) -> None:
        self.saved = None

    def OpenDataFile(self, _source):
        return Proxy("reader")

    def Threshold(self, *, Input):
        proxy = Proxy("threshold", Input)
        proxy.Scalars = None
        proxy.LowerThreshold = None
        proxy.UpperThreshold = None
        return proxy

    def CellDatatoPointData(self, *, Input):
        proxy = Proxy("cell_to_point", Input)
        proxy.ProcessAllArrays = None
        return proxy

    def ResampleToImage(self, *, Input):
        proxy = Proxy("resample", Input)
        proxy.SamplingDimensions = None
        return proxy

    def Decimate(self, *, Input):
        proxy = Proxy("decimate", Input)
        proxy.TargetReduction = None
        return proxy

    def WarpByVector(self, *, Input):
        proxy = Proxy("warp_by_vector", Input)
        proxy.Vectors = None
        proxy.ScaleFactor = None
        return proxy

    def MergeBlocks(self, *, Input):
        return Proxy("merged", Input)

    def ConvertToMultiBlock(self, *, Input):
        return Proxy("multiblock", Input)

    def ExtractSurface(self, *, Input):
        return Proxy("surface", Input)

    def UpdatePipeline(self, *, proxy):
        assert proxy.kind == "surface"

    def SaveData(self, output, *, proxy):
        self.saved = (output, proxy)


class FakeArrayAttributes:
    def GetNumberOfArrays(self):
        return 0


class FakeDataInformation:
    def GetDataClassName(self):
        return "vtkUnstructuredGrid"

    def GetNumberOfPoints(self):
        return 1

    def GetNumberOfCells(self):
        return 1

    def GetNumberOfDataSets(self):
        return 1

    def GetBounds(self):
        return [0, 1, float("inf"), 2, 0, 3]

    def GetPointDataInformation(self):
        return FakeArrayAttributes()

    def GetCellDataInformation(self):
        return FakeArrayAttributes()


class MetadataSimple:
    def OpenDataFile(self, _source):
        proxy = Proxy("reader")
        proxy.TimestepValues = [float("nan")]
        proxy.GetDataInformation = lambda: FakeDataInformation()
        return proxy

    def UpdatePipeline(self, *, proxy):
        assert proxy.kind == "reader"


def test_convert_and_threshold_are_surface_extracted_before_vtp_save(tmp_path, monkeypatch):
    for kind, params in (
        ("convert", {}),
        (
            "filter",
            {
                "filter": "threshold",
                "array": "temperature",
                "association": "POINTS",
                "minimum": 0,
                "maximum": 1,
            },
        ),
    ):
        simple = FakeSimple()
        monkeypatch.setattr(pv_worker, "_paraview", lambda simple=simple: simple)
        params_file = tmp_path / f"{kind}.json"
        params_file.write_text(json.dumps(params))
        output = str(tmp_path / f"{kind}.vtp")
        pv_worker.transform(kind, "source.cgns", output, str(params_file))
        assert simple.saved is not None
        assert simple.saved[0] == output
        assert simple.saved[1].kind == "surface"
        assert simple.saved[1].source.kind == "merged"
        assert simple.saved[1].source.source.kind == "multiblock"


def test_pipeline_surface_extracts_only_after_all_native_filters(tmp_path, monkeypatch):
    simple = FakeSimple()
    monkeypatch.setattr(pv_worker, "_paraview", lambda: simple)
    params_file = tmp_path / "pipeline.json"
    params_file.write_text(
        json.dumps(
            {
                "filters": [
                    {
                        "filter": "threshold",
                        "array": "temperature",
                        "association": "POINTS",
                        "minimum": 0,
                        "maximum": 100,
                    },
                    {
                        "filter": "threshold",
                        "array": "temperature",
                        "association": "POINTS",
                        "minimum": 20,
                        "maximum": 30,
                    },
                ]
            }
        )
    )
    output = str(tmp_path / "pipeline.vtp")

    pv_worker.transform("pipeline", "source.vtu", output, str(params_file))

    assert simple.saved is not None
    surface = simple.saved[1]
    final_filter = surface.source.source.source
    assert surface.kind == "surface"
    assert final_filter.kind == "threshold"
    assert final_filter.source.kind == "threshold"
    assert final_filter.source.source.kind == "reader"


@pytest.mark.parametrize(
    ("params", "kind", "property_name", "expected"),
    [
        ({"filter": "cell_to_point"}, "cell_to_point", "ProcessAllArrays", 1),
        (
            {"filter": "resample", "dimensions": [16, 24, 32]},
            "resample",
            "SamplingDimensions",
            [16, 24, 32],
        ),
        (
            {"filter": "decimate", "target_reduction": 0.65},
            "decimate",
            "TargetReduction",
            0.65,
        ),
    ],
)
def test_new_filters_map_to_paraview_proxy_properties(
    params, kind, property_name, expected
):
    result = pv_worker._apply_filter(FakeSimple(), Proxy("reader"), params)

    assert result.kind == kind
    assert result.source.kind == "reader"
    assert getattr(result, property_name) == expected


def test_warp_by_vector_maps_points_and_converts_cell_vectors():
    point_result = pv_worker._apply_filter(
        FakeSimple(),
        Proxy("reader"),
        {
            "filter": "warp_by_vector",
            "array": "velocity",
            "association": "POINTS",
            "scale_factor": 2.5,
        },
    )
    assert point_result.kind == "warp_by_vector"
    assert point_result.source.kind == "reader"
    assert point_result.Vectors == ["POINTS", "velocity"]
    assert point_result.ScaleFactor == 2.5

    cell_result = pv_worker._apply_filter(
        FakeSimple(),
        Proxy("reader"),
        {
            "filter": "warp_by_vector",
            "array": "cell_vel",
            "association": "CELLS",
            "scale_factor": -0.5,
        },
    )
    assert cell_result.kind == "warp_by_vector"
    assert cell_result.source.kind == "cell_to_point"
    assert cell_result.source.ProcessAllArrays == 1
    assert cell_result.source.source.kind == "reader"
    assert cell_result.Vectors == ["POINTS", "cell_vel"]
    assert cell_result.ScaleFactor == -0.5

    for bad_params in (
        {"filter": "warp_by_vector", "array": None, "scale_factor": 1.0},
        {"filter": "warp_by_vector", "array": "velocity", "association": "FIELD", "scale_factor": 1.0},
        {"filter": "warp_by_vector", "array": "velocity", "scale_factor": True},
        {"filter": "warp_by_vector", "array": "velocity", "scale_factor": float("nan")},
    ):
        with pytest.raises(ValueError):
            pv_worker._apply_filter(FakeSimple(), Proxy("reader"), bad_params)


def test_metadata_omits_non_finite_bounds(monkeypatch, capsys):
    monkeypatch.setattr(pv_worker, "_paraview", MetadataSimple)
    pv_worker.metadata("source.cgns")
    payload = json.loads(capsys.readouterr().out)
    assert payload["dataset_type"] == "UnstructuredGrid"
    assert payload["bounds"] is None
    assert payload["timesteps"] is None


@pytest.mark.parametrize(
    ("output_format", "codec"),
    [("mp4", "libx264"), ("webm", "libvpx-vp9")],
)
def test_ffmpeg_encoding_uses_safe_argv_and_fixed_codec(
    tmp_path, monkeypatch, output_format, codec
):
    executable = tmp_path / "ffmpeg executable"
    executable.write_text("#!/bin/sh\nexit 0\n")
    executable.chmod(0o700)
    frames_dir = tmp_path / "frames; no shell"
    frames_dir.mkdir()
    output = tmp_path / f"movie; no shell.{output_format}"
    calls = []

    def fake_run(argv, **kwargs):
        calls.append((argv, kwargs))
        output.write_bytes(b"video")
        return subprocess.CompletedProcess(argv, 0, "", "")

    monkeypatch.setattr(pv_worker.subprocess, "run", fake_run)

    pv_worker._encode_video(
        frames_dir,
        output,
        {
            "format": output_format,
            "fps": 30,
            "ffmpeg_executable": str(executable.resolve()),
        },
    )

    assert len(calls) == 1
    argv, kwargs = calls[0]
    assert argv[0] == str(executable.resolve())
    assert argv[-1] == str(output)
    assert str(frames_dir / "frame-%04d.png") in argv
    assert argv[argv.index("-framerate") + 1] == "30"
    assert argv[argv.index("-c:v") + 1] == codec
    assert argv[argv.index("-pix_fmt") + 1] == "yuv420p"
    assert kwargs["shell"] is False
    assert "start_new_session" not in kwargs
    assert kwargs["stdin"] is subprocess.DEVNULL


def test_ffmpeg_encoding_rejects_untrusted_or_failed_executable(tmp_path, monkeypatch):
    frames_dir = tmp_path / "frames"
    frames_dir.mkdir()
    output = tmp_path / "movie.mp4"
    with pytest.raises(RuntimeError, match="executable absolute path"):
        pv_worker._encode_video(
            frames_dir,
            output,
            {"format": "mp4", "fps": 24, "ffmpeg_executable": "ffmpeg"},
        )

    executable = tmp_path / "ffmpeg"
    executable.write_text("#!/bin/sh\nexit 1\n")
    executable.chmod(0o700)
    monkeypatch.setattr(
        pv_worker.subprocess,
        "run",
        lambda argv, **_kwargs: subprocess.CompletedProcess(argv, 7, "", "codec missing"),
    )
    with pytest.raises(RuntimeError, match=r"ffmpeg failed \(7\): codec missing"):
        pv_worker._encode_video(
            frames_dir,
            output,
            {
                "format": "mp4",
                "fps": 24,
                "ffmpeg_executable": str(executable.resolve()),
            },
        )
