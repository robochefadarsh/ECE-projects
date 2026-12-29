# CHIMERA X — Proposed Hardware Communication Protocol

> **Note:** This protocol defines the **proposed contract** between the Nuvoton W78E052D (MC8051) firmware and the Python FastAPI serial bridge. It is **not** assumed to be already flashed onto hardware until verified.

## 1. Transport Parameters (Recommended Default)

- **Interface:** UART (`P3.1` TXD, `P3.0` RXD) via USB-to-Serial bridge (CP2102 / CH340)
- **Baud Rate:** `9600 bps` (exact on `11.0592 MHz`, `12T` mode, `TH1 = 0xFD`)
- **Framing:** `8N1` (8 data bits, no parity, 1 stop bit)
- **Line Terminator:** `\n` or `\r\n`

## 2. Supported Incoming Telemetry Formats

The modular parser in `backend/app/hardware/parser.py` accepts three line-delimited formats so firmware can trade readability against 8051 RAM/Flash constraints (256B RAM / 8KB Flash):

### Format A — JSON (Readable Reference Format)
```json
{"device":"MC8051","distance_cm":85,"state":"WARNING","alarm":0,"event_count":4,"sensor_valid":true}
```
Optional extra fields: `"fw"`, `"lcd"`, `"buzzer"`, `"uptime_s"`.

### Format B — Compact Key-Value (Recommended for 8051)
```text
DIST:85,STATE:WARNING,ALARM:0,EVT:4,VALID:1
```
On echo timeout:
```text
DIST:ERR,STATE:SENSOR_ERROR,ALARM:0,EVT:4,VALID:0
```

### Format C — Minimal CSV (Lowest Footprint)
```text
CX,<distance_cm|ERR>,<S|W|D|E>,<alarm 0|1>,<event_count>,<valid 0|1>
```
Examples:
- `CX,145,S,0,4,1` (`SAFE`)
- `CX,72.5,W,0,5,1` (`WARNING`)
- `CX,18,D,1,6,1` (`DANGER`, alarm active)
- `CX,ERR,E,0,6,0` (`SENSOR_ERROR`)

## 3. Data Validation Rules

1. **Authoritative State:** The dashboard displays the state reported by MC8051 and never overrides it.
2. **Never Coerce Missing Readings to 0 cm:** Missing, `null`, `ERR`, `-1`, or out-of-range (`< 2 cm` or `> 400 cm`) values become `distance_cm = null`, `sensor_valid = false`, and `state = SENSOR_ERROR`.
3. **Malformed Rejection:** Truncated JSON, missing required fields (`state`, `alarm`, `sensor_valid`), or unknown states are rejected and counted in `frames_rejected`.
4. **Stale Detection:** If no valid packet arrives within `stale_timeout_s` (default `6 s`), REAL mode reports `DISCONNECTED` and flags the last reading as `STALE DATA`.
5. **Receiving Timestamp:** Timestamps are applied by the backend when packets arrive (the W78E052D does not include an RTC unless added externally).
6. **Mode Separation:** Packets from the real COM port are tagged `HARDWARE`; diagnostics test frames are tagged `SIMULATED_SERIAL`; demo generator readings are tagged `DEMO`.
