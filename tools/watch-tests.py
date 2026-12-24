#!/usr/bin/env python3
"""Runs the watch app's unit tests in the Connect IQ simulator (macOS), in about a minute.

    python3 tools/watch-tests.py --key /path/to/developer_key                 # all of them
    python3 tools/watch-tests.py --key /path/to/developer_key ProtocolTest    # one file, or the name of a test

Any developer key will do, as the tests never leave the simulator. Needs the SDK's monkeyc and monkeydo on the PATH.

Run all at once, the tests stop partway without a result, so this builds the app several times with a few tests in each,
and restarts the simulator now and then. It starts a simulator of its own, and stops if one is already open.
"""

import argparse
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

APP = Path(__file__).resolve().parent.parent / "watch-app"
TEST = re.compile(r"\(:test\)\s*\nfunction (\w+)")
SUMMARY = re.compile(r"(?:PASSED|FAILED) \(passed=(\d+), failed=(\d+), errors=(\d+)\)")

GROUP = 14  # tests in a build. The simulator stopped at 19.
RUNS = 3  # before the simulator is restarted. It stopped answering at the fourth.
START_S = 5
TIMEOUT_S = 20


def find_tests(wanted):
    """The names of the tests, or of those that [wanted] names, by file or by test."""
    found = {path.stem: TEST.findall(path.read_text()) for path in sorted((APP / "test").glob("*.mc"))}
    if not wanted:
        return [name for names in found.values() for name in names]
    chosen = []
    for want in wanted:
        want = want.removesuffix(".mc")
        names = found.get(want) or [name for names in found.values() for name in names if name == want]
        if not names:
            sys.exit(f"No test or test file is called {want}. The files: {', '.join(found)}")
        chosen += [name for name in names if name not in chosen]
    return chosen


def build(folder, tests, key, watch):
    """Builds a copy of the app where only [tests] are tests. A folder each: builds that share one get mixed up."""
    app = folder / "watch-app"
    shutil.copytree(APP, app, ignore=shutil.ignore_patterns("bin", "store"))
    for path in (app / "test").glob("*.mc"):
        text = TEST.sub(lambda m: m[0] if m[1] in tests else f"function {m[1]}", path.read_text())
        path.write_text(text)
    prg = folder / "test.prg"
    command = ["monkeyc", "-d", watch, "-f", app / "monkey.jungle", "-o", prg, "-y", key, "-t", "-l", "3"]
    done = subprocess.run(command, capture_output=True, text=True)
    if done.returncode != 0:
        # The paths of the copy, as those of the app.
        sys.exit((done.stdout + done.stderr).replace(str(app), "watch-app"))
    return prg


class Simulator:
    def __init__(self, program):
        self.program = program
        self.process = None
        self.runs = 0

    def restart(self):
        self.stop()
        self.process = subprocess.Popen([self.program], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.runs = 0
        time.sleep(START_S)

    def stop(self):
        if self.process:
            self.process.terminate()
            self.process.wait()
            self.process = None
            time.sleep(1)

    def run(self, prg, watch):
        """What the tests print, or None without a result."""
        if self.process is None or self.runs == RUNS:
            self.restart()
        self.runs += 1
        log = prg.with_suffix(".log")
        with log.open("w") as out:
            monkeydo = subprocess.Popen(["monkeydo", prg, watch, "-t"], stdout=out, stderr=subprocess.STDOUT)
        try:
            end = time.monotonic() + TIMEOUT_S
            while time.monotonic() < end:
                time.sleep(0.3)
                text = log.read_text(errors="replace")
                if SUMMARY.search(text):
                    return text
            return None
        finally:
            stop_with_children(monkeydo)


def stop_with_children(process):
    """monkeydo leaves its own processes behind when it is stopped, and then the simulator answers nobody else."""
    rows = subprocess.run(["ps", "-axo", "pid=,ppid="], capture_output=True, text=True).stdout.split("\n")
    parents = [tuple(map(int, row.split())) for row in rows if row.strip()]
    family = [process.pid]
    for pid in family:
        family += [child for child, parent in parents if parent == pid]
    for pid in reversed(family):
        subprocess.run(["kill", str(pid)], capture_output=True)
    process.wait()


def main():
    args = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    args.add_argument("--key", type=Path, required=True, help="a Connect IQ developer key")
    args.add_argument("--watch", default="vivoactive4s", help="the watch to simulate (default: %(default)s)")
    args.add_argument("tests", nargs="*", help="test files or tests to run (default: all)")
    args = args.parse_args()
    key = args.key.expanduser().resolve()
    if not key.is_file():
        sys.exit(f"There is no key at {key}")
    monkeyc = shutil.which("monkeyc")
    if not monkeyc or not shutil.which("monkeydo"):
        sys.exit("monkeyc and monkeydo aren't on the PATH. Install the Connect IQ SDK.")
    program = Path(monkeyc).resolve().parent / "ConnectIQ.app/Contents/MacOS/simulator"
    if not program.is_file():
        sys.exit(f"There is no simulator at {program}")
    if subprocess.run(["pgrep", "-f", "ConnectIQ.app/Contents/MacOS/simulator"], capture_output=True).returncode == 0:
        sys.exit("The simulator is already open, maybe for someone else's work. Close it first.")

    tests = find_tests(args.tests)
    groups = [tests[i : i + GROUP] for i in range(0, len(tests), GROUP)]
    simulator = Simulator(program)
    # So that the simulator is closed then too.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    passed, problems = 0, []
    with tempfile.TemporaryDirectory(prefix="watch-tests-") as work:
        folders = [Path(work).resolve() / str(i) for i in range(len(groups))]
        with ThreadPoolExecutor(3) as pool:
            prgs = list(pool.map(lambda job: build(*job, key, args.watch), zip(folders, groups)))
        try:
            for group, prg in zip(groups, prgs):
                text = simulator.run(prg, args.watch)
                if text is None:
                    simulator.restart()
                    text = simulator.run(prg, args.watch)
                if text is None:
                    problems.append("No result from the simulator for: " + ", ".join(group))
                    simulator.stop()
                    continue
                passed += int(SUMMARY.search(text)[1])
                for name in re.findall(r"^(\w+)\s+(?:FAIL|ERROR)\s*$", text, re.M):
                    output = re.search(rf"Executing test {name}\.\.\.\n(.*?)\n-{{20}}", text, re.S)
                    problems.append(f"{name} failed\n{output[1].strip() if output else ''}".replace(str(prg.parent) + "/", ""))
        finally:
            simulator.stop()
    print("\n\n".join([*problems, f"{passed} of {len(tests)} passed"]))
    sys.exit(0 if passed == len(tests) else 1)


if __name__ == "__main__":
    main()
