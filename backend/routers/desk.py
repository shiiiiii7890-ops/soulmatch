"""Endpoints of the private second admin. Mounted only when DESK_* env vars are set (see server.py);
otherwise this module adds nothing and every URL below simply 404s."""

import csv
import hmac
import io

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from pymongo.errors import DuplicateKeyError

from lib.db import db
from lib.desk import COOKIE, TTL_HOURS, ALL_GENDERS, check_login, desk_slug, get_routing, make_token, require_desk
from lib.ratelimit import rate_limit
from lib.service import now_iso, to_model
from models.schemas import Application, AdminOut, EndRoundIn, EndRoundOut, LoginIn, OkOut, PaymentReview, RoutingCfg, ShiftIn, ShiftOut
from routers.admin import EXPORT_COLS, filter_args

# Probe used by the frontend to learn whether a URL segment is the private panel. Slug never ships in the JS bundle.
gate = APIRouter()


@gate.get("/gate/{segment}", response_model=OkOut, dependencies=[rate_limit("gate", 30, 600)])
async def gate_probe(segment: str):
    slug = desk_slug()
    if not slug or not hmac.compare_digest(segment.encode(), slug.encode()):
        raise HTTPException(status_code=404, detail="Not Found")
    return OkOut()


def build_router(slug: str) -> APIRouter:
    router = APIRouter(prefix=f"/{slug}")
    cookie_path = f"/api/{slug}"  # the browser sends this cookie to these URLs only, never to the main admin's

    @router.post("/login", response_model=AdminOut, dependencies=[rate_limit("desk-login", 6, 900)])
    async def login(body: LoginIn, request: Request, response: Response):
        if not check_login(body.email, body.password):
            raise HTTPException(status_code=401, detail="Invalid email or password")
        secure = request.headers.get("x-forwarded-proto", request.url.scheme) == "https"
        response.set_cookie(COOKIE, make_token(), httponly=True, samesite="lax", secure=secure, max_age=TTL_HOURS * 3600, path=cookie_path)
        return AdminOut(id="desk", email=body.email.lower(), name="Desk")

    @router.post("/logout", response_model=OkOut)
    async def logout(response: Response):
        response.delete_cookie(COOKIE, path=cookie_path)
        return OkOut()

    auth = [Depends(require_desk)]

    @router.get("/me", response_model=AdminOut, dependencies=auth)
    async def me():
        return AdminOut(id="desk", email="", name="Desk")

    # ----- Entries (second folder) -----
    async def _list(f: dict) -> list[Application]:
        docs = await db.applications2.find(f, {"_id": 0}).sort("created_at", -1).to_list(5000)
        return [to_model(d, {}) for d in docs]

    @router.get("/entries", response_model=list[Application], dependencies=auth)
    async def list_entries(f: dict = Depends(filter_args)):
        return await _list(f)

    @router.get("/entries/export", dependencies=auth)
    async def export_entries(f: dict = Depends(filter_args)):
        out = io.StringIO()
        w = csv.writer(out)
        w.writerow([h for h, _ in EXPORT_COLS])
        for a in await _list(f):
            d = a.model_dump()
            d["payment_status"], d["utr"] = a.payment.status, a.payment.utr
            w.writerow([", ".join(d[k]) if isinstance(d[k], list) else d[k] for _, k in EXPORT_COLS])
        return StreamingResponse(iter([out.getvalue()]), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="entries-2.csv"'})

    async def _get(app_id: str) -> dict:
        doc = await db.applications2.find_one({"id": app_id}, {"_id": 0})
        if not doc:
            raise HTTPException(status_code=404, detail="Entry not found")
        return doc

    @router.post("/entries/shift", response_model=ShiftOut, dependencies=auth)
    async def shift(body: ShiftIn):
        """Move entries to the main admin's folder. They show up there like any other entry."""
        moved = 0
        for eid in dict.fromkeys(body.ids):
            doc = await db.applications2.find_one({"id": eid}, {"_id": 0})
            if not doc:
                continue
            try:
                await db.applications.insert_one(dict(doc))
            except DuplicateKeyError:
                pass  # already there; still clear it from this folder
            await db.applications2.delete_one({"id": eid})
            moved += 1
        return ShiftOut(moved=moved)

    @router.get("/entries/{app_id}", response_model=Application, dependencies=auth)
    async def get_entry(app_id: str):
        return to_model(await _get(app_id), {})

    @router.delete("/entries/{app_id}", response_model=OkOut, dependencies=auth)
    async def delete_entry(app_id: str):
        doc = await _get(app_id)
        await db.files.delete_many({"id": {"$in": [x for x in (doc.get("photo_id"), doc["payment"].get("screenshot_id")) if x]}})
        await db.applications2.delete_one({"id": app_id})
        return OkOut(message="Entry deleted")

    @router.post("/entries/{app_id}/payment", response_model=Application, dependencies=auth)
    async def review_payment(app_id: str, body: PaymentReview):
        await _get(app_id)
        await db.applications2.update_one({"id": app_id}, {"$set": {
            "payment.status": body.status, "payment.note": body.note, "payment.reviewed_at": now_iso(),
        }})
        return to_model(await _get(app_id), {})

    @router.get("/files/{file_id}", dependencies=auth)
    async def get_file(file_id: str):
        doc = await db.files.find_one({"id": file_id, "kind": {"$in": ["photo", "payment"]}})
        owner = doc.get("owner") if doc else None
        if not owner or not await db.applications2.find_one({"id": owner}, {"_id": 0, "id": 1}):
            raise HTTPException(status_code=404, detail="File not found")
        return Response(bytes(doc["data"]), media_type=doc["content_type"], headers={"Cache-Control": "private, max-age=3600"})

    # ----- Which entries land here -----
    @router.get("/routing", response_model=RoutingCfg, dependencies=auth)
    async def read_routing():
        return RoutingCfg(**await get_routing())

    @router.put("/routing", response_model=RoutingCfg, dependencies=auth)
    async def write_routing(body: RoutingCfg):
        genders = [g for g in ALL_GENDERS if g in body.genders]
        await db.settings.update_one({"id": "global"}, {"$set": {"desk_routing": {"enabled": body.enabled, "genders": genders}}}, upsert=True)
        return RoutingCfg(**await get_routing())

    @router.post("/end-round", response_model=EndRoundOut, dependencies=auth)
    async def end_round(body: EndRoundIn):
        """Permanently deletes every entry in this folder together with its photo and payment screenshot."""
        ids = [d["id"] async for d in db.applications2.find({}, {"_id": 0, "id": 1})]
        entries = await db.applications2.delete_many({})
        files = await db.files.delete_many({"owner": {"$in": ids}})
        return EndRoundOut(deleted_entries=entries.deleted_count, deleted_files=files.deleted_count)

    return router
