"""Regression coverage for numeric job parameter request validation."""

from __future__ import annotations

import pytest

from app.schemas import JobCreate


def _job_payload(kind: str, params: dict) -> dict:
    return {
        "project_id": "project-id",
        "kind": kind,
        "target_id": "dataset-id",
        "params": params,
    }


@pytest.mark.parametrize(
    ("kind", "params"),
    [
        ("render", {"width": None}),
        ("render", {"height": []}),
        ("render", {"width": True}),
        ("render", {"height": 240.5}),
        ("render", {"width": "320.5"}),
        ("stats", {"bins": None}),
        ("stats", {"bins": []}),
        ("stats", {"bins": False}),
        ("stats", {"bins": 8.5}),
        ("stats", {"bins": "8.5"}),
        ("movie", {"fps": None}),
        ("movie", {"fps": []}),
        ("movie", {"fps": False}),
        ("movie", {"fps": 23.5}),
        ("movie", {"fps": "23.5"}),
    ],
)
def test_invalid_integer_job_params_return_422(client, kind, params):
    response = client.post("/jobs", json=_job_payload(kind, params))

    assert response.status_code == 422
    assert "must be an integer" in response.text


@pytest.mark.parametrize(
    ("kind", "params", "expected"),
    [
        ("render", {"width": "320", "height": 240.0}, {"width": 320, "height": 240}),
        ("stats", {"bins": "8"}, {"bins": 8}),
        ("stats", {"bins": 8.0}, {"bins": 8}),
        (
            "movie",
            {"format": "mp4", "fps": "30", "width": 640.0, "height": 360},
            {"format": "mp4", "fps": 30, "width": 640, "height": 360},
        ),
    ],
)
def test_integer_like_job_params_are_normalized(kind, params, expected):
    job = JobCreate.model_validate(_job_payload(kind, params))

    assert job.params == expected


@pytest.mark.parametrize(
    ("params", "message"),
    [
        ({"format": None}, "format must be zip, mp4, or webm"),
        ({"format": "MP4"}, "format must be zip, mp4, or webm"),
        ({"format": "gif"}, "format must be zip, mp4, or webm"),
        ({"fps": 0}, "fps must be between 1 and 120"),
        ({"fps": 121}, "fps must be between 1 and 120"),
    ],
)
def test_invalid_movie_params_return_422(client, params, message):
    response = client.post("/jobs", json=_job_payload("movie", params))

    assert response.status_code == 422
    assert message in response.text


def test_movie_defaults_keep_legacy_zip_and_strip_client_executable():
    job = JobCreate.model_validate(
        _job_payload("movie", {"ffmpeg_executable": "/tmp/not-trusted"})
    )

    assert job.params == {
        "width": 1280,
        "height": 960,
        "format": "zip",
        "fps": 24,
    }


@pytest.mark.parametrize(
    ("params", "message"),
    [
        ({"filter": "resample"}, "dimensions must contain three integers"),
        (
            {"filter": "resample", "dimensions": [32, 32]},
            "dimensions must contain three integers",
        ),
        (
            {"filter": "resample", "dimensions": [32, True, 32]},
            "dimensions values must be an integer",
        ),
        (
            {"filter": "resample", "dimensions": [32, 4.5, 32]},
            "dimensions values must be an integer",
        ),
        (
            {"filter": "resample", "dimensions": [1, 32, 32]},
            "dimensions values must be between 2 and 512",
        ),
        (
            {"filter": "resample", "dimensions": [32, 32, 513]},
            "dimensions values must be between 2 and 512",
        ),
        (
            {"filter": "resample", "dimensions": [512, 512, 65]},
            "dimensions product must not exceed 16777216 samples",
        ),
        (
            {"filter": "decimate"},
            "target_reduction must be a finite number",
        ),
        (
            {"filter": "decimate", "target_reduction": "0.5"},
            "target_reduction must be a finite number",
        ),
        (
            {"filter": "decimate", "target_reduction": -0.01},
            "target_reduction must be greater than or equal to 0 and less than 1",
        ),
        (
            {"filter": "decimate", "target_reduction": 1},
            "target_reduction must be greater than or equal to 0 and less than 1",
        ),
        (
            {"filter": "warp_by_vector", "scale_factor": 1.0},
            "array is required",
        ),
        (
            {"filter": "warp_by_vector", "array": None, "scale_factor": 1.0},
            "array is required",
        ),
        (
            {"filter": "warp_by_vector", "array": 123, "scale_factor": 1.0},
            "array is required",
        ),
        (
            {"filter": "contour", "array": None, "value": 1.0},
            "array is required",
        ),
        (
            {"filter": "warp_by_vector", "array": "velocity", "association": 123, "scale_factor": 1.0},
            "association must be POINTS or CELLS",
        ),
        (
            {"filter": "warp_by_vector", "array": "velocity", "association": "FIELD", "scale_factor": 1.0},
            "association must be POINTS or CELLS",
        ),
        (
            {"filter": "warp_by_vector", "array": "velocity", "scale_factor": True},
            "scale_factor must be a finite number",
        ),
        (
            {"filter": "warp_by_vector", "array": "velocity", "scale_factor": 1_000_001},
            "scale_factor must be between",
        ),
    ],
)
def test_invalid_new_filter_params_return_422(client, params, message):
    response = client.post("/jobs", json=_job_payload("filter", params))

    assert response.status_code == 422
    assert message in response.text


