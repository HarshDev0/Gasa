import os
import unittest
from unittest.mock import patch

import httpx

from backend.main import app, require_member, user_signals


def youtube_response(url, *, params, headers):
    assert headers["X-Goog-Api-Key"] == "mock-key"
    if url.endswith("/search"):
        assert params["videoEmbeddable"] == "true"
        items = [{"id": {"videoId": i}} for i in "abc"]
    else:
        assert url.endswith("/videos") and params["id"] == "a,b,c"
        items = [
            {
                "id": i,
                "status": {"embeddable": i != "c"},
                "snippet": {"title": "Song " + i, "channelTitle": "Artist"},
                "contentDetails": {"duration": "PT1H2M3S"},
            }
            for i in "cba"
        ]
    return httpx.Response(200, request=httpx.Request("GET", url), json={"items": items})


class SearchTests(unittest.IsolatedAsyncioTestCase):
    @patch.dict(os.environ, SUPABASE_URL="https://example.invalid",
                SUPABASE_PUBLISHABLE_KEY="sb_publishable_mock")
    async def test_membership(self):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            for path in ("categories", "category/classic", "search?q=x", "upnext"):
                self.assertEqual((await client.get("/api/" + path)).status_code, 401)
            with patch("backend.auth.httpx.AsyncClient") as factory:
                get = factory.return_value.__aenter__.return_value.get
                for status, rows, expected in (
                    (401, {}, 401), (200, [], 403), (500, {}, 503), (200, [{"id": "member"}], 200)
                ):
                    get.return_value = httpx.Response(
                        status, json=rows, request=httpx.Request("GET", "https://example.invalid")
                    )
                    response = await client.get(
                        "/api/categories", headers={"Authorization": "Bearer test-token"}
                    )
                    self.assertEqual(response.status_code, expected)
                    self.assertEqual(get.call_args.kwargs["headers"]["Authorization"], "Bearer test-token")

    @patch.dict(os.environ, YOUTUBE_API_KEY="mock-key")
    async def test_routes(self):
        app.dependency_overrides[require_member] = lambda: "member"
        app.dependency_overrides[user_signals] = lambda: dict(
            likes=[], saved=[], interests=[], history=[], notes=[])
        self.addCleanup(app.dependency_overrides.clear)
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            with patch("backend.main.httpx.AsyncClient") as factory:
                get = factory.return_value.__aenter__.return_value.get
                get.side_effect = youtube_response
                for path in ("search?q=x", "category/classic", "upnext?seed_id=a&seed_artist=y&seed_title=x"):
                    response = await client.get("/api/" + path)
                    self.assertEqual(response.status_code, 200)
                    self.assertNotIn("mock-key", response.text)
                    tracks = response.json()["results"]
                    self.assertEqual(tracks[0]["duration"], 3723)
                    expected = ["b"] if path.startswith("upnext") else ["a", "b"]
                    self.assertEqual([t["id"] for t in tracks], expected)

                get.side_effect = httpx.ReadTimeout("mock-key")
                response = await client.get("/api/search?q=timeout")
                self.assertEqual(response.status_code, 502)
                self.assertNotIn("mock-key", response.text)
                os.environ["YOUTUBE_API_KEY"] = ""
                for path, status in (("search?q=x", 503), ("stream/id", 404), ("search?q=x&limit=51", 422)):
                    self.assertEqual((await client.get("/api/" + path)).status_code, status)
