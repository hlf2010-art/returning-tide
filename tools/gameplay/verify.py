"""Check the captured controls, playback duration, continuity and every decoded frame.
Run after record.py with the same output directory. No frames are discarded.
"""

import json
import math
import subprocess
import sys
from pathlib import Path

out = Path(sys.argv[1])
opts, query = json.loads((out / "setup.json").read_text())
trace = [json.loads(line) for line in (out / "trace.jsonl").read_text().splitlines()]
summary = {}
issues = []
screen = out / "screen.json"
times = json.loads(screen.read_text()) if screen.exists() else {}


def check_clock(route, entries):
    # A raw VFR recording must match each screenshot time, including any stalls.
    name = f"hud-{route}-clock"
    path = out / (name + ".mp4")
    if not path.exists() or any(k not in times for k, _ in entries):
        issues.append(f"{name} missing screen capture or timestamps")
        return
    pts = json.loads(
        subprocess.check_output(
            [
                "ffprobe",
                "-loglevel",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "packet=pts_time",
                "-of",
                "json",
                str(path),
            ]
        )
    )["packets"]
    start = times[entries[0][0]]
    drift = max(
        abs(float(p["pts_time"]) - (times[k] - start))
        for p, (k, _) in zip(pts, entries)
    )
    if len(pts) != len(entries) or drift > 0.003:
        issues.append(f"{name} timestamps or frame count differ from actual capture")
    summary[name] = dict(
        frames=len(pts),
        first_to_last_s=round(times[entries[-1][0]] - start, 3),
        max_drift_ms=round(1000 * drift, 3),
    )


def inspect(name, rows):
    movie = out / (name + ".mp4")
    frame_count = len(rows)
    duration = sum(r["dt"] for r in rows)
    info = json.loads(
        subprocess.check_output(
            [
                "ffprobe",
                "-loglevel",
                "error",
                "-show_streams",
                "-of",
                "json",
                str(movie),
            ]
        )
    )["streams"][0]
    if (
        int(info["nb_frames"]) != frame_count
        or abs(float(info["duration"]) - duration) > 0.04
    ):
        issues.append(f"{name} frames or duration differ from the simulation")
    # Decode in presentation order. Linear video levels put black at Y=16.
    raw = subprocess.check_output(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-i",
            str(movie),
            "-vf",
            "scale=64:36:flags=area,format=gray",
            "-f",
            "rawvideo",
            "-",
        ]
    )
    stride = 64 * 36
    means = [
        round(sum(raw[i : i + stride]) / stride, 2) for i in range(0, len(raw), stride)
    ]
    dark = [i for i, m in enumerate(means) if m < 5]
    if dark or len(means) != frame_count:
        issues.append(
            f"{name} has {len(dark)} near-black frames, decoded {len(means)}/{frame_count}"
        )
    return dict(
        frames=frame_count,
        duration_s=round(duration, 3),
        min_luma=min(means),
        black_indices=dark,
    )


