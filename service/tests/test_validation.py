import hashlib

import pytest
from fastapi.testclient import TestClient

from verdict_service.api.validation import MAX_REPORTED_ERRORS


@pytest.fixture
def client():
    from verdict_service.main import app

    return TestClient(app)


def edge(**overrides) -> dict:
    digest = hashlib.sha256(b"validation").hexdigest()
    return {
        "reviewerHash": digest,
        "productHash": digest,
        "starRating": 5,
        "weekBucket": 2800,
        "verified": True,
        "minhashSignature": [],
        **overrides,
    }


def test_a_refusal_never_repeats_what_was_sent(client):
    secret = "a reviewer name somebody pasted by mistake"
    response = client.post("/v1/graph/contribute", json={"edges": [edge(reviewerHash=secret)]})
    assert response.status_code == 422
    assert secret not in response.text
    assert response.json()["detail"][0]["loc"] == ["body", "edges", 0, "reviewerHash"]


def test_a_batch_that_is_wrong_everywhere_gets_a_short_answer(client):
    batch = {"edges": [edge(starRating=9, weekBucket=-1) for _ in range(500)]}
    response = client.post("/v1/graph/contribute", json=batch)
    assert response.status_code == 422
    assert len(response.json()["detail"]) == MAX_REPORTED_ERRORS


def test_a_long_field_name_is_cut_short_in_the_answer(client):
    response = client.post("/v1/graph/contribute", json={"edges": [edge(**{"x" * 10_000: 1})]})
    assert response.status_code == 422
    assert len(response.content) < 500


@pytest.mark.parametrize("extra", ["browserId", "receivedAt", "reviewText"])
def test_an_edge_carrying_anything_the_format_does_not_name_is_refused(client, extra):
    response = client.post("/v1/graph/contribute", json={"edges": [edge(**{extra: "x"})]})
    assert response.status_code == 422


def test_a_lookup_carrying_anything_beyond_its_prefixes_is_refused(client):
    prefixes = [f"{index:04x}" for index in range(32)]
    response = client.post("/v1/reputation/lookup", json={"prefixes": prefixes, "listing": "x"})
    assert response.status_code == 422


@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json"])
def test_the_service_does_not_describe_itself(client, path):
    assert client.get(path).status_code == 404
