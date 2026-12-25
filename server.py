#!/usr/bin/env python3
"""Agent station: a local page that shows Claude Code subagents as robots at work.

  python3 server.py [--port 4777]
  python3 server.py --demo                      an invented crew, none of your own work
  http://127.0.0.1:4777/                        every session with recent agents
  http://127.0.0.1:4777/?session=<id>           one session
  http://127.0.0.1:4777/?replay=<id>&speed=30   play a past session back

Reads the transcripts Claude Code already writes. Never writes to them, never leaves this Mac."""
import argparse, base64, glob, hashlib, json, os, queue, re, select, struct, subprocess, tempfile, threading, time
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
CLAUDE = os.environ.get("CLAUDE_CONFIG_DIR") or os.path.expanduser("~/.claude")
PROJECTS = os.path.join(CLAUDE, "projects")
SESSIONS = os.path.join(CLAUDE, "sessions")
KEEP = 20 * 60      # finished agents stay in the office this long
QUIET = 10 * 60     # no activity for this long = asleep
MAX_GAP = 1.2       # replay: longest real pause between two events
PAGES = {"/": "index.html", "/station.js": "station.js", **{f"/vendor/{f}": f"vendor/{f}" for f in
         ("three.module.js", "three.core.js", "RoundedBoxGeometry.js", "RoomEnvironment.js",
          "loaders/GLTFLoader.js", "utils/BufferGeometryUtils.js", "utils/SkeletonUtils.js",
          *(f"postprocessing/{x}.js" for x in ("EffectComposer", "RenderPass", "UnrealBloomPass", "OutputPass", "Pass", "ShaderPass", "MaskPass", "BokehPass", "SMAAPass")),
          *(f"shaders/{x}.js" for x in ("CopyShader", "LuminosityHighPassShader", "OutputShader", "BokehShader", "SMAAShader")))}, "/models/kit.glb": "models/kit.glb", "/models/kit-fine.glb": "models/kit-fine.glb"}
SID = re.compile(r"^[0-9a-f-]{36}$")


def ts(s):
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()
    except Exception:
        return None


def short(s, n=90):
    s = " ".join(str(s).split())
    return s if len(s) <= n else s[:n - 1] + "…"


def plain(cmd):
    """A raw command as a person would say it."""
    c = re.sub(r"^(\s*(export\s+)?\w+=(\$\([^)]*\)|\"[^\"]*\"|'[^']*'|\S*)\s*[;&\n]*)+", "", str(cmd)).strip()
    c = re.sub(r"^\s*(cd\s+\S+\s*(&&|;|\n)\s*)+", "", c)
    for p, w in ((r"^python3?\b.*(<<|-c\b|-\s*$)", "a Python script"), (r"^node\b.*(<<|-e\b)", "a small script"), (r"^cat\s*>+", "saving a file"), (r"^(for|while|until|if)\b", "a short script")):
        if re.search(p, c.split("\n")[0]):
            return w
    if re.match(r"[\w-]+\s*\(\)\s*\{", c):
        return "a short script"
    host = re.search(r"https?://([\w.-]+)", c)
    if c.startswith(("curl", "wget")) and host:
        return host.group(1)
    said = {"sed": "Reading or editing a file", "awk": "Working through text", "cat": "Reading a file", "head": "Reading a file", "tail": "Reading a file", "ls": "Looking through a folder", "grep": "Searching the files", "rg": "Searching the files", "find": "Looking for files", "jq": "Reading data", "mkdir": "Making a folder", "cp": "Copying files", "mv": "Moving files", "rm": "Removing files", "kill": "Stopping a process", "ps": "Checking what is running", "lsof": "Checking what is running", "echo": "Printing results", "curl": "Fetching a page", "cmux": "Arranging the terminal", "chmod": "Changing file access", "wc": "Counting lines"}
    first = re.match(r"[\w./-]+", c)
    if first and os.path.basename(first.group()) in said:
        return said[os.path.basename(first.group())]
    c = re.split(r"\s*(?:&&|\|\||[;|\n]|2?>)\s*", c)[0]
    return re.sub(r"(?:~|\.{0,2})?/(?:[^\s/'\"]+/)+([^\s/'\"]+)", r"\1", c).replace('"', "").replace("'", "") or "a command"


