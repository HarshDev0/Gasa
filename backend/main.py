from fastapi import Depends, FastAPI, HTTPException, Query, Response
from dotenv import load_dotenv
from pathlib import Path
from time import monotonic
from fastapi.middleware.cors import CORSMiddleware
from datetime import timedelta
from pydantic import TypeAdapter
import httpx
import asyncio
import os
from typing import Literal

if __package__:
    from .auth import require_member, user_signals
    from .recommendations import Taste
    from .recordings import distinct, recording, words
else:
    from auth import require_member, user_signals
    from recommendations import Taste
    from recordings import distinct, recording, words

ENV_FILE = Path(__file__).resolve().with_name(".env")
REQUIRED = ("YOUTUBE_API_KEY", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY")
inherited = {name for name in REQUIRED if name in os.environ}
load_dotenv(ENV_FILE)
for name in REQUIRED:
    source = "process" if name in inherited else "backend/.env"
    status = "configured" if os.getenv(name, "").strip() else "missing or blank"
    print(f"{name}: {status} ({source})")
app = FastAPI(title="GASA Music Player API", dependencies=[Depends(require_member)])

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- Category definitions ---
CATEGORIES = [
    {"id": "classic", "name": "Classic",      "query": "classic rock hits",      "color": "#1a1a1a"},
    {"id": "90s",     "name": "90's",          "query": "90s pop hits",            "color": "#1a1a1a"},
    {"id": "new",     "name": "New",           "query": "new music hits",          "color": "#1a1a1a"},
    {"id": "instrumental", "name": "Instrumental", "query": "instrumental music",  "color": "#1a1a1a"},
    {"id": "hiphop",  "name": "Hip Hop",       "query": "hip hop hits",            "color": "#1a1a1a"},
    {"id": "chill",   "name": "Chill",         "query": "chill lofi music",        "color": "#1a1a1a"},
]

CATEGORY_MAP = {c["id"]: c for c in CATEGORIES}


parse_duration = TypeAdapter(timedelta).validate_python


# Display metadata only. Keep at most 256 API responses for ten minutes.
_cache = {}
_inflight = {}


async def youtube_get(resource, params):
    key = os.getenv("YOUTUBE_API_KEY", "").strip()
    if not key:
        raise HTTPException(503, "YouTube search is not configured")
    cache_key = (resource, tuple(params.items()))
    now = monotonic()
    for expired in [k for k, (expiry, _) in _cache.items() if expiry <= now]:
        del _cache[expired]
    if cache_key in _cache:
        return _cache[cache_key][1]
    # Concurrent Home and queue requests often need exactly the same search.
    if cache_key not in _inflight:
        task = asyncio.create_task(_fetch_youtube(resource, params, key, cache_key))
        _inflight[cache_key] = task
        task.add_done_callback(lambda _: _inflight.pop(cache_key, None))
    return await asyncio.shield(_inflight[cache_key])


async def _fetch_youtube(resource, params, key, cache_key):
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.get(
                "https://www.googleapis.com/youtube/v3/" + resource,
                params=params, headers={"X-Goog-Api-Key": key},
            )
            if response.status_code in (403, 429):
                raise HTTPException(429, "YouTube quota or access limit reached")
            response.raise_for_status()
            items = response.json()["items"]
    except (httpx.HTTPError, ValueError, KeyError):
        raise HTTPException(502, "YouTube request unavailable") from None
    if len(_cache) >= 256:
        _cache.pop(next(iter(_cache)))
    expiry = monotonic() + 600
    _cache[cache_key] = (expiry, items)

    def expire():
        if _cache.get(cache_key, (None,))[0] == expiry:
            _cache.pop(cache_key, None)
    asyncio.get_running_loop().call_later(600, expire)
    return items


async def youtube_search(query: str, limit: int):
    items = await youtube_get("search", {
        "part": "id", "type": "video", "q": query,
        "videoEmbeddable": "true", "videoSyndicated": "true",
        "maxResults": min(limit, 50),
    })
    ids = [row["id"]["videoId"] for row in items if row.get("id", {}).get("videoId")]
    return await video_details(ids)


async def video_details(ids):
    if not ids:
        return []
    items = await youtube_get("videos", {
        "id": ",".join(ids), "part": "snippet,contentDetails,status",
    })
    videos = {video["id"]: video for video in items}
    tracks = []
    for video_id in dict.fromkeys(ids):
        item = videos.get(video_id)
        if not item or not item["status"]["embeddable"]:
            continue
        snippet = item["snippet"]
        images = snippet.get("thumbnails", {})
        image = images.get("high") or images.get("medium") or images.get("default") or {}
        tracks.append({
            "id": video_id,
            "title": snippet["title"],
            "artist": snippet["channelTitle"],
            "thumbnail": image.get("url"),
            "duration": int(parse_duration(item["contentDetails"]["duration"]).total_seconds()),
        })
    return tracks


@app.get("/api/videos")
async def videos(ids: str = Query(pattern=r"^[A-Za-z0-9_-]{11}(,[A-Za-z0-9_-]{11}){0,199}$"),
                 prefer: str | None = None):
    keys = ids.split(",")
    rows = []
    for start in range(0, len(keys), 50):
        rows.extend(await video_details(keys[start:start + 50]))
    if prefer:
        # Old automatic queues had no occurrence index. Keep the selected upload
        # as the representative without changing the order of surviving songs.
        keep = {r["id"] for r in distinct(sorted(rows, key=lambda r: r["id"] != prefer))}
        rows = [r for r in rows if r["id"] in keep]
    return {"results": rows}


@app.get("/api/search")
async def search(q: str = Query(min_length=1), limit: int = Query(8, ge=1, le=50)):
    return {"results": await youtube_search(q, limit)}


@app.get("/api/categories")
async def categories():
    return {"categories": CATEGORIES}


@app.get("/api/category/{category_id}")
async def category_songs(category_id: str, limit: int = Query(8, ge=1, le=50)):
    """Return songs for a given category pill."""
    cat = CATEGORY_MAP.get(category_id)
    if not cat:
        raise HTTPException(status_code=404, detail="Category not found")
    results = await youtube_search(cat["query"], limit)
    return {"results": results, "category": cat}


async def recommend(signals, seed, limit, rotation, section="mix", exclude=(), seen=()):
    taste = Taste(signals, seed)
    blocked = set(exclude) | taste.avoid
    if seed:
        blocked.add(seed)
    if section != "recent":
        blocked.update(taste.recent)
    fresh = []
    display = {}
    if section != "recent":
        topic = taste.discovery_query(rotation, section)
        if seed and not rotation and section in ("mix", "similar") and taste.artists and not taste.notes.get(seed):
            # Match only explicitly saved choices. Never send an uploader name or
            # a video title back as a search term.
            source = await video_details([seed])
            if source:
                row = source[0]
                display[seed] = row
                credit = " " + words(row.get("title", "") + " " + row.get("artist", "")) + " "
                for choice in taste.artists:
                    if " " + words(choice) + " " in credit:
                        topic = choice + " music"
                        break
        try:
            fresh = await youtube_search(topic, 32)
            # Include another saved interest without issuing one search per track.
            if section in ("mix", "similar") and len(taste.interests) > 1:
                alternate = taste.discovery_query(rotation + 1, section)
                if alternate != topic:
                    second = await youtube_search(alternate, 32)
                    for index, row in enumerate(second[:10]):
                        fresh.insert(3 * index + 2, row)
        except HTTPException as exc:
            if exc.status_code not in (429, 502) or not (fresh or taste.library or taste.notes or taste.plays):
                raise
    display.update({track["id"]: track for track in fresh})
    if section == "recent":
        ranking = [(k, "Recently played") for k in taste.enjoyed if k not in blocked]
    else:
        ranking = await asyncio.to_thread(taste.rank, [t["id"] for t in fresh], 50, seen, section, blocked)
    # Resolve only a bounded set of display rows. Filter the current recording,
    # queue and recent skips before filling slots, including alternate uploads.
    needed = list(dict.fromkeys([*sorted(blocked), *(k for k, _ in ranking[:50])]))
    missing = [key for key in needed if key not in display]
    for start in range(0, len(missing), 50):
        batch = missing[start:start + 50]
        try:
            display.update({t["id"]: t for t in await video_details(batch)})
        except HTTPException:
            if not display or blocked.intersection(batch):
                raise
            break
    candidates = [dict(display[k], reason=reason) for k, reason in ranking
                  if k in display and k not in blocked]
    excluded = [display[k] for k in blocked if k in display]
    rows = list(distinct(candidates, excluded, taste.notes))
    if section == "recent":
        return {"results": rows[:limit]}
    # A presentation pass spaces adjacent credits. Never treat a channel as
    # reliable genre information or persist the comparison keys.
    result, counts = [], {}
    while rows and len(result) < limit:
        def priority(index):
            item = rows[index]
            artist = recording(item, taste.notes.get(item["id"]))[1]
            return index + 4 * counts.get(artist, 0)
        row = rows.pop(min(range(len(rows)), key=priority))
        artist = recording(row, taste.notes.get(row["id"]))[1]
        if artist:
            counts[artist] = counts.get(artist, 0) + 1
        result.append(row)
    return {"results": result}


@app.get("/api/upnext", deprecated=True)
async def legacy_upnext(response: Response, seed_id: str | None = None,
                        limit: int = Query(8, ge=1, le=20), signals: dict = Depends(user_signals)):
    response.headers["Cache-Control"] = "private, no-store"
    return await recommend(signals, seed_id, limit, 0)


@app.get("/api/recommendations/for-you")
@app.get("/api/recommendations/up-next")
@app.get("/api/recommendations/similar/{video_id}")
async def recommendations(
    response: Response, video_id: str | None = None,
    limit: int = Query(8, ge=1, le=20), rotation: int = Query(0, ge=0),
    section: Literal["mix", "artists", "recent", "similar", "discover"] = "mix",
    exclude: str = Query("", pattern=r"^([A-Za-z0-9_-]{11}(,[A-Za-z0-9_-]{11}){0,199})?$"),
    seen: str = Query("", pattern=r"^([A-Za-z0-9_-]{11}(,[A-Za-z0-9_-]{11}){0,49})?$"),
    signals: dict = Depends(user_signals),
):
    response.headers["Cache-Control"] = "private, no-store"
    return await recommend(signals, video_id, limit, rotation, section,
                           exclude.split(",") if exclude else (), seen.split(",") if seen else ())


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
    app,
    host="0.0.0.0",
    port=int(os.environ.get("PORT", 8000))
)
