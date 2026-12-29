# CHIMERA X — System Architecture & Project Overview

## 1. Project Abstract

**CHIMERA X** is a hardware-anchored embedded security and surveillance mini-project designed around strict architectural separation. A **Nuvoton W78E052D** 8-bit 8051 microcontroller serves as the autonomous central controller responsible for HC-SR04 ultrasonic distance sensing, threat classification (`SAFE`, `WARNING`, `DANGER`, `SENSOR_ERROR`), hysteresis filtering, 16×2 LCD status display, 5V active buzzer alerting, LED indication, and event counting. An **AI-Thinker ESP32-CAM (OV2640)** operates independently as a dedicated wireless MJPEG video-streaming subsystem. A modern **React + TypeScript + FastAPI** web dashboard provides real-time control-room monitoring, persistent event logging, analytics, hardware diagnostics, and explicit separation between live hardware telemetry and demonstration data.

## 2. Problem Statement

Conventional low-cost security prototypes often conflate sensing, alerting, and video streaming into a single Wi-Fi module, creating single points of failure where network drops break core alarm operation. Conversely, standalone microcontroller alarms lack remote visibility, structured event logs, and diagnostic transparency.

## 3. Objectives

1. Keep **all primary security decisions** inside the Nuvoton W78E052D (MC8051).
2. Operate the AI-Thinker ESP32-CAM **exclusively for live video streaming** with zero AI inference or alarm logic.
3. Ensure the MC8051 continues protecting the perimeter even if Wi-Fi, camera, or the PC dashboard is offline.
4. Provide an honest, professional SOC-style monitoring dashboard that never fabricates hardware readings or hides disconnected states.
5. Prepare a modular UART/PySerial bridge and documented protocol for seamless integration once trainer-board pin mappings are verified.

## 4. Existing System Limitations vs. Proposed System

| Aspect | Existing Basic Systems | CHIMERA X Proposed System |
| :--- | :--- | :--- |
| Primary Brain | Often replaced by Wi-Fi MCU | Dedicated W78E052D 8051 controller |
| Network Failure | Stops alerting when Wi-Fi drops | Autonomous local LCD + buzzer + LEDs |
| Missing Echo | Sometimes coerced to `0 cm` (false alarm) | Explicit `SENSOR_ERROR` state |
| Camera Integration | Tightly coupled or simulated | Independent ESP32-CAM `CameraWebServer` |
| Event Visibility | Ephemeral LCD text only | SQLite history, filters, CSV export, analytics |
| Demo Transparency | Fake data mixed with real UI | Explicit `REAL` vs `DEMO` mode isolation |

## 5. High-Level Architecture Diagram

```text
+-----------------------------------+         +-----------------------------------+
|      MC8051 CONTROLLER BRAIN      |         |   ESP32-CAM CAMERA SUBSYSTEM      |
|  Nuvoton W78E052D (I2C PRO-2)     |         |   AI-Thinker + OV2640 Sensor      |
|                                   |         |                                   |
|  [HC-SR04] ---> Timer0 Echo       |         |   CameraWebServer (Arduino IDE)   |
|                    |              |         |   Port 80: /, /capture, /status   |
|         Distance + Hysteresis     |         |   Port 81: /stream (MJPEG)        |
|                    |              |         |                                   |
|    +---------------+--------+     |         |   (NO security decisions / NO AI) |
|    |               |        |     |         +-----------------+-----------------+
| [16x2 LCD]    [5V Buzzer] [LEDs]  |                           |
|                    |              |                           | Wi-Fi (LAN)
|         UART TXD (P3.1) [Planned] |                           |
+--------------------+--------------+                           |
                     | USB-to-Serial                            |
                     v                                          |
+-----------------------------------+                           |
|      PYTHON FASTAPI BRIDGE        |                           |
|  PySerial -> Modular Parser       |                           |
|  Event Processor -> SQLite DB     |                           |
|  Camera Probe / Config Manager    |                           |
|  REST API + WebSocket Hub         |                           |
+--------------------+--------------+                           |
                     | HTTP / WS                                | Direct MJPEG
                     v                                          v
+---------------------------------------------------------------------------------+
|                   REACT + TYPESCRIPT + TAILWIND DASHBOARD                       |
|  Dashboard | Live Surveillance | Event History | Analytics | Diagnostics | Set. |
+---------------------------------------------------------------------------------+
```

## 6. Security Logic & Working Principle

| State | Distance Condition (Default) | Indicator | Meaning |
| :--- | :--- | :--- | :--- |
| `SAFE` | `> 100 cm` | Green | Perimeter clear; monitoring active |
| `WARNING` | `30 cm` to `100 cm` | Amber | Object detected in caution zone |
| `DANGER` | `< 30 cm` | Red | Critical proximity; 5V buzzer active |
| `SENSOR_ERROR` | Echo timeout / `< 2 cm` / `> 400 cm` | Orange | Invalid ultrasonic reading (never `0 cm`) |
| `DISCONNECTED` | No UART frames / stale (`> 6 s`) | Slate | MC8051 telemetry link unavailable |

A hysteresis band (default **3 cm**) prevents rapid flickering when an object hovers near a threshold boundary (e.g., exiting `DANGER` requires exceeding `33 cm`).

## 7. Implementation Status Matrix

| Feature | Status |
| :--- | :--- |
| FastAPI REST API + WebSocket Telemetry Hub | **Implemented** |
| Modular UART Parser (JSON / KV / CSV) + Unit Tests | **Implemented** |
| PySerial Bridge Manager + Simulated UART Harness | **Implemented** |
| SQLite Event History (Strict REAL/DEMO Separation) | **Implemented** |
| React Dashboard (all 6 pages, responsive SOC UI) | **Implemented** |
| ESP32-CAM Dynamic URL Config, Stream Viewer & Probe | **Implemented** |
| Explicit DEMO Mode Generator (isolated) | **Implemented** |
| MC8051 Keil Firmware Skeleton (pin-safe placeholders) | **Scaffolded (Pending Pin Verification)** |
| Physical W78E052D Live UART Output | **Planned (Hardware Verification Required)** |
| Bidirectional Threshold Push to MC8051 | **Planned (UI Settings Marked Local-Only)** |

## 8. Limitations & Future Scope

**Current Limitations:**
- Exact pin assignments on the 8051 I2C PRO-2 trainer board require physical inspection before finalizing `ultrasonic.c`, `lcd.c`, and buzzer/LED outputs.
- Threshold changes in the Settings UI are local only until a verified bidirectional UART command handler is added to the W78E052D firmware.
- Standard `CameraWebServer` runs over plain HTTP (`http://<ip>:81/stream`), so HTTPS-hosted dashboards trigger browser mixed-content restrictions.

**Future Scope:**
- Implement verified W78E052D Keil µVision drivers and confirm baud-rate crystal stability.
- Add authenticated reverse proxy / snapshot archiving triggered by MC8051 `DANGER` events.
- Add bidirectional UART threshold sync with CRC checksum validation and acknowledgement.
- Optional onboard I²C EEPROM (24Cxx) event persistence on the trainer board itself.
