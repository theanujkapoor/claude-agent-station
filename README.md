# Claude agent station

See your Claude Code agents as small robots at work on a space station.

![The station with a crew at work](docs/station.gif)

Each robot is a real agent. It rolls to its desk when the agent starts, looks worried when a step fails, and cheers when it is done. One line at the top tells you if anybody needs you.

## Try it in a minute

You need Python 3.9 or newer, on macOS or Linux. Nothing to install.

```
git clone https://github.com/theanujkapoor/claude-agent-station
cd claude-agent-station
python3 server.py --demo
```

Open http://127.0.0.1:4777. The demo shows an invented crew.

## See your own agents

```
python3 server.py
```

| Address | What you see |
|---|---|
| `/` | every open Claude Code session |
| `/?session=<id>` | one session |
| `/?replay=<id>&speed=60` | a past session, played back |

## What the colours mean

| Colour | Meaning |
|---|---|
| Blue | working |
| Orange | slow, or waiting for something |
| Pink | needs you |
| White | your turn |
| Red | a problem |
| Green | done |

## How it works

- Claude Code already writes a transcript of every session under `~/.claude/projects`. `server.py` reads those files as they grow.
- It turns each step into a plain word (reading, testing, stuck) and sends it to the page.
- `station.js` draws the robots with three.js.

That format is not an official API, so a Claude Code update can break something. Please open an issue if it does.

## Your data

- It runs on your computer and answers only on `127.0.0.1`.
- It reads transcripts. It never changes them, and sends nothing anywhere.
- Task names and results are on the screen, so look before you share a recording. Use `--demo` for one.

## Make it yours

- Robot names: `LEAD` and `TEAM` near the top of `station.js`.
- Robots and desks: `models/build.py`, run with Blender 4.5: `blender -b --factory-startup -P models/build.py`, and again with `-- --hi` for the close-up models.
- Your own agent types: `BUILD` in `station.js` says which robot each type gets.

## License

MIT. three.js is included under its own MIT license (`vendor/THREE-LICENSE`).

Not made or endorsed by Anthropic.
