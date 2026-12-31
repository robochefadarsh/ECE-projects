"""CHIMERA X — Virtual 8051 AI Security System Backend (FastAPI)."""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from app.api.virtual_routes import router as virtual_router
from app.virtual_hub import VirtualChimeraHub

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    hub = VirtualChimeraHub()
    hub.start_background_loop(asyncio.get_running_loop())
    app.state.vhub = hub
    logging.getLogger("chimera_x").info(
        "CHIMERA X started in VIRTUAL 8051 — SIMULATION MODE (local YuNet+SFace ready=%s).",
        hub.engine.ready,
    )
    yield
    await hub.stop_background_loop()
    hub.physical.disconnect()
    logging.getLogger("chimera_x").info("CHIMERA X virtual backend stopped.")


app = FastAPI(
    title="CHIMERA X — Virtual 8051 AI Security System",
    description=(
        "End-to-end virtual prototype featuring an emulated Nuvoton W78E052D (8051), "
        "HC-SR04 ultrasonic simulator, 16x2 LCD, active buzzer, laptop webcam integration, "
        "local YuNet+SFace face recognition, 4-person registry, and SQLite visitor logs."
    ),
    version="2.0.0-virtual",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(virtual_router)


@app.websocket("/ws/telemetry")
async def virtual_ws(websocket: WebSocket) -> None:
    hub: VirtualChimeraHub = websocket.app.state.vhub
    await hub.register_ws(websocket)
    try:
        while True:
            msg = await websocket.receive_text()
            if msg.strip().lower() == "ping":
                await websocket.send_text('{"type":"pong"}')
    except WebSocketDisconnect:
        hub.unregister_ws(websocket)
    except Exception:
        hub.unregister_ws(websocket)
