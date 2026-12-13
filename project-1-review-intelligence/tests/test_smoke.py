import importlib
import io
import sys
from pathlib import Path

import pandas as pd
from fastapi.testclient import TestClient
from openpyxl import load_workbook

PROJECT_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_ROOT))


def get_client(tmp_path, monkeypatch):
    module = importlib.import_module("app.main")
    monkeypatch.setattr(module, "DB", str(tmp_path / "test_reviews.sqlite3"))
    monkeypatch.setattr(module, "MODE", "demo")
    return module, TestClient(module.app)


def test_health_and_primary_flow(tmp_path, monkeypatch):
    module, client = get_client(tmp_path, monkeypatch)

    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    response = client.post(
        "/api/analyze",
        json={
            "business_name": "Test Cafe",
            "category": "restaurant",
            "review_text": "Great food and friendly staff, but slow service.",
            "rating": 3,
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["business_name"] == "Test Cafe"
    assert body["overall_sentiment"] == "Mixed"
    assert body["review_id"]

    assert client.get("/api/reviews").status_code == 200
    assert client.get("/export").status_code == 200


def test_rejects_empty_review(tmp_path, monkeypatch):
    _, client = get_client(tmp_path, monkeypatch)
    response = client.post("/api/analyze", json={"review_text": ""})
    assert response.status_code == 400


def test_healthcare_attribute_sentiment_and_evidence(tmp_path, monkeypatch):
    module, _ = get_client(tmp_path, monkeypatch)

    result = module.analyze(
        "Doctor explained the treatment clearly, but appointment waiting was slow.",
        "healthcare",
        "Care Plus",
    )
    attributes = {item["name"]: item for item in result["attributes"]}

    assert result["overall_sentiment"] == "Mixed"
    assert attributes["Doctor Expertise"]["sentiment"] == "Positive"
    assert attributes["Waiting Time"]["sentiment"] == "Negative"
    assert "explained the treatment clearly" in attributes["Doctor Expertise"]["evidence"]
    assert "waiting was slow" in attributes["Waiting Time"]["evidence"]


def test_coffee_is_detected_as_food_quality(tmp_path, monkeypatch):
    module, _ = get_client(tmp_path, monkeypatch)

    result = module.analyze(
        "The coffee was excellent and the staff were very friendly.",
        "restaurant",
        "Blue Bean Cafe",
    )
    attributes = {item["name"]: item for item in result["attributes"]}

    assert result["overall_sentiment"] == "Positive"
    assert attributes["Food Quality"]["sentiment"] == "Positive"
    assert attributes["Staff Behaviour"]["sentiment"] == "Positive"
    assert "coffee was excellent" in attributes["Food Quality"]["evidence"].lower()


def test_mixed_restaurant_attributes_are_separated(tmp_path, monkeypatch):
    module, _ = get_client(tmp_path, monkeypatch)

    result = module.analyze(
        "The coffee was excellent and the staff were very friendly. "
        "However, the waiting time was too long and the prices were expensive.",
        "restaurant",
        "Blue Bean Cafe",
    )
    attributes = {item["name"]: item for item in result["attributes"]}

    assert result["overall_sentiment"] == "Mixed"
    assert attributes["Staff Behaviour"]["sentiment"] == "Positive"
    assert attributes["Waiting Time"]["sentiment"] == "Negative"
    assert attributes["Pricing"]["sentiment"] == "Negative"


def test_bulk_csv_upload_preserves_fields_and_analyzes_rows(tmp_path, monkeypatch):
    _, client = get_client(tmp_path, monkeypatch)

    csv_data = (
        "review_id,business_name,category,review_text,rating\n"
        "R-1001,Blue Bean Cafe,restaurant,"
        '"The coffee was excellent and staff were friendly, but the waiting time was too long.",4\n'
        "R-1002,Care Plus,healthcare,"
        '"Doctor explained the treatment clearly, but appointment waiting was slow.",3\n'
    )

    response = client.post(
        "/api/upload",
        files={"file": ("sample_reviews.csv", csv_data.encode("utf-8"), "text/csv")},
    )
    assert response.status_code == 200

    body = response.json()
    assert body["processed"] == 2
    first, second = body["results"]

    assert first["review_id"] == "R-1001"
    assert first["business_name"] == "Blue Bean Cafe"
    assert first["category"] == "restaurant"
    assert first["rating"] == 4

    assert second["review_id"] == "R-1002"
    assert second["business_name"] == "Care Plus"
    assert second["category"] == "healthcare"


def test_bulk_upload_accepts_spaced_headers(tmp_path, monkeypatch):
    _, client = get_client(tmp_path, monkeypatch)

    csv_data = (
        "Review ID,Business Name,Category,Review Text,Rating\n"
        'R-2001,Harbor Stay,hotel,"The room was clean and comfortable.",5\n'
    )
    response = client.post(
        "/api/upload",
        files={"file": ("spaced_headers.csv", csv_data.encode("utf-8"), "text/csv")},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["processed"] == 1
    assert body["results"][0]["review_id"] == "R-2001"
    assert body["results"][0]["business_name"] == "Harbor Stay"


def test_bulk_upload_rejects_missing_review_text_column(tmp_path, monkeypatch):
    _, client = get_client(tmp_path, monkeypatch)

    csv_data = "review_id,business_name,rating\nR-3001,Test Cafe,4\n"
    response = client.post(
        "/api/upload",
        files={"file": ("missing_text.csv", csv_data.encode("utf-8"), "text/csv")},
    )

    assert response.status_code == 400
    assert "Review Text" in response.json()["detail"]


def test_export_contains_both_worksheets_and_saved_review(tmp_path, monkeypatch):
    _, client = get_client(tmp_path, monkeypatch)

    created = client.post(
        "/api/analyze",
        json={
            "review_id": "R-4001",
            "business_name": "Export Cafe",
            "category": "restaurant",
            "review_text": "The coffee was excellent and the staff were friendly.",
            "rating": 5,
        },
    )
    assert created.status_code == 200

    exported = client.get("/export")
    assert exported.status_code == 200
    assert "spreadsheetml" in exported.headers["content-type"]

    workbook = load_workbook(io.BytesIO(exported.content), read_only=True)
    assert workbook.sheetnames == ["Review Summary", "Attribute-Level Sentiment"]

    summary_rows = list(workbook["Review Summary"].values)
    assert any(row[0] == "R-4001" and row[1] == "Export Cafe" for row in summary_rows[1:])

    attribute_rows = list(workbook["Attribute-Level Sentiment"].values)
    assert any(row[0] == "R-4001" and row[2] == "Food Quality" for row in attribute_rows[1:])
    workbook.close()


def test_upload_rejects_unsupported_file_type(tmp_path, monkeypatch):
    _, client = get_client(tmp_path, monkeypatch)

    response = client.post(
        "/api/upload",
        files={"file": ("notes.txt", b"not a spreadsheet", "text/plain")},
    )
    assert response.status_code == 400
