import asyncio
from datetime import datetime, timezone, timedelta
from unittest import TestCase, IsolatedAsyncioTestCase
from unittest.mock import patch
import httpx

from .main import app, require_member, user_signals, _cache, recommend, videos, youtube_get
from .recommendations import Taste
from .recordings import distinct


def sample():
    return dict(interests=["jazz"], likes=["a"], saved=["c"], history=[], notes=[
        dict(video_id="a", artist="North", genre="jazz", title="Spring"),
        dict(video_id="b", artist="North", genre="jazz", title="Rain"),
        dict(video_id="c", artist="South", genre="rock", title="Light"),
    ])


class Ranking(TestCase):
    def test_alternate_uploads(self):
        rows = [
            {"id": "1", "title": "Gehra Hua (Official Video)", "artist": "Label"},
            {"id": "2", "title": "Gehra Hua | Lyrical | Film", "artist": "Uploader"},
            {"id": "3", "title": "Arijit Singh - GEHRA HUA (8K Audio)", "artist": "Arijit Singh - Topic"},
            {"id": "4", "title": "Gehra Hua (Live Remix)", "artist": "Another"},
            {"id": "5", "title": "Another Song | Lyrics", "artist": "Arijit Singh"},
            {"id": "5", "title": "changed", "artist": "Other"},
            {"id": "6", "title": "Film Name: Gehra Hua Full Song | credits", "artist": "Movie"},
            {"id": "7", "title": "Gehra Hua – LoFi Edit | 8D", "artist": "Uploader"},
            {"id": "8", "title": "More Songs | Gehra Hua Lyrics 2026", "artist": "Other"},
            {"id": "9", "title": "Gehra Hua Slowed + Reverb Edit", "artist": "DJ"},
            {"id": "10", "title": "Gehra Hua - DJ Example Remix", "artist": "DJ"},
        ]
        self.assertEqual([x["id"] for x in distinct(rows)], ["1", "5"])
        self.assertEqual([x["id"] for x in distinct(rows, rows[:1])], ["5"])
        self.assertEqual([x["id"] for x in distinct(rows, [rows[-1]])], ["5"])
        self.assertEqual(len(list(distinct([
            {"id": "1", "title": "Same Artist - Different Song", "artist": "Same Artist"},
            {"id": "2", "title": "Same Artist - Another Song", "artist": "Same Artist"},
        ]))), 2)
        self.assertEqual(len(list(distinct([
            {"id": "1", "title": "North - Same Name", "artist": "North"},
            {"id": "2", "title": "South - Same Name", "artist": "South"},
        ]))), 2)

    def test_separate_profiles_and_exposure(self):
        first = Taste(dict(sample(), interests=["artist:North"]))
        second = Taste(dict(sample(), interests=["artist:South"]))
        self.assertEqual(first.discovery_query(section="artists"), "North music")
        self.assertEqual(second.discovery_query(section="artists"), "South music")
        self.assertEqual(first.rank(["new", "other"], 2, ["new"], "discover")[0][0], "other")
        self.assertNotIn("artist:", second.discovery_query())

    def test_content_and_seed(self):
        taste = Taste(sample(), "a")
        self.assertGreater(taste.content(["b", "c"])[0], taste.content(["b", "c"])[1])
        result = [k for k, _ in taste.rank(["fresh"], 4)]
        self.assertEqual(result[0], "b")
        self.assertNotIn("a", result)
        self.assertIn("fresh", result)
        self.assertEqual(taste.discovery_query(), "North music")

    def test_cold(self):
        data = {k: [] for k in sample()}
        self.assertEqual(Taste(data).rank(["one", "one", "two"], 8)[0][0], "one")
        data["interests"] = ["funk"]
        self.assertEqual(Taste(data).discovery_query(), "funk music")

    def test_behavior(self):
        data = sample()
        now = datetime.now(timezone.utc)
        data["history"] = [
            dict(video_id=k, played_at=(now - timedelta(days=days)).isoformat(), skipped=skip)
            for k, days, skip in [("a", 0, True), ("x", 2, False), ("x", 2, False), ("y", 30, False)]
        ]
        taste = Taste(data, now=now)
        self.assertGreater(taste.affinity("x"), taste.affinity("y"))
        self.assertLess(taste.affinity("a"), 2)
        self.assertNotEqual(taste.rank(["new"], 1)[0][0], "a")