for route in opts["paths"]:
    entries = [(k, v) for k, v in trace if k.startswith(route)]
    rows = [v for k, v in entries]
    n = opts.get("longCount", 160) if route == "E" else opts["count"]
    if [k for k, v in entries] != [f"{route}{i:03d}" for i in range(n)]:
        issues.append(
            f"{route} trace expected {n} ordered frames, recorded {len(rows)}"
        )
    if len(rows) < 2 or not (out / (route + ".mp4")).exists():
        issues.append(f"{route} has no complete capture")
        continue
    s = summary[route] = inspect(route, rows)
    # Older recordings have no renderer counters. Never accept a partial
    # trace or an empty render loop if counters were requested.
    if any("drawCalls" in r or "triangles" in r for r in rows):
        for k in ("drawCalls", "triangles"):
            values = [r.get(k, 0) for r in rows]
            s[k] = [min(values), max(values)]
        if s["drawCalls"][0] < 10 or s["triangles"][0] < 10000:
            issues.append(f"{route} scene rendering missing or incomplete")
    steps = [math.dist(a["body"], b["body"]) for a, b in zip(rows, rows[1:])]
    keys = [c for p in rows for c in p["controls"] if isinstance(c, str)]
    yaw = [r["yaw"] for r in rows]
    mode = [r["mode"] for r in rows]
    s.update(
        meters=round(sum(steps), 3),
        max_step_m=round(max(steps), 3),
        turn_deg=round(math.degrees(max(yaw) - min(yaw)), 2),
        keys=keys,
        modes=list(dict.fromkeys(mode)),
    )
    if "KeyW+" not in keys or sum(steps) < 0.2 or max(steps) > 0.45:
        issues.append(f"{route} invalid movement")
    if route != "D" and s["turn_deg"] < 10:
        issues.append(f"{route} missing turn")
    if any("crowd" in r for r in rows):
        census = [r["crowd"] for r in rows if "crowd" in r]
        gaps = [i for i, c in enumerate(census)
                if c["near"] + c["middle"] + c["far"] != c["expected"]]
        s["crowd"] = dict(checked=len(census), mismatch=gaps,
                          retained_frames=sum(c["held"] > 0 for c in census),
                          overflow_frames=sum(c["overflow"] > 0 for c in census),
                          fallback_frames=sum(c["recovered"] > 0 for c in census))
        if any("animationTime" in c for c in census):
            clocks = [r["crowd"].get("animationTime") for r in rows if "crowd" in r]
            if len(clocks) != n or None in clocks:
                issues.append(f"{route} incomplete animation clock")
            else:
                errors = [abs(b - a - r["dt"]) for a,b,r in zip(clocks, clocks[1:], rows[1:])]
                s["crowd"]["clock_error_s"] = max(errors)
                if max(errors) > 1e-5:
                    issues.append(f"{route} crowd and game clocks drifted")
        if gaps or len(census) != n:
            issues.append(f"{route} inconsistent crowd submissions {gaps[:10]}")
    if route == "G":
        visible = [r["wearer"] for r in rows if r.get("wearer", {}).get("near")]
        s["fitted_frames"] = len(visible)
        if visible:
            s["closest_m"] = round(min(r["distance"] for r in visible), 3)
        else:
            issues.append("G did not encounter a pedestrian with a fitted mask")
    if route in "DE" and ("KeyE+" not in keys or "dialogue" not in mode):
        issues.append(f"{route} missing interaction")
    if route == "E" and max(r["body"][1] for r in rows) < 2.95:
        issues.append(f"{route} did not reach promenade")
    if route == "E" and n >= 250:
        after = rows[167:]
        walked = math.dist(after[-1]["body"], after[0]["body"])
        s["meters_after_exit"] = round(walked, 3)
        s["transitions"] = [
            [i, state] for i, state in enumerate(mode)
            if i == 0 or mode[i - 1] != state
        ]
        if ("Escape+" not in keys or mode[-1] != "play"
                or [t[1] for t in s["transitions"]] != ["play", "dialogue", "play"]
                or not any("KeyW+" in r["controls"] for r in after) or walked < 1):
            issues.append(f"{route} did not resume walking after interaction")
    if route in opts.get("ui", ""):
        if screen.exists():
            check_clock(route, entries)
        if (out / ("hud-" + route + ".mp4")).exists():
            summary["hud-" + route] = inspect("hud-" + route, rows)
        else:
            issues.append(f"{route} missing requested HUD capture")
if (out / "log").exists():
    for line in (out / "log").read_text().splitlines():
        if (
            line.startswith(("HTTP", "error", "FAILED"))
            or "GL_INVALID" in line
            or "Shader Error" in line
            or "WebGL: CONTEXT_LOST" in line
        ):
            issues.append(line[:150])
result = {"routes": summary, "issues": issues}
(out / "verification.json").write_text(json.dumps(result, indent=2) + "\n")
print(json.dumps(result))
sys.exit(bool(issues))
