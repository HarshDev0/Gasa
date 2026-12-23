"""Ephemeral, single-user ranker. No API snippets or player metrics enter the model."""
from collections import Counter
from datetime import datetime, timezone
from math import log1p
import re

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity


def labels(note):
    artist, genre = note.get("artist", ""), note.get("genre", "")
    return " ".join([artist, artist, artist, genre, genre, note.get("title", "")])


class Taste:
    def __init__(self, signals, seed=None, now=None):
        self.seed = seed
        self.notes = {r["video_id"]: r for r in signals["notes"]}
        self.likes = set(signals["likes"])
        self.saved = set(signals["saved"])
        self.library = self.likes | self.saved
        self.collections = {}
        for collection in signals.get("collections", []):
            for key in collection["tracks"]:
                self.collections.setdefault(key, []).append(collection["name"])
        choices = [x.strip() for x in signals["interests"] if x and x.strip()]
        self.artists = [x[7:] for x in choices if x.startswith("artist:")]
        self.interests = [re.sub(r"^(artist|genre):", "", x)[:80] for x in choices]
        self.plays, self.skips = Counter(), Counter()
        self.recent = set()
        self.avoid = set()
        self.enjoyed = []
        self.neighbors = Counter()
        previous = None
        now = now or datetime.now(timezone.utc)
        for i, event in enumerate(signals["history"]):
            key = event["video_id"]
            when = datetime.fromisoformat(event["played_at"].replace("Z", "+00:00"))
            days = max(0, (now - when).total_seconds() / 86400)
            # Only adjacent positive plays within a short session. No inferences
            # from API-provided channels, descriptions or listening durations.
            if previous and not event["skipped"] and abs((previous[1] - when).total_seconds()) < 1800:
                pair = {key, previous[0]}
                if seed in pair and len(pair) == 2:
                    self.neighbors[next(iter(pair - {seed}))] += 0.5 ** (days / 14)
            previous = None if event["skipped"] else (key, when)
            if i < 5 and days < 1:
                self.recent.add(key)
            if event["skipped"] and days < 3:
                self.avoid.add(key)
            elif not event["skipped"] and key not in self.enjoyed:
                self.enjoyed.append(key)
            counts = self.skips if event["skipped"] else self.plays
            counts[key] += 0.5 ** (days / 14)

    def affinity(self, key):
        return (2 * (key in self.likes) + (key in self.saved)
                + log1p(self.plays[key]) - 2 * log1p(self.skips[key]))

    def discovery_query(self, rotation=0, section="mix"):
        # Only user-written artist/genre choices become search terms.
        choices = []
        for key in sorted(self.notes, key=self.affinity, reverse=True):
            if key == self.seed or self.affinity(key) > 0:
                note = self.notes[key]
                value = note.get("artist") or note.get("genre")
                if value:
                    choices.append(value)
        seed = self.notes.get(self.seed, {})
        source = seed.get("artist") or seed.get("genre")
        pool = list(dict.fromkeys(self.interests + choices))
        if section == "artists":
            pool = self.artists or [n["artist"] for n in self.notes.values() if n.get("artist")] or pool
        if section == "discover" and len(pool) > 1:
            rotation += 1
        if source and not rotation and section in ("mix", "similar"):
            return source + " music"
        if self.seed and section in ("mix", "similar") and self.neighbors and not rotation:
            for neighbor, _ in self.neighbors.most_common():
                note = self.notes.get(neighbor, {})
                related = note.get("artist") or note.get("genre")
                if related:
                    return related + " music"
        if pool:
            return pool[rotation % len(pool)] + " music"
        return ["popular songs", "acoustic music", "instrumental music"][rotation % 3]

    def content(self, ids):
        def description(key):
            return labels(self.notes.get(key, {})) + " " + " ".join(self.collections.get(key, []))
        docs = [description(key) for key in ids]
        docs += [" ".join(self.interests), description(self.seed)]
        if not any(re.search(r"\w", d) for d in docs):
            return np.zeros(len(ids))
        matrix = TfidfVectorizer(token_pattern=r"(?u)\b\w+\b", ngram_range=(1, 2)).fit_transform(docs)
        weights = np.array([max(0, self.affinity(k)) for k in ids])
        weights /= max(1, weights.sum())
        profile = np.asarray(weights @ matrix[:-2]).reshape(1, -1)
        profile += matrix[-2].toarray() + 2 * matrix[-1].toarray()
        return cosine_similarity(matrix[:-2], profile).ravel()

    def rank(self, discovery_ids, limit, seen=(), section="mix", blocked=()):
        ids = list(dict.fromkeys([*discovery_ids, *self.notes, *sorted(self.likes),
                                  *sorted(self.saved), *self.plays, *self.skips]))
        if not ids:
            return []
        scores, artists, reasons = {}, {}, {}
        favorite = {a.casefold() for a in self.artists}
        seen = set(seen)
        seed_artist = self.notes.get(self.seed, {}).get("artist", "").strip().casefold()
        for key, similarity in zip(ids, self.content(ids)):
            if key == self.seed or key in self.avoid or key in blocked:
                continue
            artist = self.notes.get(key, {}).get("artist", "").strip().casefold()
            artists[key] = artist
            unknown = key not in self.plays and key not in self.library and key not in self.skips and key not in self.notes
            if section == "discover" and not unknown:
                continue
            if section == "artists" and key not in discovery_ids and artist not in favorite:
                continue
            scores[key] = (2.5 * similarity + 0.65 * self.affinity(key)
                           + 0.9 * (artist in favorite) + 0.7 * bool(artist and artist == seed_artist)
                           + min(2, 1.5 * log1p(self.neighbors[key]))
                           + 0.8 * unknown - 8 * (key in self.recent) - 3 * (key in seen))
            reasons[key] = ("Previously played together" if self.neighbors[key] else
                            "A favorite artist" if artist in favorite else
                            "Matches your labels, playlists or interests" if similarity > 0.1 else
                            "Liked by you" if key in self.likes else
                            "From your playlists" if key in self.saved else
                            "Explore something new" if unknown else "From your history")
        result, counts = [], Counter()
        for i in range(min(limit, len(scores))):
            # Reserve discovery slots even for users with many favorites.
            pool = [k for k in scores if k in discovery_ids and k not in self.recent and k not in seen
                    and k not in self.library and k not in self.plays and k not in self.skips]
            candidates = pool if pool and i % 4 == 2 else scores
            best = max(candidates, key=lambda k: scores[k] - 1.6 * counts[artists[k]])
            if artists[best]:
                counts[artists[best]] += 1
            result.append((best, reasons[best]))
            del scores[best]
        return result
