#!/usr/bin/env python3
from __future__ import annotations
"""Generate architectural interior walkthrough clips via Gemini Omni 1.2 Flash Interactions API."""
import base64
import json
import mimetypes
import os
import pathlib
import sys
import time
import urllib.error
import urllib.request

ROOT = pathlib.Path("/Users/atina/dev/caty-erhard-map")
ENV_PATH = ROOT / ".env.local"
SHOTS_PATH = ROOT / "scripts" / "walkthrough_shots.json"
OUT_DIR = ROOT / "scripts" / "walkthrough_clips" / "torre-arbol-penthouse"
MODEL = "gemini-omni-1.2-flash"
BASE_URL = "https://generativelanguage.googleapis.com/v1beta"


def load_api_key() -> str:
    if os.environ.get("GEMINI_API_KEY"):
        return os.environ["GEMINI_API_KEY"].strip()
    for line in ENV_PATH.read_text().splitlines():
        if line.startswith("GEMINI_API_KEY="):
            return line.split("=", 1)[1].strip()
    raise RuntimeError("GEMINI_API_KEY not found in .env.local")


def encode_image(rel_path: str) -> dict:
    p = ROOT / rel_path
    mime, _ = mimetypes.guess_type(str(p))
    if not mime:
        mime = "image/png" if p.suffix.lower() == ".png" else "image/jpeg"
    data = base64.b64encode(p.read_bytes()).decode("ascii")
    return {"type": "image", "mime_type": mime, "data": data}


def api_request(method: str, url: str, key: str, payload: dict | None = None) -> dict:
    headers = {"x-goog-api-key": key}
    body = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"HTTP {e.code} on {method} {url}: {err_body}") from e


def download_uri(uri: str, key: str, out_path: pathlib.Path) -> None:
    req = urllib.request.Request(uri, headers={"x-goog-api-key": key})
    try:
        with urllib.request.urlopen(req, timeout=180) as resp:
            out_path.write_bytes(resp.read())
    except urllib.error.HTTPError:
        # Some signed GCS/media URIs fail if x-goog-api-key header is attached
        req2 = urllib.request.Request(uri)
        with urllib.request.urlopen(req2, timeout=180) as resp:
            out_path.write_bytes(resp.read())


def generate_shot(shot: dict, key: str, resolution: str = "1080p") -> pathlib.Path:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = OUT_DIR / f"{shot['id']}.mp4"

    inputs = [encode_image(shot["startFrame"])]
    if shot.get("endFrame"):
        inputs.append(encode_image(shot["endFrame"]))
        prompt_prefix = (
            "Image 1 is the EXACT starting frame. Image 2 is the EXACT ending frame. "
            "Smoothly move the camera from Image 1 to Image 2. "
        )
    else:
        prompt_prefix = "Image 1 is the EXACT starting frame. "

    inputs.append({
        "type": "text",
        "text": (
            prompt_prefix
            + shot["prompt"]
            + " Silent luxury architectural video with ultra-subtle ambient room tone only (no music, no voices, no people)."
        ),
    })

    duration_s = int(shot.get("durationSec", 6))
    payload = {
        "model": MODEL,
        "background": True,
        "input": inputs,
        "generation_config": {
            "video_config": {
                "task": "image_to_video",
            }
        },
        "response_format": {
            "type": "video",
            "delivery": "uri",
            "aspect_ratio": "16:9",
            "resolution": resolution,
            "duration": f"{duration_s}s",
        },
    }

    print(f"[{shot['id']}] Submitting ({duration_s}s @ {resolution}, endFrame={bool(shot.get('endFrame'))})...", flush=True)
    res = api_request("POST", f"{BASE_URL}/interactions", key, payload)
    interaction_id = res.get("id")
    status = res.get("status")
    print(f"[{shot['id']}] Submitted id={interaction_id} status={status}", flush=True)

    # Poll until completed
    t0 = time.time()
    while status not in ("completed", "failed", "cancelled"):
        time.sleep(5)
        res = api_request("GET", f"{BASE_URL}/interactions/{interaction_id}", key)
        status = res.get("status")
        elapsed = int(time.time() - t0)
        print(f"[{shot['id']}] Poll {elapsed}s: status={status}", flush=True)
        if elapsed > 600:
            raise TimeoutError(f"Shot {shot['id']} timed out after 600s")

    if status != "completed":
        raise RuntimeError(f"Shot {shot['id']} ended with status={status}: {json.dumps(res)[:800]}")

    # Extract video URI or base64 from outputs
    outputs = res.get("outputs") or []
    saved = False
    for out in outputs:
        if isinstance(out, dict):
            if out.get("type") == "video" or "video" in str(out.get("mime_type", "")):
                if out.get("uri"):
                    download_uri(out["uri"], key, out_path)
                    saved = True
                    break
                if out.get("data"):
                    out_path.write_bytes(base64.b64decode(out["data"]))
                    saved = True
                    break
    if not saved:
        # Save full response metadata for debugging without leaking keys
        dbg_path = OUT_DIR / f"{shot['id']}_response.json"
        dbg_path.write_text(json.dumps(res, indent=2)[:4000])
        raise RuntimeError(f"No video output found in completed interaction; see {dbg_path}")

    size_mb = out_path.stat().st_size / (1024 * 1024)
    print(f"[{shot['id']}] Saved {out_path} ({size_mb:.2f} MB)", flush=True)
    return out_path


def main():
    key = load_api_key()
    spec = json.loads(SHOTS_PATH.read_text())
    shots = spec["shots"]
    target_ids = set(sys.argv[1:]) if len(sys.argv) > 1 else {s["id"] for s in shots}
    for shot in shots:
        if shot["id"] in target_ids:
            generate_shot(shot, key)


if __name__ == "__main__":
    main()
