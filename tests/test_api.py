import unittest

from fastapi.testclient import TestClient

from app import app


class ReaderTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.client.__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.client.__exit__(None, None, None)

    def test_health(self):
        r = self.client.get("/api/health")
        self.assertEqual(r.json()["passages"], 9891)
        self.assertEqual(r.headers["cache-control"], "no-store")

    def test_invalid(self):
        for payload in [
            {},
            {"claim": "   "},
            {"claim": "a" * 421},
            {"claim": "a", "label": "SUPPORTS"},
            {"claim": "abc", "exclude": [-1]},
            {"claim": "abc", "exclude": [True]},
        ]:
            self.assertEqual(
                self.client.post("/api/verify", json=payload).status_code, 422
            )
        self.assertEqual(
            self.client.post("/api/verify", json={"claim": "x" * 8192}).status_code, 413
        )
        self.assertEqual(
            self.client.post("/api/verify", content="test").status_code, 415
        )
        self.assertEqual(
            self.client.post(
                "/api/verify",
                json={"claim": "x"},
                headers={"Sec-Fetch-Site": "cross-site"},
            ).status_code,
            403,
        )
        with app.state.reader.gate:
            self.assertEqual(
                self.client.post("/api/verify", json={"claim": "x"}).status_code, 429
            )

    def test_verification_and_removal(self):
        payload = {"claim": "Oscar Isaac acted in Twilight."}
        r = self.client.post("/api/verify", json=payload)
        self.assertEqual(r.status_code, 200)
        raw = r.json()
        self.assertEqual(len(raw["passages"]), 3)
        self.assertEqual(raw["citation_id"], raw["passages"][0]["id"])
        self.assertAlmostEqual(sum(raw["scores"].values()), 1.0)
        payload["exclude"] = [raw["citation_id"]]
        retry = self.client.post("/api/verify", json=payload).json()
        self.assertNotIn(raw["citation_id"], [a["id"] for a in retry["passages"]])
