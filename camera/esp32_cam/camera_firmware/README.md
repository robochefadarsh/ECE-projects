# ESP32-CAM Camera Firmware Integration Notes (`RHYX V21-45`)

**Module:** AI-Thinker ESP32-CAM fitted with **`RHYX V21-45`** sensor (NOT OV2640)  
**Environment:** Arduino IDE (`esp32` board package)  
**Role in CHIMERA X:** **Independent camera and wireless video-streaming subsystem ONLY.**

> The ESP32-CAM must NOT execute ultrasonic ranging, LCD output, buzzer control, AI face recognition, or security threat classification.
> - **MC8051 (W78E052D)** = Primary hardware security brain.
> - **ESP32-CAM (RHYX V21-45)** = Camera subsystem only.
> - **Python FastAPI Backend** = Local CPU face detection & recognition (YuNet + SFace).

## Critical Hardware Note: `RHYX V21-45` Sensor

Unlike the OV2640, the **`RHYX V21-45`** (often equivalent to GC2145 / RHYX M21-45) **does NOT have a hardware JPEG encoder**. Running stock `CameraWebServer` with `PIXFORMAT_JPEG` triggers:

`Camera init failed with error 0x106 (ESP_ERR_NOT_SUPPORTED)`

### Required Sketch Adjustments

1. Select board: **AI Thinker ESP32-CAM** and define `#define CAMERA_MODEL_AI_THINKER`.
2. Configure raw format and conservative frame size:
   ```cpp
   config.pixel_format = PIXFORMAT_RGB565;   // or PIXFORMAT_YUV422
   config.frame_size   = FRAMESIZE_QVGA;     // 320x240 for stable software encoding
   ```
3. Comment out automatic `PIXFORMAT_JPEG` / PSRAM UXGA upscaling blocks.
4. Software-encode frames to JPEG (`frame2jpg()`) when serving `/capture` or port `81` `/stream`.
5. In CHIMERA X **Settings → RHYX V21-45 Stream Mode**, choose `auto` or `capture` polling if MJPEG `:81/stream` is slow or stalls under software JPEG encoding.

## Power Requirements Warning

Active Wi-Fi streaming draws **180–310 mA** spikes. Power the ESP32-CAM from a regulated **5V / 1A–2A** supply (avoid powering streaming solely through an FTDI adapter) to prevent brownout reboot loops.

## Optional CORS Header

Direct `<img src="http://<esp32-ip>:81/stream">` tags and Python backend frame grabbing work without CORS headers. If you want direct browser JSON probes to `/status`, add:

```cpp
httpd_resp_set_hdr(req, "Access-Control-Allow-Origin", "*");
```