def classify(name, inp):
    """tool call -> (activity, short label)"""
    n = name.lower()
    path = os.path.basename(str(inp.get("file_path") or inp.get("notebook_path") or ""))
    if name == "Bash":
        cmd = re.sub(r"^\s*(cd\s+\S+\s*(&&|;)\s*)+", "", str(inp.get("command", "")))
        act = "run"
        if re.match(r"(grep|rg|find|fd)\b", cmd):
            act = "search"
        elif re.match(r"(cat|head|tail|less|ls|jq|sed -n|wc)\b", cmd) and not re.search(r"<<|\s>", cmd[:200]):
            act = "read"
        return act, short(inp.get("description") or plain(cmd))
    if name in ("Read", "NotebookRead"):
        return "read", path
    if name in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
        return "write", path
    if name in ("Agent", "Task", "SendMessage"):
        return "delegate", short(inp.get("description") or inp.get("message") or "a teammate")
    if name == "Skill":
        return "read", short(str(inp.get("skill", "")) + " skill")
    if name in ("WebSearch", "Grep", "Glob", "ToolSearch") or "search" in n:
        return "search", short(inp.get("query") or inp.get("pattern") or name)
    if "figma" in n:
        return "draw", short(name.split("__")[-1].replace("_", " "))
    if name == "WebFetch" or "browser" in n or "playwright" in n:
        url = inp.get("url")
        return "web", (urlparse(str(url)).netloc or short(url)) if url else short(name.split("__")[-1].replace("_", " "))
    return "run", short(inp.get("description") or name.split("__")[-1].replace("_", " ").replace("-", " "))


DOING = [(r"\b(pytest|jest|vitest|playwright test|go test|cargo test|(npm|pnpm|yarn|bun)( run)? test\S*|rspec|unittest)\b", "Testing"),
         (r"\bgit push\b", "Pushing code"), (r"\bgh pr create\b", "Opening a PR"), (r"\bgh (pr|run|api)\b", "Checking GitHub"), (r"\bgit (commit|add)\b", "Committing"),
         (r"\b(npm|pnpm|yarn|bun|pip3?|brew|uv) (install|add|ci|i)\b", "Installing"), (r"\b(tsc|eslint|ruff|mypy|prettier)\b|\blint\b", "Checking code"),
         (r"(?:^|&&|;|\|)\s*(?:\w+=\S*\s+)*(kubectl( -\S+( \S+)?)* (apply|rollout|delete|scale|set|patch|create)|helm (upgrade|install|rollback)|terraform (apply|destroy)|vercel( deploy| --prod|\s*$)|(\S*/)?deploy\S*\.sh\b|(npm|pnpm|yarn|bun) run deploy\S*)", "Deploying"), (r"(?:^|&&|;|\|)\s*(kubectl|helm|terraform)\b", "Checking servers"), (r"\b(next build|vite build|docker build|make|xcodebuild|(npm|pnpm|yarn|bun)( run)? build)\b", "Building"),
         (r"^\s*(sleep|until|while)\b", "Waiting"), (r"\b(curl|wget|httpie)\b", "Calling an API"), (r"\b(psql|mysql|sqlite3|redis-cli)\b", "Querying data")]


def doing(name, inp):
    """A plain word for what this step is, when the tool alone doesn't say it."""
    if name == "Bash":
        cmd = re.sub(r"<<-?\s*['\"]?(\w+)['\"]?.*?(\n\1\b|\Z)", "", str(inp.get("command", "")), flags=re.S)       # not what a pasted script merely mentions
        cmd = re.sub(r"(['\"]).*?\1", "", cmd[:1500], flags=re.S)
        return next((w for p, w in DOING if re.search(p, cmd, re.M)), "")
    return {"AskUserQuestion": "Asking you", "ExitPlanMode": "Showing a plan", "TodoWrite": "Planning", "Monitor": "Watching", "Skill": "Loading a skill"}.get(name, "")


def reason(body):
    """First useful line of an error."""
    text = body if isinstance(body, str) else " ".join(str(b.get("text", "")) for b in body or [] if isinstance(b, dict))
    text = re.sub(r"[*`]+", "", re.sub(r"(?:~|/)(?:[^\s/'\":]+/)+([^\s/'\":]*)", r"\1", text))
    lines = [l.strip(" #-") for l in ANSI.sub("", re.sub(r"</?[\w-]+>", " ", text)).splitlines() if l.strip(" #")]
    lines = [l for l in lines if not re.search(r"\b0 (failed|errors?|failures?)\b", l)] or lines
    good = [l for l in lines if not re.fullmatch(r"(Exit code \d+|Error|### Error|Traceback.*)", l)]
    hit = next((l for l in good if re.search(r"error|fail|denied|not found|cannot|fatal|refused|timed? ?out", l, re.I)), (good or lines or [""])[0])
    return short(re.sub(r"^(Error|fatal|error|remote):\s*", "", hit), 110)