class Recommendations(IsolatedAsyncioTestCase):
    async def test_one_upstream_search(self):
        with patch.dict("os.environ", YOUTUBE_API_KEY="test"), patch("backend.main.httpx.AsyncClient") as factory:
            get = factory.return_value.__aenter__.return_value.get
            get.return_value = httpx.Response(200, json={"items": []}, request=httpx.Request("GET", "https://test"))
            await asyncio.gather(*(youtube_get("search", {"q": "same"}) for _ in range(4)))
            self.assertEqual(get.await_count, 1)
        _cache.clear()

    async def test_recent_and_queued_recordings_are_excluded(self):
        data = {k: [] for k in sample()}
        data["history"] = [dict(video_id="a", played_at=datetime.now(timezone.utc).isoformat(), skipped=False)]
        rows = [{"id": "a", "title": "Recent Track"}, {"id": "b", "title": "Queued Track"},
                {"id": "c", "title": "Recent Track (8K)"}, {"id": "d", "title": "Queued Track Slowed"},
                {"id": "e", "title": "Fresh Track"}]
        with patch("backend.main.youtube_search", return_value=rows):
            result = await recommend(data, None, 8, 0, exclude=["b"])
            self.assertEqual([r["id"] for r in result["results"]], ["e"])

    async def test_seed_variants_and_legacy_order(self):
        rows = [
            {"id": "one", "title": "Gehra Hua | Lyrical", "artist": "Label"},
            {"id": "two", "title": "Gehra Hua Full Video Song", "artist": "Other"},
            {"id": "three", "title": "Different song", "artist": "Label"},
            {"id": "four", "title": "Gehra Hua (Live)", "artist": "Other"},
        ]
        data = {k: [] for k in sample()}
        with patch("backend.main.video_details", return_value=rows), patch("backend.main.youtube_search", return_value=rows):
            result = await recommend(data, "two", 8, 0)
            self.assertEqual([r["id"] for r in result["results"]], ["three"])
            legacy = await videos("one,two,three,four", prefer="four")
            self.assertEqual([r["id"] for r in legacy["results"]], ["three", "four"])

    async def test_recent_private_order_no_search(self):
        data = {k: [] for k in sample()}
        data["history"] = [dict(video_id=k, played_at=datetime.now(timezone.utc).isoformat(),
                                skipped=k == "skip") for k in ["skip", "a", "b", "a"]]
        with patch("backend.main.youtube_search") as search, patch("backend.main.video_details",
                return_value=[{"id": "b"}, {"id": "a"}]):
            result = await recommend(data, None, 8, 0, "recent")
            self.assertEqual([r["id"] for r in result["results"]], ["a", "b"])
            search.assert_not_called()

    async def test_routes(self):
        app.dependency_overrides[require_member] = lambda: "u1"
        app.dependency_overrides[user_signals] = sample
        self.addCleanup(app.dependency_overrides.clear)
        self.addCleanup(_cache.clear)
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            with patch("backend.main.youtube_search", return_value=[{"id": "fresh"}]), \
                    patch("backend.main.video_details", return_value=[{"id": k} for k in "abc"]):
                for path in ("for-you", "similar/a", "up-next?video_id=a"):
                    r = await client.get("/api/recommendations/" + path)
                    self.assertEqual(r.status_code, 200)
                    self.assertIn("no-store", r.headers["cache-control"])
                    self.assertTrue(r.json()["results"][0]["reason"])
                    if path != "for-you":
                        self.assertNotIn("a", [s["id"] for s in r.json()["results"]])
            with patch.dict("os.environ", YOUTUBE_API_KEY="test"), patch("backend.main.httpx.AsyncClient") as factory:
                get = factory.return_value.__aenter__.return_value.get
                get.return_value = httpx.Response(403)
                self.assertEqual((await client.get("/api/search?q=quota")).status_code, 429)
                get.return_value = httpx.Response(200, json={"items": []}, request=httpx.Request("GET", "https://test"))
                for _ in range(2):
                    self.assertEqual((await client.get("/api/search?q=quota")).status_code, 200)
                self.assertEqual(get.call_count, 2)
