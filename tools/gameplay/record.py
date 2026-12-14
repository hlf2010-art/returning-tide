"""Record a production build using normal game controls and the game's simulation clock.

Run from the project root with python3 tools/gameplay/record.py dist OUTPUT_DIR.
Requires Python Playwright, Chromium and FFmpeg. UI=D adds an exact browser
screenshot alongside every canvas frame of D. Each output directory is single-use.
"""

import base64
import http.server
import json
import os
import subprocess
import sys
import threading
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1]).resolve()
out = Path(sys.argv[2]).resolve()
out.mkdir(exist_ok=True, parents=True)
script = Path(__file__).with_name("route.js").read_text()
os.chdir(root)
if (out / "trace.jsonl").exists():
    raise SystemExit("Use a new output directory")
options = {
    "paths": os.getenv("PATHS", "ABCD"),
    "count": int(os.getenv("FRAMES", 54)),
    "longCount": int(os.getenv("LONG_FRAMES", 160)),
    "w": int(os.getenv("SIZE", "896")),
    "lod": os.getenv("LEVEL", "medium"),
    "ao": os.getenv("AO", "0") == "1",
    "shots": os.getenv("HUD", "0") == "1",
    "ui": os.getenv("UI", ""),
    "mirror": int(os.getenv("MIRROR", "512")),
    "msaa": int(os.getenv("MSAA", 0)),
    "refl": os.getenv("REFL", "0") == "1",
}
if (
    not options["paths"]
    or set(options["paths"]) - set("ABCDEFG")
    or len(set(options["paths"])) != len(options["paths"])
    or set(options["ui"]) - set(options["paths"])
    or min(options["count"], options["longCount"]) < 2
):
    raise SystemExit(
        "Use distinct PATHS from ABCDEFG, UI within PATHS, and at least 2 frames"
    )
opts = os.getenv("GAME_QUERY", "nolock&lang=zh&fresh&hour=15:45&weather=clear")
(out / "setup.json").write_text(json.dumps([options, opts]))


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class Server(http.server.ThreadingHTTPServer):
    def handle_error(self, *args):
        pass


server = Server(("127.0.0.1", 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as p:
    b = p.chromium.launch(
        executable_path=os.getenv("CHROMIUM", "/usr/bin/chromium"),
        args=[
            "--no-sandbox",
            "--use-gl=angle",
            "--use-angle=gl-egl",
            "--enable-gpu",
            "--enable-unsafe-swiftshader",
            "--ignore-gpu-blocklist",
        ],
    )
    page = b.new_page(
        viewport={"width": options["w"], "height": round(options["w"] * 9 / 16)},
        locale="zh-CN",
    )
    page.on(
        "console",
        lambda m: (
            print(m.text[:960], flush=True)
            if m.text.startswith("RUN") or m.type == "error" or "GL_INVALID" in m.text
            else None
        ),
    )
    page.on("pageerror", lambda e: print("error", e.stack[:600], flush=True))
    page.on(
        "response",
        lambda r: (
            print("HTTP", r.status, r.url[-100:], flush=True)
            if r.status >= 400 or "/film/" in r.url
            else None
        ),
    )
    hud = []
    screen_times = {}
    session = page.context.new_cdp_session(page)

    def save(name, data, pose):
        (out / (name + ".png")).write_bytes(base64.b64decode(data.split(",")[1]))
        with open(out / "trace.jsonl", "a") as fp:
            fp.write(json.dumps([name, pose], ensure_ascii=False) + "\n")
        if (
            name[0] in options["ui"]
            or options["shots"]
            and (
                len(name) == 4
                and (
                    int(name[1:]) in [5, options["count"] - 6]
                    or name[0] in "CD"
                    and int(name[1:]) % 5 == 0
                )
            )
        ):
            hud.append(name)

    page.expose_function("writeFrame", save)
    page.add_init_script("window.opts=" + json.dumps(options) + ";" + script)
    print("RUN starting", root, options, opts, flush=True)
    page.goto(
        "http://127.0.0.1:%d/?%s" % (server.server_port, opts),
        wait_until="domcontentloaded",
        timeout=120000,
    )
    until = time.monotonic() + 2700
    while time.monotonic() < until:
        done = page.evaluate(
            "window.done || (document.querySelector('#recovery,#entry.failed') ? 'failed' : false)"
        )
        if hud:
            name = hud.pop(0)
            capture = session.send(
                "Page.captureScreenshot", {"format": "png", "fromSurface": True}
            )
            screen_times[name] = time.monotonic()
            (out / ("hud-" + name + ".png")).write_bytes(
                base64.b64decode(capture["data"])
            )
            # Keep the same frame gated until the DOM text is read. Releasing
            # first could enter a synchronous shader warm-up for the next
            # location and associate that location's text with this frame.
            (out / ("hud-" + name + ".txt")).write_text(
                page.locator("body").inner_text(timeout=120000)[-3000:]
            )
            if name[0] in options["ui"]:
                page.evaluate("window.releaseFrame()")
        if done and not hud:
            break
        page.wait_for_timeout(30 if options["ui"] else 200)
    if done is not True:
        print("FAILED", page.locator("body").inner_text()[-600:])
        sys.exit(1)
    page.screenshot(path=str(out / "last.png"))
    print("RUN done", page.evaluate("performance.now()"), flush=True)
    b.close()
server.shutdown()
(out / "screen.json").write_text(json.dumps(screen_times, indent=2))
traces = [json.loads(row) for row in (out / "trace.jsonl").read_text().splitlines()]

for k in list(options["paths"]) + [
    "hud-" + p for p in options["paths"] if p in options["ui"]
]:
    seconds = sum(p["dt"] for frame, p in traces if frame[0] == k[-1])
    count = options["longCount"] if k[-1] == "E" else options["count"]
    assert sum(frame[0] == k[-1] for frame, p in traces) == count
    rate = count / seconds
    subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-y",
            "-framerate",
            str(round(rate, 4)),
            "-i",
            str(out / (k + "%03d.png")),
            "-c:v",
            "libx264",
            "-preset",
            "fast",
            "-crf",
            "15",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            str(out / (k + ".mp4")),
        ],
        check=True,
    )
    # Preserve real presentation intervals as well as the simulation-time
    # version. Every browser readback stalls the next frame on a CPU renderer.
    if k.startswith("hud-"):
        frames = [frame for frame, _ in traces if frame[0] == k[-1]]
        lines = ["ffconcat version 1.0"]
        for i, name in enumerate(frames):
            lines += ["file hud-" + name + ".png", "option framerate 1000"]
            if i + 1 < len(frames):
                gap = screen_times[frames[i + 1]] - screen_times[name]
                lines.append(f"duration {gap:.6f}")
        timing = out / (k + ".ffconcat")
        timing.write_text("\n".join(lines) + "\n")
        subprocess.run(
            [
                "ffmpeg",
                "-loglevel",
                "error",
                "-y",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                str(timing),
                "-fps_mode",
                "vfr",
                "-c:v",
                "libx264",
                "-preset",
                "fast",
                "-bf",
                "0",
                "-crf",
                "15",
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "+faststart",
                str(out / (k + "-clock.mp4")),
            ],
            check=True,
        )