def gist(text):
    """The first sentence that says something, without markdown."""
    for l in str(text).splitlines():
        l = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", l)
        l = re.sub(r"^\s*(#+|>|[-*+]|\d+[.)])\s+", "", l)
        l = re.sub(r"[*`|]+|https?://\S+", " ", l)
        l = re.sub(r"(?:~|/)(?:[^\s/'\":]+/)+([^\s/'\":]*)", r"\1", " ".join(l.split()))
        if len(l.split()) >= 4 and not l.endswith(":") and not re.match(r"(File|Path|Files)\b.{0,3}:|\S+/", l) and not re.search(r"\.(md|json|py|ts|js|html|txt)$", l):
            parts, told = re.split(r"(?<=[.!?])\s", l), ""
            for x in parts:         # a short opener such as "Not ready." must stay attached to what follows
                told = (told + " " + x).strip()
                if len(told.split()) >= 4:
                    return short(told, 120)
    return ""


def aim(text):
    """An agent saying what it will do next, as a short instruction: 'I'll check X' -> 'Check X'."""
    if re.match(r"\W*(let me know|now that|nowhere|nothing|none|no)\b", str(text), re.I):
        return ""
    g = re.sub(r"^((ok|okay|good|great|right|now|next|so|then|first|yes)\b[,.:]?\s+)*(let me|i'll|i will|i'm going to|i need to|let's|time to)?\b\s*((now|first|then|also|quickly)\b)?\s*", "", gist(text), flags=re.I)
    return g[:1].upper() + g[1:].rstrip(".:") if len(g.split()) > 2 else ""


