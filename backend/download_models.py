"""Download official OpenCV Zoo YuNet & SFace ONNX models locally."""

from pathlib import Path
import httpx

MODELS_DIR = Path(__file__).resolve().parent / "models"
MODELS_DIR.mkdir(parents=True, exist_ok=True)

MODELS = {
    "face_detection_yunet_2023mar.onnx": (
        "https://huggingface.co/opencv/face_detection_yunet/resolve/main/face_detection_yunet_2023mar.onnx"
    ),
    "face_recognition_sface_2021dec.onnx": (
        "https://huggingface.co/opencv/face_recognition_sface/resolve/main/face_recognition_sface_2021dec.onnx"
    ),
}


def main() -> None:
    with httpx.Client(follow_redirects=True, timeout=180.0) as client:
        for name, url in MODELS.items():
            dest = MODELS_DIR / name
            if dest.exists() and dest.stat().st_size > 10_000:
                print(f"Already present: {name} ({dest.stat().st_size:,} bytes)")
                continue
            print(f"Downloading {name}...")
            with client.stream("GET", url) as resp:
                resp.raise_for_status()
                with open(dest, "wb") as f:
                    for chunk in resp.iter_bytes(chunk_size=65536):
                        f.write(chunk)
            print(f"Saved {name} ({dest.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
