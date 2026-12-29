"""Tests for HopTrace FastAPI health endpoint."""

from __future__ import annotations

from fastapi.testclient import TestClient

from api.main import app


def test_health_endpoint_returns_ok() -> None:
    with TestClient(app) as client:
        response = client.get("/api/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_stubbed_pipeline_routes_return_501() -> None:
    with TestClient(app) as client:
        assert client.post("/api/simulate").status_code == 501
        assert client.post("/api/analyze").status_code == 501