class Agent:
    def __init__(self, f):
        self.f, self.pos, self.rest = f, 0, b""
        parts = f.split(os.sep)
        self.id = os.path.basename(f)[6:-6]
        self.sid = parts[parts.index("subagents") - 1]
        self.started = self.last = None
        self.act, self.label = "think", ""
        self.tools = self.errors = self.active = 0
        self.err_at, self.report, self.handed = None, "", False
        self.log, self.meta, self.state = [], {}, "working"
        self.folder = ""
        self.fresh_state()
        self.read_meta()

    def fresh_state(self):
        self.open, self.why, self.blocked, self.trouble, self.cut, self.word, self.ctx, self.aim, self.failed = {}, "", False, "", False, "", 0, "", ""

    def read_meta(self):
        try:
            with open(self.f[:-6] + ".meta.json") as fh:
                self.meta = json.load(fh)
        except Exception:
            pass

    def read_new(self):
        """New complete lines since last call, parsed."""
        with open(self.f, "rb") as fh:
            fh.seek(self.pos)
            data = fh.read()
        self.pos += len(data)
        *lines, self.rest = (self.rest + data).split(b"\n")
        out = []
        for l in lines:
            try:
                out.append(json.loads(l))
            except Exception:
                pass
        return out

    def ingest(self, e):
        t = ts(e.get("timestamp") or "")
        if t is None or e.get("agentId", self.id) != self.id:     # only this agent's own steps
            return False
        if self.started is None and e.get("type") != "assistant":   # its brief can carry older timestamps
            return False
        self.started = self.started or t
        self.folder = self.folder or os.path.basename(e.get("cwd") or "")
        gap = t - (self.last or t)
        if 0 < gap < QUIET:         # a resumed agent's time off doesn't count as work
            self.active += gap
        self.last = max(self.last or t, t)
        msg = e.get("message") or {}
        c = msg.get("content")
        u = msg.get("usage") or {}
        if u:
            self.ctx = u.get("input_tokens", 0) + u.get("cache_read_input_tokens", 0) + u.get("cache_creation_input_tokens", 0) or self.ctx
        if e.get("isApiErrorMessage"):
            self.trouble = reason(c)
        elif e.get("type") == "assistant":
            self.trouble = ""
        if e.get("type") == "user":
            self.cut = "[Request interrupted by user" in str(c)[:400]
        if not isinstance(c, list):
            return False
        changed = False
        for b in c:
            if not isinstance(b, dict):
                continue
            kind = b.get("type")
            if e.get("type") == "assistant" and kind == "tool_use":
                changed = True
                inp = b.get("input") if isinstance(b.get("input"), dict) else {}
                if b.get("name") == "SubagentHandback":
                    self.handed = True
                    self.report = str(inp.get("message") or inp.get("report") or "")[:6000]
                    continue
                self.handed = False
                self.tools += 1
                self.act, self.label = classify(b.get("name", ""), inp)
                self.word = doing(b.get("name", ""), inp)
                if inp.get("description"):        # its own words beat a raw command
                    self.aim = self.label
                if b.get("name") == "AskUserQuestion":
                    self.label = short(((inp.get("questions") or [{}])[0] or {}).get("question") or "a question", 160)
                self.log = (self.log + [dict(t=t, act=self.act, label=self.label, w=doing(b.get("name", ""), inp))])[-14:]
                self.open[b.get("id")] = (t, b.get("name"), self.label, self.log[-1])
            elif e.get("type") == "assistant" and kind == "text" and b.get("text", "").strip():
                changed, self.handed = True, False
                self.act, self.label = "think", short(b["text"], 110)
                self.aim = aim(b["text"]) or self.aim
                self.report = b["text"][:6000]   # agents without a handback end on plain text
            elif e.get("type") == "user" and kind == "tool_result" and not b.get("is_error"):
                if self.open.pop(b.get("tool_use_id"), None):
                    changed, self.why, self.blocked = True, "", False
            elif e.get("type") == "user" and kind == "tool_result":
                changed = True
                step = self.open.pop(b.get("tool_use_id"), None)
                self.failed = step[2] if step else self.label
                self.why = reason(b.get("content"))
                self.blocked = bool(re.search(r"permission for this action|permission to use|doesn't want to proceed|hook error", str(b.get("content"))[:600], re.I))
                self.errors += 1
                self.err_at = t
                entry = step[3] if step else self.log[-1] if self.log else None
                if entry:
                    entry["err"] = True
        return changed

    def settle(self, now, replay_over=None):
        old, idle = self.state, now - (self.last or now)
        if replay_over is not None:
            self.state = "done" if replay_over and (self.handed or self.meta.get("finished")) else "working"
        elif self.handed or (self.meta.get("finished") and idle > 4):
            self.state = "done"
        else:
            self.state = "quiet" if idle > QUIET or self.cut else "working"
        return old != self.state

    def view(self):
        m = self.meta
        return dict(id=self.id, sid=self.sid, type=m.get("agentType") or "agent",
                    desc=m.get("description") or "Untitled task", model=m.get("model") or "",
                    active=self.active, last=self.last, state=self.state, act=self.act,
                    label=self.label, tools=self.tools, errors=self.errors, errAt=self.err_at,
                    word=self.word, aim=self.aim, gist=gist(self.report) if self.state in ("done", "waiting") else "", why=self.why, failed=self.failed, blocked=self.blocked, trouble=self.trouble, cut=self.cut, ctx=self.ctx,
                    since=min((v[0] for v in self.open.values()), default=None), ask=any(v[1] in ("AskUserQuestion", "ExitPlanMode") for v in self.open.values()),
                    log=self.log, report=self.report if self.state == "done" else "")


NOTE = re.compile(r"<task-notification>.*?<tool-use-id>([^<]+)</tool-use-id>(.*?)</task-notification>", re.S)
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07")


class Task:
    """One background command or monitor."""
    def __init__(self, sid, uid, name, inp, t):
        self.id, self.sid, self.started, self.last = uid, sid, t, t
        self.type = "monitor" if name == "Monitor" else "command"
        self.desc = short(inp.get("description") or plain(inp.get("command") or "")[:1].upper() + plain(inp.get("command") or "")[1:])
        self.command = str(inp.get("command") or "")[:1500]
        self.out, self.state, self.result, self.lines, self.seen, self.stopped = "", "working", "", [], None, False

    def look(self):
        """Pick up new output. True if there is some."""
        try:
            st = os.stat(self.out)
            if (st.st_size, st.st_mtime) == self.seen:
                return False
            self.seen = (st.st_size, st.st_mtime)
            with open(self.out, "rb") as fh:
                fh.seek(max(0, st.st_size - 6000))
                text = ANSI.sub("", fh.read().decode("utf-8", "replace")).replace("\r", "\n")
        except OSError:
            return False
        self.lines = [short(l, 160) for l in text.split("\n") if l.strip()][-14:]
        if self.state == "working":
            self.last = max(self.last, st.st_mtime)
        return True

    def view(self):
        return dict(id=self.id, sid=self.sid, task=True, type=self.type, desc=self.desc, command=self.command,
                    active=max(0, self.last - self.started), last=self.last, state=self.state, act="run",
                    label=self.lines[-1] if self.lines else "", result=self.result, stopped=self.stopped, lines=self.lines,
                    tools=0, errors=0, errAt=None, log=[], report="", model="")


