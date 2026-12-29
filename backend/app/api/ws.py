"""WebSocket endpoint for real-time CHIMERA X telemetry and state updates."""

from __future__ import annotations

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

router = APIRouter()


@router.websocket("/ws/telemetry")
async def telemetry_websocket(websocket: WebSocket) -> None:
    hub = websocket.app.state.hub
    await hub.register_ws(websocket)
    try:
        while True:
            # Keep connection alive; ignore client pings or respond with snapshot
            msg = await websocket.receive_text()
            if msg.strip().lower() == "ping":
                await websocket.send_text('{"type":"pong"}')
    except WebSocketDisconnect:
        hub.unregister_ws(websocket)
    except Exception:
        hub.unregister_ws(websocket)
