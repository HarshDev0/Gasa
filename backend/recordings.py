"""Request-local presentation filters. Never persist comparison keys or feed them to ML."""
import re
import unicodedata


def words(text):
    text = unicodedata.normalize("NFKC", text).casefold()
    return " ".join("".join(c if c.isalnum() or unicodedata.category(c).startswith("M")
                           else " " for c in text).split())


def performer(text):
    return re.sub(r"\s*(?:vevo|official|topic)$", "", words(text)).strip()


VERSION = re.compile(
    r"\b(?:official|full (?:video |audio |lyrical )?song|full video|full audio|music video|video song|audio song|lyrical|lyrics?|"
    r"visuali[sz]er|audio|video|hd|uhd|[248]k|1080p|remastered|alternate version|"
    r"remix|reprise|live version|slowed|reverb|sped up|version|8d|visualizer|"
    r"full lyrical video|lyric video|music video|song promo)\b", re.I)


def recording(track, note=None):
    note = note or {}
    artist = performer(note.get("artist") or track.get("artist", ""))
    title = note.get("title") or track.get("title", "")
    title = re.sub(r"\([^)]*\)|\[[^]]*\]", " ", title)
    title = re.sub(r"^(?:official |full )?(?:video|audio|lyrical|lyrics?)\s*[:|\-]\s*", "", title, flags=re.I)
    parts = re.split(r"\s*[|:•]\s*|\s+[-–—]\s+", title)
    # Trim decorated version suffixes before removing individual keywords,
    # including named remixes and slowed + reverb uploads.
    fields = []
    for index, part in enumerate(parts):
        text = words(part)
        if index and re.fullmatch(r"(?:dj .+|.+ edit) remix", text):
            continue
        text = re.sub(r"\s+(?:slowed|sped up|remix|reverb)\b.*$", "", text)
        fields.append(" ".join(VERSION.sub(" ", text).split()))
    fields = [f for f in fields if f]
    if not fields:
        return "", artist, False
    explicit = bool(note.get("artist"))
    if len(fields) > 1 and fields[0] == artist:
        fields.pop(0)
        explicit = True
    elif len(fields) > 1 and fields[1] == artist:
        explicit = True
    elif len(fields) > 1 and re.search(r"\s[-–—]\s", title.split("|")[0]):
        # Common artist - title format on third-party uploads.
        if not VERSION.search(parts[0]) and not VERSION.search(parts[1]):
            artist = fields.pop(0)
    name = re.sub(r"\s+(?:live|feat|ft|featuring|from|song|cover|lo fi|lofi|unplugged|mashup)\b.*$", "", fields[0]).strip()
    return name, artist, explicit


def same_recording(left, right):
    title, artist, explicit = left
    name, other, known = right
    if not title or title != name:
        return False
    if artist and artist == other:
        return True
    # Channel titles often identify a label or uploader. Avoid merging ambiguous
    # single-word titles or two songs explicitly credited to different artists.
    return len(title.split()) > 1 and not (explicit and known)


def embedded_title(info, other, text):
    # A distributor may put a film, edition or credits before/after the title.
    # Require a complete phrase, not an artist prefix or a lone common word.
    title, artist, explicit = info
    if len(title.split()) < 2 or title == artist:
        return False
    if explicit and other[2] and artist != other[1] and title == other[0]:
        return False
    return f" {title} " in f" {text} "


def distinct(rows, excluded=(), notes=None):
    notes = notes or {}
    seen, compared = set(), []
    # A clean standalone upload can disambiguate two differently decorated
    # versions. Only use multi-word titles followed by a separator or version
    # marker, never a repeated channel/artist credit from an artist-first title.
    anchors = set()
    for row in [*excluded, *rows]:
        title, artist, explicit = recording(row, notes.get(row["id"]))
        if (not explicit and len(title.split()) >= 2 and title != artist
                and words(row.get("title", "")).startswith(title)):
            anchors.add(title)
    for group, emit in ((excluded, False), (rows, True)):
        for row in group:
            key = row["id"]
            if key in seen:
                continue
            seen.add(key)
            info = recording(row, notes.get(key))
            text = words(row.get("title", ""))
            aliases = {a for a in anchors if f" {a} " in f" {text} "}
            if emit and any(same_recording(info, prior)
                            or embedded_title(info, prior, previous)
                            or embedded_title(prior, info, text)
                            or (aliases & other_aliases and not (
                                info[0] == prior[0] and info[2] and prior[2] and info[1] != prior[1]))
                            for prior, previous, other_aliases in compared):
                continue
            compared.append((info, text, aliases))
            if emit:
                yield row