class Shells:
    """Finds the background commands started in one transcript."""
    WORDS = (b'"name":"Bash"', b'"name":"Monitor"', b'"backgroundTaskId"', b"<task-notification>", b'"tool_result"')

    def __init__(self, sid):
        self.sid, self.calls, self.tasks, self.folder = sid, {}, {}, ""

    def feed(self, e):
        """Transcript entry -> tasks that changed."""
        t, kind, out = ts(e.get("timestamp") or ""), e.get("type"), []
        c = (e.get("message") or {}).get("content")
        self.folder = self.folder or os.path.basename(e.get("cwd") or "")
        if kind == "assistant" and isinstance(c, list):
            for b in c:
                if isinstance(b, dict) and b.get("type") == "tool_use" and b.get("name") in ("Bash", "Monitor"):
                    self.calls[b.get("id")] = (b["name"], b.get("input") or {}, t)
        elif kind == "user" and isinstance(c, list):
            for b in c:
                uid = b.get("tool_use_id") if isinstance(b, dict) else None
                if uid not in self.calls:
                    continue
                name, inp, t0 = self.calls.pop(uid)
                res = e.get("toolUseResult")
                res = res if isinstance(res, dict) else {}
                if uid not in self.tasks and (res.get("backgroundTaskId") or name == "Monitor" and not b.get("is_error")):
                    k = self.tasks[uid] = Task(self.sid, uid, name, inp, t0 or t or time.time())
                    path = re.search(r"(/\S+/tasks/\w+\.output)", str(b.get("content")))
                    k.folder = self.folder
                    k.out = res.get("backgroundOutputPath") or (path.group(1) if path else "")
                    out.append(k)
        if kind in ("user", "queue-operation", "attachment"):
            for uid, body in NOTE.findall(self.text(e)):
                k, st = self.tasks.get(uid), re.search(r"<status>(\w+)</status>", body)
                if k and st and k.state == "working":
                    self.end(k, st.group(1), body, t)
                    out.append(k)
        return out

    @staticmethod
    def text(e):
        a, c = e.get("attachment") or {}, (e.get("message") or {}).get("content")
        return "\n".join(str(x) for x in (e.get("content"), c, a.get("prompt")) if x)

    @staticmethod
    def end(k, status, body, t):
        code = re.search(r"exit code (\d+)", body)
        k.look()
        k.last = max(k.last, t or 0)
        k.stopped = status in ("killed", "stopped") or bool(code) and code.group(1) in ("130", "137", "143", "144")
        k.state = "done" if status == "completed" or k.stopped else "failed"
        k.result = "stopped on purpose" if k.stopped else f"exit code {code.group(1)}" if code else status


def held(paths):
    """Which of these output files some process still has open; None if we can't tell."""
    try:
        r = subprocess.run(["/usr/sbin/lsof", "-Fn", "--", *paths], capture_output=True, text=True, timeout=5)
        return {os.path.realpath(l[1:]) for l in r.stdout.splitlines() if l.startswith("n")}
    except Exception:
        return None


class Lead(Agent):
    """The main Claude of a tab: the one that talks to you and sends the others out."""
    def __init__(self, sid):
        self.id, self.sid, self.folder, self.meta = "lead-" + sid, sid, "", {"agentType": "lead", "description": "Lead agent"}
        self.started = self.last = self.err_at = None
        self.act, self.label, self.report, self.log = "think", "", "", []
        self.tools = self.errors = self.active = 0
        self.handed, self.turn, self.state = False, False, "working"
        self.needs, self.shut, self.idle, self.busy = "", False, False, False
        self.fresh_state()

    def ingest(self, e):
        before = self.turn
        changed = super().ingest(e)
        m = e.get("message") or {}
        c = m.get("content")
        if e.get("type") == "assistant":
            self.turn = m.get("stop_reason") in ("end_turn", "stop_sequence")
        elif e.get("type") == "user":
            text = c if isinstance(c, str) else " ".join(str(b.get("text", "")) for b in c or [] if isinstance(b, dict))
            self.turn = "[Request interrupted by user" in text
            if self.started and not self.turn and not any(isinstance(b, dict) and b.get("type") == "tool_result" for b in (c if isinstance(c, list) else [])):
                self.act, self.label, changed = "think", "", True      # a new message came in
                self.why, self.blocked, self.trouble, self.word, self.aim = "", False, "", "", ""
                self.open.clear()
        return changed or before != self.turn

    def settle(self, now, replay_over=None):
        old = self.state
        self.state = "waiting" if self.turn or self.idle and replay_over is None and now - (self.last or now) > 3 else "quiet" if replay_over is None and not self.busy and now - (self.last or now) > QUIET else "working"
        return old != self.state

    def view(self):
        return dict(super().view(), lead=True, needs=self.needs, shut=self.shut, report=self.report if self.state == "waiting" else "")


