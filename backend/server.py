import asyncio
from contextlib import asynccontextmanager, suppress
from fastapi import FastAPI, APIRouter
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
import os
import logging
from pathlib import Path


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
from lib.db import client, db, ensure_indexes  # noqa: E402
from lib.auth import ensure_admin  # noqa: E402
from lib.desk import desk_slug  # noqa: E402
from routers import admin, auth, desk, public  # noqa: E402


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.index_task = asyncio.create_task(ensure_indexes())  # background: a big index build must not block boot
    await ensure_admin()
    yield
    app.state.index_task.cancel()  # stop a build still running before its client closes
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()


# No /docs, /redoc or /openapi.json: they would list every route, including any private ones.
app = FastAPI(lifespan=lifespan, title="SoulMatch API", docs_url=None, redoc_url=None, openapi_url=None)

api_router = APIRouter(prefix="/api")


@api_router.get("/")
async def root():
    return {"message": "SoulMatch API"}


api_router.include_router(public.router)
api_router.include_router(auth.router)
api_router.include_router(admin.router)
api_router.include_router(desk.gate)
_slug = desk_slug()
if _slug:  # private second admin: only exists when its env vars are set
    api_router.include_router(desk.build_router(_slug))

# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)
