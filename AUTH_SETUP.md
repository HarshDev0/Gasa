# Gasa for friends

## Existing Gasa installation

If your project already has the library and recommendation migrations, **run only step 3**. In the Supabase Dashboard open your Gasa project → SQL Editor → New query. Run each missing file in its own query in order, waiting for success between them.

1. [202612220003_library.sql](supabase/migrations/202612220003_library.sql) adds preferences and private library tables.
2. [202612220004_recommendations.sql](supabase/migrations/202612220004_recommendations.sql) adds the read-only recommendation function. It uses caller permissions and takes no user ID.
3. [202612220005_queue_position.sql](supabase/migrations/202612220005_queue_position.sql) allows repeated queue entries and stores the zero-based position. It leaves existing rows, playlist uniqueness and RLS intact.

These three files can be rerun. They do not delete existing playlists, users or profile names. If the project is new, follow section 1 first and then run all three. Do not paste credentials into SQL.

Verify in SQL Editor with

```sql
select to_regprocedure('public.gasa_signals()');
select current_position from public.playback_queue limit 0;
select relname, relrowsecurity from pg_class
where relnamespace = 'public'::regnamespace
  and relname in ('profiles','favorites','playlists','listens','playback_queue','track_notes');
```

Expect one function and six tables with RLS enabled. Use a signed-in browser to test personal results. The SQL Editor normally runs with administrator privileges.

## 1. Set up Supabase