NOTE_LINES = (b'"type":"assistant"', b'"type":"user"')


def title(sid, folder="", cache={}):
    old = cache.get(sid)
    if old and time.time() - old[0] < 30:
        return old[1]
    name = ""
    for f in glob.glob(f"{PROJECTS}/*/{sid}.jsonl"):
        find = re.compile(rb'"type":"(?:custom|ai)-title","(?:customTitle|aiTitle)":("(?:[^"\\]|\\.)*")').findall
        with open(f, "rb") as fh:
            fh.seek(max(0, os.path.getsize(f) - 400_000))
            found = find(fh.read())
            if not found and not old:       # quiet tab: the title is further back
                fh.seek(0)
                found = find(fh.read())
        if found:
            name = json.loads(found[-1])
    cache[sid] = (time.time(), name or (old and old[1]) or (f"Untitled tab in {folder}" if folder else f"Session {sid[:8]}"))
    return cache[sid][1]


def transcripts(sid="*"):
    for f in glob.glob(f"{PROJECTS}/*/{sid}/subagents/**/agent-*.jsonl", recursive=True):
        if not f.startswith(f"{PROJECTS}/-private-var-folders"):    # automated test runs
            yield f


def version():
    """Changes when the page's own files do, so open pages know to reload."""
    return max(int(os.path.getmtime(os.path.join(HERE, f))) for f in ("index.html", "station.js", "models/kit.glb"))


