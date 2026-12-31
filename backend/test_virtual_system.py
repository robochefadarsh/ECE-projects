"""End-to-end tests for CHIMERA X Virtual 8051 AI Security System."""

from __future__ import annotations

import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from fastapi.testclient import TestClient
from app.modules import database as db_mod
from app.main import app


def main() -> None:
    with tempfile.TemporaryDirectory() as td:
        orig_db, orig_id, orig_sn = db_mod.DB_PATH, db_mod.IDENTITIES_DIR, db_mod.SNAPSHOTS_DIR
        db_mod.DB_PATH = Path(td) / "virtual_test.db"
        db_mod.IDENTITIES_DIR = Path(td) / "identities"
        db_mod.SNAPSHOTS_DIR = Path(td) / "snapshots"
        try:
            with TestClient(app) as client:
                # Health & initial state
                assert client.get("/api/health").status_code == 200
                st = client.get("/api/state").json()
                assert st["hardware_mode"] == "SIMULATED"
                assert st["mode_banner"] == "VIRTUAL 8051 — SIMULATION MODE"
                assert st["recognition"]["model"]["ready"] is True
                assert st["recognition"]["pending_identities"] == 4
                print("PASS: Virtual 8051 boot + 4 unnamed owner photos staged")

                # HC-SR04 formula verification: Distance = Echo_us / 58
                r = client.post("/api/sensor/distance", json={"distance_cm": 75}).json()
                assert r["virtual_8051"]["state"] == "WARNING"
                echo = r["sensor"]["reading"]["echo_time_us"]
                assert abs((echo / 58.0) - 75.0) < 0.2
                assert "075 CM" in r["lcd"]["line2"]
                assert r["buzzer"]["active"] is False
                print(f"PASS: HC-SR04 formula verified (echo={echo}us -> {echo/58:.1f}cm, LCD='{r['lcd']['line2'].strip()}')")

                # DANGER (30 cm) -> buzzer ON
                d = client.post("/api/sensor/distance", json={"distance_cm": 30}).json()
                assert d["virtual_8051"]["state"] == "DANGER" and d["buzzer"]["active"] is True
                assert "DANGER" in d["lcd"]["line1"]
                print("PASS: DANGER activates virtual buzzer & LCD alarm")

                # Run ALL 8 Test Lab scenarios (except #4 expects active gallery after naming)
                for tid in (1, 2, 3, 5, 6, 7, 8):
                    tr = client.post(f"/api/testlab/run/{tid}").json()["result"]
                    assert tr["passed"] is True, f"Test {tid} failed: {tr}"
                    print(f"PASS: Test Lab #{tid} — {tr['name']} ({tr['actual']})")

                # Activate slot #1 with consent -> test real webcam frame analyzer
                idents = client.get("/api/identities").json()["identities"]
                slot1 = idents[0]["id"]
                assert client.patch(f"/api/identities/{slot1}", json={"status": "ACTIVE"}).status_code == 400
                upd = client.patch(
                    f"/api/identities/{slot1}",
                    json={"display_name": "Test Enrolled", "consent_confirmed": True, "status": "ACTIVE"},
                )
                assert upd.status_code == 200

                # Test 4 now passes!
                t4 = client.post("/api/testlab/run/4").json()["result"]
                assert t4["passed"] is True
                print("PASS: Test Lab #4 — ACTIVE gallery ready for real webcam")

                # Feed photo 1 (enrolled) twice -> AUTHORISED, deduplicated into 1 visit!
                p1 = db_mod.PENDING_REFS_DIR / "ref_slot_1.jpg"
                with open(p1, "rb") as f1:
                    a1 = client.post("/api/camera/analyze-frame?data_source=REAL_CAMERA", files={"file": ("f1.jpg", f1, "image/jpeg")}).json()
                with open(p1, "rb") as f2:
                    a2 = client.post("/api/camera/analyze-frame?data_source=REAL_CAMERA", files={"file": ("f2.jpg", f2, "image/jpeg")}).json()
                assert a1["authorised_names"] == ["Test Enrolled"]
                assert a2["authorised_names"] == ["Test Enrolled"]
                assert len(a2["new_events"]) == 0, "Duplicate visit should be prevented!"
                print("PASS: Real YuNet+SFace matched enrolled person & deduplicated continuous visit")

                # Feed photo 2 (not enrolled) -> UNRECOGNISED (buzzer OFF by default!)
                p2 = db_mod.PENDING_REFS_DIR / "ref_slot_2.jpg"
                with open(p2, "rb") as f3:
                    u1 = client.post("/api/camera/analyze-frame?data_source=REAL_CAMERA", files={"file": ("f3.jpg", f3, "image/jpeg")}).json()
                assert u1["unknown_count"] == 1
                assert u1["virtual_8051"]["state"] == "WARNING"
                assert u1["virtual_8051"]["buzzer"]["active"] is False
                print("PASS: Unrecognised person -> WARNING (VERIFY IDENTITY), buzzer stays OFF")

                # WebSocket snapshot check
                with client.websocket_connect("/ws/telemetry") as ws:
                    msg = ws.receive_json()
                    assert msg["type"] == "snapshot" and "virtual_8051" in msg["data"]
                print("PASS: WebSocket live telemetry snapshot verified")

                # CSV Export
                csv_r = client.get("/api/logs/export")
                assert csv_r.status_code == 200 and "Test Enrolled" in csv_r.text
                print("PASS: CSV export verified")

                # Reset simulation
                rst = client.post("/api/simulation/reset").json()
                assert rst["virtual_8051"]["state"] == "SAFE" and rst["buzzer"]["active"] is False
                print("PASS: Simulation reset verified")

                # Delete identity removes files
                client.delete(f"/api/identities/{slot1}")
                assert len(client.get("/api/identities").json()["identities"]) == 3
                print("PASS: Identity deletion cascaded cleanly")

            print("\nALL CHIMERA X VIRTUAL 8051 END-TO-END TESTS PASSED!")
        finally:
            db_mod.DB_PATH, db_mod.IDENTITIES_DIR, db_mod.SNAPSHOTS_DIR = orig_db, orig_id, orig_sn


if __name__ == "__main__":
    main()
