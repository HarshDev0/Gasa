import os

import httpx
from fastapi import Request
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer


async def require_member(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(HTTPBearer(auto_error=False)),
):
    if not credentials:
        raise HTTPException(401, "Sign in required")
    url = os.getenv("SUPABASE_URL", "").rstrip("/")
    key = os.getenv("SUPABASE_PUBLISHABLE_KEY")
    if not url or not key:
        raise HTTPException(503, "Membership checks are not configured")

    # PostgREST verifies the access token. RLS exposes only the caller's profile.
    try:
        async with httpx.AsyncClient(timeout=8) as client:
            response = await client.get(
                f"{url}/rest/v1/profiles",
                params={"select": "id", "limit": 1},
                headers={"apikey": key, "Authorization": f"Bearer {credentials.credentials}"},
            )
            if response.status_code in (401, 403):
                raise HTTPException(401, "Invalid session")
            response.raise_for_status()
            rows = response.json()
            if not isinstance(rows, list) or not rows or not rows[0].get("id"):
                raise HTTPException(403, "Membership required")
            request.state.member_headers = {"apikey": key, "Authorization": f"Bearer {credentials.credentials}"}
            return rows[0]["id"]
    except (httpx.HTTPError, ValueError, AttributeError):
        raise HTTPException(503, "Membership check unavailable") from None


async def user_signals(request: Request, member: str = Depends(require_member)):
    # Reuse the authenticated request, including RLS. The RPC accepts no user ID.
    url = os.environ["SUPABASE_URL"].rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=8) as client:
            response = await client.post(f"{url}/rest/v1/rpc/gasa_signals",
                                         headers=request.state.member_headers, json={})
            response.raise_for_status()
            data = response.json()
            if not isinstance(data, dict):
                raise ValueError
            return data
    except (httpx.HTTPError, ValueError):
        raise HTTPException(503, "Personalization unavailable. Check the library migrations.") from None