class Office:
    """Follows live transcripts and tells every open page what changed."""
    def __init__(self):
        self.agents, self.subs, self.lock, self.every = {}, set(), threading.Lock(), {}
        self.scanned = self.checked = 0
        self.shells, self.mains, self.shown = {}, {}, {}     # background commands
        self.leads, self.led, self.open = {}, set(), set()

    def message(self, a):
        return dict(kind="agent", agent=a.view(), floor=title(a.sid, getattr(a, "folder", "")))

    def send(self, msg):
        for q in list(self.subs):
            try:
                q.put_nowait(msg)
            except queue.Full:          # a page that stopped listening; it reconnects by itself
                self.subs.discard(q)

    def tick(self):
        now = time.time()
        if now - self.scanned > 3:      # looking for new agents is the costly part
            self.scanned = now
            for f in transcripts():
                if f not in self.agents and now - os.path.getmtime(f) < KEEP:
                    self.agents[f] = Agent(f)
        for f, a in list(self.agents.items()):
            if not os.path.exists(f) or (a.last and now - max(a.last, os.path.getmtime(f)) > KEEP):
                del self.agents[f]
                self.send(dict(kind="leave", id=a.id, sid=a.sid))
                continue
            if a.state != "done" or os.path.getsize(f) > a.pos:
                a.read_meta()
            new = a.read_new()
            changed = any([a.ingest(e) for e in new])
            sh = self.shells.setdefault(f, Shells(a.sid))
            for e in new:
                sh.feed(e)
            if (a.settle(now) or changed) and a.started:
                self.send(self.message(a))
        self.tasks(now)

    def tasks(self, now):
        if now == self.scanned:
            for f in glob.glob(f"{PROJECTS}/*/*.jsonl"):
                if f not in self.mains and not f.startswith(f"{PROJECTS}/-private-var-folders") and (now - os.path.getmtime(f) < KEEP or os.path.basename(f)[:-6] in self.open):
                    self.mains[f] = [0, b""]
                    self.shells[f] = Shells(os.path.basename(f)[:-6])
        for f, st in self.mains.items():
            try:
                if os.path.getsize(f) <= st[0]:
                    continue
                with open(f, "rb") as fh:
                    fh.seek(st[0])
                    data = fh.read()
            except OSError:
                continue
            st[0] += len(data)
            *lines, st[1] = (st[1] + data).split(b"\n")
            lead = self.leads.get(f)
            if not lead:
                lead = self.leads[f] = Lead(os.path.basename(f)[:-6])
            recent = sum(map(len, lines)) - 3_000_000       # a long history only matters for its end
            for l in lines:
                recent -= len(l)
                if recent < 0 and any(w in l for w in NOTE_LINES):
                    try:
                        lead.fresh = lead.ingest(json.loads(l)) or getattr(lead, "fresh", False)
                    except ValueError:
                        pass
                if any(w in l for w in Shells.WORDS):
                    try:
                        self.shells[f].feed(json.loads(l))
                    except ValueError:
                        pass
        live = {}
        for f in glob.glob(f"{SESSIONS}/*.json"):
            try:
                with open(f) as fh:
                    d = json.load(fh)
                os.kill(int(d["pid"]), 0)
                live[d.get("sessionId")] = d
            except (OSError, ValueError, KeyError, TypeError):
                pass
        self.open = set(live)
        every = {k.id: k for s in list(self.shells.values()) for k in s.tasks.values()}
        for k in every.values():
            if live and k.state == "working" and k.sid not in live and now - k.started > 15 and (k.type == "monitor" or not k.out):
                k.state, k.result, k.stopped = "done", "ended with its tab", True
        if now - self.checked > 12:     # a command can die without telling anyone
            self.checked = now
            run = [k for k in every.values() if k.state == "working" and k.type == "command" and now - k.started > 15]
            there = [k.out for k in run if os.path.exists(k.out)]
            alive = held(there) if there else set()
            for k in run if alive is not None else []:
                if os.path.realpath(k.out) not in alive:
                    if k.id in self.shown and not getattr(k, "gone", 0):
                        k.gone = now        # give its own finish message a moment to arrive
                    elif now - getattr(k, "gone", 0) > 10:
                        k.state, k.result, k.stopped = "done", "ended, result unknown", True
        for k in every.values():
            if k.state == "working":
                k.look()
            fresh = k.state == "working" or now - k.last < (KEEP if k.state == "failed" else 5 * 60)     # finished commands clear away sooner
            view = (k.state, k.seen, k.result)
            if fresh and self.shown.get(k.id) != view:
                self.shown[k.id] = view
                self.send(self.message(k))
            elif not fresh and self.shown.pop(k.id, None):
                self.send(dict(kind="leave", id=k.id, sid=k.sid))
        self.every = every
        for a in self.leads.values():
            d = live.get(a.sid)
            needs = str(d.get("waitingFor") or "your OK") if d and (d.get("waitingFor") or str(d.get("status")).startswith(("wait", "needs", "permission"))) else ""
            a.busy = bool(d) and d.get("status") == "busy"
            shut = bool(live) and d is None
            a.idle = bool(d) and d.get("status") == "idle"
            if (needs, shut) != (a.needs, a.shut):
                a.needs, a.shut, a.fresh = needs, shut, True
        crew = {a.sid for a in self.agents.values() if a.started} | {every[i].sid for i in self.shown if i in every}
        for a in self.leads.values():
            if not a.started:
                continue
            if now - a.last < KEEP or a.sid in crew or a.needs or a.sid in live:      # an open tab always has its captain
                if a.settle(now) or getattr(a, "fresh", False) or a.id not in self.led:
                    a.fresh = False
                    self.led.add(a.id)
                    self.send(self.message(a))
            elif a.id in self.led:
                self.led.discard(a.id)
                self.send(dict(kind="leave", id=a.id, sid=a.sid))

    def run(self):
        while True:
            with self.lock:
                try:
                    self.tick()
                except Exception as e:
                    print("tick:", repr(e), flush=True)
            time.sleep(0.7)

    def live(self):
        q = queue.Queue(1000)
        with self.lock:
            first = [self.message(a) for a in self.agents.values() if a.started]
            first += [self.message(a) for a in self.leads.values() if a.id in self.led]
            first += [self.message(self.every[i]) for i in self.shown if i in self.every]
            self.subs.add(q)
        try:
            yield dict(kind="hello", clock=time.time(), speed=1, v=version())
            yield from first
            while True:
                try:
                    yield dict(q.get(timeout=10), clock=time.time())
                except queue.Empty:
                    yield dict(kind="tick", clock=time.time())
        finally:
            self.subs.discard(q)


