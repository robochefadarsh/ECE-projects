# CHIMERA X — Hardware Reference & Verification Inventory

## 1. Verified Component Inventory

Only the components listed below are assumed available for CHIMERA X:

| Subsystem | Component | Role |
| :--- | :--- | :--- |
| Main Controller | Nuvoton **W78E052D** (8051 core) | Central security brain |
| Development Board | **8051 I2C PRO-2** trainer board | Regulated 5V, crystal, headers, USB-Serial |
| Programming | Nuvoton **ISP-ICP Utility v7.10** + USB-Serial | Flash `.hex` via built-in 2KB LDROM bootloader |
| Sensor | **HC-SR04** ultrasonic module | Round-trip echo distance measurement |
| Display | **16×2 LCD** + **10kΩ potentiometer** | Local status & distance readout + contrast |
| Alarm | **5V active buzzer** (+ onboard LEDs if verified) | Audible & visual threat indication |
| Camera | **AI-Thinker ESP32-CAM** + **OV2640** | Independent wireless MJPEG streaming |
| Interconnect | Jumper wires, USB cables, 2.4 GHz Wi-Fi | Prototyping & connectivity |

## 2. Technical Specifications (Official Datasheets)

### Nuvoton W78E052D
- **Core:** 8-bit 8051-compatible CMOS microcontroller.
- **Execution Modes:** `12T` mode (up to 40 MHz @ 5V, default) or `6T` mode (up to 20 MHz @ 5V).
- **Memory:** 8 KB ISP Flash EPROM, 2 KB LDROM bootloader, 256 bytes internal RAM.
- **Timers:** Three 16-bit timers (`Timer 0`, `Timer 1`, `Timer 2`) + Watchdog Timer.
- **UART:** Full-duplex asynchronous serial port (`P3.0` RXD, `P3.1` TXD).
- **Ports:** `P0`, `P1`, `P2`, `P3` (8-bit each) + `P4` (4-bit auxiliary).
- **Baud Rate Math (12T @ 11.0592 MHz):**
  - Machine cycle = `12 / 11.0592 MHz ≈ 1.085 µs`
  - Timer 1 Mode 2 (8-bit auto-reload), `SMOD = 0`, `9600 baud`:
    `TH1 = 256 - (921600 / (32 * 9600)) = 253 = 0xFD`.

### HC-SR04 Ultrasonic Distance Sensor
- **Operating Voltage:** +5V DC (~15 mA working current).
- **Operating Range:** 2 cm – 400 cm; effective angle < 15°; frequency 40 kHz.
- **Trigger Requirement:** TTL HIGH pulse of at least **10 µs**.
- **Cycle Spacing:** Wait at least **60 ms** between trigger cycles to prevent ghost echoes.
- **Distance Formula:** `Distance (cm) = Echo_High_Time (µs) / 58` (assuming speed of sound ≈ 340 m/s).
- **Timeout Handling:** Echo pulse > ~25–30 ms indicates no valid return within ~400 cm — classify as `SENSOR_ERROR`, never `0 cm`.

### AI-Thinker ESP32-CAM (OV2640)
- **Role:** Exclusively camera access and live MJPEG video streaming.
- **CameraWebServer Endpoints:** Port `80` (`/`, `/capture`, `/status`, `/control`), Port `81` (`/stream`).
- **Power Requirements:** **180–310 mA** peak spikes during Wi-Fi streaming. Use a regulated **5V / 1A–2A** supply (avoid FTDI-only power during streaming to prevent brownout resets).

## 3. Items Explicitly Requiring Hardware Verification

Do **not** flash pin-specific code until each item below is physically checked:

1. **Crystal oscillator value** on the 8051 I2C PRO-2 board (verify `11.0592 MHz` vs `12.000 MHz`).
2. **HC-SR04 `TRIG` and `ECHO` pin header assignment** (`P1.x` / `P2.x` / `P3.x`).
3. **16×2 LCD bus wiring** (`RS`, `RW`, `EN`, 4-bit vs 8-bit data bus).
4. **Active buzzer & onboard LED polarity** (active-HIGH vs active-LOW transistor drive).
5. **USB-to-Serial IC and UART routing** (CH340/CP2102 COM port, jumper configuration for ISP vs runtime UART).
6. **ESP32-CAM assigned DHCP/static IP** printed in Arduino IDE Serial Monitor.

## 4. Testing Methodology & Expected Results

1. **Unit-test UART parser** (`python backend/test_parser.py`) to confirm valid JSON/KV/CSV parsing, out-of-range conversion to `SENSOR_ERROR`, and corrupt frame rejection.
2. **Simulated Serial Harness** in Dashboard Diagnostics verifies end-to-end WebSocket updates, SQLite storage, CSV export, and state transitions without hardware.
3. **DEMO Mode** verifies responsive charts, KPI cards, threshold reference lines, and permanent `DEMO MODE` labeling.
4. **ESP32-CAM Bench Test** verifies independent video streaming on port 81 with the MC8051 disconnected.
5. **MC8051 Hardware Bench Test** (after pin verification) verifies LCD distance accuracy against a ruler across 15 cm (`DANGER`), 65 cm (`WARNING`), and 140 cm (`SAFE`), plus echo timeout handling when blocked/angled away.
