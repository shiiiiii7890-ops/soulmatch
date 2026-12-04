"""Private second admin. Configured ONLY through environment variables (DESK_PATH, DESK_EMAIL, DESK_PASSWORD) —
nothing about it is stored in the admins collection or exposed by the main admin's endpoints.
When the variables are missing, none of it is active and every entry stays in the main folder."""

import hashlib
import hmac
import os
import re
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import HTTPException, Request

from lib.db import db

COOKIE = "sm_desk"
TTL_HOURS = 12
ALL_GENDERS = ["Male", "Female", "Non-binary", "Other"]
DEFAULT_ROUTE = ["Female", "Non-binary", "Other"]  # everyone except Male goes to the second folder by default
_RESERVED = {"applications", "public", "auth", "admin", "gate"}
_SLUG = re.compile(r"^[A-Za-z0-9_-]{10,64}$")


def _env() -> tuple[str, str, str] | None:
    slug = os.environ.get("DESK_PATH", "").strip()
    email = os.environ.get("DESK_EMAIL", "").strip().lower()
    pw = os.environ.get("DESK_PASSWORD", "")
    if _SLUG.match(slug) and slug.lower() not in _RESERVED and email and pw:
        return slug, email, pw
    return None


def desk_slug() -> str | None:
    cfg = _env()
    return cfg[0] if cfg else None


def _h(s: str) -> bytes:
    return hashlib.sha256(s.encode()).digest()


def _secret() -> str:
    return hashlib.sha256((os.environ["JWT_SECRET"] + "|desk").encode()).hexdigest()  # never valid as a main-admin token


def check_login(email: str, password: str) -> bool:
    cfg = _env()
    if not cfg:
        return False
    ok_email = hmac.compare_digest(_h(email.strip().lower()), _h(cfg[1]))
    ok_pw = hmac.compare_digest(_h(password), _h(cfg[2]))
    return ok_email and ok_pw


def make_token() -> str:
    cfg = _env()
    exp = datetime.now(timezone.utc) + timedelta(hours=TTL_HOURS)
    # "pv" ties the token to the current password: changing DESK_PASSWORD logs every old session out.
    return jwt.encode({"role": "desk", "pv": _h(cfg[2]).hex()[:16], "exp": exp}, _secret(), algorithm="HS256")


async def require_desk(request: Request) -> None:
    cfg = _env()
    if not cfg:
        raise HTTPException(status_code=404, detail="Not Found")
    token = request.cookies.get(COOKIE)
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    try:
        payload = jwt.decode(token, _secret(), algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Session expired")
    if payload.get("role") != "desk" or payload.get("pv") != _h(cfg[2]).hex()[:16]:
        raise HTTPException(status_code=401, detail="Session expired")


# ---------- Which folder a new entry lands in ----------
async def get_routing() -> dict:
    doc = await db.settings.find_one({"id": "global"}, {"_id": 0, "desk_routing": 1}) or {}
    r = doc.get("desk_routing") or {}
    return {"enabled": bool(r.get("enabled", True)), "genders": [g for g in r.get("genders", DEFAULT_ROUTE) if g in ALL_GENDERS]}


async def target_collection(gender: str) -> str:
    if desk_slug() is None:
        return "applications"
    r = await get_routing()
    return "applications2" if r["enabled"] and gender in r["genders"] else "applications"