def replay(sid, speed):
    agents = [Agent(f) for f in transcripts(sid)]
    line, final = [], {}
    for a in agents:
        for e in a.read_new():
            t = ts(e.get("timestamp") or "")
            if t:
                line.append((t, a.id, a, e))
                final[a.id] = t
    shells, lead, begin = Shells(sid), Lead(sid), min([x[0] for x in line], default=0)
    for f in glob.glob(f"{PROJECTS}/*/{sid}.jsonl"):
        with open(f, "rb") as fh:
            for l in fh:
                if any(w in l for w in Shells.WORDS + NOTE_LINES):
                    e = json.loads(l)
                    t = ts(e.get("timestamp") or "")
                    if t and t > begin - 60:
                        line.append((t, "", None, e))
    line.sort(key=lambda x: x[:2])
    yield dict(kind="hello", clock=line[0][0] if line else 0, speed=speed, replay=True)
    prev = line[0][0] if line else 0
    for t, _, a, e in line:
        time.sleep(min(MAX_GAP, max(0, (t - prev) / speed)))
        prev = t
        for k in shells.feed(e):
            yield dict(kind="agent", agent=k.view(), floor=title(sid), clock=t)
        if a is None:
            if lead.ingest(e) | lead.settle(t, False) and lead.started:
                yield dict(kind="agent", agent=lead.view(), floor=title(sid), clock=t)
            continue
        changed, fresh = a.ingest(e), a.started == t
        if not a.started:
            continue
        if a.settle(t, t >= final[a.id]) or changed or fresh:
            yield dict(kind="agent", agent=a.view(), floor=title(a.sid, a.folder), clock=t)
    yield dict(kind="end", clock=prev)


OFFICE = Office()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        # Transcripts are private: refuse any page reaching us through another hostname.
        if (self.headers.get("Host") or "").split(":")[0] not in ("127.0.0.1", "localhost"):
            return self.send_error(403)
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        if u.path in PAGES:
            with open(os.path.join(HERE, PAGES[u.path]), "rb") as fh:
                body = fh.read()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8" if u.path == "/" else "model/gltf-binary" if u.path.endswith(".glb") else "text/javascript; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
        elif u.path == "/events":
            sid, rep = q.get("session"), q.get("replay")
            if any(s and not SID.match(s) for s in (sid, rep)):
                return self.send_error(400)
            try:
                speed = min(500.0, max(1.0, float(q.get("speed", 30))))
            except ValueError:
                return self.send_error(400)
            key, own = self.headers.get("Sec-WebSocket-Key"), "http://" + (self.headers.get("Host") or "")
            if key:
                if self.headers.get("Origin") != own:       # any website may open a socket, so only ours gets one
                    return self.send_error(403)
                self.protocol_version = "HTTP/1.1"
                self.send_response(101)
                self.send_header("Upgrade", "websocket")
                self.send_header("Connection", "Upgrade")
                self.send_header("Sec-WebSocket-Accept", base64.b64encode(hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode())
            else:
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.close_connection = True
            self.connection.settimeout(30)
            src = replay(rep, speed) if rep else OFFICE.live()
            try:
                for m in src:
                    if sid and m.get("agent", m).get("sid", sid) != sid:
                        continue
                    data = json.dumps(m).encode()
                    if key:
                        if select.select([self.connection], [], [], 0)[0] and not self.connection.recv(4096):
                            break
                        n = len(data)
                        data = (bytes([129, n]) if n < 126 else b"\x81\x7e" + struct.pack(">H", n) if n < 65536 else b"\x81\x7f" + struct.pack(">Q", n)) + data
                        self.wfile.write(data)
                    else:
                        self.wfile.write(b"data: " + data + b"\n\n")
                    self.wfile.flush()
            except OSError:
                pass
            finally:
                src.close()
        else:
            self.send_error(404)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--port", type=int, default=4777)
    p.add_argument("--demo", action="store_true", help="show an invented crew instead of your own sessions")
    args = p.parse_args()
    port = args.port
    if args.demo:
        import demo
        CLAUDE = tempfile.mkdtemp(prefix="agent-station-demo-")
        PROJECTS, SESSIONS = os.path.join(CLAUDE, "projects"), os.path.join(CLAUDE, "sessions")
        threading.Thread(target=demo.play, args=(CLAUDE,), daemon=True).start()
    srv = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    srv.daemon_threads = True
    threading.Thread(target=OFFICE.run, daemon=True).start()
    print(f"Agent station: http://127.0.0.1:{port}/", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
