"""An invented crew for `server.py --demo`: writes the kind of files Claude Code writes, into a throwaway folder.

A small lab at work: three builders, a skeptic, two judges, a librarian and one background command."""
import json, os, time, uuid
from datetime import datetime, timezone

SID = "00000000-0000-4000-8000-000000000001"
CREW = [  # seconds from the start, kind, task, its steps, how it ends
    (3, "general-purpose", "Build: rank by distance", "build", "Distance alone scores 6.1. It sends people to the nearest bad cafe."),
    (5, "general-purpose", "Build: rank by mood", "build", "Ranking by mood scores 6.9, the best so far."),
    (7, "Plan", "Build: rank by time of day", "stuck", "Time of day scores 6.4. Late nights are still weak."),
    (15, "Explore", "Skeptic: break all three", "read", "Two of three ideas fail when the city is small."),
    (24, "general-purpose", "Judge A: 20 cases, blind", "judge", "Version two wins 14 of 20 cases."),
    (26, "general-purpose", "Judge B: 20 cases, blind", "judge", "Version two wins 13 of 20, and one is a tie."),
    (34, "web-fetch", "Check the opening hours", "web", "Three places have closed. The rest are right."),
]
STEPS = {
    "build": [("Read", {"file_path": "/lab/cases/case-07.json"}), ("Write", {"file_path": "/lab/ideas/rank.py"}), ("Bash", {"command": "pytest -q", "description": "Test the new ranking"}), ("Edit", {"file_path": "/lab/ideas/rank.py"}), ("Bash", {"command": "python3 score.py", "description": "Score it on 20 cases"})],
    "read": [("Read", {"file_path": "/lab/ideas/rank.py"}), ("Grep", {"pattern": "distance"}), ("Read", {"file_path": "/lab/cases/case-12.json"}), ("Bash", {"command": "python3 attack.py", "description": "Try a town with four places"})],
    "judge": [("Read", {"file_path": f"/lab/screens/screen-{n:02d}.md"}) for n in (3, 8, 11, 14, 17, 19)],
    "web": [("WebSearch", {"query": "museum opening hours monday"}), ("WebFetch", {"url": "https://example.com/hours"}), ("WebFetch", {"url": "https://example.org/visit"})],
}
STEPS["stuck"] = STEPS["build"]
SAYS = {"build": "I'll test this idea on the hidden cases", "stuck": "I'll look at the late night cases again", "read": "I'll try to break the first idea", "judge": "I'll score the next screen without knowing which version it is", "web": "I'll check the hours of each place"}


def line(path, kind, content, sid=SID, agent=None, **more):
    now = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    e = dict(type=kind, timestamp=now, sessionId=sid, cwd="/lab", message=dict(role=kind, content=content, **more.pop("message", {})), **more)
    if agent:
        e["agentId"] = agent
    with open(path, "a") as fh:
        fh.write(json.dumps(e, separators=(",", ":")) + "\n")


def use(name, inp):
    return dict(type="tool_use", id="toolu_" + uuid.uuid4().hex[:20], name=name, input=inp)


def result(call, text="ok", bad=False):
    return [dict(type="tool_result", tool_use_id=call["id"], content=text, is_error=bad)]


def scene(root):
    """One run of the lab, as (second, what to do)."""
    base = os.path.join(root, "projects", "-lab")
    main, subs = os.path.join(base, SID + ".jsonl"), os.path.join(base, SID, "subagents")
    os.makedirs(subs, exist_ok=True)
    os.makedirs(os.path.join(root, "sessions"), exist_ok=True)
    for f in [main] + [os.path.join(subs, x) for x in os.listdir(subs)]:
        if os.path.exists(f):
            os.remove(f)

    def session(status, **more):
        with open(os.path.join(root, "sessions", "demo.json"), "w") as fh:
            json.dump(dict(pid=os.getpid(), sessionId=SID, status=status, **more), fh)

    out, held = os.path.join(root, "score.output"), []      # the file stays open, as a running command's does
    todo = [(0, lambda: (session("busy"), line(main, "user", "Make the feed better tonight. I am going to sleep."), held.append(open(out, "w")))),
            (1, lambda: line(main, "assistant", [dict(type="text", text="I'll start three builders with three different ideas.")]))]
    with open(main, "w") as fh:
        fh.write('{"type":"custom-title","customTitle":"The night lab"}\n')
    # the main Claude hands out work
    for at, _, task, _, _ in CREW:
        call = use("Agent", dict(description=task))
        todo += [(at - 1, lambda c=call: line(main, "assistant", [c])), (at, lambda c=call: line(main, "user", result(c, "started")))]
    # one background command
    bg = use("Bash", dict(command="python3 score_all.py", description="Score every screen again", run_in_background=True))
    todo += [(10, lambda: line(main, "assistant", [bg])),
             (10.5, lambda: line(main, "user", result(bg, "running"), toolUseResult=dict(backgroundTaskId="demo", backgroundOutputPath=out)))]

    def scored(n):
        held[0].write(f"{n * 40} of 360 screens scored\n")
        held[0].flush()
    todo += [(12 + n * 5, lambda n=n: scored(n)) for n in range(1, 10)]
    todo.append((58, lambda: line(main, "user", f'<task-notification><tool-use-id>{bg["id"]}</tool-use-id><status>completed</status> exit code 0</task-notification>')))
    # the crew
    for n, (at, kind, task, plan, end) in enumerate(CREW):
        aid = f"a{n}{uuid.uuid4().hex[:14]}"
        f = os.path.join(subs, f"agent-{aid}.jsonl")

        def begin(f=f, aid=aid, kind=kind, task=task):
            with open(f[:-6] + ".meta.json", "w") as fh:
                json.dump(dict(agentType=kind, description=task), fh)
            line(f, "user", task, agent=aid)
        todo.append((at, begin))
        t = at + 1.5
        todo.append((t, lambda f=f, aid=aid, s=SAYS[plan]: line(f, "assistant", [dict(type="text", text=s)], agent=aid)))
        steps = STEPS[plan] * (2 if plan in ("build", "stuck", "read") else 1)
        for i, (name, inp) in enumerate(steps):
            call, bad = use(name, inp), plan == "stuck" and i in (2, 4, 7)
            todo.append((t + 1.2, lambda f=f, aid=aid, c=call: line(f, "assistant", [c], agent=aid)))
            t += 4.2 + (n * 7 + i * 3) % 4 * .7
            todo.append((t, lambda f=f, aid=aid, c=call, b=bad: line(f, "user", result(c, "Error: 3 tests failed" if b else "ok", b), agent=aid)))
        todo.append((t + 1, lambda f=f, aid=aid, e=end: line(f, "assistant", [use("SubagentHandback", dict(message=e))], agent=aid)))
    last = max(x[0] for x in todo)
    todo += [(last + 3, lambda: (line(main, "assistant", [use("AskUserQuestion", dict(questions=[dict(question="Version two won. Shall I open the pull request?")]))]), session("waiting", waitingFor="your answer"))),
             (last + 25, lambda: None)]
    return sorted(todo, key=lambda x: x[0])


def play(root):
    while True:
        start = time.time()
        for at, do in scene(root):
            time.sleep(max(0, start + at - time.time()))
            do()
