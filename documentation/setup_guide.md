# CHIMERA X — Installation, Setup & Demonstration Guide

## 1. Prerequisites

- **Python 3.10+** with `pip`
- **Node.js 18+** with `npm`
- *(For hardware integration only)*: Keil µVision, Nuvoton ISP-ICP Utility v7.10, Arduino IDE (ESP32 board package)

## 2. Backend Setup (FastAPI + PySerial + SQLite)

```powershell
cd C:\Users\Lenovo\.gemini\antigravity\scratch\chimera-x\backend
pip install -r requirements.txt
python test_parser.py
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Verify health endpoint: `http://127.0.0.1:8000/api/health`  
Interactive API docs: `http://127.0.0.1:8000/docs`

## 3. Frontend Setup (React + TypeScript + Vite + Tailwind)

```powershell
cd C:\Users\Lenovo\.gemini\antigravity\scratch\chimera-x\frontend
npm install
npm run dev
```

Open the dashboard at: `http://localhost:5173`

*(Vite automatically proxies `/api` and `/ws` to `http://127.0.0.1:8000`.)*

## 4. Production Build Check

```powershell
cd C:\Users\Lenovo\.gemini\antigravity\scratch\chimera-x\frontend
npm run build
```

## 5. Flashing the Nuvoton W78E052D (After Pin Verification)

1. Verify all pin connections on the **8051 I2C PRO-2** trainer board.
2. Complete the pin-safe placeholders in `firmware/mc8051/`.
3. Compile the project in **Keil µVision** with target `W78E052D` and generate the `.hex` file.
4. Open **Nuvoton ISP-ICP Utility v7.10**, select the USB-to-Serial COM port and `W78E052D`, load the `.hex` file, and click **Update Chip**.
5. Press the trainer board **RESET** button immediately when prompted so the built-in 2KB LDROM bootloader flashes the chip.

## 6. Flashing the AI-Thinker ESP32-CAM

1. Follow `camera/esp32_cam/camera_firmware/README.md`.
2. Connect a regulated **5V / 1A–2A** supply after flashing.
3. Read the printed IP address from Arduino IDE Serial Monitor (`115200` baud).
4. Enter that base URL/IP on the dashboard's **Live Surveillance** page (the app derives `:81/stream` and `/capture`).

## 7. College Project Demonstration Script

1. Start both the FastAPI backend and Vite frontend.
2. Show the initial **REAL HARDWARE MODE** — emphasize honesty: disconnected MC8051 shows `DISCONNECTED`, unconfigured camera shows a clean offline state.
3. Open **Hardware Diagnostics** → **Simulated Serial Test Harness**:
   - Click `Inject SAFE`, `Inject WARNING`, `Inject DANGER`, `Inject ECHO ERR`, and `Test Corrupt Frame`.
   - Show the live UART parser log rejecting the corrupt frame and classifying echo errors without fabricating `0 cm`.
4. Switch explicitly to **DEMO MODE** (confirm dialog) to demonstrate continuous distance oscillation across the gauge, analytics charts, and isolated event history (`DEMO DATA` banner always visible).
5. Open **Event History** to demonstrate filtering, search, sorting, and CSV export.
6. Open **Settings** to demonstrate threshold ordering validation and the explicit notice that threshold edits are local-only until bidirectional UART commands are implemented.
7. If ESP32-CAM is powered on the same Wi-Fi, enter its IP in **Live Surveillance** and click **Save & Apply** to show independent live OV2640 video streaming.