@pytest.mark.parametrize(
    ("params", "expected"),
    [
        ({"filter": "CELL_TO_POINT"}, {"filter": "cell_to_point"}),
        (
            {"filter": "RESAMPLE", "dimensions": ["16", 24.0, 32]},
            {"filter": "resample", "dimensions": [16, 24, 32]},
        ),
        (
            {"filter": "resample", "dimensions": [256, 256, 256]},
            {"filter": "resample", "dimensions": [256, 256, 256]},
        ),
        (
            {"filter": "DECIMATE", "target_reduction": 0.5},
            {"filter": "decimate", "target_reduction": 0.5},
        ),
        (
            {
                "filter": "WARP_BY_VECTOR",
                "array": "velocity",
                "association": "points",
                "scale_factor": 2,
            },
            {
                "filter": "warp_by_vector",
                "array": "velocity",
                "association": "POINTS",
                "scale_factor": 2.0,
            },
        ),
    ],
)
def test_new_filter_params_are_normalized(params, expected):
    job = JobCreate.model_validate(_job_payload("filter", params))

    assert job.params == expected


def test_client_job_kind_is_an_openapi_enum():
    kind_schema = JobCreate.model_json_schema()["properties"]["kind"]

    assert kind_schema["enum"] == [
        "convert",
        "filter",
        "export",
        "render",
        "stats",
        "movie",
    ]


def test_warp_by_vector_validates_vector_array_metadata(client, data_dir):
    from conftest import wait_for_job

    project = client.post("/projects", json={"name": "warp-validation"}).json()
    with open(data_dir / "sample_surface.vtp", "rb") as source:
        dataset = client.post(
            f"/projects/{project['id']}/datasets",
            files={"file": ("sample_surface.vtp", source, "application/xml")},
        ).json()
    ingest = client.post(f"/datasets/{dataset['id']}/ingest").json()
    assert wait_for_job(client, ingest["id"])["status"] == "succeeded"

    # Scalar array (1 component) is rejected for warp_by_vector.
    bad_scalar = client.post(
        "/jobs",
        json={
            "project_id": project["id"],
            "kind": "filter",
            "target_id": dataset["id"],
            "params": {
                "filter": "warp_by_vector",
                "array": "temperature",
                "association": "POINTS",
                "scale_factor": 1.0,
            },
        },
    )
    assert bad_scalar.status_code == 422
    assert "3-component vector array" in bad_scalar.text

    # 3-component vector array (velocity) is accepted and creates a job.
    good_vector = client.post(
        "/jobs",
        json={
            "project_id": project["id"],
            "kind": "filter",
            "target_id": dataset["id"],
            "params": {
                "filter": "warp_by_vector",
                "array": "velocity",
                "association": "POINTS",
                "scale_factor": 1.5,
            },
        },
    )
    assert good_vector.status_code == 202
    assert good_vector.json()["params"]["filter"] == "warp_by_vector"

    # Malformed num_components: None in stored metadata must not cause HTTP 500.
    from app.db import SessionLocal
    from app.models import Dataset

    with SessionLocal() as db:
        stored = db.get(Dataset, dataset["id"])
        assert stored is not None
        stored.arrays = [
            {"name": "corrupt", "association": "point", "num_components": None},
            {"name": "boolcomp", "association": "point", "num_components": True},
        ]
        db.add(stored)
        db.commit()

    malformed = client.post(
        "/jobs",
        json={
            "project_id": project["id"],
            "kind": "filter",
            "target_id": dataset["id"],
            "params": {
                "filter": "warp_by_vector",
                "array": "corrupt",
                "association": "POINTS",
                "scale_factor": 1.0,
            },
        },
    )
    assert malformed.status_code == 422
