# CHIMERA X — Virtual 8051 AI Security & Surveillance System

An end-to-end **Virtual 8051 + Local AI Face Recognition** security monitoring prototype built for college ECE/embedded-systems demonstration, designed with a clean **Hardware Abstraction Layer (HAL)** for future integration with a physical **Nuvoton W78E052D (8051)** trainer kit.

## Key Features

- **Interchangeable Dual Hardware Modes** (top-header toggle):
  - **`SIMULATED` Mode** — Virtual Nuvoton W78E052D (8051), virtual HC-SR04 slider/presets/auto-sweep (`Echo µs / 58`), virtual 16×2 LCD, virtual 5V active buzzer (Web Audio API), and 8-scenario Test Lab.
  - **`ACTUAL` Mode** — Connects to a physical **W78E052D (MC8051)** via PySerial USB-to-Serial (JSON / KV / CSV UART parser), mirrors physical LCD/buzzer state, stays honestly `DISCONNECTED` when unplugged, and supports optional **ESP32-CAM (`RHYX V21-45`)** URL configuration. Virtual simulation controls are automatically locked (`409 Conflict`) in `ACTUAL` mode.
- **Virtual Nuvoton W78E052D (8051) Controller** (`VIRTUAL 8051 — SIMULATION MODE`): authoritative security state machine (`SAFE`, `WARNING`, `DANGER`, `SENSOR_ERROR`), virtual `P0–P3` port states, cycle counter, and configurable policies.
- **Virtual HC-SR04 Ultrasonic Sensor**: implements `Distance (cm) = Echo time (µs) / 58`, `2–400 cm` manual slider, quick presets, random/auto sweep, and timeout/disconnect handling (never coerces fault to `0 cm`).
- **Virtual 16×2 LCD & 5V Active Buzzer**: authentic HD44780-style backlit matrix + Web Audio API beep synthesizer driven strictly by the Virtual 8051 output.
- **Built-in Laptop Webcam + Local CPU AI Face Recognition**: OpenCV Zoo **YuNet + SFace** (128-D cosine similarity, multi-face support, blur/size quality rejection, ambiguity margin guard, **zero cloud uploads**).
- **Authorised Identity Registry & Visitor Logs**: multi-photo enrolment with explicit consent confirmation, cooldown-deduplicated SQLite logging, snapshot review modal, CSV export, and cascading biometric deletion.
- **Test Lab**: 8 predefined end-to-end scenarios (`TEST 1`–`TEST 8`) + `RESET SIMULATION`.
- **8-Page Dark SOC Dashboard**: Overview, Live Surveillance, Identity Registry, Visitor Logs, Virtual Hardware, Test Lab, Analytics, and Settings.

> **Privacy Note:** Personal reference photographs, captured snapshots, SQLite databases (`*.db`), and downloaded ONNX model binaries are intentionally excluded via `.gitignore`.

## Quick Start (Windows)

```powershell
# 1. Backend setup
cd backend
pip install -r requirements.txt
python download_models.py
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

# 2. Frontend setup (new terminal)
cd frontend
npm install
npm run dev
```

Or double-click **`start_chimera_x.bat`** and open **`http://localhost:5173`**.

## Project Structure

```text
chimera-x/
├── backend/
│   ├── app/
│   │   ├── modules/            # HAL, virtual_8051, ultrasonic_simulator, lcd_simulator,
│   │   │                       # buzzer_simulator, camera_manager, face_recognition,
│   │   │                       # identity_registry, visitor_logger, security_engine, database
│   │   ├── api/                # REST routes & WebSocket endpoint
│   │   ├── hardware/           # MC8051 UART parser (JSON/KV/CSV) & PySerial bridge
│   │   ├── services/           # FaceEngine & legacy ESP32-CAM (RHYX V21-45) helpers
│   │   ├── virtual_hub.py      # Central Virtual 8051 + AI coordinator
│   │   └── main.py
│   ├── download_models.py      # Downloads YuNet + SFace ONNX models locally
│   ├── requirements.txt
│   └── test_*.py               # Automated unit & end-to-end tests
├── frontend/                   # React + TypeScript + Vite + Tailwind CSS + Recharts
├── firmware/mc8051/            # Pin-safe Keil uVision C skeletons for W78E052D
├── camera/esp32_cam/           # RHYX V21-45 integration notes (optional hardware phase)
├── documentation/              # Architecture, hardware, protocol, setup & troubleshooting
└── start_chimera_x.bat
```

## Verification

```powershell
cd backend
python test_parser.py
python test_virtual_system.py
```