1. Use a dedicated [Supabase project](https://supabase.com/dashboard). In SQL Editor run [the username migration](supabase/migrations/202612220002_usernames.sql) once. This works on a fresh project or one with the earlier membership migration. Skip the older file if installing manually. The migration creates profiles for all existing Auth users, so check the Users list first. Existing accounts keep their passwords and receive a username like `user_1234abcd`. You can change those names in Table Editor under profiles. Old invite records stay private and unused.
2. In Authentication enable email/password. Set the minimum password length to 8 or more. Leave anonymous signup and other providers disabled. Enable **Allow new users to sign up** while friends create accounts. **Anyone with the app or project URL and public key can register during this window.** There is no automatic user limit.
3. If Confirm email is on, set the Site URL and allowed redirect URL to `http://localhost:5173/` under Authentication > URL Configuration. Set up [SMTP](https://supabase.com/docs/guides/auth/auth-smtp) for delivery to friends outside your project team. If confirmation is off, users can sign in immediately without proving email ownership.
4. Enable the Data API for the public schema. Copy the project URL and publishable key from Connect or Project Settings > API Keys.

## 2. Fill in the local environment files

Edit [frontend/.env.local](frontend/.env.local). Keep the existing API URL in frontend/.env.

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
VITE_API_URL=http://localhost:8000
```

Edit [backend/.env](backend/.env). Use the same project and publishable key.

```dotenv
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
YOUTUBE_API_KEY=REPLACE_WITH_YOUR_ROTATED_KEY
```

For a fresh checkout copy each directory's .env.example if the corresponding local file is missing. Never put passwords, secret keys, service-role keys or the YouTube key in Vite variables. This setup requires no privileged Supabase key. Restart both processes after changes. PowerShell environment variables override the files, so close old terminals if they contain stale keys.

## 3. Start locally

Use Python 3.11 or newer with uv, and Node 22 or 24 with npm. Enable YouTube Data API v3 for the backend API key. With both environment files populated, run this from the project root in PowerShell.

```powershell
uv run --no-project --with-requirements backend/requirements.txt uvicorn backend.main:app --reload
```

The server reads backend/.env relative to main.py. Startup prints only the source and presence of each setting. A process value, even a blank one, takes precedence. Check the file is named .env rather than .env.txt or .env.example. If startup reports a stale process value, remove it for this terminal with `Remove-Item Env:YOUTUBE_API_KEY -ErrorAction SilentlyContinue` and restart. No manual assignment is required. A 401 from a music route without a session is expected. A 429 can mean a YouTube quota or key restriction.

Alternatively, start the same server from the backend directory. Use only one backend command.

```powershell
cd backend
uv run --no-project --with-requirements requirements.txt uvicorn main:app --reload
```

In a second terminal from the project root run

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Open [registration](http://localhost:5173/register) and enter a unique username (3 to 24 letters A-Z, digits or underscores, case-insensitive), email and password. Confirm the email if prompted. Use email and password for [login](http://localhost:5173/login). The profile icon shows the username and logout button.

## 4. Close signup after everyone joins

In Supabase Dashboard open Authentication > Sign In / Providers and turn off **Allow new users to sign up**. Save the change. Keep email/password enabled for existing accounts. The [Supabase signup setting](https://supabase.com/docs/guides/auth/general-configuration) enforces this directly. The registration link stays visible and the form explains when registration is closed. Re-enable signup briefly to add another friend. Review Authentication > Users for unexpected accounts before closing registration.

## 5. Verify

From the project root run

```powershell
npm.cmd --prefix frontend test
npm.cmd --prefix frontend run build
uv run --no-project --with-requirements backend/requirements.txt python -m unittest backend.test_main backend.test_recommendations -v
cd frontend
node tests/browser.mjs
```

The SQL tests use embedded PostgreSQL with simulated Auth roles and users. React and FastAPI tests mock external services. For a live check, verify /account redirects to login in a private window. Create an account, refresh, search and play a track, then open and close the account panel. Log out and verify protected routes require login. After closing registration, verify a new signup fails and existing accounts can still log in.

The protected routes require an authenticated user's own profile. FastAPI forwards the access token to Supabase's Data API for each music request. [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security) limits results to that profile. Deleting the profile blocks subsequent music requests. Logout ends the local session. Previously issued access tokens can remain valid until expiration.

The browser check needs installed Chrome and available port 5189. It uses an isolated browser, test accounts, simulated APIs and a simulated player. It does not modify a Supabase project.

## 6. Use and verify your library

- In the account panel set an avatar (initials or emoji) and username. Search the local Artists and Genres lists, use the arrow keys and Enter or click a result. You can add custom artists and remove chips. Save up to 20 choices. New choices use artist: and genre: prefixes in the existing interests array. Older untyped choices are still used for discovery. To mark a legacy choice as an artist, remove it and select it again.
- Search and select a song. The heart toggles a favorite. The plus opens Playlists. Create or choose a list, then use Add current song. Rename it, move a track, or remove a track. Check the order after reload.
- My Library shows likes and the last 12 distinct tracks. History shows the latest 200 play events with local timestamps. Clear history deletes all of that user's events. The database keeps older events until cleared. Search history is disabled.
- Queue and Up next share the same order. Select a search result to seed an automatic queue, or use the plus beside a search result to append that exact upload, even a repeat. Add suggestions requests up to eight additional songs. Selecting a saved playlist keeps its order. Legacy queues without a position are filtered in memory on restore with the selected upload preferred. The next queue edit saves the new order. A queue holds up to 200 entries and a playlist holds up to 200 distinct videos. Concurrent edits from multiple devices use the last saved order.
- Verify isolation with a second account. Check that the first account's songs, playlists, suggestions and queue do not carry over. To delete all personal library rows as an administrator, delete the Auth account only on the owner's explicit request. Foreign keys cascade from the user to their profile and library.

## 7. What drives recommendations

Made for You combines library and discovery tracks. Based on Your Artists prioritizes saved artist choices. Recently Enjoyed uses non-skipped history. Similar Music uses the current song when available. Discover Something New excludes familiar tracks. General categories remain under Browse music. The authenticated endpoints are `/api/recommendations/for-you`, `/api/recommendations/up-next?video_id=VIDEO_ID` and `/api/recommendations/similar/VIDEO_ID`. Personalized responses are private and uncached. The last 40 suggestions are downweighted for the current signed-in app session. Manual Next skips are excluded from new suggestions for three days within the available history.

Use Playlists → Label this song to enter your own artist, genre or title labels. Model inputs are personal descriptions, playlist names, interests and Gasa actions including adjacent positive plays. An empty profile starts with a general music search. Artist and genre interests and user-entered discovery terms are sent to YouTube as search terms. The presentation filter temporarily compares titles and credits, ignores common version markers and matches explicitly saved artist choices. These heuristics can miss variants or group unrelated songs, especially when a channel is a label. They do not establish genre, artist identity or audio similarity.

The CPU ranker builds a temporary scikit-learn TF-IDF profile, compares cosine similarities, weights favorites, playlist membership and repeated plays, and decays listening signals with a 14-day half-life. It penalizes recent repeats and explicit Next actions after playback starts, limits repeated labeled artists and reserves exploration slots. Native player transitions, errors and automatic advances do not count as skips. Explicit Next is a weak preference signal. Recommendations are Gasa's own, with no claim about YouTube analytics or audio characteristics.

The model never trains on YouTube API snippets, thumbnails, channel data, playback duration or audio. Gasa stores personal video references and user-authored data in Supabase. Display details are fetched via videos.list in batches of 50 and the server holds at most 256 API responses for ten minutes in memory. No API metadata, embeddings or trained model are persisted. Search calls use quota. Private or non-embeddable videos can become unavailable.

Before wider use review [YouTube developer policies, especially III.E](https://developers.google.com/youtube/terms/developer-policies) and [player requirements](https://developers.google.com/youtube/terms/required-minimum-functionality). No independent compliance audit or scheduled revalidation of inactive users' saved references has been performed. Account owners should be told what is saved and how to clear it.
