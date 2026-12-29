# CHIMERA X — Troubleshooting Guide

| Symptom | Likely Cause | Resolution |
| :--- | :--- | :--- |
| Dashboard shows "Backend API unreachable" | FastAPI server not running on port 8000 | Run `uvicorn app.main:app --port 8000` inside `backend/` |
| MC8051 stays `DISCONNECTED` | No COM port selected, or firmware not transmitting UART | Check Device Manager COM port, verify `9600` baud and TX/RX wiring |
| Serial port fails to open (`Access denied`) | Nuvoton ISP-ICP Utility or Serial Monitor still holds the port | Close ISP-ICP / PuTTY / Arduino Serial Monitor before clicking **Connect Serial** |
| All UART frames appear in `Rejected` counter | Baud mismatch (`11.0592 MHz` vs `12 MHz`), wrong framing, or unrecognized string format | Verify crystal frequency (`TH1=0xFD` for 11.0592 MHz @ 9600) and check UART Parser Log |
| Distance shows `INVALID` / `SENSOR_ERROR` | HC-SR04 echo timed out or object outside 2–400 cm | Check 5V supply, trigger ≥10 µs, cycle gap ≥60 ms, and reflective surface angle |
| ESP32-CAM stuck in reboot loop | Brownout detector triggered during Wi-Fi streaming | Use a regulated **5V / 1A–2A** supply; add 100 µF capacitor across 5V/GND |
| ESP32-CAM stream shows offline in dashboard | Wrong IP, different Wi-Fi subnet, or blocked port 81 | Confirm IP in Serial Monitor, test `http://<ip>:81/stream` directly in a browser tab |
| `/status` probe fails even though stream plays | Default `CameraWebServer` omits CORS headers | Add `Access-Control-Allow-Origin: *` in `app_httpd.cpp` or rely on direct `<img>` stream state |
| Browser blocks camera on HTTPS site | Mixed-content policy blocks `http://` streams inside `https://` | Serve dashboard over `http://localhost:5173` on the local demo LAN |
| Demo readings disappeared after switching mode | Intentional strict mode isolation | `REAL` and `DEMO` histories are stored separately in SQLite; toggle back to inspect demo logs |
