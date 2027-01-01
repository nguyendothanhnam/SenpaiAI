import asyncio
import logging
from collections import Counter, defaultdict
from contextlib import asynccontextmanager
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, Path, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from fastapi.security import HTTPAuthorizationCredentials
from jose import JWTError
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from ..core.auth import get_current_active_user, get_current_user
from ..core.database import SessionLocal, get_db
from ..models.database import User
from ..services import room_matches as rooms


class RoomRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def bounded(request: Request):
            if request.method != "POST":
                return await handler(request)
            body = bytearray()
            async for chunk in request.stream():
                if len(body) + len(chunk) > 8192:
                    return JSONResponse({"detail": "invalid_answer"}, status_code=413)
                body.extend(chunk)
            request.state.room_received_at = rooms.now_utc()

            async def replay_body():
                return {"type": "http.request", "body": bytes(body), "more_body": False}

            return await handler(Request(request.scope, replay_body))

        return bounded


router = APIRouter(prefix="/minigames/rooms", tags=["minigame rooms"], route_class=RoomRoute)
logger = logging.getLogger(__name__)
Code = Annotated[str, Path(pattern=rooms.CODE_PATTERN)]
_listeners = defaultdict(set)
_sockets_by_ip = Counter()
_sockets_by_user = Counter()


def publish(code):
    for waiter in _listeners.get(code, ()):
        waiter.set()


@asynccontextmanager
async def listen(code):
    event = asyncio.Event()
    _listeners[code].add(event)
    try:
        yield event
    finally:
        _listeners[code].discard(event)
        if not _listeners[code]:
            del _listeners[code]


async def run_room_worker():
    while True:
        try:
            for code in await run_in_threadpool(rooms.sweep, SessionLocal):
                publish(code)
        except Exception:
            logger.exception("Room maintenance failed")
        await asyncio.sleep(.5)


