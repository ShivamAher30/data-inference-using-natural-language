import io
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image

from api_server import app
from workspaces import workspaces


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.key = self.client.post("/api/workspace").json()["key"]
        self.headers = {"X-Workspace": self.key}

    def tearDown(self):
        workspaces.pop(self.key, None)
        self.client.close()

    def saved(self):
        return self.client.get("/api/workspace", headers=self.headers).json()

    def test_demo_chat_answers_use_active_rows_and_persist(self):
        sample = b"region ,complaint_id,first_response_hours,is_sla_breached\nA,1,2,No\nA,2,4,Yes\nB,3,9,Yes\n"
        self.client.post("/api/upload", headers=self.headers, files={"file": ("cases.csv", sample)}).raise_for_status()
        questions = ["Which region received the most complaints?",
                     "Where did customers wait longest for a first reply, on average?",
                     "Which region missed its service target on the largest share of complaints?"]
        for query, leader in zip(questions, ["A", "B", "B"]):
            result = self.client.post("/api/query", headers=self.headers, json={"query": query}).json()
            self.assertEqual(result["chart_data"][0]["name"], leader)
        self.assertEqual(len(self.saved()["messages"]), 6)

    def test_correlation_heatmap_handles_missing_values_and_constant_columns(self):
        csv = b"cost, score, fixed\n1, 4, 9\n2,  , 9\n3, 2, 9\n4, 1, 9\n"
        self.client.post("/api/upload", headers=self.headers, files={"file": ("sample.csv", csv)}).raise_for_status()
        profile = self.client.get("/api/dataset-profile", headers=self.headers).json()
        chart = next(s for s in profile["suggestions"] if s["chart_type"] == "heatmap")
        for endpoint, request in [("render-chart", {"suggestion_id": chart["id"]}),
                                  ("generate-chart", {"query": "Plot a correlation heatmap"}),
                                  ("query", {"query": "Correlation heatmap"})]:
            with self.subTest(endpoint=endpoint):
                response = self.client.post("/api/" + endpoint, json=request, headers=self.headers)
                response.raise_for_status()
                result = response.json()
                self.assertEqual(result["chart_type"], "heatmap")
                cells = {(c["x"], c["y"]): c["value"] for c in result["chart_data"]}
                self.assertEqual(len(cells), 9)
                self.assertEqual(cells["cost", "score"], -1)
                self.assertIsNone(cells["fixed", "cost"])

    def test_sample_columns_and_date_aggregation_for_explorer(self):
        dataset = (
            b"date,channel,amount\n"
            b"2025-01-05,Online,10\n2025-01-05,Store,30\n"
            b"2025-01-20,Online,5\n2025-01-20,Store,9\n"
            b"2025-01-20,Online,2\n2025-01-20,Store,4\n"
            b"2025-01-20,Store,2\n2025-01-20,Store,2\n"
        )
        upload = self.client.post("/api/upload", headers=self.headers, files={"file": ("sales.csv", dataset)})
        schema = upload.json()["schema"]
        self.assertEqual(schema["date_columns"], ["date"])
        self.assertEqual(schema["categorical_columns"], ["channel"])
        profile = self.client.get("/api/dataset-profile", headers=self.headers).json()
        trend = next(chart for chart in profile["suggestions"] if chart["chart_type"] == "line")
        averages = self.client.post("/api/render-chart", headers=self.headers,
                                    json={"suggestion_id": trend["id"], "aggregation": "mean"})
        self.assertEqual(averages.json()["chart_data"], [
            {"name": "2025-01-05", "value": 20.0}, {"name": "2025-01-20", "value": 4.0},
        ])

    def test_full_conversation_survives_dataset_replacement(self):
        answer = {"response": "Two groups", "intent": "structured", "chart_type": "bar",
                  "chart_data": [{"group": "A", "count": 2}], "chart_keys": ["count"],
                  "table_data": {"columns": ["group"]}, "trust_layer": {"intent": "structured"},
                  "cached": True}
        with patch("api_server._answer_query", return_value=answer):
            for _ in range(2):
                self.client.post("/api/query", headers=self.headers, json={"query": "Count groups"})
        self.client.post("/api/upload", headers=self.headers, files={"file": ("new.csv", b"a,b\n1,2\n")})
        saved = self.saved()
        self.assertEqual(saved["upload"]["filename"], "new.csv")
        self.assertEqual(len(saved["messages"]), 4)
        self.assertEqual(saved["messages"][-1]["table_data"], answer["table_data"])
        self.assertEqual(saved["messages"][-1]["chart_data"], answer["chart_data"])
        self.assertTrue(saved["messages"][-1]["cached"])
        self.client.post("/api/clear", headers=self.headers)
        self.assertEqual(self.saved()["messages"], [])

    def test_image_resume_isolation_and_close(self):
        buf = io.BytesIO()
        Image.new("L", (13, 17), 40).save(buf, format="PNG")
        url = "/api/workspace/image"
        initial = self.client.post(url, headers=self.headers, files={"file": ("scan.png", buf.getvalue())}).json()["scan"]
        self.client.post(url, headers=self.headers, data={"version": initial["version"], "query": "invert"})
        restored = self.saved()
        self.assertEqual(restored["scan"]["original"], initial["result"]["preview"])
        self.assertEqual(restored["scan"]["result"]["statistics"]["mean"], 215)
        version = restored["scan"]["version"]
        stale = self.client.post(url, headers=self.headers, data={"version": initial["version"], "query": "reset"})
        self.assertEqual(stale.status_code, 409)
        other = self.client.post("/api/workspace").json()["key"]
        self.addCleanup(workspaces.pop, other, None)
        self.assertIsNone(self.client.get("/api/workspace", headers={"X-Workspace": other}).json()["scan"])
        self.client.delete(url, headers=self.headers, params={"version": version})
        self.assertIsNone(self.saved()["scan"])
        self.assertEqual([e["query"] for e in self.saved()["imageLog"]], ["Opened image", "invert"])

    def test_new_process_registry_rejects_previous_key(self):
        with patch("workspaces.workspaces", {}):
            self.assertEqual(self.client.get("/api/workspace", headers=self.headers).status_code, 410)
            self.assertEqual(self.client.post("/api/query", headers=self.headers, json={"query": "hello"}).status_code, 410)
            fresh = self.client.post("/api/workspace").json()
            self.assertNotEqual(fresh["key"], self.key)
            self.assertEqual(fresh["messages"], [])
            self.assertEqual(fresh["imageLog"], [])