class Command(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_id: UUID


class Create(Command):
    kind: Literal["create"]
    game: Literal["falling", "cipher", "shiritori", "memory", "missing", "workshop", "wordsearch", "battle"] = "falling"
    mode: Literal["reading", "meaning", "kana", "duel", "hiragana", "katakana"] | None = None
    difficulty: Literal["easy", "normal", "hard"] | None = None
    level: Literal["N5", "N4", "N3", "N2", "N1"] = "N5"
    rounds: int | None = Field(default=None, strict=True, ge=1, le=10)
    seconds: int | None = Field(default=None, strict=True, ge=5, le=120)
    max_players: int | None = Field(default=None, strict=True, ge=2, le=12)


class RoomCommand(Command):
    code: str = Field(pattern=rooms.CODE_PATTERN)


class Membership(RoomCommand):
    kind: Literal["join", "start", "leave", "close", "rematch"]


class Ready(RoomCommand):
    kind: Literal["ready"]
    ready: bool = Field(strict=True)


class Kick(RoomCommand):
    kind: Literal["kick"]
    seat: int = Field(strict=True, ge=1, le=2_147_483_647)


class Cell(BaseModel):
    model_config = ConfigDict(extra="forbid")
    row: int = Field(strict=True, ge=0, le=9)
    col: int = Field(strict=True, ge=0, le=9)


class Pair(BaseModel):
    model_config = ConfigDict(extra="forbid")
    word_id: str = Field(pattern=r"^[0-9a-f]{24}$")
    meaning_id: str = Field(pattern=r"^[0-9a-f]{24}$")


class Answer(RoomCommand):
    kind: Literal["answer"]
    round: int = Field(strict=True, ge=1, le=20)
    match: int | None = Field(default=None, strict=True, ge=1, le=2_147_483_647)
    option: int | None = Field(default=None, strict=True, ge=0, le=3)
    text: str | None = Field(default=None, min_length=1, max_length=40)
    sequence: list[Annotated[str, Field(min_length=1, max_length=1)]] | None = Field(default=None, min_length=2, max_length=11)
    cards: list[Annotated[int, Field(strict=True, ge=0, le=63)]] | None = Field(default=None, min_length=2, max_length=32)
    path: list[Cell] | None = Field(default=None, min_length=2, max_length=10)
    pair: Pair | None = None

    @model_validator(mode="after")
    def one_answer(self):
        if sum(value is not None for value in (self.option, self.text, self.sequence, self.cards, self.path, self.pair)) != 1:
            raise ValueError("Supply one answer")
        return self


def room_sessions():
    return SessionLocal


def run_write(db, user_id, body, address, received):
    command = body.model_dump(exclude={"request_id"}, exclude_none=True)
    result = rooms.write(db, user_id, str(body.request_id), command, address, received)
    if "status" in result or body.kind in ("leave", "close"):
        return result
    try:
        return {**result, "room": rooms.read(db, user_id, result["code"], heartbeat=False)}
    except HTTPException as error:
        if error.status_code != 404:
            raise
        return result


@router.post("/actions")
async def write(body: Annotated[Create | Membership | Ready | Kick | Answer, Body(discriminator="kind")], request: Request,
                user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    received = request.state.room_received_at
    address = request.client.host if request.client else "unknown"
    result = await run_in_threadpool(run_write, db, user.id, body, address, received)
    if code := result.get("code"):
        publish(code)
    if "status" in result:
        raise HTTPException(result["status"], detail=result["detail"])
    return JSONResponse({**result, "room": result.get("room")}, headers={"Cache-Control": "no-store"})


@router.get("/active")
def active_room(user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    return JSONResponse({"code": rooms.active_code(db, user.id)}, headers={"Cache-Control": "no-store"})


def read_session(sessions, user_id, code):
    with sessions() as db:
        return rooms.read(db, user_id, code)


@router.get("/{code}")
async def read(code: Code, since: int | None = Query(None, ge=0), wait: int = Query(0, ge=0, le=10),
               user: User = Depends(get_current_active_user), sessions=Depends(room_sessions)):
    async with listen(code) as event:
        snapshot = await run_in_threadpool(read_session, sessions, user.id, code)
        if wait and since is not None and snapshot.get("version") == since:
            try:
                await asyncio.wait_for(event.wait(), wait)
            except asyncio.TimeoutError:
                pass
            snapshot = await run_in_threadpool(read_session, sessions, user.id, code)
        if snapshot.get("version") is not None and snapshot.get("version") != since:
            publish(code)
    return JSONResponse(snapshot, headers={"Cache-Control": "no-store"})


def socket_user(sessions, token, code):
    with sessions() as db:
        user = get_current_active_user(get_current_user(HTTPAuthorizationCredentials(scheme="Bearer", credentials=token), db))
        return user.id, rooms.read(db, user.id, code)


def free_socket(counter, key):
    counter[key] -= 1
    if not counter[key]:
        del counter[key]


@router.websocket("/{code}/live")
async def live(socket: WebSocket, code: Code, sessions=Depends(room_sessions)):
    address = socket.client.host if socket.client else "unknown"
    if _sockets_by_ip[address] >= 24 or _sockets_by_ip.total() >= 128:
        await socket.close(1013)
        return
    _sockets_by_ip[address] += 1
    user_id, incoming = None, None
    try:
        await socket.accept()
        message = await asyncio.wait_for(socket.receive(), timeout=5)
        if message["type"] == "websocket.disconnect":
            return
        token = message.get("text")
        if not token or len(token) > 4096:
            await socket.close(1008)
            return
        async with listen(code) as event:
            uid, snapshot = await run_in_threadpool(socket_user, sessions, token, code)
            if _sockets_by_user[uid] >= 3:
                await socket.close(1013)
                return
            user_id = uid
            _sockets_by_user[uid] += 1
            incoming = asyncio.create_task(socket.receive())
            last = None
            heartbeat = False
            while True:
                version = snapshot.get("version")
                if last is None or version != last:
                    await socket.send_json(snapshot)
                    last = version
                elif heartbeat:
                    await socket.send_json({"kind": "heartbeat", "server_time_ms": snapshot["server_time_ms"]})
                waiting = asyncio.create_task(event.wait())
                try:
                    timeout = 1 if version is None else rooms.HEARTBEAT_SECONDS
                    done, _ = await asyncio.wait((waiting, incoming), timeout=timeout, return_when=asyncio.FIRST_COMPLETED)
                finally:
                    waiting.cancel()
                    await asyncio.gather(waiting, return_exceptions=True)
                if incoming in done:
                    if incoming.result()["type"] != "websocket.disconnect":
                        await socket.close(1008)
                    return
                heartbeat = not done
                event.clear()
                _, snapshot = await run_in_threadpool(socket_user, sessions, token, code)
    except (HTTPException, JWTError, asyncio.TimeoutError):
        await socket.close(1008)
    except (WebSocketDisconnect, OSError):
        return
    finally:
        if incoming:
            incoming.cancel()
            await asyncio.gather(incoming, return_exceptions=True)
        if user_id is not None:
            free_socket(_sockets_by_user, user_id)
        free_socket(_sockets_by_ip, address)
