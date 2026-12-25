import * as THREE from "three"
import { RoundedBoxGeometry } from "/vendor/RoundedBoxGeometry.js"
import { RoomEnvironment } from "/vendor/RoomEnvironment.js"
import { GLTFLoader } from "/vendor/loaders/GLTFLoader.js"
import { EffectComposer } from "/vendor/postprocessing/EffectComposer.js"
import { RenderPass } from "/vendor/postprocessing/RenderPass.js"
import { UnrealBloomPass } from "/vendor/postprocessing/UnrealBloomPass.js"
import { Pass, FullScreenQuad } from "/vendor/postprocessing/Pass.js"
import { BokehPass } from "/vendor/postprocessing/BokehPass.js"
import { ShaderPass } from "/vendor/postprocessing/ShaderPass.js"
import { SMAAPass } from "/vendor/postprocessing/SMAAPass.js"
import { OutputPass } from "/vendor/postprocessing/OutputPass.js"
import { mergeGeometries } from "/vendor/utils/BufferGeometryUtils.js"

/* ================= small helpers ================= */
const $ = (t, c, txt) => { const e = document.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e }
const byId = id => document.getElementById(id)
const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822519); return (h ^ h >>> 13) >>> 0 }
const pick = (a, h) => a[h % a.length], rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, k) => a + (b - a) * k
const still = matchMedia("(prefers-reduced-motion:reduce)").matches
const over = byId("over"), dlg = byId("dlg")

/* ================= cast ================= */
const SHELL = { cream: 0xFFF4E4, teal: 0x4CCBBE, coral: 0xFF7F66, blue: 0x5C9BFF, violet: 0xA184FF, slate: 0x93A8DA, green: 0x6BD083, pink: 0xFF8DBB }
const ACCENT = [0x0E8C8C, 0x2461C4, 0x6A48C8, 0xC93A6E, 0x2E8B4A, 0x1C9BC0, 0x8A3FB0, 0x3557A8]
const CAST = {   // one build per agent type that really shows up
  builder: { is: "builder robot", led: "#7CF5D2", shells: ["cream", "teal", "coral", "blue", "violet", "slate"] },
  courier: { is: "courier drone", led: "#FFD75E", shells: ["slate", "blue", "cream", "teal"] },
  split: { is: "twin-head robot", led: "#FF9AD5", shells: ["violet", "pink", "teal"] },
  scout: { is: "scout robot", led: "#7FD8FF", shells: ["coral", "green", "cream"] },
  gardener: { is: "gardener robot", led: "#B8F28A", shells: ["green", "cream", "teal"] },
  architect: { is: "architect robot", led: "#FFC38A", shells: ["blue", "slate", "cream"] },
  captain: { is: "lead robot", led: "#7FE9FF", shells: ["cream"] },
  mush: { is: "mushroom forager", led: "#C9A6FF", shells: ["cream"] },
  volt: { is: "pocket storm", led: "#8FE4FF", shells: ["cream"] },
  moon: { is: "tiny stargazer", led: "#FFD98A", shells: ["cream"] },
  cat: { is: "robot cat", led: "#6FE3FF", shells: ["cream"] },
  unit: { is: "worker unit", led: "#FFC24D", shells: ["slate", "coral", "teal", "cream"] },
  tv: { is: "utility robot", led: "#8BE0B0", shells: ["pink", "cream", "slate", "teal"] }
}
const BUILD = { "general-purpose": "builder", "web-fetch": "courier", fork: "split", Explore: "scout", growth: "gardener", Plan: "architect" }
const GUESTS = { 1: "mush", 3: "volt", 5: "moon" }, LINES = { mush: ["Oh!", "Found\none!", "Hmm?"], volt: ["Zap!", "Bzz\nbzz", "Rumble"], moon: ["Look,\na star!", "Shhh", "★"] }
const buildOf = a => a.lead ? "captain" : a.task ? "unit" : a.type == "growth" ? "mush" : a.type == "general-purpose" && GUESTS[a.h % 9] ? GUESTS[a.h % 9] : BUILD[a.type] || "tv"
// Rename your crew here: the main Claude, then its subagents in the order they start.
const LEAD = "Captain", TEAM = ["Pip", "Juno", "Moss", "Otto", "Wren", "Tiko", "Bram", "Lumen"]

/* ================= moods: each one is caused by something the agent really did =================
   lid 0 open..1 shut, tilt + angry / - sad, smile -1..1, open mouth 0..1, eye size, odd = one brow up */
const F = (o = {}) => ({ lid: 0, tilt: 0, smile: .3, open: 0, size: 1, odd: 0, arc: 0, x: 0, ...o })
const MOOD = {
  focused: { f: F({ lid: .1, tilt: .16, smile: .35, size: 1.04 }), why: "working through a step" },
  absorbed: { f: F({ lid: .13, smile: .3, size: 1.02 }), why: "reading closely" },
  curious: { f: F({ size: 1.14, odd: .3, smile: .3 }), why: "looking for something" },
  pondering: { f: F({ lid: .05, odd: .34, smile: .12 }), why: "thinking it over" },
  inspired: { f: F({ size: 1.1, smile: .9 }), why: "designing something" },
  chatty: { f: F({ smile: .5, open: .5 }), why: "briefing a teammate" },
  excited: { f: F({ size: 1.15, smile: 1, open: .5 }), why: "just arrived" },
  startled: { f: F({ size: 1.36, smile: 0, open: .8 }), why: "a step just failed" },
  worried: { f: F({ size: 1.06, tilt: -.5, smile: -.6 }), why: "its last step failed" },
  frustrated: { f: F({ lid: .2, tilt: .75, smile: -.8 }), why: "several recent steps failed" },
  relieved: { f: F({ lid: .42, tilt: -.15, smile: .7 }), why: "it got past an error" },
  impatient: { f: F({ lid: .38, tilt: .2, smile: -.3, odd: .15 }), why: "waiting on a slow step" },
  bored: { f: F({ lid: .58, smile: -.15 }), why: "stuck waiting for minutes" },
  weary: { f: F({ lid: .46, tilt: -.28, smile: -.12 }), why: "it has done over 80 steps" },
  overjoyed: { f: F({ arc: 1, smile: 1, open: .9 }), why: "it just finished" },
  proud: { f: F({ arc: 1, smile: .75 }), why: "the job is done" },
  asleep: { f: F({ lid: 1, smile: 0 }), why: "no activity for a while" },
  ready: { f: F({ size: 1.08, smile: .75 }), why: "it is waiting for your next message" },
  playful: { f: F({ size: 1.06, smile: 1 }), why: "it is taking a break" },
  calling: { f: F({ size: 1.2, smile: .5, open: .35 }), why: "it needs something from you" },
  busy: { f: F({ lid: .08, tilt: .1, smile: .4 }), why: "its command is still running" },
  watchful: { f: F({ size: 1.15, smile: .1 }), why: "it is watching for a change" },
  broken: { f: F({ x: 1, smile: -.7 }), why: "its command failed" },
  friendly: { f: F({ size: 1.1, smile: 1 }), why: "it noticed you" }
}
const BODY = {   // head forward, antennas forward(+)/back(-), antennas apart, brows up, grip
  focused: [.2, .2, .2, .05, .5], absorbed: [.3, .1, .05, -.1, .4], curious: [.42, .5, .25, .7, .2], pondering: [-.05, -.1, .35, .4, .6], inspired: [.1, .35, .5, .8, .3], chatty: [.12, .2, .35, .4, .1], excited: [.05, .45, .6, 1, 0],
  startled: [-.35, -.7, .9, 1.5, -.2], worried: [-.12, -.6, .15, .3, .9], frustrated: [.3, -.8, -.05, -.8, 1.2], relieved: [-.08, .1, .7, .3, .1], impatient: [.05, .3, .1, -.2, .7], bored: [.3, .8, .9, -.3, .4], weary: [.4, .9, .7, -.5, .3],
  overjoyed: [-.1, .3, .8, 1.2, -.1], proud: [-.18, .05, .3, .6, 1], asleep: [.12, 1.2, 1, -.6, .3], playful: [.12, .4, .5, .8, .2], ready: [-.05, .3, .35, .7, .2], calling: [.1, .5, .7, 1.2, -.1], busy: [.1, .1, .2, 0, .6], watchful: [.35, .55, .15, .8, .4], broken: [.35, 1.1, 1.1, -.2, .2], friendly: [.05, .4, .5, 1, -.2]
}
/* how fast the eyes dart: quick when thoughts race, slow when tired */
const DART = { startled: 7, worried: 4.5, frustrated: 3.5, excited: 4, curious: 2.6, pondering: 1.4, focused: 1.3, watchful: 1.8, impatient: 2.4, weary: .4, bored: .3 }
const ACT_MOOD = { run: "focused", write: "focused", read: "absorbed", search: "curious", web: "curious", draw: "inspired", delegate: "chatty", think: "pondering" }
function moodOf(a) {
  const s = (performance.now() - (a.failedAt ?? -1e9)) / 1000, stall = replaying ? 0 : now() - a.last
  if (needsYou(a)) return "calling"
  if (a.trouble) return "worried"
  if (a.state == "done") return performance.now() - (a.doneAt ?? -1e9) < 5200 ? "overjoyed" : "proud"
  if (a.state == "quiet") return "asleep"
  if (a.state == "waiting") return performance.now() - (a.doneAt ?? -1e9) < 2600 ? "overjoyed" : "ready"
  if (a.state == "failed") return s < 1.6 ? "startled" : "broken"
  if (a.task) return performance.now() - (a.cameAt ?? -1e9) < 3000 ? "excited" : a.type == "monitor" ? "watchful" : "busy"
  if (s < 1.3) return "startled"
  if (a.log.slice(-8).filter(l => l.err).length >= 3) return "frustrated"
  if (s < 9 && a.log.at(-1)?.err) return "worried"
  if (performance.now() - (a.betterAt ?? -1e9) < 3500) return "relieved"
  if (performance.now() - (a.cameAt ?? -1e9) < 3800) return "excited"
  if (stall > 150) return "bored"
  if (stall > 45) return "impatient"
  if (a.tools > 80 && Math.floor(performance.now() / 6000 + a.h) % 3 == 0) return "weary"
  return ACT_MOOD[a.act] || "focused"
}

/* ================= robot voices =================
   Made on the fly, no sound files. Off until you switch it on (browsers insist on a click first). */
const sound = {
  on: (() => { try { return localStorage.getItem("sound") == "1" } catch { return false } })(), ac: null, last: 0, chat: 0,
  start() {
    if (this.ac) return this.ac.resume(); const ac = this.ac = new AudioContext(), out = this.out = ac.createGain(), low = ac.createBiquadFilter(), press = ac.createDynamicsCompressor(); out.gain.value = .5; low.type = "lowpass"; low.frequency.value = 6200; out.connect(low); low.connect(press); press.connect(ac.destination)
    /* a small metal room */
    const n = ac.sampleRate * .9 | 0, room = ac.createBuffer(2, n, ac.sampleRate); for (let c = 0; c < 2; c++) { const d = room.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3.2 }
    const verb = this.verb = ac.createConvolver(), wet = ac.createGain(); verb.buffer = room; wet.gain.value = .16; verb.connect(wet); wet.connect(low)
    /* the hum of the station, barely there */
    this.hum = ac.createGain(); this.hum.gain.value = 0; this.hum.connect(low); for (const [f, g] of [[54, .5], [81.4, .22], [108.6, .12]]) { const o = ac.createOscillator(), q = ac.createGain(); o.frequency.value = f; q.gain.value = g; o.connect(q); q.connect(this.hum); o.start() }
    this.breathe()
  },
  breathe() { if (this.ac) this.hum.gain.setTargetAtTime(this.on && !document.hidden ? .035 : 0, this.ac.currentTime, .6) },
  /* one chirp: slides from f to f2, with a wobble for the electronic warble */
  blip(at, f, f2, len, { type = "sine", vol = .16, wob = 0, rate = 28, pan = 0 } = {}) {
    const ac = this.ac, o = ac.createOscillator(), g = ac.createGain(), p = ac.createStereoPanner(), t = ac.currentTime + at; o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(Math.max(40, f2), t + len)
    if (wob) { const l = ac.createOscillator(), k = ac.createGain(); l.frequency.value = rate; k.gain.value = f * wob; l.connect(k); k.connect(o.frequency); l.start(t); l.stop(t + len) }
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .012); g.gain.setValueAtTime(vol, t + len * .6); g.gain.exponentialRampToValueAtTime(.0005, t + len); p.pan.value = clamp(pan, -.8, .8); o.connect(g); g.connect(p); p.connect(this.out); p.connect(this.verb); o.start(t); o.stop(t + len + .02)
  },
  noise(at, len, f, vol, f2 = f) { const ac = this.ac, t = ac.currentTime + at, b = ac.createBuffer(1, ac.sampleRate * len | 0, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; const s = ac.createBufferSource(), q = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = b; q.type = "bandpass"; q.Q.value = 1.4; q.frequency.setValueAtTime(f, t); q.frequency.exponentialRampToValueAtTime(f2, t + len); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0005, t + len); s.connect(q); q.connect(g); g.connect(this.out); s.start(t) },
  play(kind, a) {
    if (!this.on || !this.ac || this.ac.state != "running") return; const alert = ["you", "fail", "done", "turn"].includes(kind), n = Date.now(); if (document.hidden && !alert) return
    if (alert) { try { const k = `beep-${a?.id}-${kind}`; if (n - (+localStorage.getItem(k) || 0) < 4000) return; localStorage.setItem(k, n); setTimeout(() => localStorage.removeItem(k), 5000) } catch { } }   // the same tab may be open in two panes
    else if (n - this.last < 140) return; this.last = n
    const h = a ? a.h : 3, v = { mush: 1.25, volt: 1.6, moon: 1.4, cat: 1.1 }[a?.robot?.kind] || (a?.lead ? .62 : a?.task ? .8 : .85 + (h % 60) / 100), x = a?.robot ? clamp((toScreen(...a.robot.root.position.toArray())[0] / innerWidth - .5) * 1.4, -.8, .8) || 0 : 0, b = (t, f, g, l, o) => this.blip(t, f * v, g * v, l, { pan: x, ...o })
    if (kind == "start") b(0, 520, 780, .09), b(.1, 780, 1180, .1), b(.22, 1050, 1650, .16, { wob: .05 })
    if (kind == "done") b(0, 760, 1240, .1), b(.12, 1240, 980, .08), b(.21, 1180, 1880, .13), b(.36, 1700, 2100, .26, { wob: .09, rate: 24 })
    if (kind == "fail") b(0, 900, 640, .2, { wob: .05, rate: 13 }), b(.24, 640, 400, .26, { wob: .07, rate: 11 }), b(.54, 430, 190, .5, { wob: .1, rate: 8, vol: .18 })
    if (kind == "oops") b(0, 700, 420, .12, { type: "triangle" }), b(.14, 430, 300, .2, { type: "triangle", wob: .06, rate: 16 })
    if (kind == "turn") b(0, 980, 1240, .13), b(.17, 1470, 1500, .3, { wob: .03, rate: 9 })
    if (kind == "you") for (const t of [0, .75]) b(t, 1100, 1640, .11, { vol: .24 }), b(t + .14, 1100, 1640, .11, { vol: .24 }), b(t + .3, 1700, 2200, .24, { wob: .06, rate: 20, vol: .24 })
    if (kind == "hello") b(0, 880, 1500, .11), b(.13, 1500, 1050, .1), b(.25, 1150, 1950, .2, { wob: .08 })
    if (kind == "chat") { let t = 0; for (let i = 3 + Math.floor(Math.random() * 4); i--;) { const f = rnd(620, 1900), l = rnd(.045, .15); b(t, f, f * rnd(.6, 1.7), l, { vol: .05, wob: Math.random() < .35 ? .12 : 0, rate: rnd(18, 40), type: Math.random() < .3 ? "triangle" : "sine" }); t += l + rnd(.01, .06) } }
    if (kind == "clank") this.noise(0, .1, 2600, .12, 900), this.blip(0, 340, 300, .3, { type: "triangle", vol: .07 })
    if (kind == "pass") this.noise(0, 1.9, 260, .16, 900), this.noise(1.1, 1.6, 900, .1, 180)
    if (kind == "laser") this.blip(0, 2100, 260, .17, { type: "sawtooth", vol: .022 })
    if (kind == "door") this.noise(0, .32, 700, .05, 2100)
  }
}
function soundLabel() { byId("sound").textContent = !sound.on ? "Sound on" : sound.ac?.state == "running" ? "Mute" : "Click for sound" }
byId("sound").onclick = () => { if (sound.on && !sound.live) { sound.live = true; soundLabel(); return } sound.on = !sound.on; sound.live = sound.on; try { localStorage.setItem("sound", sound.on ? "1" : "0") } catch { } soundLabel(); if (sound.on) { sound.start(); setTimeout(() => sound.play("hello"), 60) } sound.breathe() }
soundLabel(); addEventListener("pointerdown", () => { if (sound.on) { sound.start(); sound.breathe(); setTimeout(soundLabel, 150) } }, { capture: true }); addEventListener("visibilitychange", () => sound.breathe())

/* ================= data ================= */
const agents = new Map(), decks = new Map()
let clock = Date.now() / 1000, seen = performance.now(), speed = 1, booting = true, replaying = false, openId = null, closed = false, ended = false
const now = () => ended ? clock : clock + (performance.now() - seen) / 1000 * speed
/* what stage of the job it is at, judged over its last steps so it stays put instead of flickering */
const STAGE = { "Testing": "Testing", "Checking code": "Testing", "Building": "Building", "Installing": "Setting up", "Committing": "Shipping", "Pushing code": "Shipping", "Opening a PR": "Shipping", "Deploying": "Shipping", "Checking GitHub": "Checking GitHub", "Planning": "Planning" }
function stage(a) {
  const n = {}; (a.log || []).slice(-9).forEach((l, i) => { const k = STAGE[l.w] || ({ write: "Writing", draw: "Designing", search: "Researching", web: "Researching", read: "Researching", delegate: "Handing out work" })[l.act]; if (k) n[k] = (n[k] || 0) + 1 + i * .22 + (STAGE[l.w] ? 1 : 0) })
  return Object.entries(n).sort((x, y) => y[1] - x[1])[0]?.[0] || "Working"
}
const stuck = a => a.blocked || (a.log || []).slice(-6).filter(l => l.err).length >= 3
const VERB = { run: "Running", read: "Reading", write: "Writing", search: "Searching", web: "Browsing", draw: "Designing", delegate: "Asking", think: "Thinking" }
const time = s => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : m ? `${m}m ${s % 60}s` : `${s}s` }
/* subagents take the team's names in the order they start; a tab remembers who is who, so a reload does not rename anyone */
const crewNames = new Map()
function who(a) {
  if (a.lead) return LEAD
  if (a.task) return `Unit ${10 + a.h % 90}`
  if (a.name) return a.name
  const key = `names-${a.sid}`; let m = crewNames.get(a.sid)
  if (!m) { try { m = JSON.parse(localStorage.getItem(key)) } catch { } crewNames.set(a.sid, m ||= {}) }
  if (!m[a.id]) {
    const used = new Set([...agents.values()].filter(c => c != a && c.sid == a.sid).map(c => c.name || m[c.id])), n = Object.keys(m).length
    for (let k = 0; !m[a.id]; k++) { const nm = TEAM[(n + k) % TEAM.length] + (k < TEAM.length ? "" : ` ${1 + Math.floor(k / TEAM.length)}`); if (!used.has(nm)) m[a.id] = nm }
    try { localStorage.setItem(key, JSON.stringify(m)) } catch { }
  }
  return a.name = m[a.id]
}
/* what a robot is called on its label and in the log: people by name, background commands by what they run */
const called = a => a.task ? shortName(a) : who(a)
const says = a => a.st.line
const DECK_COLORS = ["#FFB648", "#6FE0C8", "#FF8FA8", "#9DB8FF", "#C6E36B", "#E3A6FF"]

/* What is really going on, in plain words. tone: go, slow, you, bad, done, off */
const TONE = { go: "#6FC8FF", slow: "#FFB547", you: "#FF5FC4", turn: "#F4F3FF", bad: "#FF6A4A", done: "#6BE39A", off: "#8A8DA6" }
const needsYou = a => a.lead && !a.shut && (!!a.needs || a.ask && a.state != "waiting")
const crewBusy = a => [...agents.values()].filter(c => c.sid == a.sid && !c.lead && !c.task && c.state == "working").length
function status(a) {
  const what = a.label ? `: ${a.label}` : "", held = a.since && !replaying ? now() - a.since : 0
  if (a.task) return a.state == "failed" ? { tone: "bad", word: "Failed", line: `Failed, ${a.result}${(a.lines || []).some(l => !l.startsWith("[exited")) ? `: ${a.lines.filter(l => !l.startsWith("[exited")).at(-1)}` : ""}` } : a.stopped ? { tone: "off", word: "Ended", line: a.result } : a.state == "done" ? { tone: "done", word: "Finished", line: `Finished, ${a.result}` } : { tone: "go", word: a.type == "monitor" ? "Watching" : "Running", line: a.label || (a.type == "monitor" ? "Watching for changes" : "Running, no output yet") }
  if (a.shut) return { tone: "off", word: "Tab closed", line: "This Claude tab was closed" }
  if (needsYou(a)) return { tone: "you", word: "Needs you", line: a.ask ? `Needs your answer${what}` : `Needs you (${a.needs})${what}` }
  if (a.trouble) return { tone: "bad", word: "Claude had an error", line: a.trouble }
  if (a.state == "done") return { tone: "done", word: "Finished", line: "Finished. Click to read what I found." }
  if (a.cut) return { tone: "off", word: "Stopped by you", line: "You stopped me. Send a message to continue." }
  if (a.state == "quiet") return { tone: "off", word: "Gone quiet", line: `Nothing for ${time(now() - a.last)}, may have been stopped` }
  if (a.state == "waiting") { const n = crewBusy(a); return n ? { tone: "slow", word: `Waiting for ${n} ${n == 1 ? "agent" : "agents"}`, line: `Waiting for ${n} ${n == 1 ? "agent" : "agents"} to report back` } : { tone: "turn", word: "Your turn", line: "Your turn. Click to read my last message." } }
  if (a.why && stuck(a)) return a.blocked ? { tone: "bad", word: "Not allowed", line: `It was not allowed to: ${a.failed || a.label}` } : { tone: "bad", word: "Struggling", line: `Several steps failed. Latest: ${a.why}` }
  const word = stage(a)
  if (held > 60) return { tone: "slow", word: `${word}, slow step`, line: `On the same step for ${time(held)}${what}` }
  return { tone: "go", word, line: a.aim || (a.lead ? "Reading your message" : "Reading the brief") }
}
/* the log at the bottom: only changes worth knowing about */
const feed = []
function tell(a, st, when = now()) {
  const tab = decks.size > 1 ? ` (${decks.get(a.sid)?.el.textContent})` : "", nm = called(a), text = { "Ended": `ended (${a.result})`, "Finished": a.gist ? `finished: ${a.gist}` : "finished", "Failed": `failed, ${a.result}`, "Needs you": "needs you", "Your turn": "is waiting for your message", "Not allowed": `was not allowed to: ${a.failed || a.label}`, "Struggling": `is struggling: ${a.why}`, "Gone quiet": "has gone quiet", "Stopped by you": "was stopped by you", "Tab closed": "closed", "Claude had an error": `hit a Claude error: ${a.trouble}`, start: a.task ? "started" : `started: ${shortName(a)}` }[st.word] || (st.tone == "slow" ? st.line[0].toLowerCase() + st.line.slice(1) : null)
  if (!text) return; if (!booting && when > now() - 20) sound.play(st.word == "start" ? "start" : st.word == "Needs you" ? "you" : st.word == "Your turn" ? "turn" : st.word == "Finished" ? "done" : st.word == "Failed" || st.word == "Claude had an error" ? "fail" : st.tone == "bad" ? "oops" : "", a)
  feed.push({ when, tone: st.tone, id: a.id, text: `${nm} ${text}${tab}` }); feed.sort((x, y) => x.when - y.when); if (feed.length > 40) feed.shift(); drawFeed()
}
function drawFeed() {
  const ol = byId("feed"), keep = feed.slice(innerHeight > 760 ? -4 : -2).reverse()
  ol.replaceChildren(...keep.map(f => { const li = $("li"), b = $("button"); b.type = "button"; b.style.setProperty("--tone", TONE[f.tone]); b.append($("time", "", new Date(f.when * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })), $("span", "", f.text)); b.onclick = () => agents.has(f.id) && openNote(f.id); li.append(b); return li }))
}
function deckFor(sid, name) {
  let d = decks.get(sid)
  if (!d) { d = { sid, color: DECK_COLORS[[...Array(6).keys()].find(i => ![...decks.values()].some(x => x.ci == i)) ?? decks.size % 6], el: $("h2", "deck") }; d.ci = DECK_COLORS.indexOf(d.color); d.el.style.setProperty("--deck", d.color); decks.set(sid, d); over.append(d.el); dirty = true }
  if (name) d.el.textContent = name
  return d
}
function upsert(n, name) {
  const a = agents.get(n.id) || { h: hash(n.id) }, fresh = !a.el
  const old = { errAt: a.errAt, state: a.state, tools: a.tools, hadErr: a.log?.at(-1)?.err, label: a.label }
  Object.assign(a, n); agents.set(a.id, a); deckFor(a.sid, name)
  if (fresh) {
    a.el = $("button", "room"); a.el.type = "button"
    if (a.lead) a.el.classList.add("lead"); const b = $("div", "bubble"), p = $("div", "plate"); { const top = $("div"); top.append($("strong"), $("em")); b.append(top, $("span")) } p.append($("b"), $("small")); a.el.append($("i", "hit"), b, p); a.bub = b; a.plate = p; a.hit = a.el.firstChild
    a.el.onclick = () => openNote(a.id)
    a.el.onpointerenter = () => a.hover = true; a.el.onpointerleave = () => a.hover = false
    a.el.onfocus = () => a.hover = a.el.matches(":focus-visible"); a.el.onblur = () => a.hover = false
    over.append(a.el); dirty = true
    if (!booting) a.cameAt = performance.now()
  } else {
    if (a.state == "working" && (a.tools > old.tools || a.task && a.label !== old.label)) { pulse(a, a.robot?.led); if (a.robot) { if (!a.task) card(a); a.robot.J.y.s += rnd(1.6, 3); a.robot.J.hz.s += rnd(-4, 4); if (a.act == "web") for (let i = 0; i < 3; i++) packet(a.robot, i * .1) } }
    if (a.errAt && a.errAt !== old.errAt && a.state == "working") { a.failedAt = performance.now(); pulse(a, "#FF5A3C") }
    else if (old.hadErr && a.tools > old.tools) a.betterAt = performance.now()
    if ((a.state == "done" || a.state == "waiting") && old.state != a.state) { a.doneAt = performance.now(); if (!a.lead && !a.stopped) { pulse(a, "#7DFFAA", 1.8); cheer(a) } }
    if (a.state == "failed" && old.state != "failed") { a.failedAt = performance.now(); pulse(a, "#FF5A3C", 1.8); comfort(a) }
  }
  paint(a); if (!a.lead) for (const c of agents.values()) if (c.lead && c.sid == a.sid && c.st) paint(c)
  if (openId == a.id) fillNote(a)
}
/* the crew notices: neighbours cheer a finish, and someone free goes over when a robot fails */
const awake = c => c.robot && !["asleep", "broken", "startled"].includes(c.mood)
function cheer(a) { for (const c of a.crew || []) if (c != a && awake(c) && !c.robot.plan && Math.random() < .8) setTimeout(() => { if (c.robot) c.robot.bit = { k: "cheer", left: rnd(1.4, 2.2) } }, rnd(150, 900)) }
function comfort(a) { const c = (a.crew || []).filter(c => c != a && !c.lead && awake(c) && c.state == "done" && !c.robot.plan)[0]; if (c) c.robot.push = { mate: a, tell: "♥" } }
/* the tag over a robot: a status word, how long, and one clear line */
function tagText(a, st) {
  const l = a.label || ""
  if (a.task) return a.state == "failed" ? st.line.replace(/^Failed, /, "") : a.state == "done" ? a.desc : l || a.desc
  return { "Tab closed": "This Claude tab was closed", "Needs you": a.ask ? l : `Waiting for ${a.needs == "your OK" ? "your OK" : a.needs}${l ? `: ${l}` : ""}`, "Claude had an error": a.trouble, "Finished": a.gist || "Click to read the report", "Stopped by you": "Send a message to continue", "Gone quiet": `Nothing for ${time(now() - a.last)}`, "Your turn": a.gist || "Click to read my last message", "Not allowed": a.failed || l, "Struggling": a.why }[st.word] ?? (st.word.startsWith("Waiting for") ? "I'll carry on when they report back" : a.aim || (a.lead ? "Reading your message" : "Reading the brief"))
}
/* sibling tasks often start with the same word ("Research ..."): drop it so the names differ where you can see */
function shortName(a) {
  const w = a.desc.split(" "); let n = 0; for (const c of agents.values()) if (c.sid == a.sid && !c.lead && c != a) { const q = c.desc.split(" "); let i = 0; while (i < w.length - 1 && w[i] == q[i]) i++; n = Math.max(n, i) }
  n = Math.min(n, w.length - 2)      // "cases 7-12", never just "7-12"
  if (n > 1) { const t = w.slice(n).join(" "); if (t.length > 2) return t[0].toUpperCase() + t.slice(1) }
  const same = [...agents.values()].filter(c => c.sid == a.sid && !c.lead && c != a && c.desc.split(" ")[0] == w[0]).length
  if (!same || w.length < 3) return a.desc; const t = w.slice(1).join(" "); return t[0].toUpperCase() + t.slice(1)
}
function paint(a) {
  a.mood = moodOf(a); const st = status(a), was = a.st; a.st = st
  if (!was) { if (booting ? st.tone == "done" || st.tone == "bad" : !a.lead) tell(a, booting || st.tone == "done" || st.tone == "bad" ? st : { tone: "go", word: "start" }, booting ? a.last : now()) }
  else if (was.word != st.word) { if (st.tone != "go") tell(a, st); if (was.tone == "bad" && ["go", "done"].includes(st.tone)) { const f = feed.filter(f => f.id == a.id && f.tone == "bad").at(-1); if (f) { f.tone = "done"; f.text += ", recovered"; drawFeed() } } }
  const worked = a.active + (a.state == "working" ? Math.max(0, now() - a.last) : 0), set = (q, t) => { const e = a.el.querySelector(q); if (e.textContent !== t) { e.textContent = t; if (q == "b" || q == "small") a.pl = 0; if (q == ".bubble span") a.newsAt = performance.now(); if (q.startsWith(".bubble") && (q != ".bubble em" || t.length != e.dataset.n)) a.bw = 0; e.dataset.n = t.length } }
  const age = st.tone == "slow" && a.since && !replaying ? now() - a.since : a.task && st.tone == "go" ? now() - (a.last - a.active) : 0
  set(".bubble strong", st.word.replace(", slow step", "")); set(".bubble em", age > 3 ? time(age) : ""); set(".bubble span", tagText(a, st)); set("b", called(a)); set("small", a.lead ? `Lead agent, ${st.word[0].toLowerCase() + st.word.slice(1)}` : a.task ? `${st.word}, ${time(worked)}` : `${shortName(a)}, ${time(worked)}`); a.el.style.setProperty("--tone", TONE[st.tone]); a.bub.classList.toggle("you", st.word == "Needs you"); a.bub.classList.toggle("bad", st.tone == "bad")
}
function leave(id, at_once) {
  const a = agents.get(id); if (!a) return
  a.el.remove(); agents.delete(id); dirty = true
  const D = a.deck, more = [...agents.values()].some(x => x.sid == a.sid)
  if (a.robot) { if (more && D && !at_once && !still && !a.robot.plan) { a.robot.clearDesk(); a.robot.path = [...a.robot.wayOut(a), [D.door.x, D.door.z + 1], [D.door.x, D.door.z - .3]]; ghosts.push(a) } else a.robot.remove() }
  if (!more) { const d = decks.get(a.sid); d.el.remove(); if (d.mesh) { world.remove(d.mesh); d.mesh.userData.dispose() } decks.delete(a.sid) }
}
const ghosts = []   // robots on their way out of the door
function summary() {
  const n = {}, all = [...agents.values()].filter(a => a.st), call = all.filter(a => a.st.word == "Needs you"), bad = all.filter(a => a.st.tone == "bad"), turn = all.filter(a => a.st.word == "Your turn"), busy = all.some(a => ["go", "slow"].includes(a.st.tone))
  for (const a of all) { const k = { go: "working", slow: "slow or waiting", bad: "with a problem", done: "finished", off: "quiet" }[a.st.tone]; if (k) n[k] = (n[k] || 0) + 1 }
  const where = a => decks.size > 1 ? ` in ${decks.get(a.sid)?.el.textContent}` : "", target = call[0] || bad[0] || turn[0]
  const verdict = closed ? "Station offline" : !all.length ? "Agent station" : call.length ? (call.length > 1 ? `${call.length} tabs need you` : `Claude needs you${where(call[0])}`) : bad.length ? (bad.length > 1 ? `${bad.length} problems` : `Problem: ${called(bad[0])}`) : turn.length ? (turn.length > 1 ? `Your turn in ${turn.length} tabs` : `Your turn${where(turn[0])}`) : "Nothing needs you"
  const V = byId("verdict"); if (V.textContent != verdict) V.textContent = verdict; V.style.setProperty("--tone", TONE[closed ? "off" : call.length ? "you" : bad.length ? "bad" : turn.length ? "turn" : "done"]); V.onclick = () => target && openNote(target.id)
  const tt = call.length ? "Needs you, Agent station" : "Agent station"; if (document.title != tt) document.title = tt
  const t = closed ? "" : ["with a problem", "working", "slow or waiting", "finished", "quiet"].filter(k => n[k]).map(k => `${n[k]} ${k}`).join(", "); if (byId("count").textContent !== t) byId("count").textContent = t
  let e = byId("empty")
  const show = !agents.size && !booting
  if (show != !!e) { dirty = true; if (e) e.remove(); else { e = $("p", "empty"); e.id = "empty"; e.append($("strong"), $("span")); over.append(e) } }
  if (show) { e.firstChild.textContent = closed ? "The station is offline" : "All quiet on the station"; e.lastChild.textContent = closed ? "The local server stopped. Start server.py again and this page will reconnect." : "When Claude starts a subagent, its robot will walk in here." }
}

/* ================= notebook ================= */
let openedAt = 0
function openNote(id) { openId = id; openedAt = performance.now(); const a = agents.get(id); fillNote(a); over.classList.add("inspect"); a.el.classList.add("focus"); if (a.robot) a.robot.J.y.s += 5; sound.play("hello", a); polish(a.robot, true); dlg.showModal() }
dlg.onclose = () => { polish(agents.get(openId)?.robot, false); agents.get(openId)?.el.classList.remove("focus"); openId = null; over.classList.remove("inspect"); if (cam.want) cam.want = held && cam.kept ? cam.kept : { ...goal }; cam.kept = null }
dlg.onclick = e => { if (e.target == dlg) dlg.close() }
function report(text) {
  const box = $("div", "report"), rich = (el, t) => { t.split(/\*\*(.+?)\*\*/).forEach((s, i) => el.append(i % 2 ? $("strong", "", s) : s)); return el }; let table, plain = []
  const flush = () => { if (plain.join("").trim()) box.append(rich($("pre"), plain.join("\n").trim())); plain = [] }
  for (const l of text.split("\n")) {
    if (!/^\s*\|.*\|\s*$/.test(l)) { table = null; plain.push(l); continue }
    if (/^[\s|:-]+$/.test(l)) continue
    if (!table) { flush(); table = $("table"); box.append(table) }
    const tr = $("tr"); for (const c of l.trim().slice(1, -1).split("|")) tr.append(rich($(table.children.length ? "td" : "th"), c.trim())); table.append(tr)
  }
  flush(); return box
}
function fillNote(a) {
  const n = byId("note"), focus = n.contains(document.activeElement), head = $("header"), t = $("h3", "", a.task ? a.desc : `${who(a)}: ${a.lead ? "lead agent" : a.desc}`), x = $("button", "close", "Close")
  t.id = "dlg-title"; x.onclick = () => dlg.close(); head.append(t, x)
  n.replaceChildren(head, $("p", "", `${who(a)} the ${CAST[buildOf(a)].is} ${a.lead ? "is the main Claude in this tab: it talks to you and sends the others out" : `is a ${a.type} agent`}${a.model ? ` on ${a.model}` : ""}.`),
    ...(a.st.tone == "done" || a.st.word == "Your turn" ? [] : [$("p", "now", a.st.line)]), $("p", "", `It feels ${a.mood}: ${MOOD[a.mood].why}.${a.ctx ? ` It is holding about ${Math.round(a.ctx / 1000)}k tokens of context.` : ""}`), a.lead ? "" : $("p", "", `${a.tools} steps so far${a.errors ? `, ${a.errors} hit an error` : ""}.`))
  if (a.task) {
    n.replaceChildren(head, $("p", "", `${who(a)} is ${a.type == "monitor" ? "watching something" : "running a command"} in the background. It is ${a.mood}: ${MOOD[a.mood].why}.`))
    if (a.result) n.append($("p", "", `Result: ${a.result}.`))
    if (a.lines.length) n.append($("h4", "", "Latest output"), $("pre", "", a.lines.join("\n")))
    n.append($("h4", "", "Command"), $("pre", "", a.command))
  }
  if (a.report) n.append($("h4", "", a.lead ? "Its last message to you" : "What it reported"), report(a.report))
  if (a.log.length) { const ol = $("ol"); for (const l of [...a.log].reverse()) { const li = $("li"); li.append($("i", "", VERB[l.act]), $("span", "", l.label)); if (l.err) li.append($("em", "", "error")); ol.append(li) } n.append($("h4", "", "Latest steps"), ol) }
  const facts = [...n.children].filter(c => c.tagName == "P" && !c.classList.contains("now")); if (facts.length) { const h = $("h4", "", "About this robot"); n.append(h, ...facts) }
  if (focus) x.focus()
}

/* ================= 3D stage ================= */
const FOV = 30, CW = 4.4, ROW = 6.1, HEAD = .5, GAP = 2.4, TALL = 2.9
let renderer, scene, camera, sun, world = new THREE.Group(), theatre, dirty = true, dist = 60
const geo = new Map(), G = (k, f) => geo.get(k) || (geo.set(k, f()), geo.get(k))
const box = (w, h, d, r = .06) => G(`b${w},${h},${d},${r}`, () => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01)))
const cyl = (a, b, h, n = 24) => G(`c${a},${b},${h},${n}`, () => new THREE.CylinderGeometry(a, b, h, n))
const ball = (r, t = Math.PI) => G(`s${r},${t}`, () => new THREE.SphereGeometry(r, 28, 18, 0, Math.PI * 2, 0, t))
const torus = (r, t, arc = Math.PI * 2) => G(`t${r},${t},${arc}`, () => new THREE.TorusGeometry(r, t, 10, 40, arc))
const mats = new Map(), M = (k, f) => mats.get(k) || (mats.set(k, f()), mats.get(k))
const enamel = c => M("e" + c, () => new THREE.MeshStandardMaterial({ color: c, roughness: .38, metalness: .15 }))
const metal = (c = 0x59607F) => M("m" + c, () => new THREE.MeshStandardMaterial({ color: c, roughness: .34, metalness: .8 }))
/* light sources are drawn brighter than any lit surface, so only they pick up the soft glow */
const shine = (m, k) => { m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace("#include <opaque_fragment>", `outgoingLight*=${k.toFixed(2)};\n#include <opaque_fragment>`) }; m.customProgramCacheKey = () => "shine" + k; return m }
const glow = (c, o = 1) => shine(new THREE.MeshBasicMaterial({ color: c, transparent: o < 1, opacity: o, toneMapped: false, depthWrite: o >= 1, blending: o < 1 ? THREE.AdditiveBlending : THREE.NormalBlending }), o < .5 ? 1 : 2.1)
const DARK = 0x191536
/* Paint the way model shops do it: metal, dark primer, enamel, then grime in the seams.
   The Blender kit supplies per vertex: r = how open the spot is, g = how sharp the edge is, b = tone per plate. */
const NOISE = `
varying vec3 vP;
float h3(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){return n3(p)*.55+n3(p*2.3)*.3+n3(p*5.1)*.15;}`
/* soft surfaces: short fibres and uneven dye, so felt, velvet and cloth don't look like plastic */
const WOOD = `
          float fz=n3(vP*170.)*.55+n3(vP*74.)*.45, patchy=fbm(vP*9.+2.);
          diffuseColor.rgb*=mix(.74,1.2,fz)*mix(.86,1.1,patchy);`
function painted(color, o = {}) {
  const { rough = .36, metalness = .05, wear = .72, grime = .55, stock = false, side = THREE.FrontSide, coat = 0, wood = 0 } = o, key = stock ? "stock" : `w${color},${rough},${metalness},${wear},${grime},${coat},${wood}`
  return M(key, () => {
    const m = new THREE[coat || wood ? "MeshPhysicalMaterial" : "MeshStandardMaterial"]({ color, roughness: rough, metalness, vertexColors: true, side, ...(coat ? { clearcoat: coat, clearcoatRoughness: .22 } : {}), ...(wood ? { sheen: 1, sheenRoughness: .45, sheenColor: new THREE.Color(color).lerp(new THREE.Color(0xffffff), .35) } : {}) }), n = x => x.toFixed(3)
    m.onBeforeCompile = sh => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vP;" + (stock ? "attribute vec3 aTint; attribute vec3 aPbr; varying vec3 vTint; varying vec3 vPbr;" : "")).replace("#include <begin_vertex>", "#include <begin_vertex>\nvP=position;" + (stock ? "vTint=aTint; vPbr=aPbr;" : ""))
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\n" + NOISE + (stock ? "varying vec3 vTint; varying vec3 vPbr;" : ""))
        .replace("#include <color_fragment>", `
          float rawW=${stock ? "vPbr.z" : n(wear)}, wearK=max(rawW,0.), clean=step(rawW,-.5), on=step(.01,wearK); ${stock ? "diffuseColor.rgb=vTint;" : ""}
          float big=fbm(vP*5.+vColor.b*30.), fine=fbm(vP*21.+vColor.b*9.);
          float edge=vColor.g*1.15*wearK+(fine-.5)*.95+(big-.5)*.55;
          float primer=smoothstep(.50,.56,edge)*on, bare=smoothstep(.66,.74,edge)*on;
          float nick=smoothstep(.79,.83,n3(vP*vec3(34.,9.,34.)+vColor.b*50.)*.6+big*.45)*wearK;
          float shut=1.-vColor.r, streak=n3(vec3(vP.x*17.,vP.y*2.2,vP.z*17.));
          float dirt=clamp((smoothstep(.12,.75,shut)*.95+smoothstep(.55,.8,big)*.3+streak*.16)*${n(grime)},0.,.92)*mix(1.,.08,clean);${wood ? WOOD : ""}
          diffuseColor.rgb*=.9+.2*vColor.b+.1*(fine-.5);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.105,.095,.11),max(primer,nick*.8));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.56,.54,.52),bare);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.085,.062,.05),dirt*.72);
          diffuseColor.rgb*=mix(.42,1.,vColor.r);`)
        .replace("#include <roughnessmap_fragment>", `float roughnessFactor=clamp(${stock ? "vPbr.x" : "roughness"}+(fine-.5)*.22+dirt*.4-bare*.12,.08,1.);`)
        .replace("#include <normal_fragment_maps>", `
          { float px=length(fwidth(vP)), near=smoothstep(.016,.003,px); vec3 q=vP;
            float hgt=${wood ? "(n3(q*120.)*.0042+n3(q*52.)*.0036)*smoothstep(.02,.004,px)+" : ""}(n3(q*95.)*.0011+n3(q*vec3(210.,26.,210.))*.0009)*near-(primer*.0042+bare*.0016+nick*.003)*smoothstep(.03,.008,px);
            vec3 sx=dFdx(-vViewPosition), sy=dFdy(-vViewPosition), R1=cross(sy,normal), R2=cross(normal,sx); float det=dot(sx,R1)*faceDirection;
            float up=inverseTransformDirection(normal,viewMatrix).y;
            normal=normalize(abs(det)*normal-sign(det)*(dFdx(hgt)*R1+dFdy(hgt)*R2));
            float dust=(1.-clean)*smoothstep(.55,1.,up)*smoothstep(.3,.75,fbm(vP*11.+3.))*.15; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.33,.29,.25),dust); roughnessFactor=min(1.,roughnessFactor+dust*.9); }`)
        .replace("#include <metalnessmap_fragment>", `float metalnessFactor=mix(${stock ? "vPbr.y" : "metalness"},.9,bare)*(1.-dirt*.6);`)
    }
    m.customProgramCacheKey = () => stock ? "stock" : key; return m
  })
}
const HARD = { steel: [0xBFC3CF, .22, .95, .06], dark: [0x1D2036, .32, .6, .12], rubber: [0x1B1B26, .85, 0, 0], cream: [0xECE8E0, .34, .04, .08], brass: [0xD2A869, .22, .95, .06],
  /* wear of -1 means soft and clean: skin, fur and cloth, not machinery */
  brown: [0x6B3A16, .75, 0, -1], skin: [0xF7CFB4, .55, 0, -1], white: [0xF3EFE8, .7, 0, -1], pink: [0xEE8FA8, .8, 0, -1], hair: [0xC4C9E2, .36, 0, -1], tip: [0xD0622E, .42, 0, -1], green: [0x6E9E4C, .4, 0, -1], red: [0xD8382E, .6, 0, -1], ink: [0x120E10, .45, 0, -1], haori: [0x4A2A20, .85, 0, -1] }   // colour, roughness, metal, wear
const lampMat = () => M("lamp", () => shine(new THREE.MeshBasicMaterial({ color: 0xFFDFA8, toneMapped: false }), 2.4))
const SOFT = {
  stock: () => painted(0xffffff, { stock: true }), lamp: lampMat,
  leaf: () => painted(0x4FB03D, { side: THREE.DoubleSide, rough: .6, metalness: 0, wear: 0, grime: .3 }),
  glow: () => M("cockpit", () => new THREE.MeshStandardMaterial({ color: 0x122347, roughness: .08, metalness: .5, emissive: 0x1C5A8C, emissiveIntensity: .4 })),
  glass: () => M("window", () => new THREE.MeshStandardMaterial({ color: 0x9FD4FF, transparent: true, opacity: .13, roughness: .05, metalness: .4, depthWrite: false }))
}
const CREAM = painted(0xD8D4CB, { rough: .46, wear: .3, grime: .75 }), GOLD = painted(0xCBA064, { rough: .3, metalness: .95, wear: .12, grime: .5 })
const cloth = c => { const k = new THREE.Color(c).lerp(new THREE.Color(0x232842), .7).getHex(); return painted(k, { rough: .95, metalness: 0, wear: 0, grime: .06, wood: 1 }) }
const KIT = {}
const loadKit = () => readKit("/models/kit.glb", KIT)
async function readKit(url, KIT) {
  const { scene: k } = await new GLTFLoader().loadAsync(url); k.updateMatrixWorld(true)
  for (const node of k.children) {
    const out = [], hard = []
    node.traverse(o => {
      if (!o.isMesh) return; const h = HARD[o.material.name]; if (!h) return out.push([o.material.name, o.geometry])
      const n = o.geometry.attributes.position.count, c = new THREE.Color(h[0]), t = new Float32Array(n * 3), b = new Float32Array(n * 3)
      for (let i = 0; i < n; i++) { t.set([c.r, c.g, c.b], i * 3); b.set([h[1], h[2], h[3]], i * 3) }
      o.geometry.setAttribute("aTint", new THREE.BufferAttribute(t, 3)); o.geometry.setAttribute("aPbr", new THREE.BufferAttribute(b, 3)); hard.push(o.geometry)
    })
    if (hard.length) out.push(["stock", hard.length > 1 ? mergeGeometries(hard) : hard[0]])
    KIT[node.name] = out
  }
}
/* close-ups swap in a finely modelled version of the robot you are looking at */
let fine
async function polish(d, on) {
  if (!d) return; if (on && !fine) { const f = {}; try { await readKit("/models/kit-fine.glb", f) } catch (e) { return console.warn("fine models:", e.message) } fine = f }
  if (on && !openId) return
  for (const g of [d.root, d.deskG, d.nook, d.podium]) g?.traverse(o => { const k = o.userData.kit; if (k) o.geometry = (on ? fine : KIT)[k[0]]?.[k[1]]?.[1] || o.geometry })
}
const SMALL = ["c_finger", "c_palm", "mug", "mat"]
const LEATHER = painted(0x24252F, { rough: .52, metalness: 0, wear: 0, grime: .5 })
const skin = (m, shell, accent) => m == "cloth" && accent == GOLD ? LEATHER : m == "shell" ? shell : m == "accent" ? accent : m == "cloth" ? cloth(accent.color.getHex()) : SOFT[m]()
function part(parent, name, shell, accent, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const g = group(parent, x, y, z); g.rotation.set(rx, ry, rz)
  for (const [i, [m, geom]] of KIT[name].entries()) { const o = new THREE.Mesh(geom, skin(m, shell, accent)); o.userData.kit = [name, i]; o.castShadow = ["shell", "accent", "stock"].includes(m) && !SMALL.includes(name); o.receiveShadow = m != "lamp"; g.add(o) }
  return g
}
/* the same part many times in one draw: [x, y, z, turn, stretch along x, stretch along z] */
function many(parent, name, spots, accent) {
  const o = new THREE.Object3D()
  for (const [m, geom] of KIT[name]) { const im = new THREE.InstancedMesh(geom, skin(m, CREAM, accent), spots.length); spots.forEach(([x, y, z, ry = 0, sx = 1, sz = 1], i) => { o.position.set(x, y, z); o.rotation.set(0, ry, 0); o.scale.set(sx, 1, sz); o.updateMatrix(); im.setMatrixAt(i, o.matrix) }); im.castShadow = !["lamp", "glass"].includes(m); im.receiveShadow = m != "lamp"; parent.add(im); parent.userData.trash.push(im) }
}
function add(parent, g, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = o.receiveShadow = !m.isMeshBasicMaterial; parent.add(o); return o }
const group = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g }

/* A damped spring per joint: overshoots a little and settles, which is most of what reads as alive. */
class Spring { constructor(v = 0, k = 90, d = 12) { this.v = this.t = v; this.s = 0; this.k = k; this.d = d } step(dt) { this.s += ((this.t - this.v) * this.k - this.s * this.d) * dt; return this.v += this.s * dt } }

const icons = new Map()
function icon(ch) {
  if (!icons.has(ch)) icons.set(ch, canvasTex(96, 96, (x, w) => { x.fillStyle = "#F7F5FF"; x.beginPath(); x.roundRect(8, 6, 80, 66, 26); x.fill(); x.beginPath(); x.moveTo(24, 66); x.lineTo(18, 90); x.lineTo(46, 70); x.fill(); x.fillStyle = "#191536"; x.font = "700 46px Futura, 'Apple Symbols', sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; const L = ch.split("\n"); if (ch.length > 2) x.font = `700 ${L.length > 1 ? 22 : 25}px Futura, sans-serif`; L.forEach((l, i) => x.fillText(l, w / 2, ch == "…" ? 32 : (ch.length > 2 ? 40 : 42) + (i - (L.length - 1) / 2) * 23, 72)) }))
  return icons.get(ch)
}
const CHAT = ["…", "!", "?", "♪", "★", "♥", "✓", "…"]
/* What a robot does with itself, in the order The Sims does it:
   1. pushed: real events (report a finish, comfort a failure, get briefed on arrival)
   2. its job: a robot in the middle of a step stays at its desk, apart from quick errands
   3. needs: energy, company and fun run down, things nearby advertise how much they help, and it picks one of the best */
function groundAt(D, z) { if (!D?.bridge) return 0; const q = z - D.z; return q < 5.5 ? D.bridge : q < 6.7 ? D.bridge * (1 - (q - 5.5) / 1.2) : 0 }
const taken = (crew, id) => crew.some(c => c.robot?.plan?.id == id)
function decide(d, a, dt) {
  const D = a.deck, crew = a.crew, home = d.home, P = d.plan, need = d.need, free = a.state == "done" || a.state == "waiting", stuck = ["asleep", "broken", "startled", "worried", "frustrated"].includes(a.mood)
  need.social -= dt / 150; need.fun -= dt / 120; need.energy -= dt / 400 + .012 * Math.max(0, a.tools - (d.tools ?? a.tools)); d.tools = a.tools
  for (const k in need) need[k] = clamp(need[k], 0, 1)
  if (P) {
    if (P.back) { if (!d.path.length) { d.plan = null; d.rest = free ? rnd(.8, 3) : rnd(4, 10) } return }
    if (!d.path.length) { for (const k in P.gain || {}) need[k] += P.gain[k] * dt / P.total; if (P.mate?.robot && !P.mate.robot.guest) P.mate.robot.guest = d }
    const gone = P.mate && (!agents.has(P.mate.id) || P.mate.robot.plan), over = !d.path.length && (P.left -= dt) < 0
    if (over || gone || stuck || (P.idle && !free)) { if (P.mate?.robot?.guest == d) P.mate.robot.guest = null; P.back = true; const p = d.root.position; d.path = Math.hypot(p.x - home.x, p.z - home.z) < 2 ? [[home.x, home.z]] : [...P.route].reverse().concat([[home.x, home.z]]) }
    return
  }
  if (stuck || d.path.length || d.guest || still || d.bit) return
  const cx = a.cell.x, lane = home.z - 2.2, side = Math.sign(cx - D.mid) || 1, aisle = clamp(cx - side * CW / 2, D.x0 + .9, D.x1 - .9), foot = D.z + 7.25
  const go = (spot, route, left, more = {}) => { d.plan = { spot, route, left, total: left, ...more }; d.path = [...route, spot]; if (Math.random() < .12) d.J.lean.s += 7 }
  const far = (x, z) => Math.hypot(x - home.x, z - home.z)
  const along = (x, z) => Math.abs(z - lane) < .6 ? [[home.x, lane], [x, lane]] : [[home.x, lane], [aisle, lane], [aisle, z], [x, z]]
  const upTo = (x, z) => [[home.x, lane], [aisle, lane], [aisle, foot], [x, foot - .3], [x, z + 1]]
  const captain = crew.find(c => c.lead && c.robot && c != a), beside = (m, s) => [m.robot.home.x + s * (m.lead ? 2.35 : 2.1), m.robot.home.z + (m.lead ? .8 : .75)], fits = x => x > D.x0 + .9 && x < D.x1 - .9
  const visit = (m, left, more) => { const s = m.robot.home.x > home.x ? -1 : 1, q = [s, -s].find(k => !taken(crew, m.id + k) && fits(beside(m, k)[0])); if (q == null) return false; const [x, z] = beside(m, q); go([x, z], m.lead ? upTo(x, z) : along(x, m.robot.home.z - 2.2), left, { mate: m, id: m.id + q, gain: { social: .7 }, ...more }); return true }
  if (d.push) { const q = d.push; d.push = null; if (q.mate.robot && agents.has(q.mate.id) && visit(q.mate, 6, { tell: q.tell })) return }
  if (a.state == "done" && !a.reported && a.doneAt && captain && !captain.robot.plan && performance.now() - a.doneAt > 3200) { if (visit(captain, 5.5, { tell: "✓" })) { a.reported = true; return } }
  if ((d.rest -= dt) > 0) return
  d.rest = free ? rnd(.8, 3) : a.lead ? rnd(9, 20) : rnd(5, 12)
  const mates = crew.filter(m => m != a && !m.lead && awake(m) && !m.robot.plan && !m.robot.guest && !m.robot.path.length)
  if (a.lead) {   // the captain does rounds, unless someone is on the way to see it
    if (crew.some(c => c.robot?.plan?.mate == a) || !(free || a.act == "delegate" || a.act == "think" || Math.random() < .45)) return
    const m = pick(mates, Math.floor(Math.random() * 99)); if (m) { const s = [m.robot.home.x > home.x ? -1 : 1, m.robot.home.x > home.x ? 1 : -1].find(k => fits(beside(m, k)[0])) || 1, [x, z] = beside(m, s), mx = m.cell.x, ms = Math.sign(mx - D.mid) || 1, ma = clamp(mx - ms * CW / 2, D.x0 + .9, D.x1 - .9), ml = m.robot.home.z - 2.2, o = (ma < home.x ? -1 : 1) * 2.05; go([x, z], [[home.x + o, home.z + .4], [home.x + o, foot - .3], [ma, foot], [ma, ml], [x, ml]], rnd(3.5, 6), { mate: m, id: m.id + s, gain: { social: .6 } }) }
    return
  }
  if (!free) {
    const k = Math.random()
    if (need.energy < .25 && k < .4) return go([home.x + 1.15, home.z - .85], [], 3, { act: "charge", gain: { energy: .7 } })
    if (k < .42) return go([home.x - .95, home.z - .7], [], rnd(.7, 1.2), { act: "fetch", haul: true })
    if (k < .7) return go([home.x + .62, home.z + .1], [], rnd(1, 1.8), { act: "inspect", look: [home.x + 1.7, home.z + .7] })
    if (a.act == "think") return go([home.x + 1, lane + 1], [[home.x - 1, lane + 1], [home.x + 1, lane + 1], [home.x - 1, lane + 1]], .4, { act: "pace" })
    d.bit = { k: k < .85 ? "sip" : "stretch", left: 1.9 }; return
  }
  const ads = [], ad = (gain, dist, run) => { let v = 0; for (const k in gain) v += gain[k] * (1.05 - need[k]) ** 2; ads.push([v / (1 + dist * .05) * rnd(.8, 1.2), run]) }
  ad({ energy: .7 }, 1, () => go([home.x + 1.15, home.z - .85], [], rnd(4, 7), { act: "charge", idle: true, gain: { energy: .8 } }))
  ad({ fun: .3 }, 0, () => { d.bit = { k: "dance", left: rnd(3, 5) }; need.fun += .3 })
  for (const m of mates.slice(0, 6)) if (m.state != "working" || ["bored", "impatient"].includes(m.mood)) ad({ social: .55 }, far(m.cell.x, m.cell.z), () => visit(m, rnd(5, 9), { idle: true }))
  if (D.lounge) {
    const L = D.lounge, ll = L.z - 2.2, there = crew.filter(c => c.robot?.plan?.act == "table").length
    ;[[1.85, .15], [-1.85, .15], [0, -1.75]].forEach(([x, z], i) => { if (!taken(crew, "table" + i)) ad({ fun: .65, social: .2 + there * .25 }, far(L.x, L.z), () => go([L.x + x, L.z + .35 + z], L.high ? upTo(L.x + x, L.z + z) : along(L.x + x, ll), rnd(9, 16), { act: "table", id: "table" + i, idle: true, look: [L.x, L.z + .35], gain: { fun: .8, social: .4 } })) })
    if (!taken(crew, "bar")) ad({ energy: .4, fun: .25 }, far(L.x, L.z), () => go([L.x - 1.55, L.z - .35], L.high ? upTo(L.x - 1.55, L.z) : [...along(L.x - .45, ll), [L.x - .5, L.z - .6]], rnd(5, 8), { act: "bar", id: "bar", idle: true, look: [L.x - 1.55, L.z - 2], gain: { energy: .5, fun: .3 } }))
  }
  if (D.bridge && D.x1 - D.x0 > 8) { const x = rnd(D.x0 + 1.6, D.x1 - 1.6); if (Math.abs(x - D.mid) > 2.3 && Math.abs(x - D.door.x) > 1.2) ad({ fun: .5 }, far(x, D.z), () => go([x, D.z + 1.25], upTo(x, D.z + 1.25), rnd(6, 11), { act: "gaze", idle: true, look: [x, D.z - 9], gain: { fun: .6 } })) }
  ads.sort((x, y) => y[0] - x[0]); const best = ads.slice(0, 3), sum = best.reduce((t, x) => t + x[0], 0); let q = Math.random() * sum; for (const [v, run] of best) if ((q -= v) <= 0) return run()
}

/* Busy hands: while a real step runs, a robot cycles through quick moves that fit that kind of step. */
const MOVES = { run: ["type", "type", "slam", "peek", "type", "nod"], write: ["type", "scribble", "type", "peek"], read: ["flip", "scan", "flip", "nod"], search: ["scan", "point", "type", "scan"], web: ["dial", "send", "peek", "dial", "send"], draw: ["scribble", "point", "scribble", "peek"], delegate: ["point", "send", "nod"], think: ["scan", "nod", "point"], task: ["crank", "tap", "type", "crank", "peek"] }
const HEADS = { builder: [.69, .54, .58, 2.7, .54], courier: [.64, .58, .6, 2.1, .54], scout: [.73, .5, .56, 2.6, .54], gardener: [.68, .5, .58, 2.7, .54], architect: [.65, .54, .57, 3, .54], tv: [.7, .56, .54, 4.2, .54], unit: [.62, .54, .58, 2.3, .54], captain: [.69, .54, .58, 2.7, .54], twin: [.42, .4, .4, 2.6, .42] }
const spot = () => M("spot", () => canvasTex(128, 128, x => { const q = x.createRadialGradient(64, 64, 2, 64, 64, 64); q.addColorStop(0, "#fff"); q.addColorStop(.35, "rgba(255,255,255,.45)"); q.addColorStop(1, "transparent"); x.fillStyle = q; x.fillRect(0, 0, 128, 128) }))
class Robot {
  constructor(kind, h) {
    const c = CAST[kind]; this.kind = kind; this.h = h; this.r = (h % 1000) / 1000
    const soft = { rough: .32, wear: .34, grime: .42, coat: .8 }; this.shell = painted(0xF3EEE4, soft); this.accent = painted(kind == "captain" ? 0xC8323F : ACCENT[(h >>> 11) % 8], soft); this.led = c.led
    this.root = group(world); this.root.scale.setScalar(1.14); this.body = group(this.root); this.mat = glow(c.led)
    this.lights = []; this.J = {}
    for (const [k, v] of Object.entries({ lx: 0, lz: .12, le: 0, rx: 0, rz: .12, re: 0, lean: 0, turn: 0, hx: 0, hy: 0, hz: 0, y: 0, nf: 0, a1: 0, a2: 0, grip: .5, brow: 0, tiltb: 0 })) this.J[k] = new Spring(v)
    for (const k of ["hx", "hy", "hz"]) { this.J[k].k = 170; this.J[k].d = 11 }
    this.J.y.k = 210; this.J.y.d = 7.5
    this.face = document.createElement("canvas"); this.face.width = this.face.height = 128; this.ctx = this.face.getContext("2d")
    this.tex = new THREE.CanvasTexture(this.face); this.tex.colorSpace = THREE.SRGBColorSpace
    this.screen = shine(new THREE.MeshBasicMaterial({ map: this.tex, toneMapped: false }), 1.55)
    this.f = { ...MOOD.focused.f, gx: 0, gy: 0, blink: 0 }; this.nextBlink = rnd(1, 4); this.nextLook = rnd(1, 4); this.look = "work"; this.faceAt = 0; this.path = []; this.rest = rnd(2, 9); this.need = { energy: rnd(.5, 1), social: rnd(.2, .8), fun: rnd(.2, .8) }
    if (kind == "mush") this.shell = painted(0x5B3C86, { rough: .7, wear: 0, grime: .35, wood: 1 }), this.accent = painted(0x4F7040, { rough: .85, wear: 0, grime: .4, wood: 1 })
    if (kind == "volt") this.shell = painted(0x4F63A8, { rough: .9, wear: 0, grime: .3, wood: 1 })
    if (kind == "moon") this.accent = painted(0x222A54, { rough: .92, wear: 0, grime: .3, wood: 1 })
    if (kind == "cat") this.shell = painted(0x3A3F58, { ...soft, wear: .2 }), this.accent = painted(0xE86F7E, { ...soft, wear: .16 })
    this.build(); this.desk(); this.holo()
  }
  light(p, r, x, y, z) { const m = add(p, ball(r), this.mat, x, y, z); this.lights.push(m); return m }
  /* one big expressive eye, set in the lens housing of the dome */
  eye(p) {
    const q = group(p, 0, .17 + .56 * Math.sin(.419), .56 * Math.cos(.419)); q.rotation.x = -.419
    this.lens(q)
  }
  lens(q) {
    const g = G("eye", () => { const g = new THREE.CircleGeometry(.271, 40, 0, Math.PI * 2); return g }); add(q, g, this.screen, 0, 0, .034).castShadow = false
    const l = add(q, G("eyeglass", () => { const d = new THREE.SphereGeometry(.42, 32, 12, 0, Math.PI * 2, 0, .59); d.rotateX(Math.PI / 2); d.translate(0, 0, -.42 * Math.cos(.59)); return d }), M("faceglass", () => new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: .16, envMapIntensity: 2.4, roughness: .02, metalness: .6, depthWrite: false })), 0, 0, .04); l.castShadow = false
  }
  arm(side, x, y) {
    const s = group(this.torso, side * x, y, 0); part(s, "c_upper", this.shell, this.accent); const e = group(s, 0, -.29, 0); part(e, "c_fore", this.shell, this.accent)
    const hand = group(e, 0, -.34, 0); part(hand, "c_palm", this.shell, this.accent)
    const fingers = [[-.07, .05, 0], [0, .075, 0], [.07, .05, 0], [-side * .09, -.05, Math.PI]].map(([fx, fz, ry]) => { const g = group(hand, fx, -.09, fz); g.rotation.y = ry; const k = group(g); part(k, "c_finger", this.shell, this.accent); return k })
    return { s, e, hand, fingers }
  }
  /* the special guests walk on two feet and look at you with two eyes */
  guest() {
    const { shell, accent, body, kind } = this, S = { mush: { leg: .125, ty: .83, ax: .23, ay: .16, neck: .3, big: 1.12, eye: [.135, .36, .315, .36, 0, .33] }, volt: { leg: .18, ty: .8, ax: .33, ay: .16, neck: .29, big: 1.08, eye: [.19, .47, .43, .38, -.04, .46] }, moon: { leg: .1, ty: .84, ax: .17, ay: .28, neck: .33, big: 1.1, eye: [.165, .41, .395, .32, 0, .5] }, cat: { leg: .16, ty: .84, ax: .35, ay: .22, neck: .36, big: 1.1, eye: [.2, .56, .54, .2, 0, .5] } }[kind]
    this.brows = []; this.ant = []; this.fat = 1; this.out = 1; this.radius = 1; this.hip = .47
    this.legs = [-1, 1].map(q => part(body, kind + "_leg", shell, accent, q * S.leg, .47, 0)); const T = this.torso = group(body, 0, S.ty, 0); part(T, kind + "_body", shell, accent)
    const arm = side => { const s = group(T, side * S.ax, S.ay, 0); part(s, kind + "_upper", shell, accent); const e = group(s, 0, kind == "volt" ? -.24 : -.29, 0); part(e, kind + "_fore", shell, accent); return { s, e, hand: group(e, 0, -.32, 0), fingers: [] } }
    this.L = arm(-1); this.R = arm(1); this.neckY = S.neck; this.neck = group(T, 0, S.neck, 0); this.neck.scale.setScalar(S.big); const H = this.head = group(this.neck); part(H, kind + "_head", shell, accent)
    if (kind != "cat") { this.screen.dispose(); this.screen = new THREE.MeshStandardMaterial({ map: this.tex, transparent: true, alphaTest: .35, roughness: .1, metalness: 0 }); this.living = true }
    const [x, y, z, turn, tip, big] = S.eye; for (const q of [-1, 1]) { const e = group(H, q * x, y, z); e.rotation.set(tip, q * turn, 0); e.scale.setScalar(big); this.lens(e) }
  }
  build() {
    if (["mush", "cat", "volt", "moon"].includes(this.kind)) return this.guest()
    const { shell, accent, body, kind } = this, steel = metal(0xA9AEC2), R = this.radius = .735; this.brows = []; this.ant = []; this.fat = 1; this.out = 0
    this.ball = part(body, "ball", shell, accent, 0, R, 0); this.spin = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.r * 6, this.r * 9, .5))
    const T = this.torso = group(body, 0, R, 0); this.L = this.arm(-1, .6, .2); this.R = this.arm(1, .6, .2)
    this.neckY = 0; this.neck = group(T); const H = this.head = group(this.neck, 0, R + .01, 0)      // pivots at the ball's centre, so the head slides over it
    const antenna = (x, y, l = .4, z = 0, side = 1, p = H) => { const g = group(p, x, y, z); add(g, cyl(.03, .04, .06, 12), metal(0xB98A3E), 0, .01, 0); add(g, cyl(.008, .014, l), steel, 0, l / 2, 0); this.light(g, .035, 0, l + .01, 0); g.userData.side = side; this.ant.push(g) }
    if (kind == "split") for (const s of [-1, 1]) { const g = group(H, s * .4, -.1, 0); g.rotation.z = -s * .5; const k = group(g); k.scale.setScalar(.74); part(k, "dome_small", shell, accent); this.eye(k); antenna(s * .1, .7, .32, -.08, s, k); this[s < 0 ? "h1" : "h2"] = k }
    else { part(H, "dome", shell, accent); this.eye(H) }
    if (["builder", "scout", "gardener", "courier"].includes(kind)) { antenna(.1, .71, .46, -.06); antenna(-.02, .72, .24, -.1, -1) }
    if (kind == "courier") { this.rotor = part(H, "rotor", shell, accent, 0, .84, 0); add(H, cyl(.03, .04, .14), steel, 0, .77, 0) }
    if (kind == "scout") { this.dish = part(H, "dish", shell, accent, -.26, .6, -.16); this.dish.scale.setScalar(.8); this.lamp(H, .44, .5, .26) }
    if (kind == "gardener") this.plant = part(H, "plant", shell, accent, -.1, .7, -.05)
    if (kind == "architect") { const b = part(H, "board", shell, accent, 0, .7, -.1); b.rotation.x = -.16; this.tassel = group(b, .48, .13, .24); add(this.tassel, cyl(.012, .012, .24), metal(0xE0AE4A), 0, -.12, 0); add(this.tassel, ball(.045), metal(0xE0AE4A), 0, -.26, 0) }
    if (kind == "tv") { antenna(.12, .7, .5, -.05); antenna(-.12, .7, .5, -.05, -1) }
    if (kind == "unit") { add(H, cyl(.13, .16, .07), steel, 0, .74, 0); this.light(H, .11, 0, .81, 0) }
    if (kind == "captain") { const b = part(H, "cap", shell, accent, 0, .6, -.13); b.rotation.x = -.34; b.scale.setScalar(.86); antenna(.46, .42, .34, -.18); antenna(-.46, .42, .34, -.18, -1); this.podium = part(world, "podium", shell, accent) }
  }
  /* the ball really rolls: it turns by exactly the distance covered, whatever way the head is facing */
  gaze(mood, f) {
    const c = this.ctx, k = this.kind, look = { mush: { rx: 54, ry: 60, base: "#1D1022", ring: "#6A3F7E", pupil: .5, line: "#2A1830", iris: 48 }, volt: { rx: 58, ry: 60, base: "#0D1430", ring: "#4FC8F2", pupil: .5, line: "#0D1430", iris: 50 }, moon: { rx: 48, ry: 56, base: "#5B3FA8", ring: "#E9C46A", pupil: .5, line: "#1B1836", iris: 40, white: 1 } }[k]; c.clearRect(0, 0, 128, 128); c.lineCap = "round"; c.lineJoin = "round"
    const shut = Math.max(f.lid * .8, f.blink), x = 64, y = 64, ry = look.ry * (f.size > 1 ? 1.06 : 1)
    if (f.arc > .5 || shut > .82 || mood == "asleep") { c.strokeStyle = look.line; c.lineWidth = 10; c.beginPath(); f.arc > .5 ? c.arc(x, y + 22, 36, Math.PI * 1.14, Math.PI * 1.86) : (c.moveTo(24, 66), c.quadraticCurveTo(64, 88, 104, 66)); c.stroke(); return }
    if (f.x > .5) { c.strokeStyle = look.line; c.lineWidth = 12; c.beginPath(); c.moveTo(38, 38); c.lineTo(90, 90); c.moveTo(90, 38); c.lineTo(38, 90); c.stroke(); return }
    const gx = f.gx * (7), gy = f.gy * 6, cut = y - ry + shut * ry * 2, a = f.tilt * 13
    c.save(); c.beginPath(); c.moveTo(0, cut + a); c.lineTo(128, cut - a); c.lineTo(128, 128); c.lineTo(0, 128); c.clip(); c.beginPath(); c.ellipse(x, y, look.rx, ry, 0, 0, 7); c.clip()
    c.fillStyle = look.white ? "#FBF8FF" : look.base; c.fillRect(0, 0, 128, 128); const q = c.createRadialGradient(x + gx, y + gy + 10, 4, x + gx, y + gy, 46); q.addColorStop(0, look.ring); q.addColorStop(.75, look.base); q.addColorStop(1, look.base); c.fillStyle = q; c.beginPath(); c.ellipse(x + gx, y + gy, look.iris, look.iris * (look.white ? 1.1 : 1), 0, 0, 7); c.fill()
    if (look.pupil) { c.fillStyle = "#07040F"; c.beginPath(); c.ellipse(x + gx, y + gy, 20, 22, 0, 0, 7); c.fill() }
    c.fillStyle = "#fff"; c.beginPath(); c.arc(x + 14 + gx * .5, y - 19 + gy * .5, 13, 0, 7); c.fill(); c.globalAlpha = .7; c.beginPath(); c.arc(x - 16 + gx * .5, y + 19 + gy * .5, 5, 0, 7); c.fill(); c.restore()
    if (look.white) { c.strokeStyle = look.line; c.lineWidth = 11; c.beginPath(); c.moveTo(14, Math.max(cut, 24) + 16 + a); c.quadraticCurveTo(62, Math.max(cut, 8) - 6, 116, Math.max(cut, 20) + 10 - a); c.stroke() }
  }
  roll(rocking) {
    if (!this.ball) return
    const p = this.root.position, o = this.was ||= p.clone(), dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz)
    if (d > 0 && d < 1.5) this.spin.premultiply(QA.setFromAxisAngle(V.set(dz / d, 0, -dx / d), d / (this.radius * 1.14))); o.copy(p)
    this.ball.quaternion.setFromAxisAngle(V.set(0, 1, 0), -this.root.rotation.y).multiply(this.spin); if (rocking) this.ball.quaternion.premultiply(QA.setFromAxisAngle(V.set(1, 0, 0), rocking))
  }
  lamp(p, x, y, z) { this.lampG = group(p, x, y, z); add(this.lampG, ball(.06), this.mat); this.lampBeam = add(this.lampG, G("lb", () => { const c = new THREE.ConeGeometry(.5, 1.9, 24, 1, true); c.translate(0, -.95, 0); c.rotateX(-Math.PI / 2); return c }), glow(0xFFF0C0, .16)); this.lampG.rotation.x = .5 }
  desk() {
    const unit = this.kind == "unit", d = this.deskG = group(world); d.scale.setScalar(.92); part(d, unit ? "machine" : "console", CREAM, this.accent); this.keys = []
    if (unit) for (let i = 0; i < 3; i++) this.keys.push(add(d, cyl(.11, .11, .34), glow(this.led), -.45 + i * .45, .66, 0))
    else for (let i = 0; i < 12; i++) this.keys.push(add(d, box(.14, .035, .09, .012), glow([0x7CF5D2, 0xFFB648, 0xFF8FA8, 0x7FD8FF, 0xFFF3C4][(i * 3 + this.h) % 5]), -.5 + (i % 6) * .2, .672 - Math.floor(i / 6) * .034, -.11 + Math.floor(i / 6) * .14, .24))
    this.trim = painted(new THREE.Color(this.accent.color).lerp(new THREE.Color(0x2A2F4E), .45).getHex(), { rough: .4, wear: .08, grime: .25 })
    const w = this.nook = group(world); w.scale.set(.93, 1, .95); part(w, "mat", CREAM, this.trim); for (const [n, k, ...q] of [["rack", .82, -1.55, 0, -1.25, 0, .35, 0], ["dock", .85, 1.5, 0, -1.3, 0, -.4, 0], ["toolbox", .85, -1.5, 0, .75, 0, .5, 0]]) { const g = part(w, n, CREAM, this.trim, ...q); g.scale.setScalar(k); g.userData.poke = true }; if (this.podium) w.visible = false
    this.mug = part(d, "mug", CREAM, this.trim, .98, unit ? .5 : .52, .02); if (unit) this.mug.position.x = .62
    this.say = new THREE.Sprite(new THREE.SpriteMaterial({ map: icon("…"), transparent: true, depthTest: false })); this.say.visible = false; world.add(this.say)
    this.ring = add(world, G("ring", () => new THREE.RingGeometry(1.26, 1.32, 64)), glow(this.led, .9), 0, .02, 0, -Math.PI / 2)
  }
  /* hologram beside the robot: shows which kind of step is running */
  holo() {
    const g = this.hg = group(world); this.hm = glow(this.led, .85); const soft = glow(this.led, .13), m = this.hm
    this.beam = add(g, G("beam", () => new THREE.ConeGeometry(.5, 1.1, 28, 1, true)), soft, 0, -.72, 0, Math.PI)
    this.spill = add(g, G("spill", () => new THREE.PlaneGeometry(3, 3)), glow(this.led, .26), 0, -1.86, 0, -Math.PI / 2); this.spill.material.map = spot()
    this.h3 = {}; const mk = n => this.h3[n] = group(g)
    const pg = mk("page"); add(pg, G("pp", () => new THREE.PlaneGeometry(1, 1.02)), glow(this.led, .2)); this.bars = []; for (let i = 0; i < 5; i++) { const b = add(pg, G("bar", () => { const q = new THREE.PlaneGeometry(.8, .085); q.translate(.4, 0, 0); return q }), m, -.4, .36 - i * .18, .02); this.bars.push(b) }
    const s = mk("search"); add(s, torus(.48, .025), m); add(s, torus(.25, .015), m); this.sweep = group(s); add(this.sweep, G("sw", () => new THREE.CircleGeometry(.47, 12, 0, .9)), glow(this.led, .45)); this.blips = [[.2, .24], [-.28, .1], [.06, -.3]].map(([x, y]) => add(s, ball(.045), m, x, y, .02))
    const w = mk("web"); this.globe = add(w, G("gl", () => new THREE.WireframeGeometry(new THREE.SphereGeometry(.44, 12, 8))), m); w.remove(this.globe); this.globe = new THREE.LineSegments(G("gl"), new THREE.LineBasicMaterial({ color: this.led, transparent: true, opacity: .75 })); w.add(this.globe); this.orbit = group(w); add(this.orbit, torus(.6, .012), m, 0, 0, 0, 1.3); add(this.orbit, ball(.06), m, .6, 0, 0)
    const dr = mk("draw"); this.cube = new THREE.LineSegments(G("cu", () => new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(.5))), new THREE.LineBasicMaterial({ color: this.led })); dr.add(this.cube); this.core = add(dr, G("ic", () => new THREE.OctahedronGeometry(.22)), m)
    const de = mk("delegate"); this.waves = [0, 1, 2].map(() => add(de, torus(.4, .02), glow(this.led, .8)))
    const th = mk("think"); this.dots = [0, 1, 2].map(() => add(th, ball(.1), m))
    const ok = mk("done"); const gm = glow(0x7DFFAA, .95); add(ok, box(.12, .36, .06, .03), gm, -.2, -.1, 0, 0, 0, .78); add(ok, box(.12, .68, .06, .03), gm, .12, .03, 0, 0, 0, -.68)
    const er = mk("error"); const rm = glow(0xFF5A3C, .95); add(er, G("tri", () => new THREE.TorusGeometry(.5, .04, 6, 3)), rm, 0, -.05, 0, 0, 0, Math.PI / 2); add(er, box(.09, .3, .04, .03), rm, 0, .03, 0); add(er, box(.09, .09, .04, .03), rm, 0, -.2, 0)
  }
  place(x, z, facing, D) {
    const up = this.podium ? .33 : 0, y = this.by = groundAt(D, z); this.D = D; this.podium?.position.set(x - .5, y, z)
    this.home = { x: x - .5, z }; this.facing = facing
    this.nook.position.set(x - .4, y, z); this.deskG.position.set(x - .5, y, z + 1.28); this.ring.position.set(x - .5, y + .085 + up * .8, z); this.hg.position.set(x + 1.15, y + 1.95, z + .35)
    if (!this.placed) { this.root.position.set(this.home.x, y + up, z); this.placed = true } else if (!this.plan && !this.path.length) this.root.position.y = y + up
  }
  /* new robots come in through the door and are briefed by the captain on the way to their desk */
  enter(a, lead) {
    const D = this.D, d = D.door, lane = this.home.z - 2.2, side = Math.sign(a.cell.x - D.mid) || 1, aisle = clamp(a.cell.x - side * CW / 2, D.x0 + .9, D.x1 - .9), foot = D.z + 7.25
    this.root.position.set(d.x, groundAt(D, d.z), d.z - .2); this.J.turn.v = this.J.turn.t = 0
    const s = lead && [Math.sign(d.x - lead.cell.x) || side, -(Math.sign(d.x - lead.cell.x) || side)].find(k => !taken(a.crew, lead.id + k) && lead.robot.home.x + k * 2.35 > D.x0 + .9 && lead.robot.home.x + k * 2.35 < D.x1 - .9)
    if (s && !lead.robot.plan) { const spot = [lead.robot.home.x + s * 2.35, lead.robot.home.z + .8]; this.plan = { spot, route: [[this.home.x, lane], [aisle, lane], [aisle, foot], [spot[0], foot - .3], [spot[0], spot[1] + 1]], left: 3, total: 3, mate: lead, id: lead.id + s, tell: "!" }; this.path = [[d.x, d.z + 1], [spot[0], d.z + 1.5], spot] }
    else { const x = d.x; this.path = [[x, d.z + 1], ...(D.bridge ? [[Math.abs(x - D.mid) < 2 ? D.mid + 2.05 : x, d.z + 1.6], [Math.abs(x - D.mid) < 2 ? D.mid + 2.05 : x, foot - .3], [aisle, foot]] : []), [aisle, lane], [this.home.x, lane], [this.home.x, this.home.z]] }
  }
  wayOut(a) { const D = this.D, lane = this.home.z - 2.2, side = Math.sign(a.cell.x - D.mid) || 1, aisle = clamp(a.cell.x - side * CW / 2, D.x0 + .9, D.x1 - .9), x = Math.abs(D.door.x - D.mid) < 2 && D.bridge ? D.mid + 2.05 : D.door.x; return [[this.home.x, lane], [aisle, lane], [aisle, D.z + 7.25], [x, D.z + 6.95], [x, D.door.z + 1.6]] }
  clearDesk() { if (this.podium) world.remove(this.podium); world.remove(this.nook, this.deskG, this.ring, this.hg, this.say); if (this.flare) world.remove(this.flare) }
  remove() { if (this.guest) this.guest.plan = null; this.clearDesk(); world.remove(this.root); this.tex.dispose(); this.screen.dispose(); [this.root, this.deskG, this.hg, this.ring].forEach(g => g.traverse(o => { if (o.material?.isMeshBasicMaterial && o.material !== lampMat() || o.isLineSegments) o.material.dispose() })) }

  /* ----- one frame of life ----- */
  tick(dt, t, a, env) {
    if (env.crew && !env.watched) decide(this, a, dt)
    const plan = this.plan, there = plan && !plan.back && !this.path.length, mate = there && plan.mate ? plan.mate.robot : this.guest, talking = !!mate && (there || this.guest.plan && !this.guest.path.length)
    if (this.guest && (!this.guest.plan || this.guest.plan.back)) this.guest = null
    if (this.bit && (this.bit.left -= dt) < 0) this.bit = null
    const J = this.J, r = this.r, group = there && plan.act == "table", party = this.bit && ["cheer", "dance"].includes(this.bit.k), mood = party && !a.hover ? "excited" : group && !a.hover ? "playful" : talking && !a.hover && a.mood != "overjoyed" ? "chatty" : a.hover && !["asleep", "startled", "overjoyed"].includes(a.mood) ? "friendly" : env.scare && a.mood != "asleep" && env.scare > .55 ? "startled" : a.mood
    const act = a.state == "done" ? "done" : a.state == "failed" ? "error" : a.state == "quiet" ? "quiet" : a.state == "waiting" ? "wait" : a.act, T = t + r * 50, asleep = mood == "asleep", tired = mood == "weary" || mood == "bored"
    /* walking in */
    const p = this.root.position; let walking = false
    if (this.path?.length && !env.watched) {
      const [x, z] = this.path[0], dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz), pace = (a.state == "working" && !a.lead ? 6.6 : this.podium ? 4.2 : 4.8) * (.75 + .25 * Math.min(1, d)), s = Math.min(d, pace * dt); walking = true; this.stride = (this.stride || 0) + dt * pace * 2.9
      this.leg = (this.leg || 0) + dt
      if (d < (this.path.length > 1 ? .4 : .06)) { this.path.shift(); this.leg = 0 } else { p.x += dx / d * s; p.z += dz / d * s; let to = Math.atan2(dx, dz); while (to - J.turn.v > Math.PI) to -= Math.PI * 2; while (to - J.turn.v < -Math.PI) to += Math.PI * 2; J.turn.t = to }
    } else if (there && plan.look) { let to = Math.atan2(plan.look[0] - p.x, plan.look[1] - p.z); while (to - J.turn.v > Math.PI) to -= Math.PI * 2; while (to - J.turn.v < -Math.PI) to += Math.PI * 2; J.turn.t = to }
    else if (there) { const m = mate?.root.position; J.turn.t = m ? Math.atan2(m.x - p.x, m.z - p.z) * .8 : plan.act == "fetch" ? -2.3 : plan.act == "charge" ? .5 : plan.act == "gaze" ? Math.sin(T * .4) * .9 : this.facing }
    else { p.x = lerp(p.x, this.home.x, 1 - Math.exp(-7 * dt)); p.z = lerp(p.z, this.home.z, 1 - Math.exp(-7 * dt)); J.turn.t = this.facing + (act == "delegate" ? .4 : 0) + (tired ? .1 * Math.sin(T * .3) : 0); if (talking && this.guest) { const g = this.guest.root.position; J.turn.t = clamp(Math.atan2(g.x - p.x, g.z - p.z), -1.15, 1.15) } }
    if (!walking && !there && Math.abs(J.turn.v) > Math.PI) J.turn.v -= Math.sign(J.turn.v) * Math.PI * 2
    p.y = lerp(p.y, groundAt(this.D, p.z) + (this.podium && Math.hypot(p.x - this.home.x, p.z - this.home.z) < 1.55 ? .33 : 0), 1 - Math.exp(-dt * 16))

    /* attention: where is it looking, and for how long */
    if ((this.nextLook -= dt) < 0) { const o = Math.random(); this.look = mood == "impatient" || mood == "bored" ? (o < .4 ? "away" : o < .7 ? "you" : "holo") : o < .5 ? "work" : o < .72 ? "holo" : o < .87 ? "mate" : "you"; this.side = Math.random() < .5 ? -1 : 1; this.nextLook = this.look == "work" ? rnd(2.5, 6) : rnd(.7, 1.9) }
    let yaw = 0, pitch = .12, gx = 0, gy = .35
    const look = mood == "friendly" ? "you" : this.look
    if (look == "holo") yaw = .55, pitch = -.02, gx = .8, gy = 0; else if (look == "mate") yaw = this.side * .75, pitch = .04, gx = this.side * .7, gy = 0; else if (look == "you") yaw = -this.facing * .8, pitch = -.24, gy = -.25; else if (look == "away") yaw = this.side * .6, pitch = -.2, gx = this.side, gy = -.6
    if (mood == "pondering") pitch = -.22, yaw = .3 * Math.sin(T * .5), gx = .7, gy = -.9
    if (act == "read" && look == "work") gx = ((T * .55) % 1) * 1.8 - .9, yaw = gx * .1
    if (env.ship && !asleep) { yaw = clamp(Math.atan2(env.ship.x - p.x, env.ship.z - p.z + 9) - this.facing, -1, 1); pitch = -.45; gx = clamp(yaw * 1.6, -1, 1); gy = -.8 }
    if (talking) { yaw = .12 * Math.sin(T * 1.1); pitch = -.02; gx = .2 * Math.sin(T * .8); gy = 0 }
    if (group) { yaw = .25 * Math.sin(T * .9); pitch = .16; gy = .3 }
    J.hy.t = yaw; J.hx.t = pitch; J.hz.t = .035 * Math.sin(T * .7)

    if (Math.random() < dt * (DART[mood] ?? 1)) this.dx = rnd(-.45, .45), this.dy = rnd(-.3, .3)
    gx = clamp(gx + (this.dx || 0), -1.1, 1.1); gy = clamp(gy + (this.dy || 0), -1, 1)
    /* body language */
    const breath = Math.sin(T * (asleep ? 1.1 : tired ? 1.5 : 2.1)), tap = (sp, o) => Math.max(0, Math.sin(T * sp + o)) * .2
    let lx = -.75, le = -.75, rx = -.75, re = -.75, lz = .16, rz = .16, lean = .07, y = 0
    if (act == "run") lx -= tap(17, 0), rx -= tap(19, 2)
    else if (act == "write") lx -= tap(12, 0), rx -= tap(14, 2), lean = .12
    else if (act == "read") lx = rx = -.5, le = re = -1.15, lz = rz = .02
    else if (act == "search") rx = -1.25 + .2 * Math.sin(T * 1.7), re = -.5, rz = .55 + .25 * Math.sin(T * 1.1), J.hz.t += .1
    else if (act == "web") rx = -1.3, re = -.35, rz = .75 + .12 * Math.sin(T * 3)
    else if (act == "draw") rx = -1.35 + .3 * Math.sin(T * 2.6), re = -.5 + .25 * Math.cos(T * 2.6), rz = .6 + .3 * Math.sin(T * 1.3)
    else if (act == "delegate") lx = -1.1 + .35 * Math.sin(T * 4), le = -1.1, rx = -1.0 + .3 * Math.sin(T * 3.3 + 1), re = -1.2, lz = rz = .45, lean = .02
    else if (act == "think") rx = -1.15, re = -1.95, rz = -.12, lx = -.25, le = -.95, J.hz.t += .12
    const w = this.wk; if (a.state == "working" && !plan && !this.bit && !walking && !talking && mood != "startled") {
      if (!w || (w.left -= dt) < 0) { const m = MOVES[a.task ? "task" : a.act] || MOVES.run; this.wk = { k: m[Math.floor(Math.random() * m.length)], left: rnd(.55, 1.5), u: 0 }; const k = this.wk.k; if (["slam", "send", "point"].includes(k)) J.y.s += rnd(2.4, 4); if (k == "send") { for (let i = 0; i < 4; i++) packet(this, i * .09); packet(this, .9, true) } }
      const m = this.wk, u = m.u += dt, k = m.k
      if (k == "type") lx = -.72 - .34 * Math.max(0, Math.sin(T * 25)), rx = -.72 - .34 * Math.max(0, Math.sin(T * 28 + 2)), le = re = -.8, lean = .14, y = .018 * Math.abs(Math.sin(T * 13))
      if (k == "slam") rx = u < .22 ? -2.5 : -.55, re = u < .22 ? -.7 : -.45, lean = u < .22 ? -.08 : .22
      if (k == "peek") J.hy.t = .72, J.hx.t = -.04, gx = .9, gy = -.1, lean = .06, J.hz.t += .16
      if (k == "nod") J.hx.t = .05 + .22 * Math.sin(T * 13)
      if (k == "scribble") rx = -1.0 + .22 * Math.sin(T * 19), rz = .1 + .26 * Math.sin(T * 9.5), re = -.9, lx = -.7, J.hx.t = .16
      if (k == "flip") rx = -.95, rz = .1 + .55 * Math.max(0, Math.sin(T * 7)), lx = -.95, re = le = -1.0, gx = Math.sin(T * 7)
      if (k == "scan") J.hy.t = .62 * Math.sin(T * 3.4), gx = Math.sin(T * 3.4), J.hx.t = .02, J.nf.v += (0.45 - J.nf.v) * .1
      if (k == "point") rx = -1.5, re = -.12, rz = .8 + .1 * Math.sin(T * 16), J.hy.t = .5, gx = .8
      if (k == "dial") rx = -1.0 - .45 * Math.max(0, Math.sin(T * 15)), re = -.55, rz = .18 * Math.sin(T * 6), lx = -.7, J.hy.t = .1 * Math.sin(T * 6)
      if (k == "send") lx = rx = u < .16 ? -.35 : -2.75, le = re = u < .16 ? -1.3 : -.15, lz = rz = .35, J.hx.t = u < .16 ? .15 : -.32, gy = -.9
      if (k == "tap") rx = -1.5 + .9 * Math.max(0, Math.sin(T * 14)), re = -.4, lean = .16
      if (k == "crank") rx = -1.1 + .5 * Math.sin(T * 11), rz = .15 + .4 * Math.cos(T * 11), re = -.5, lx = -.8, y = .03 * Math.abs(Math.sin(T * 11)), lean = .12
    }
    if (mood == "worried") lx = rx = -1.15, le = re = -1.75, lz = rz = -.08, lean = -.04, J.hz.t += .05 * Math.sin(T * 9)
    if (mood == "frustrated") { const b = Math.max(0, Math.sin(T * 5)) ** 4; lx = rx = -.95 - .7 * b, le = re = -.7, lean = .17, J.hy.t += .22 * Math.sin(T * 6) * (Math.sin(T * .9) > .3) }
    if (mood == "relieved") lx = rx = -.2, le = re = -.3, lean = -.05 + .04 * breath, J.hx.t = -.12
    if (mood == "impatient") lx = -.75 - .22 * Math.max(0, Math.sin(T * 9)), rx = -.1, re = -1.5, rz = .55
    if (mood == "bored") rx = -1.0, re = -2.0, rz = -.05, lx = -.15, le = -.3, J.hz.t = .24, J.hx.t += .1, lean = .12
    if (mood == "weary") lean = .19, J.hx.t += .2, lx += .2, rx += .2
    if (mood == "startled") lx = rx = -2.2, le = re = -.7, lz = rz = .65, lean = -.2, y = .12
    if (mood == "friendly" || mood == "calling") rx = -2.75, rz = .35 + .3 * Math.sin(T * 9), re = -.35, J.hz.t = -.14
    if (mood == "excited" && !walking) lx = -2.5 + .25 * Math.sin(T * 12), rx = -2.5 + .25 * Math.sin(T * 12 + 1), lz = rz = .5, y = Math.abs(Math.sin(T * 7)) * .13
    if (mood == "overjoyed") { lx = rx = -2.85 + .2 * Math.sin(T * 14), lz = rz = .45, le = re = -.2; y = Math.abs(Math.sin(T * 6)) * .5; J.turn.t = this.facing + Math.sin(T * 3) * .5; J.hx.t = -.25; J.hz.t = .16 * Math.sin(T * 6) }
    if (mood == "ready") lx = rx = .25, le = re = -.35, lz = rz = .2, lean = -.05, J.hy.t *= .6
    if (mood == "proud") lx = rx = .3, le = re = -1.35, lz = rz = .6, lean = -.08, J.hx.t -= .12
    if (mood == "broken") { lx = -.1; rx = -.2; le = re = -.15; lean = .2; J.hx.t = .3; J.hz.t = .3 + (Math.sin(T * 2.3) > .93 ? .2 : 0); if (Math.random() < dt * .5) puff(Q.copy(p).setY(2.1), 1.1) }
    const away = !!plan, turnToTalk = (talking || group) && Math.sin(t * 1.25 + (there ? 0 : Math.PI)) > 0
    if (away && !talking && !group) lx = rx = -.12, le = re = -.35, lz = rz = .14, lean = .02, y = 0
    if (talking && !this.met) { this.met = true; J.y.s += 5.5; J.hz.s += 5 } else if (!talking) this.met = false
    if (talking || group) { if (turnToTalk) J.turn.t += .2 * Math.sin(T * 8.5) * Math.max(0, Math.sin(T * 1.9)), J.hz.t += .13 * Math.sin(T * 4.3); else J.hx.t += .13 * Math.sin(T * 10) * Math.max(0, Math.sin(T * 2.1)), J.hz.t += this.r > .5 ? .16 : -.16
      if (turnToTalk) lx = -.95 + .4 * Math.sin(T * 4.2), le = -1.0, rx = -.85 + .4 * Math.sin(T * 3.4 + 1), re = -1.15, lz = rz = .4, y = .03 * Math.abs(Math.sin(T * 5)); else lx = rx = -.1, le = re = -.5, lz = rz = .12, J.hx.t = .1 * Math.max(0, Math.sin(T * 5)), y = 0; lean = .03 }
    if (there && plan.act == "inspect") rx = -1.35 + .3 * Math.sin(T * 8), re = -.4, rz = .25, J.hx.t = -.08 + .1 * Math.sin(T * 5), J.nf.v += (.5 - J.nf.v) * .12
    if (there && plan.act == "fetch") rx = -1.7 + .25 * Math.sin(T * 6), re = -.5, lx = -1.2, le = -.6, J.hx.t = .1
    if (there && plan.act == "bar" || this.bit?.k == "sip" && away) rx = -1.35 - .15 * Math.sin(T * 1.6), re = -1.55, rz = -.05, J.hx.t = -.12 - .12 * Math.max(0, Math.sin(T * 1.6))
    if (there && plan.act == "gaze") lx = rx = .3, le = re = -1.2, lz = rz = .35, J.hx.t = -.24, J.hy.t = .3 * Math.sin(T * .5)
    if (there && plan.act == "charge") lx = rx = -.1, le = re = -.2, J.hx.t = .12, lean = -.04, y = .035 * Math.abs(Math.sin(T * 9))
    if (this.bit && !talking && !away) { const k = this.bit.k
      if (k == "sip") rx = -1.35, re = -1.7, rz = -.05, J.hx.t = -.16 - .1 * Math.sin(T * 2)
      if (k == "stretch") lx = rx = -2.9, le = re = -.15, lz = rz = .4, lean = -.12, J.hx.t = -.3
      if (k == "tap") rx = -1.5 + .9 * Math.max(0, Math.sin(T * 9)), re = -.4, lean = .16
      if (k == "cheer") lx = rx = -2.8 + .25 * Math.sin(T * 15), le = re = -.25, lz = rz = .5, y = Math.abs(Math.sin(T * 8)) * .26
      if (k == "dance") lx = -1.6 + Math.sin(T * 7) * .9, rx = -1.6 - Math.sin(T * 7) * .9, lz = rz = .5, y = Math.abs(Math.sin(T * 7)) * .14, J.turn.t = this.facing + Math.sin(T * 3.5) * .7, J.hz.t = .16 * Math.sin(T * 7) }
    this.mug.visible = !(this.bit?.k == "sip" && !away || there && plan.act == "bar")
    if (this.cup) this.cup.visible = !this.mug.visible; else if (!this.mug.visible) { this.cup = part(this.R.hand, "mug", this.shell, this.accent, 0, -.08, .16, Math.PI * .55, 0, 0); this.cup.scale.setScalar(1.15) }
    this.say.visible = !!((talking || group) && turnToTalk)
    if (this.say.visible) { const n = Math.floor(t * 1.25 / Math.PI + this.r * 7); if (n !== this.sayN) { this.sayN = n; if (performance.now() - sound.chat > 1800) { sound.chat = performance.now(); sound.play("chat", a) } this.say.material.map = icon(there && plan.tell && Math.random() < .6 ? plan.tell : pick(LINES[this.kind] || CHAT, Math.floor(Math.random() * 64))) } this.say.position.set(p.x + .95, p.y + 2.2 + .05 * Math.sin(t * 5), p.z + .3); this.say.scale.setScalar(LINES[this.kind] ? 1.15 : .82) }
    if (asleep) lx = rx = -.05, le = re = -.1, lean = .15, J.hx.t = .26, J.hy.t = 0, J.hz.t = .16
    const st = this.stride || 0, hop = walking ? (this.legs ? Math.abs(Math.sin(st)) * .13 : Math.abs(Math.sin(st * .5)) * .035) : 0, haul = plan?.haul && (plan.back || there && plan.left < .4)
    if (walking) lx = Math.sin(st) * .75, rx = -lx, le = re = -.7, lz = rz = .3, y = 0, lean = .13, J.hx.t = -.04, J.hy.t = 0
    if (haul) lx = rx = -1.0, le = re = -.75, lz = rz = -.06
    if (still) { y = 0 }
    /* neck, antennas, brows and grip: [head forward, antenna lean, antenna spread, brow lift, grip] */
    const [nf, an, sp, br, gr] = BODY[mood] || BODY.focused; J.nf.t = walking ? .1 : nf; J.a1.t = an; J.a2.t = sp; J.brow.t = br; J.tiltb.t = MOOD[mood].f.tilt; J.grip.t = gr
    if (!asleep && !(there && plan.act == "gaze")) J.hx.t -= clamp(((env.tilt ?? .5) - .3) * .75, 0, .42)
    if (env.watched && !asleep) { J.turn.t = env.turn || 0; J.hy.t = 0; J.hz.t = .06 * Math.sin(T); if (env.watched < 2.4 && mood != "broken") rx = -2.7, rz = .4 + .3 * Math.sin(T * 9), re = -.3 }
    J.lx.t = lx; J.le.t = le; J.rx.t = rx; J.re.t = re; J.lz.t = lz; J.rz.t = rz; J.lean.t = lean; J.y.t = y
    for (const k in J) { const n = Math.ceil(dt / .012); for (let i = 0; i < n; i++) J[k].step(dt / n) }
    this.root.rotation.y = J.turn.v
    const hov = this.kind == "courier" && !asleep ? .16 + .06 * Math.sin(T * 1.9) : 0
    this.body.position.y = J.y.v + hov + hop; this.body.rotation.x = J.lean.v; const roll = walking ? (this.legs ? .13 * Math.sin(st) : .05 * Math.sin(st * .5)) : 0; this.body.rotation.z = walking ? roll : .012 * Math.sin(T * .8)
    const sq = clamp(J.y.s * .05, -.15, .17); this.body.scale.set(1 - sq * .5, 1 + sq, 1 - sq * .5)
    this.torso.scale.y = this.fat * (1 + .014 * breath); this.head.rotation.set(J.hx.v - J.lean.v * .6, J.hy.v, J.hz.v)
    /* like the real walking robots: the body bounces, the head floats */
    this.head.rotation.z -= roll * .95; this.neck.position.y = this.neckY - hop * .75 / this.fat
    if (this.legs) this.legs.forEach((l, i) => { const ph = st + (i ? Math.PI : 0), busy = !walking && this.wk?.k == "type" ? Math.max(0, Math.sin(T * 13 + i * Math.PI)) * .05 : 0, toe = !walking && (mood == "impatient" && i) ? .3 * Math.max(0, Math.sin(T * 11)) : 0; l.rotation.x = walking ? Math.sin(ph) * .85 : lerp(l.rotation.x, -toe, .3); l.position.y = this.hip + (walking ? Math.max(0, Math.cos(ph)) * .15 : busy) - (walking ? hop * .5 : 0) })
    this.cargo ||= (() => { const c = part(this.torso, "cargo", this.shell, this.accent, 0, .1, 1.02); c.visible = false; return c })(); this.cargo.visible = !!haul
    /* arms fold out of the ball for work, waving and chatting, and tuck away to roll */
    const reach = this.legs ? 1 : asleep || mood == "broken" || walking && !haul ? 0 : a.state == "working" || talking || group || there || this.bit || haul || ["friendly", "calling", "overjoyed", "excited", "startled", "worried"].includes(mood) || env.watched ? 1 : 0
    this.out = lerp(this.out, reach, 1 - Math.exp(-dt * 11)); for (const A of [this.L, this.R]) { A.s.visible = this.out > .04; A.s.scale.setScalar(Math.max(.001, this.out * .92)) }
    this.blob ||= (() => { const m = new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: .62, depthWrite: false, map: spot() }), b = new THREE.Mesh(G("blob", () => new THREE.PlaneGeometry(2.5, 2.5)), m); b.rotation.x = -Math.PI / 2; b.renderOrder = 1; this.root.add(b); return b })(); this.blob.position.y = .1 - (this.podium ? .02 : 0); this.blob.material.opacity = .62 / (1 + Math.max(0, J.y.v) * 3)
    this.roll(walking ? 0 : .05 * Math.sin(T * 1.7) + J.lean.v * .5)
    this.L.s.rotation.set(J.lx.v, 0, -J.lz.v); this.L.e.rotation.x = J.le.v; this.R.s.rotation.set(J.rx.v, 0, J.rz.v); this.R.e.rotation.x = J.re.v
    const chase = walking ? .3 : 0; this.lag = lerp(this.lag || 0, chase, 1 - Math.exp(-dt * 7)); this.neck.rotation.set(J.nf.v * .62 + this.lag + J.hx.v * .22, 0, -J.hy.v * .1 - J.hz.v * .75); this.head.rotation.x -= J.nf.v * .4 + this.lag * .8
    for (const b of this.brows) { const u = b.userData, odd = u.s > 0 ? MOOD[mood].f.odd : -MOOD[mood].f.odd * .5; b.position.y = u.y + (J.brow.v + odd * .5) * u.h * .22; b.rotation.z = u.s * J.tiltb.v * .5 + u.s * odd * .2 }
    [this.L, this.R].forEach((A, k) => A.fingers.forEach((g, i) => { const type = (act == "run" || act == "write") && mood != "startled" ? .35 * Math.max(0, Math.sin(T * 21 + i * 1.9 + k * 2.6)) : .06 * Math.sin(T * 1.2 + i); g.rotation.x = -.15 - J.grip.v * .9 + type; g.rotation.z = i < 3 ? (i - 1) * .16 * (1.4 - J.grip.v) : 0 }))
    if (this.lampBeam) { const on = act == "search" && !["worried", "startled"].includes(mood); this.lampBeam.material.opacity = lerp(this.lampBeam.material.opacity, on ? .2 : 0, .12); this.lampG.rotation.y = on ? .35 * Math.sin(T * 1.4) : 0 }
    /* trailing parts follow the head late */
    const drag = -J.hy.s * .05, droop = asleep ? .7 : ["worried", "weary"].includes(mood) ? .4 : 0
    this.ant.forEach((g, i) => { const d = g.userData.side; g.rotation.z = lerp(g.rotation.z, -d * (.12 + J.a2.v * .75) + clamp(drag, -.5, .5) + .04 * Math.sin(T * 3 + i * 2), .35); g.rotation.x = lerp(g.rotation.x, J.a1.v * .9 - clamp(J.hx.s * .05, -.4, .4) + (Math.sin(T * .9 + i * 3) > .96 ? .3 : 0), .3) })
    if (this.plant) { this.plant.rotation.z = .1 * Math.sin(T * 1.3) + drag; this.plant.scale.y = lerp(this.plant.scale.y, 1 - droop * .4, .05) }
    if (this.cape) { this.cape.rotation.x = -.1 - Math.min(.5, Math.abs(J.y.s) * .12) - .05 * Math.sin(T * 1.3) - J.lean.v * .5; this.cape.rotation.z = .05 * Math.sin(T * .9) + drag * .3 }
    if (this.tassel) this.tassel.rotation.z = drag * 2 + .08 * Math.sin(T * 2)
    if (this.rotor) this.rotor.rotation.y += dt * (asleep ? 0 : 26)
    if (this.wl) { const w = asleep ? .5 : .12 * Math.sin(T * 5); this.wl.rotation.z = w; this.wr.rotation.z = -w; this.flame.scale.y = asleep ? .01 : 1 + .18 * Math.sin(T * 31); this.flame.position.y = .16 }
    if (this.dish) this.dish.rotation.y = asleep ? 0 : Math.sin(T * .6) * 1.2
    if (this.h1) { this.h1.rotation.x = .07 * Math.sin(T * 1.1); this.h2.rotation.x = -.07 * Math.sin(T * 1.3); this.h1.rotation.y = -.16 + .3 * Math.max(0, Math.sin(T * .5)); this.h2.rotation.y = .16 - .3 * Math.max(0, Math.sin(T * .5)) }

    this.express(dt, T, mood, gx, gy, t)
    if (this.hands !== env.close) { this.hands = env.close; for (const A of [this.L, this.R]) A.fingers.forEach(f => f.visible = env.close) }
    /* station lights */
    const col = a.st ? TONE[a.st.tone] : this.led, call = mood == "calling"
    this.flare ||= (() => { const f = add(this.nook.parent, G("flare", () => { const c = new THREE.CylinderGeometry(.9, 1.35, 7, 40, 1, true); c.translate(0, 3.5, 0); return c }), glow(0xFFD76A, .16)); f.visible = false; return f })(); this.flare.visible = call; if (call) { this.flare.position.copy(p); this.flare.material.opacity = .11 + .07 * Math.sin(T * 5) }
    this.ring.material.color.set(col); this.ring.visible = !this.podium || !away; this.ring.material.opacity = asleep ? .12 : .65 + .25 * Math.sin(T * 2); this.mat.color.set(asleep ? 0x4A4668 : col)
    if (this.kind == "unit") this.keys.forEach((k, i) => { k.material.color.set(col); k.position.y = .6 + (a.state == "working" ? .13 * Math.sin(T * 5 + i * 2.1) : -.06) }); else this.keys.forEach((k, i) => k.visible = !asleep && (act == "done" || Math.sin(T * (act == "run" || act == "write" ? 9 : 2.2) + i * 2.1) > -.3))
    this.project(dt, T, act, col, (walking || away) && a.state != "working" || asleep || act == "wait", a)
  }
  project(dt, T, act, col, off, a) {
    const bad = act == "error" || ["startled", "worried"].includes(a.mood), show = bad ? "error" : ["run", "write", "read"].includes(act) ? "page" : act
    this.hg.scale.setScalar(lerp(this.hg.scale.x, off ? .001 : 1, .14)); this.hg.visible = this.hg.scale.x > .02
    for (const k in this.h3) this.h3[k].visible = k == show
    this.hm.opacity = .8 + .12 * Math.sin(T * 23) * (Math.sin(T * 1.7) > .8); this.hg.position.y = this.by + 1.95 + .05 * Math.sin(T * 1.4); this.beam.position.y = -.72; this.hg.rotation.y = -.12 + .12 * Math.sin(T * .6)
    if (show == "page") this.bars.forEach((b, i) => { const n = Math.floor(T * 2.2) + i; b.scale.x = act == "run" ? .3 + (hash("x" + n) % 70) / 100 : act == "write" ? clamp((T * .9) % 6 - i, .001, 1) * (.6 + (i * 37 % 40) / 100) : .6 + (i * 37 % 40) / 100; b.position.z = act == "read" && Math.floor(T * .55) % 5 == i ? .12 : .02; b.scale.y = act == "read" && Math.floor(T * .55) % 5 == i ? 1.5 : 1 })
    if (show == "search") { this.sweep.rotation.z = -T * 2.2; this.blips.forEach((b, i) => b.scale.setScalar(.6 + .8 * Math.max(0, Math.sin(T * 2.2 + i * 2)))) }
    if (show == "web") { this.globe.rotation.y = T * .8; this.orbit.rotation.y = -T * 1.5 }
    if (show == "draw") { this.cube.rotation.set(T * .5, T * .8, 0); this.core.rotation.y = -T * 1.6; this.core.scale.setScalar(1 + .25 * Math.sin(T * 2)) }
    if (show == "delegate") this.waves.forEach((w, i) => { const k = (T * .7 + i / 3) % 1; w.scale.setScalar(.25 + k * 1.2); w.material.opacity = (1 - k) * .9 })
    if (show == "think") this.dots.forEach((d, i) => { const q = T * 1.5 + i * 2.09; d.position.set(Math.cos(q) * .34, Math.sin(q * 1.0) * .34, 0); d.scale.setScalar(.75 + .35 * Math.sin(T * 3 + i)) })
    if (show == "error") this.h3.error.scale.setScalar(1 + .1 * Math.sin(T * 10))
  }
  /* LED face. Every value eases towards the mood, so expressions blend instead of switching. */
  express(dt, T, mood, gx, gy, t) {
    const f = this.f, m = MOOD[mood].f, k = 1 - Math.exp(-dt * (mood == "startled" ? 26 : 9))
    for (const q in m) f[q] = lerp(f[q], m[q], k)
    if (mood == "chatty") f.open = Math.abs(Math.sin(T * 8) * Math.sin(T * 3.1)) * .8
    f.gx = lerp(f.gx, gx, 1 - Math.exp(-dt * 34)); f.gy = lerp(f.gy, gy, 1 - Math.exp(-dt * 34))
    if ((this.nextBlink -= dt) < 0) { this.blinkT = 0; this.nextBlink = Math.random() < .15 ? .28 : rnd(1.8, mood == "weary" || mood == "bored" ? 3 : 5.5) }
    if (this.blinkT != null) { this.blinkT += dt / (mood == "weary" ? .34 : .17); f.blink = Math.sin(Math.min(1, this.blinkT) * Math.PI); if (this.blinkT >= 1) { this.blinkT = null; f.blink = 0 } }
    if (t - this.faceAt < .045) return; this.faceAt = t
    if (this.living) { this.gaze(mood, f); this.tex.needsUpdate = true; return }
    const c = this.ctx, W = 128, col = mood == "asleep" ? "#6E6AA8" : ["worried", "frustrated", "startled", "broken"].includes(mood) ? "#FF6A4A" : this.led; c.lineCap = "round"
    const bg = c.createRadialGradient(64, 52, 6, 64, 64, 66); bg.addColorStop(0, "#2A2658"); bg.addColorStop(1, "#0B0920"); c.fillStyle = bg; c.fillRect(0, 0, W, W); c.strokeStyle = col
    for (const [q, o] of [[61, .16], [55, .1], [49, .2]]) { c.lineWidth = 1.6; c.strokeStyle = `rgba(150,170,255,${o})`; c.beginPath(); c.arc(64, 64, q, 0, 7); c.stroke() } c.strokeStyle = col
    const x = 64 + f.gx * 13, y = 64 + f.gy * 11, q = 37 * f.size * (1 + f.odd * .12), shut = Math.max(f.lid, f.blink)
    if (f.arc > .5) { c.lineWidth = 15; c.beginPath(); c.arc(x, y - 16, 34, Math.PI * .14, Math.PI * .86); c.stroke() }
    else if (f.x > .5) { c.lineWidth = 12; c.beginPath(); c.moveTo(42, 42); c.lineTo(86, 86); c.moveTo(86, 42); c.lineTo(42, 86); c.stroke() }
    else if (shut > .85) { c.lineWidth = 10; c.beginPath(); c.moveTo(x - 28, y + 6); c.quadraticCurveTo(x, y + 22, x + 28, y + 6); c.stroke() }
    else {
      const e = c.createRadialGradient(x, y + 10, 4, x, y, q); e.addColorStop(0, "#fff"); e.addColorStop(.45, col); e.addColorStop(1, col); c.fillStyle = e; c.beginPath(); c.arc(x, y, q, 0, 7); c.fill()
      c.fillStyle = "#07060F"; c.beginPath(); c.arc(x + f.gx * 5, y + f.gy * 5, q * .62, 0, 7); c.fill(); c.lineWidth = 1.4; c.strokeStyle = "rgba(7,6,15,.5)"; for (let i = 0; i < 24; i++) { const n = i * .2618; c.beginPath(); c.moveTo(x + Math.cos(n) * q * .62, y + Math.sin(n) * q * .62); c.lineTo(x + Math.cos(n) * q, y + Math.sin(n) * q); c.stroke() } c.fillStyle = "#fff"; c.beginPath(); c.arc(x + q * .3, y - q * .34, q * .23, 0, 7); c.fill(); c.beginPath(); c.arc(x - q * .26, y + q * .3, q * .11, 0, 7); c.fill()
      /* lids: the top one drops and slants, the bottom one lifts into a smile */
      const cut = y - q - 2 + shut * q * 2, a = f.tilt * 17; c.fillStyle = "#0B0920"; if (shut > .03 || Math.abs(a) > 1) { c.beginPath(); c.moveTo(0, 0); c.lineTo(W, 0); c.lineTo(W, cut - a); c.lineTo(0, cut + a); c.fill() }
      if (f.smile > .35) { c.beginPath(); c.ellipse(x, y + q * 1.75 - (f.smile - .35) * 14, q * 1.5, q * .95, 0, 0, 7); c.fill() }
    }
    this.tex.needsUpdate = true
  }
}

/* ================= space battle ================= */
function fighter(side) {
  const g = new THREE.Group(); part(g, side ? "dart" : "ring", painted(side ? 0xE4DFD2 : 0x59628A), painted(side ? 0xD9532F : 0x3FB9A4))
  for (const s of [-1, 1]) { const f = add(g, G("jet", () => { const c = new THREE.ConeGeometry(.14, .8, 14, 1, true); c.rotateX(-Math.PI / 2); return c }), glow(side ? 0xFFA25C : 0x8FF5E0, .75), s * (side ? .47 : .42), side ? .1 : 0, side ? -2 : -1.4); f.castShadow = false }
  return g
}
const battle = { ships: [], bolts: [], puffs: [], swoop: null, next: 9 }
let calm = still || (() => { try { return localStorage.getItem("calm") == "1" } catch { return false } })()
function calmLabel() { byId("calm").textContent = calm ? "Play background" : "Pause background" }
byId("calm").onclick = () => { calm = !calm; try { localStorage.setItem("calm", calm ? "1" : "0") } catch { } calmLabel() }
calmLabel()
byId("keybtn").onclick = () => { const k = document.querySelector(".key"); k.hidden = !k.hidden; dirty = true }
function makeBattle() {
  theatre = group(scene)
  for (let i = 0; i < 6; i++) { const m = fighter(i % 2 ^ (i > 3)); m.traverse(o => o.castShadow = false); theatre.add(m); battle.ships.push({ m, lead: i % 2 == 0, o: Math.floor(i / 2) * 2.3 + 1, hit: 0, fire: rnd(.5, 2) }) }
  for (let i = 0; i < 26; i++) { const m = add(scene, box(.09, .09, 1.5, .04), glow(0xFF6A4A)); m.visible = false; battle.bolts.push({ m, v: new THREE.Vector3(), life: 0 }) }
  const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d"), q = x.createRadialGradient(32, 32, 0, 32, 32, 32); q.addColorStop(0, "#fff"); q.addColorStop(.3, "#FFD08A"); q.addColorStop(.65, "rgba(255,110,60,.5)"); q.addColorStop(1, "rgba(255,80,40,0)"); x.fillStyle = q; x.fillRect(0, 0, 64, 64)
  const tex = new THREE.CanvasTexture(c); for (let i = 0; i < 18; i++) { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); m.visible = false; scene.add(m); battle.puffs.push({ m, life: 0 }) }
  battle.pair = [fighter(0), fighter(1)]; battle.pair.forEach(m => { m.visible = false; m.scale.setScalar(1.05); scene.add(m) })
}
const QA = new THREE.Quaternion(), V = new THREE.Vector3(), V2 = new THREE.Vector3(), Q = new THREE.Vector3()
function shoot(from, to, color, v = 46) { const b = battle.bolts.find(b => b.life <= 0); if (!b) return; b.m.position.copy(from); b.v.copy(to).sub(from).normalize().multiplyScalar(v); b.m.lookAt(Q.copy(from).add(b.v)); b.m.material.color.set(color); b.life = 1.1; b.m.visible = true }
function puff(at, s = 2) { const p = battle.puffs.find(p => p.life <= 0); if (!p) return; p.m.position.copy(at); p.life = p.max = .5; p.s = s; p.m.visible = true }
function fight(dt, t, halfW, halfH, span) {
  theatre.visible = !calm
  const route = (o, k, out) => out.set(Math.sin(k * .43 + o * 2) * halfW * 1.15, halfH * (.74 + .2 * Math.sin(k * .71 + o * 3)), Math.sin(k * .57 + o) * 6)
  if (!calm) battle.ships.forEach((s, i) => {
    const k = t + s.o * 9 - (s.lead ? 0 : 1.1); route(s.o, k, s.m.position); route(s.o, k + .12, V); theatre.localToWorld(V); s.m.lookAt(V); s.m.rotateZ(Math.sin(k * .9) * .9 + (s.hit > 0 ? s.hit * 14 : 0)); s.hit = Math.max(0, s.hit - dt)
    if (!s.lead && (s.fire -= dt) < 0) { s.fire = Math.random() < .6 ? .16 : rnd(1.2, 3.2); const tgt = battle.ships[i - 1]; s.m.getWorldPosition(V); tgt.m.getWorldPosition(V2); shoot(V, V2, i % 4 == 1 ? 0xFF6A4A : 0x7DFFD9); if (Math.random() < .16) { tgt.hit = .7; puff(V2, 3.4) } }
  })
  /* now and then a chase comes right over the deck */
  if (!calm && !battle.swoop && (battle.next -= dt) < 0) { const d = Math.random() < .5 ? -1 : 1; sound.play("pass"); battle.swoop = { k: 0, d, z: camera.userData.z + rnd(-5, 4) }; battle.next = rnd(16, 30) }
  const w = battle.swoop; battle.pair.forEach(m => m.visible = !!w)
  if (w) {
    w.k += dt / 2.6; battle.pair.forEach((m, i) => { const at = (k, o) => o.set(w.d * lerp(-1, 1, k) * (span + 12), 5.2 + Math.sin(k * 3.1) * -1.4, w.z + Math.sin(k * 4 + 1) * 3); const k = w.k - i * .2; at(k, m.position); at(k + .02, V); m.lookAt(V); m.rotateZ(Math.sin(k * 5) * .8) })
    if (Math.random() < dt * 7) sound.play("laser"), shoot(battle.pair[1].position, battle.pair[0].position, 0xFF6A4A, 34)
    if (w.k > 1.25) battle.swoop = null
  }
  for (const b of battle.bolts) if (b.life > 0) { b.life -= dt; b.m.position.addScaledVector(b.v, dt); if (b.life <= 0) b.m.visible = false }
  for (const p of battle.puffs) if (p.life > 0) { p.life -= dt; const k = 1 - p.life / p.max; p.m.scale.setScalar(p.s * (.3 + k)); p.m.material.opacity = 1 - k; if (p.life <= 0) p.m.visible = false }
}

/* ================= scenery ================= */
function canvasTex(w, h, draw) { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t }
let planet, stars
function makeSpace() {
  scene.background = canvasTex(1024, 1024, (x, w, h) => {
    x.fillStyle = "#04050C"; x.fillRect(0, 0, w, h); x.globalCompositeOperation = "lighter"
    for (let i = 0; i < 260; i++) { const t = Math.random(), a = w * (t * 1.3 - .15) + rnd(-110, 110), b = h * (.85 - t * .8) + rnd(-120, 120), r = rnd(30, 190), c = pick(["58,40,96", "22,48,92", "96,44,58", "20,66,84", "40,34,80"], Math.floor(Math.random() * 99)), q = x.createRadialGradient(a, b, 0, a, b, r); q.addColorStop(0, `rgba(${c},${rnd(.03, .1)})`); q.addColorStop(1, "transparent"); x.fillStyle = q; x.fillRect(0, 0, w, h) }
    for (let i = 0; i < 1500; i++) { x.fillStyle = `rgba(${pick(["255,255,255", "190,210,255", "255,225,190"], i)},${Math.random() ** 3 * .6})`; const z = rnd(.4, 1.1); x.fillRect(rnd(0, w), rnd(0, h), z, z) }
  })
  const dot = canvasTex(32, 32, x => { const q = x.createRadialGradient(16, 16, 0, 16, 16, 16); q.addColorStop(0, "#fff"); q.addColorStop(.25, "rgba(255,255,255,.8)"); q.addColorStop(1, "transparent"); x.fillStyle = q; x.fillRect(0, 0, 32, 32) })
  stars = new THREE.Group(); scene.add(stars)
  for (const [n, size, o] of [[1100, 2.4, .7], [140, 5.5, .95]]) { const p = new Float32Array(n * 3), k = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const u = rnd(-1, 1), t = rnd(0, 6.283), q = Math.sqrt(1 - u * u) * 420, l = .25 + .75 * Math.random() ** 2, w = Math.random(); p.set([Math.cos(t) * q, u * 420, Math.sin(t) * q], i * 3); k.set([l * (w > .7 ? 1 : .82), l * .9, l * (w < .4 ? 1 : .8)], i * 3) } const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("color", new THREE.BufferAttribute(k, 3)); const m = new THREE.Points(g, new THREE.PointsMaterial({ map: dot, vertexColors: true, size: size * Math.min(devicePixelRatio, 2) * .5, sizeAttenuation: false, transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending })); m.frustumCulled = false; stars.add(m) }
  /* a gas giant: banded clouds folded by turbulence, lit from one side, with haze at the rim */
  planet = group(scene); const vs = `varying vec3 vP,vN,vE; void main(){vP=position;vN=normalize(normalMatrix*normal);vec4 q=modelViewMatrix*vec4(position,1.);vE=normalize(-q.xyz);gl_Position=projectionMatrix*q;}`, light = "normalize(vec3(-.72,.5,.42))", noise = NOISE.replace("varying vec3 vP;", "varying vec3 vP,vN,vE;")
  add(planet, G("pl", () => new THREE.SphereGeometry(5.4, 96, 64)), new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: noise + `
    void main(){ vec3 p=vP/5.4; vec3 w=vec3(fbm(p*3.+4.),fbm(p*3.+9.),fbm(p*3.+17.))-.5; float turb=fbm(p*vec3(5.,16.,5.)+w*2.6);
      float lat=p.y+w.y*.13+(turb-.5)*.085; float b=fbm(vec3(lat*8.5,3.,1.))*.62+fbm(vec3(lat*27.,7.,2.))*.38;
      vec3 c=mix(vec3(.34,.17,.10),vec3(.80,.62,.44),smoothstep(.28,.66,b)); c=mix(c,vec3(.92,.84,.72),smoothstep(.58,.78,b+turb*.12)); c=mix(c,vec3(.47,.22,.13),smoothstep(.62,.85,turb)*.45);
      vec2 s=vec2(atan(p.x,p.z)-.25,(p.y+.28)*2.6); float e=length(s*vec2(1.6,2.)); c=mix(c,vec3(.62,.23,.12),smoothstep(.42,.2,e+(turb-.5)*.2)*.8);
      c*=.86+.28*fbm(p*vec3(14.,46.,14.)+w*5.);
      vec3 N=normalize(vN); float d=dot(N,${light}), day=smoothstep(-.12,.75,d); float rim=pow(1.-max(dot(N,vE),0.),3.);
      gl_FragColor=vec4(c*(day*1.15+.012)+vec3(1.,.62,.36)*rim*day*.5,1.); }` }), 0, 0, 0, .25, 0, .32).castShadow = false
  add(planet, G("hz", () => new THREE.SphereGeometry(5.62, 64, 48)), new THREE.ShaderMaterial({ vertexShader: vs, side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fragmentShader: `varying vec3 vP,vN,vE; void main(){ vec3 N=normalize(-vN); float k=pow(max(0.,1.-abs(dot(N,vE))*1.),1.); float d=smoothstep(-.1,.8,dot(normalize(vN),${light})); gl_FragColor=vec4(vec3(1.,.66,.42)*smoothstep(1.,.72,k)*d*.55,1.); }` })).castShadow = false
  add(planet, G("rg", () => new THREE.RingGeometry(6.7, 11, 160, 1)), new THREE.ShaderMaterial({ vertexShader: vs, side: THREE.DoubleSide, transparent: true, depthWrite: false, fragmentShader: noise + `void main(){ float r=length(vP.xy); float t=(r-6.7)/4.3; float fine=1.-smoothstep(.006,.03,fwidth(r)); float b=fbm(vec3(r*3.2,1.,1.))*.72+mix(.5,n3(vec3(r*24.,2.,2.)),fine)*.28; float a=smoothstep(0.,.06,t)*smoothstep(1.,.86,t)*smoothstep(.2,.8,b); a*=1.-.92*smoothstep(.03,.0,abs(t-.56)); vec2 q=normalize(vP.xy); float sh=1.-.9*smoothstep(.72,.95,dot(q,normalize(vec2(.86,-.4))))*smoothstep(1.,.3,t); gl_FragColor=vec4(mix(vec3(.36,.29,.23),vec3(.70,.62,.52),b)*sh,a*.6); }` }), 0, 0, 0, 1.28, .2, 0).castShadow = false
}
let panel
function plating() {
  const N = 1024, sheets = { map: "#4A5269", roughnessMap: "#6E6E6E", bumpMap: "#808080" }, c = {}, x = {}
  for (const k in sheets) { c[k] = document.createElement("canvas"); c[k].width = c[k].height = N; x[k] = c[k].getContext("2d"); x[k].fillStyle = sheets[k]; x[k].fillRect(0, 0, N, N) }
  const rect = (k, f, ...q) => { x[k].fillStyle = f; x[k].fillRect(...q) }, plates = [[0, 0, 512, 340], [512, 0, 512, 512], [0, 340, 512, 684], [512, 512, 300, 512], [812, 512, 212, 512]]
  for (const [a, b, w, h] of plates) {
    const v = rnd(-9, 9); rect("map", `rgb(${78 + v},${85 + v},${104 + v})`, a, b, w, h); rect("roughnessMap", `rgb(${Array(3).fill(96 + v * 3 | 0)})`, a, b, w, h)
    for (let i = 0; i < h; i += 1) { const o = Math.random() * .07; rect("map", `rgba(255,255,255,${o * .35})`, a, b + i, w, 1); rect("roughnessMap", `rgba(${Math.random() < .5 ? "255,255,255" : "0,0,0"},${o * 1.6})`, a, b + i, w, 1) }   // brushed grain
    for (const [k, f, t] of [["map", "rgba(8,9,16,.92)", 5], ["bumpMap", "#101010", 6], ["roughnessMap", "#d8d8d8", 6]]) { x[k].strokeStyle = f; x[k].lineWidth = t; x[k].strokeRect(a, b, w, h) }
    x.map.strokeStyle = "rgba(170,182,215,.2)"; x.map.lineWidth = 1.5; x.map.strokeRect(a + 5, b + 5, w - 10, h - 10)
    for (const [p, q] of [[22, 22], [w - 22, 22], [22, h - 22], [w - 22, h - 22], [w / 2, 22], [w / 2, h - 22]]) { for (const [k, f, z] of [["map", "rgba(12,13,22,.8)", 9], ["bumpMap", "#303030", 9], ["map", "rgb(120,126,145)", 6.5], ["bumpMap", "#b8b8b8", 6], ["roughnessMap", "#4a4a4a", 6]]) { x[k].fillStyle = f; x[k].beginPath(); x[k].arc(a + p, b + q, z, 0, 7); x[k].fill() } }
  }
  for (let i = 0; i < 60; i++) { const a = rnd(0, N), b = rnd(0, N), z = rnd(30, 190); for (const [k, f] of [["map", `rgba(${Math.random() < .7 ? "14,12,14" : "92,84,70"},${rnd(.04, .2)})`], ["roughnessMap", `rgba(${Math.random() < .55 ? "230,230,230" : "20,20,20"},${rnd(.08, .32)})`]]) { const g = x[k].createRadialGradient(a, b, 0, a, b, z); g.addColorStop(0, f); g.addColorStop(1, "transparent"); x[k].fillStyle = g; x[k].fillRect(0, 0, N, N) } }
  for (let i = 0; i < 420; i++) { const a = rnd(0, N), b = rnd(0, N), k = rnd(0, 6.3), l = rnd(6, 90), o = rnd(.03, .16), w = rnd(.4, 1.3); for (const [m, f] of [["map", `rgba(185,190,210,${o})`], ["roughnessMap", `rgba(30,30,30,${o * 2.4})`], ["bumpMap", `rgba(40,40,40,${o * 2})`]]) { x[m].strokeStyle = f; x[m].lineWidth = w; x[m].beginPath(); x[m].moveTo(a, b); x[m].quadraticCurveTo(a + Math.cos(k) * l * .5 + 3, b + Math.sin(k) * l * .5, a + Math.cos(k) * l, b + Math.sin(k) * l); x[m].stroke() } }
  const out = {}; for (const k in sheets) { out[k] = new THREE.CanvasTexture(c[k]); if (k == "map") out[k].colorSpace = THREE.SRGBColorSpace } return out
}
const BRIDGE = .8
function deckMesh(w, d, color, o) {
  const g = new THREE.Group(), trash = g.userData.trash = [], acc = GOLD; panel ||= plating()
  const decals = () => {      // stencils, bay numbers, hazard tape and spills, worn away in patches
    const k = 80, c = canvasTex(Math.min(4096, w * k | 0), Math.min(4096, d * k | 0), (x, W, H) => {
      const X = v => (v + w / 2) / w * W, Z = v => v / d * H, u = W / w; x.font = `700 ${u * .5}px Futura, sans-serif`; x.textBaseline = "middle"
      const tape = (x0, z0, len, t) => { x.save(); x.beginPath(); x.rect(X(x0), Z(z0), len * u, t * u); x.clip(); x.fillStyle = "rgba(214,160,58,.85)"; x.fillRect(X(x0), Z(z0), len * u, t * u); x.fillStyle = "rgba(16,15,18,.95)"; for (let i = -1; i < len / t + 1; i++) { x.beginPath(); const a = X(x0) + i * t * u * 1.3, b = Z(z0), q = t * u; x.moveTo(a, b + q); x.lineTo(a + q * .65, b + q); x.lineTo(a + q * 1.65, b); x.lineTo(a + q, b); x.fill() } x.restore() }
      if (o.bridge) tape(-w / 2 + .4, 6.95, w - .8, .2)
      ;(o.bays || []).forEach(([a, b], i) => { x.fillStyle = "rgba(226,224,214,.62)"; x.fillText(String(i + 1).padStart(2, "0"), X(a - 2), Z(b + 2.35)); x.font = `600 ${u * .16}px Futura, sans-serif`; x.fillText(i % 2 ? "KEEP CLEAR" : "ROBOT BAY", X(a - 1.3), Z(b + 2.35)); x.font = `700 ${u * .5}px Futura, sans-serif`; x.strokeStyle = "rgba(226,224,214,.4)"; x.lineWidth = u * .035; for (const [q, e] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { x.beginPath(); x.moveTo(X(a - .37 + q * 2.02), Z(b + e * 1.5)); x.lineTo(X(a - .37 + q * 2.02), Z(b + e * 1.95)); x.lineTo(X(a - .37 + q * 1.5), Z(b + e * 1.95)); x.stroke() } })
      x.globalCompositeOperation = "destination-out"; for (let i = 0; i < w * d * 9; i++) { x.fillStyle = `rgba(0,0,0,${rnd(.2, .9)})`; x.beginPath(); x.ellipse(rnd(0, W), rnd(0, H), rnd(1, 9), rnd(.6, 3), rnd(0, 3), 0, 7); x.fill() }
      x.globalCompositeOperation = "source-over"; for (let i = 0; i < w * d / 9; i++) { const a = rnd(0, W), b = rnd(0, H), q = rnd(8, 46), g = x.createRadialGradient(a, b, 0, a, b, q); g.addColorStop(0, `rgba(9,8,8,${rnd(.15, .5)})`); g.addColorStop(.6, `rgba(9,8,8,${rnd(.05, .2)})`); g.addColorStop(1, "transparent"); x.fillStyle = g; x.fillRect(a - q, b - q, q * 2, q * 2) }
    }); trash.push(c); const m = add(g, own(new THREE.PlaneGeometry(w, d)), own(new THREE.MeshStandardMaterial({ map: c, transparent: true, depthWrite: false, roughness: .62, polygonOffset: true, polygonOffsetFactor: -2 })), 0, .012, d / 2, -Math.PI / 2); m.castShadow = false
    const pool = M("pool", () => { const m = glow(0xFFC98A, .17); m.map = canvasTex(128, 128, x => { const q = x.createRadialGradient(64, 64, 4, 64, 64, 64); q.addColorStop(0, "#fff"); q.addColorStop(.4, "rgba(255,255,255,.55)"); q.addColorStop(1, "transparent"); x.fillStyle = q; x.fillRect(0, 0, 128, 128) }); return m })
    for (const [a, b] of [...(o.bays || []), ...(o.lounge && !o.high ? [o.lounge] : [])]) add(g, G("poolp", () => new THREE.PlaneGeometry(6.4, 6)), pool, a - .3, .07, b + .2, -Math.PI / 2)
  }
  const own = x => (trash.push(x), x), tile = (tw, td, tint = 0xffffff) => { const q = {}; for (const k in panel) { q[k] = own(panel[k].clone()); q[k].wrapS = q[k].wrapT = THREE.RepeatWrapping; q[k].repeat.set(tw / 5, td / 5); q[k].anisotropy = 8 } return own(new THREE.MeshStandardMaterial({ ...q, bumpScale: 2.2, color: tint, roughness: 1, metalness: .72 })) }
  add(g, own(new RoundedBoxGeometry(w, .8, d, 3, .3)), metal(0x59648F), 0, -.42, d / 2).castShadow = false
  const slab = (tw, td, y, z, t) => { const m = add(g, own(new THREE.PlaneGeometry(tw, td)), tile(tw, td, t), 0, y, z, -Math.PI / 2); m.castShadow = false; return m }
  slab(w - .5, d - .5, .003, d / 2)
  /* under the deck: hull, engines and a lit rim, so it reads as something floating */
  add(g, own(new THREE.BoxGeometry(w - .7, .1, .06)), glow(color), 0, -.4, d + .01); for (const q of [-1, 1]) add(g, own(new THREE.BoxGeometry(.06, .1, d - .7)), glow(color), q * (w / 2 + .01), -.4, d / 2)
  add(g, own(new RoundedBoxGeometry(w * .8, 1.1, d * .8, 2, .4)), metal(0x6A7190), 0, -1.25, d / 2); for (let i = 0; i < w * .8 - 1; i += 1.1) add(g, box(.34, .09, .05, .02), lampMat(), -w * .4 + .8 + i, -1.2, d * .9 + .02)
  for (const q of [-.3, .3]) { add(g, cyl(.5, .85, 1.1), metal(0x454C6E), q * w, -2.1, d * .5); add(g, G("jetdown", () => { const c = new THREE.ConeGeometry(.6, 2.4, 22, 1, true); c.rotateX(Math.PI); return c }), M("jetdown", () => glow(0x7FD8FF, .3)), q * w, -3.7, d * .5) }
  const n = Math.max(1, Math.round((w - .6) / 4.9)), sx = (w - .5) / (n * 4.9), mid = i => (i - (n - 1) / 2) * 4.9 * sx, up = o.bridge ? BRIDGE : 0
  if (up) { const b = add(g, own(new THREE.BoxGeometry(w - .5, up, 5.35)), metal(0x3F476C), 0, up / 2 - .01, 2.85); b.castShadow = false; slab(w - .5, 5.35, up + .004, 2.85, 0xFFFFFF); many(g, "step", [...Array(n).keys()].map(i => [mid(i), 0, 5.5, 0, sx, .95]), acc) }
  if (n > 1) many(g, "wall", [...Array(n - 1).keys()].map(i => [mid(i + 1), up, .3, 0, sx]), acc); many(g, "door", [[mid(0), up, .3, 0, sx]], acc)
  const leaves = [-1, 1].map(q => part(g, "leaf_door", CREAM, acc, mid(0) + q * .49 * sx, up, .28)); g.userData.leaves = leaves
  const rails = [], run = (a, b, y) => { const c = Math.max(1, Math.round((b - a) / 3)), l = (b - a) / c; for (let i = 0; i < c; i++) for (const q of [-1, 1]) rails.push([q * (w / 2 - .32), y, a + l * (i + .5), 0, 1, l / 3]) }
  if (up) run(.8, 5.4, up); run(up ? 7 : .8, d - .8, 0); many(g, "rail", rails, acc); many(g, "pylon", [-1, 1].map(q => [q * (w / 2 - .42), 0, d - .42]), acc)
  decals()
  if (o.lounge) {
    const deck = g, [x, z] = o.lounge; { const g = group(deck, 0, o.high ? up : 0, 0); g.userData = deck.userData; const rug = add(g, cyl(2.15, 2.15, .05, 56), cloth(0x4A5590), x, .025, z + .35); rug.castShadow = false; add(g, G("rugrim", () => new THREE.TorusGeometry(2.13, .035, 8, 64)), acc, x, .05, z + .35, Math.PI / 2)
    const toy = (n2, ...q) => { const m = part(g, n2, CREAM, acc, ...q); m.userData.poke = true; return m }
    { const t = toy("table", x, 0, z + .35); t.traverse(o => { if (o.isMesh && o.material == SOFT.stock()) o.material = painted(0x2A2D3C, { rough: .3, metalness: .5, wear: .1, grime: .4 }) }) }; toy("bar", x - 1.55, 0, z - 1.55); toy("pouf", x - 1.5, 0, z + 1.75); toy("pouf", x + 1.45, 0, z + 1.8); const pot = toy("pot", x + 1.75, 0, z - 1.5), leaf = part(pot, "plant", CREAM, acc, 0, .5, 0); leaf.scale.setScalar(2.6)
    const h = g.userData.toy = group(g, x, 1.65, z + .35); const line = c => own(new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: .85 })); h.add(new THREE.LineSegments(G("toyball", () => new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(.42, 1))), line(color)))
    for (const q of [0, 2.1, 4.2]) { const s2 = add(h, G("toyship", () => new THREE.ConeGeometry(.06, .2, 5)), M("toy" + q, () => glow([0xFF8A5C, 0x7CF5D2, 0xFFD75E][Math.round(q / 2.1)]))); s2.userData.q = q }
    }
  }
  (o.spare || []).forEach(([x, z], i) => {
    if (i == 0) { const f = fighter(1); f.position.set(x, .62, z + .3); f.rotation.y = -.55; f.userData.poke = true; f.children.slice(1).forEach(c => c.visible = false); g.add(f); for (const [a, b] of [[-.5, -.7], [.5, -.7], [0, .9]]) add(g, cyl(.05, .08, .5), metal(), x + a, .25, z + .3 + b) }
    if (i == 1) for (const [a, b, y, k, c, t] of [[-.6, -.5, 0, 1, 0xC9502F, .2], [.55, .1, 0, .78, 0xD39A2B, -.3], [-.55, -.5, .93, .6, 0x2F8F88, .7]]) { const q = part(g, "crate", painted(c), painted(c), x + a, y, z + b, 0, t, 0); q.scale.setScalar(k); q.userData.poke = true }
  })
  if (o.bot) { const b = g.userData.bot = part(g, "scrub", CREAM, acc, 0, 0, o.bot.z); b.userData.poke = true }
  g.userData.dispose = () => trash.forEach(x => x.dispose())
  return g
}
/* cables in the floor from each desk to the captain; a light runs along them for every real step */
const unitBox = new THREE.BoxGeometry(1, 1, 1), pulses = []
function wires(g, lists, color, ox, oz) {
  const seg = []; for (const p of lists) for (let i = 1; i < p.length; i++) if (p[i].distanceTo(p[i - 1]) > .05) seg.push([p[i - 1], p[i]])
  if (!seg.length) return; const im = new THREE.InstancedMesh(unitBox, M("wire" + color, () => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).lerp(new THREE.Color(0x2A3160), .25) })), seg.length), o = new THREE.Object3D()
  seg.forEach(([a, b], i) => { o.position.copy(a).add(b).multiplyScalar(.5); o.position.x -= ox; o.position.z -= oz; o.lookAt(b.x - ox, b.y, b.z - oz); o.scale.set(.07, .02, a.distanceTo(b) + .05); o.updateMatrix(); im.setMatrixAt(i, o.matrix) }); g.add(im); g.userData.trash.push(im)
}
function pulse(a, color, size = 1, back = false) {
  if (!a.wire || !scene || pulses.filter(p => p.on).length > 60) return
  let p = pulses.find(p => !p.on); if (!p) { p = { m: add(world, ball(.075), glow(0xffffff)), h: new THREE.Sprite(new THREE.SpriteMaterial({ map: battle.puffs[0].m.material.map, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: .8 })) }; p.m.add(p.h); pulses.push(p) }
  p.on = true; p.a = a; p.i = 0; p.pts = back ? [...a.wire].reverse() : a.wire; p.m.position.copy(p.pts[0]); p.m.material.color.set(color || "#fff"); p.h.material.color.set(color || "#fff"); p.m.scale.setScalar(size); p.h.scale.setScalar(.7); p.m.visible = true
}
/* every real step pops a little card out of the desk; web and API steps also fire packets to the sky and back */
const CARD = { run: ">_", write: "✎", read: "≡", search: "⌕", web: "API", draw: "◆", delegate: "→", think: "…" }, cards = [], packets = []
function cardIcon(k) { const id = "card" + k; if (!icons.has(id)) icons.set(id, canvasTex(96, 72, (x, w, h) => { x.fillStyle = "rgba(20,17,48,.92)"; x.beginPath(); x.roundRect(4, 4, w - 8, h - 8, 14); x.fill(); x.lineWidth = 5; x.strokeStyle = "#fff"; x.stroke(); x.fillStyle = "#fff"; x.font = `700 ${CARD[k].length > 2 ? 32 : 42}px Futura, 'Apple Symbols', sans-serif`; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(CARD[k], w / 2, h / 2 + 2) })); return icons.get(id) }
function card(a) {
  const n0 = performance.now(); if (!scene || !a.robot || a.lead && a.robot.plan || openId || n0 - (a.cardAt || 0) < 1100) return; a.cardAt = n0; let c = cards.find(c => c.life <= 0); if (!c) { if (cards.length > 26) return; c = { m: new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false })) }; world.add(c.m); cards.push(c) }
  const h = a.robot.hg.position; c.m.material.map = cardIcon(CARD[a.act] ? a.act : "run"); c.m.material.color.set(a.robot.led); c.m.material.needsUpdate = true; c.from = [h.x - rnd(.1, 1), h.y - .6, h.z + .5]; c.side = rnd(-.5, .5); c.life = 1.5; c.m.visible = true
}
function packet(d, wait = 0, back = false) {
  let p = packets.find(p => p.life <= 0); if (!p) { if (packets.length > 44) return; p = { m: add(world, box(.055, .055, .3, .02), glow(0xffffff)) }; packets.push(p) }
  const o = d.nook.position; p.a = new THREE.Vector3(o.x + 1.4, o.y + 1.35, o.z - 1.2); p.b = new THREE.Vector3(o.x + rnd(-7, 7), 17, o.z - rnd(8, 18)); p.back = back; p.wait = wait; p.life = 1; p.m.visible = false; p.m.material.color.set(back ? "#FFD75E" : d.led)
}
function crowd(dt) {      // nobody stands inside anybody: helmets are about two units wide
  for (const D of decks.values()) {
    const L = [...agents.values(), ...ghosts].filter(a => a.deck == D.D && a.robot)
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const a = L[i].robot, b = L[j].robot, wa = a.plan || a.path.length ? (a.path.length && a.leg > 1.4 ? 0 : 1) : 0, wb = b.plan || b.path.length ? (b.path.length && b.leg > 1.4 ? 0 : 1) : 0; if (!wa && !wb) continue
      const p = a.root.position, q = b.root.position; let dx = p.x - q.x, dz = p.z - q.z, d = Math.hypot(dx, dz); const need = a.path.length || b.path.length ? 1.7 : 2.15; if (d > need) continue; if (d < .02) dx = .02, d = .02
      const k = (need - d) * Math.min(1, dt * (a.path.length || b.path.length ? 5 : 9)) / (wa + wb) / d, sx = -dz * .5, sz = dx * .5, s = a.path.length && b.path.length ? 1 : 0
      if (wa) p.x += (dx + sx * s) * k, p.z += (dz + sz * s) * k; if (wb) q.x -= (dx + sx * s) * k, q.z -= (dz + sz * s) * k
      for (const [w, r] of [[wa, p], [wb, q]]) if (w) r.x = clamp(r.x, D.D.x0 + .85, D.D.x1 - .85)
    }
  }
}
const poked = new Map()
function machinery(dt, t) {
  for (const p of pulses) if (p.on) { let go = dt * 9; while (go > 0 && p.i < p.pts.length - 1) { const q = p.pts[p.i + 1], d = p.m.position.distanceTo(q); if (d <= go) { p.m.position.copy(q); go -= d; p.i++ } else { p.m.position.lerp(q, go / d); go = 0 } } if (p.i >= p.pts.length - 1) { p.on = p.m.visible = false } }
  for (const c of cards) if (c.life > 0) { c.life -= dt; const u = 1 - c.life / 1.5, pop = Math.min(1, u * 7) * (1 + .35 * Math.max(0, 1 - u * 5)); c.m.position.set(c.from[0] + c.side * u, c.from[1] + 2.3 * (1 - (1 - u) ** 2), c.from[2]); c.m.scale.set(.5 * pop, .38 * pop, 1); c.m.material.opacity = Math.min(.85, c.life * 2); if (c.life <= 0) c.m.visible = false }
  for (const p of packets) if (p.life > 0) { if ((p.wait -= dt) > 0) continue; p.life -= dt / .95; const u = p.back ? p.life : 1 - p.life, k = u * u; p.m.visible = p.life > 0; p.m.position.lerpVectors(p.a, p.b, clamp(k, 0, 1)); p.m.lookAt(p.b); p.m.scale.setScalar(1 - k * .35) }
  crowd(dt)
  for (const [g, v] of poked) { v.t += dt; const k = Math.sin(v.t * 17) * Math.exp(-v.t * 4.5); g.scale.set(v.s * (1 - k * .16), v.s * (1 + k * .3), v.s * (1 - k * .16)); if (v.t > 1.6) { g.scale.setScalar(v.s); poked.delete(g) } }
  for (const d of decks.values()) {
    const u = d.mesh?.userData, D = d.D; if (!D) continue
    let near = false; for (const a of [...agents.values(), ...ghosts]) { const p = a.robot?.root.position; if (p && a.deck == D && Math.hypot(p.x - D.door.x, p.z - D.door.z) < 1.9) near = true }
    if (near && !u.near) sound.play("door"); u.near = near; u.open = lerp(u.open || 0, near ? 1 : 0, 1 - Math.exp(-dt * 9)); u.leaves.forEach((l, i) => l.position.x = D.door.x - D.mid + (i ? 1 : -1) * (.49 + u.open * .86))
    if (u.toy) { u.toy.rotation.y = t * .5; u.toy.children.forEach(c => { if (c.userData.q == null) return; const q = t * 1.9 + c.userData.q; c.position.set(Math.cos(q) * .68, Math.sin(q * 1.7) * .22, Math.sin(q) * .68); c.rotation.set(Math.PI / 2, 0, -q) }) }
    /* the cleaning robot trundles up and down the lanes */
    const b = u.bot; if (b && !still) { const s = b.userData; if (!s.to || Math.hypot(s.to[0] - b.position.x, s.to[1] - b.position.z) < .1) { s.wait = (s.wait ?? rnd(0, 2)) - dt; if (s.wait < 0) { const L = D.lanes, l = L[Math.floor(Math.random() * L.length)]; s.to = Math.abs(b.position.z - l) < .2 || Math.abs(b.position.x) > D.x1 - D.mid - 1.1 ? [Math.random() < .5 ? rnd(D.x0 - D.mid + 1, D.x1 - D.mid - 1) : D.x1 - D.mid - .95, b.position.z] : [D.x1 - D.mid - .95, b.position.z]; if (Math.abs(b.position.x) > D.x1 - D.mid - 1.1) s.to = [b.position.x, l]; s.wait = rnd(.2, 2.2) } else b.rotation.y += Math.sin(t * 3) * dt }
      else { const dx = s.to[0] - b.position.x, dz = s.to[1] - b.position.z, q = Math.hypot(dx, dz); b.position.x += dx / q * dt * 1.7; b.position.z += dz / q * dt * 1.7; let y = Math.atan2(dx, dz) - b.rotation.y; y = Math.atan2(Math.sin(y), Math.cos(y)); b.rotation.y += y * Math.min(1, dt * 7); b.position.y = .02 * Math.abs(Math.sin(t * 12)) } }
  }
  if (motes) { motes.rotation.y = t * .012; motes.position.y = Math.sin(t * .3) * .4 }
}
let motes; const lamps = []

/* ================= layout: every tab is a deck, and everything fits the window ================= */
let caretaker, bounds = { x0: -5, x1: 5, z0: 0, z1: 9, h: 3 }, tilt = .62
const deckSize = (cells, top, cols) => [cols * CW + 1.4, HEAD + 3.3 + (top + Math.ceil(cells / cols) - 1) * ROW + 2.7]
function layout() {
  dirty = false; const empty = !agents.size && !booting, list = [...decks.values()].map(d => {
    const mine = [...agents.values()].filter(a => a.sid == d.sid).sort((a, b) => !!b.lead - !!a.lead || !!a.task - !!b.task), top = mine[0]?.lead ? 1 : 0
    return { d, mine, top, n: Math.max(1, mine.length - top) }
  })
  if (empty) list.push({ d: { caretaker: true, color: "#6FE0C8" }, mine: [], top: 0, n: 1 })
  if (layout.idle) { world.remove(layout.idle); layout.idle.userData.dispose(); layout.idle = null }
  if (!empty && caretaker) { caretaker.robot.remove(); caretaker = null }
  if (!list.length) return
  /* try each way of arranging desks and decks, and each camera height: big robots win, and so do visible faces */
  const W = innerWidth - 24, H = Math.max(200, innerHeight - 150 - byId("log").offsetHeight); let best = null
  for (const tl of [.5, .6, .7, .8]) for (let across = 1; across <= Math.min(4, list.length); across++) for (let cols = 1; cols <= 7; cols++) {
    const sizes = list.map(l => deckSize(l.n, l.top, Math.min(cols, l.n))), rows = []
    sizes.forEach((q, i) => { const k = Math.floor(i / across); rows[k] ||= { w: -GAP, d: 0 }; rows[k].w += q[0] + GAP; rows[k].d = Math.max(rows[k].d, q[1]) })
    const w = Math.max(...rows.map(q => q.w)), gz = 1.6 + 3.9 / Math.tan(tl) * .45, d = rows.reduce((t, q) => t + q.d + gz, -gz), fit = Math.min(W / w, H / (d * Math.sin(tl) + 4.2 * Math.cos(tl))) * (1 - (tl - .5) * .9); if (!best || fit > best.fit * 1.0001) best = { fit, across, cols, sizes, rows, w, d, tl, gz }
  }
  /* room to spare above and below? raise the camera until the rows use it */
  tilt = best.tl; while (tilt < .94 && H * 1.24 / (best.d * Math.sin(tilt + .03) + 4.2 * Math.cos(tilt + .03)) > W / best.w) tilt += .03
  let z = 0, tallest = 3
  list.forEach((l, i) => {
    const { d, mine, top, n } = l, k = Math.floor(i / best.across), row = best.rows[k]; if (i % best.across == 0) { if (k) z += best.rows[k - 1].d + best.gz; row.x = -row.w / 2 }
    const [w, depth] = best.sizes[i], use = Math.min(best.cols, n), cx = row.x + w / 2; row.x += w + GAP
    if (d.mesh) { world.remove(d.mesh); d.mesh.userData.dispose() }
    const cell = i => i < 0 ? [0, HEAD + 3.3] : [(i % use - (use - 1) / 2) * CW, HEAD + (top + Math.floor(i / use)) * ROW + 3.3], crew = mine.length - top, spare = Math.ceil(n / use) * use - crew, high = top && w > 11.5, loungeAt = high ? [w / 2 - 2.75, HEAD + 3] : spare > 0 ? cell(crew) : null, mods = Math.max(1, Math.round((w - .6) / 4.9))
    const D = d.D = { x0: cx - w / 2, x1: cx + w / 2, mid: cx, z, d: depth, bridge: top ? BRIDGE : 0, lounge: loungeAt && { x: cx + loungeAt[0], z: z + loungeAt[1], high }, door: { x: cx - (mods - 1) / 2 * (w - .5) / mods, z: z + .45 }, lanes: [...Array(Math.ceil(n / use)).keys()].map(r => cell(r * use)[1] - 2.2) }
    const m = deckMesh(w, depth, d.color, { bridge: top, bays: [...Array(crew).keys()].map(cell), lounge: loungeAt, high, spare: [...Array(Math.max(0, high ? spare : spare - 1)).keys()].map(i => cell(crew + (high ? 0 : 1) + i)).slice(0, 2), bot: { z: D.lanes[0] } }); m.position.set(cx, 0, z); world.add(m); if (d.caretaker) layout.idle = m; else { d.mesh = m; d.at = new THREE.Vector3(cx - w / 2 + .3, -.4, z + depth) }
    if (top) tallest = 3.9
    const lead = top ? mine[0] : null, runs = []
    mine.forEach((a, q) => {
      const [x, zz] = cell(q - top); a.crew = mine; { const o = a.at; if (o && a.robot && (Math.abs(o.x - cx) + Math.abs(o.z - z) > .01 || o.use != use || o.q != q)) { const d2 = a.robot, dx = cx - o.x, dz = z - o.z; if (o.use == use && o.q == q) { d2.root.position.x += dx; d2.root.position.z += dz; for (const p of new Set([...d2.path, ...(d2.plan?.route || []), d2.plan?.spot].filter(Boolean))) p[0] += dx, p[1] += dz; if (d2.plan?.look) d2.plan.look = [d2.plan.look[0] + dx, d2.plan.look[1] + dz] } else { if (d2.plan?.mate?.robot?.guest == d2) d2.plan.mate.robot.guest = null; d2.plan = null; d2.path = []; d2.placed = false } } a.at = { x: cx, z, use, q } }
      a.deck = D; a.cell = { x: cx + x, z: z + zz, y: groundAt(D, z + zz) }
      const isNew = !a.robot; a.robot ||= new Robot(buildOf(a), a.h); a.robot.place(cx + x, z + zz, .1 + (a.h % 7 - 3) * .05, D); if (isNew && a.cameAt && !a.lead && !still) a.robot.enter(a, lead?.robot ? lead : null)
      if (lead && !a.lead) {
        const hx = a.cell.x - .4, hz = a.cell.z, ln = hz - 2.05, sd = Math.sign(x) || 1, ai = clamp(a.cell.x - sd * CW / 2, D.x0 + .75, D.x1 - .75), px = lead.cell.x - .5 + clamp(ai - lead.cell.x, -1.1, 1.1), v = (x, y, z) => new THREE.Vector3(x, y, z)
        a.wire = [v(hx, .03, hz - 1.72), v(hx, .03, ln), v(ai, .03, ln), v(ai, .03, z + 6.95), v(px, .03, z + 6.95), v(px, BRIDGE + .1, z + 5.45), v(px, BRIDGE + .03, z + 5.3), v(px, BRIDGE + .03, lead.cell.z + 1.3)]; runs.push(a.wire)
        if (isNew && a.cameAt) pulse(a, "#FFD75E", 1.5, true)
      } else a.wire = null
    })
    wires(m, runs, d.color, cx, z)
    if (d.caretaker) { caretaker ||= { state: "quiet", mood: "asleep", act: "think", robot: new Robot("tv", 5) }; caretaker.robot.place(cx + cell(0)[0], z + cell(0)[1], .1, D) }
  })
  for (let i = ghosts.length; i--;) { const g = ghosts[i], D = decks.get(g.sid)?.D; if (D && Math.abs(D.mid - g.deck.mid) + Math.abs(D.z - g.deck.z) + Math.abs(D.door.x - g.deck.door.x) < .01) g.deck = g.robot.D = D; else { g.robot.remove(); ghosts.splice(i, 1) } }
  bounds = { x0: -best.w / 2, x1: best.w / 2, z0: 0, z1: best.d, h: tallest }
  const R = Math.hypot(best.w, best.d) / 2 + 3, c = sun.shadow.camera; c.left = -R; c.right = R; c.top = R; c.bottom = -R; c.far = 40 + R * 2.5; c.updateProjectionMatrix()
  lamps.forEach((l, i) => { const D = list[i]?.d.D; l.intensity = D ? 14 : 0; if (D) l.position.set(D.mid, 5.6, D.z + D.d * .55) })
  goal = fitView(); if (!held && !openId) cam.want = { ...goal }; if (!cam.now) cam.now = { ...goal }; cam.want ||= { ...goal }; scenery()
}

/* ================= camera: fits the crew by itself, or drag / scroll to look around ================= */
const cam = { now: null, want: null }; let held = false, goal = null
const home = () => ({ tilt, turn: 0, y: .6, ox: 0, oy: 0 })
function aim(v) { if (Math.abs(v.ox) + Math.abs(v.oy) > .002) camera.setViewOffset(innerWidth, innerHeight, v.ox * innerWidth, v.oy * innerHeight, innerWidth, innerHeight); else if (camera.view?.enabled) camera.clearViewOffset(); const c = Math.cos(v.tilt) * v.dist; camera.position.set(v.x + Math.sin(v.turn) * c, v.y - .6 + Math.sin(v.tilt) * v.dist, v.z + Math.cos(v.turn) * c); camera.lookAt(v.x, v.y, v.z); camera.updateMatrixWorld() }
function fitView() {
  const v = { ...home(), x: (bounds.x0 + bounds.x1) / 2, z: (bounds.z0 + bounds.z1) / 2, dist: 40 }, pad = { l: 12, r: 12, t: 78, b: 46 + byId("log").offsetHeight }
  for (let i = 0; i < 14; i++) {
    aim(v); let l = 1e9, rr = -1e9, t = 1e9, b = -1e9
    for (const x of [bounds.x0, bounds.x1]) for (const [y, z] of [[0, bounds.z0], [bounds.h, bounds.z0 + .3], [0, bounds.z1], [-.6, bounds.z1]]) { const [sx, sy] = toScreen(x, y, z); l = Math.min(l, sx); rr = Math.max(rr, sx); t = Math.min(t, sy); b = Math.max(b, sy) }
    const k = Math.max((rr - l) / (innerWidth - pad.l - pad.r), (b - t) / (innerHeight - pad.t - pad.b)), unit = v.dist * 2 * Math.tan(FOV * Math.PI / 360) / innerHeight
    v.z += ((t + b) / 2 - (pad.t + innerHeight - pad.b) / 2) * unit / Math.sin(v.tilt) * .8; v.dist = clamp(v.dist * lerp(1, k, .85), 9, 300)
  }
  return v
}
let sky = { hw: 20, hh: 14, k: 1 }
function scenery() {      // hang the planet and the battle behind the decks as seen from the fitted view
  aim(goal); const far = goal.dist + 60, hh = Math.tan(FOV * Math.PI / 360) * far, hw = hh * camera.aspect, k = hh / 15
  planet.position.set(hw * .66, hh * .8, -far - 22).applyMatrix4(camera.matrixWorld); planet.quaternion.copy(camera.quaternion); planet.scale.setScalar(k * 1.05)
  theatre.position.set(0, 0, -far + 14).applyMatrix4(camera.matrixWorld); theatre.quaternion.copy(camera.quaternion); theatre.scale.setScalar(k * .8); theatre.updateMatrixWorld(); sky = { hw, hh, k: k * .8 }
}
const touch = new Map(), cv = byId("space")
cv.addEventListener("pointerdown", e => { cv.setPointerCapture(e.pointerId); touch.set(e.pointerId, [e.clientX, e.clientY]); cv.style.cursor = "grabbing" })
cv.addEventListener("pointermove", e => {
  const was = touch.get(e.pointerId); if (!was || !cam.want) return; const dx = e.clientX - was[0], dy = e.clientY - was[1], w = cam.want; touch.set(e.pointerId, [e.clientX, e.clientY]); take()
  if (e.buttons & 2 || e.shiftKey) { const u = w.dist * .0011; w.x -= (Math.cos(w.turn) * dx + Math.sin(w.turn) * dy) * u; w.z -= (-Math.sin(w.turn) * dx + Math.cos(w.turn) * dy) * u } else { w.turn -= dx * .006; w.tilt = clamp(w.tilt + dy * .005, .16, 1.45) }
})
const ray = new THREE.Raycaster(); let downAt = null
cv.addEventListener("pointerdown", e => downAt = [e.clientX, e.clientY])
cv.addEventListener("pointerup", e => {      // poke things: everything on deck gives a little
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return
  ray.setFromCamera({ x: e.clientX / innerWidth * 2 - 1, y: 1 - e.clientY / innerHeight * 2 }, camera); let g = ray.intersectObject(world, true)[0]?.object; while (g && !g.userData.poke && g != world) g = g.parent
  if (g && g != world) sound.play("clank"), poked.set(g, { t: 0, s: poked.get(g)?.s ?? g.scale.x })
})
for (const n of ["pointerup", "pointercancel"]) cv.addEventListener(n, e => { touch.delete(e.pointerId); cv.style.cursor = "" })
cv.addEventListener("contextmenu", e => e.preventDefault())
addEventListener("wheel", e => { if (dlg.open || !cam.want) return; e.preventDefault(); active = performance.now(); take(); cam.want.dist = clamp(cam.want.dist * Math.exp(clamp(e.deltaY, -80, 80) * .003), 7, 260) }, { passive: false })
function take() { held = true; byId("fit").hidden = false }
byId("fit").onclick = () => { held = false; byId("fit").hidden = true; cam.want = { ...goal } }

/* ================= frame ================= */
let last = 0, active = 0, slow = 0, load = 0, sharp = 2
addEventListener("pointermove", () => active = performance.now(), { passive: true }); addEventListener("resize", () => { size(); drawFeed(); dirty = true })
let composer, bloom, ao, focus, film
/* contact shadows: read the scene's depth and darken where surfaces come close together */
class Contact extends Pass {
  constructor(scene, camera) {
    super(); this.sc = scene; this.cam = camera; const vs = "varying vec2 u; void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}", q = f => new FullScreenQuad(new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, vertexShader: vs, ...f }))
    this.depth = new THREE.WebGLRenderTarget(4, 4, { depthTexture: new THREE.DepthTexture(4, 4, THREE.FloatType) }); this.out = new THREE.WebGLRenderTarget(4, 4); this.flat = new THREE.MeshBasicMaterial({ colorWrite: false })
    this.a = q({ uniforms: { d: { value: this.depth.depthTexture }, P: { value: new THREE.Matrix4() }, I: { value: new THREE.Matrix4() }, asp: { value: 1 } }, fragmentShader: `uniform sampler2D d; uniform mat4 P,I; uniform float asp; varying vec2 u;
      vec3 at(vec2 q){ vec4 p=I*vec4(vec3(q,texture2D(d,q).x)*2.-1.,1.); return p.xyz/p.w; }
      void main(){ if(texture2D(d,u).x>=.99999){gl_FragColor=vec4(1.);return;} vec3 p=at(u), n=normalize(cross(dFdx(p),dFdy(p))); float occ=0., turn=6.283*fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584)))), R=1.05, s=R*P[1][1]/-p.z*.5;
        for(int i=0;i<16;i++){ float a=float(i)*2.39996+turn, r=sqrt((float(i)+.5)/16.)*s; vec3 v=at(u+vec2(cos(a)/asp,sin(a))*r)-p; float l=length(v)+1e-4; occ+=max(0.,dot(v/l,n)-.12)*max(0.,1.-l*l/(R*R)); }
        gl_FragColor=vec4(vec3(pow(clamp(1.-occ/16.*2.5,0.,1.),1.35)),1.); }` })
    this.b = q({ uniforms: { t: { value: null }, a: { value: this.out.texture }, d: { value: this.depth.depthTexture }, px: { value: new THREE.Vector2() } }, fragmentShader: `uniform sampler2D t,a,d; uniform vec2 px; varying vec2 u; void main(){ float z=texture2D(d,u).x, s=0., w=0.; for(int x=-2;x<=1;x++)for(int y=-2;y<=1;y++){ vec2 q=u+(vec2(x,y)+.5)*px; float k=max(.0001,1.-abs(texture2D(d,q).x-z)*1500.); s+=texture2D(a,q).r*k; w+=k; } vec4 c=texture2D(t,u); float o=s/w; gl_FragColor=vec4(c.rgb*mix(vec3(o),vec3(1.),smoothstep(.9,2.2,max(c.r,max(c.g,c.b)))),c.a); }` })
  }
  setSize(w, h) { w = Math.ceil(w * .6); h = Math.ceil(h * .6); this.depth.setSize(w, h); this.out.setSize(w, h); this.b.material.uniforms.px.value.set(1 / w, 1 / h); this.a.material.uniforms.asp.value = w / h }
  render(gl, write, read) {
    const S = this.sc, hid = [], bg = S.background, auto = gl.shadowMap.autoUpdate; S.traverseVisible(o => { if (o.isSprite || o.isPoints || o.isLine || o.material?.transparent || o.material?.isShaderMaterial) hid.push(o) })
    for (const o of hid) o.visible = false; S.background = null; S.overrideMaterial = this.flat; gl.shadowMap.autoUpdate = false; gl.setRenderTarget(this.depth); gl.clear(); gl.render(S, this.cam)
    gl.shadowMap.autoUpdate = auto; S.overrideMaterial = null; S.background = bg; for (const o of hid) o.visible = true
    const m = this.a.material.uniforms; m.P.value.copy(this.cam.projectionMatrix); m.I.value.copy(this.cam.projectionMatrixInverse); gl.setRenderTarget(this.out); this.a.render(gl)
    this.b.material.uniforms.t.value = read.texture; gl.setRenderTarget(this.renderToScreen ? null : write); this.b.render(gl)
  }
}
function size() { if (composer) { composer.setPixelRatio(Math.min(devicePixelRatio, sharp)); composer.setSize(innerWidth, innerHeight) } renderer.setPixelRatio(Math.min(devicePixelRatio, sharp)); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix() }
const toScreen = (x, y, z) => { V.set(x, y, z).project(camera); return [(V.x + 1) / 2 * innerWidth, (1 - V.y) / 2 * innerHeight, V.z] }
const at = (e, x, y) => e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`
function frame(ms) {
  if (ms - last < (still ? 240 : ms - active < 4000 || battle.swoop ? 14 : 30)) return     // full speed only while you interact or something big happens
  const gap = ms - last, dt = Math.min(.05, gap / 1000), t = ms / 1000; last = ms
  if (gap < 300 && !still) { load = lerp(load, gap, .03); if (load > 46 && sharp > 1) { sharp -= .25; load = 30; size() } }
  if (dirty) layout()
  if (!cam.now) return
  if (t - slow > .4) { slow = t; if (!closed) { for (const a of agents.values()) paint(a); summary() } }
  if (!Number.isFinite(cam.now.dist + cam.now.x + cam.now.z)) cam.now = { ...goal }
  const e = still ? 1 : 1 - Math.exp(-dt * 6); for (const k in cam.now) cam.now[k] = lerp(cam.now[k], cam.want[k], e)
  const sway = held || calm ? 0 : .045 * Math.sin(t * .16); aim({ ...cam.now, turn: cam.now.turn + sway })
  const mx = (bounds.x0 + bounds.x1) / 2, mz = (bounds.z0 + bounds.z1) / 2, R = -sun.shadow.camera.left; sun.position.set(mx - R * .5, R * 1.1 + 6, mz + R * .55); sun.target.position.set(mx, 0, mz)
  if (motes) motes.position.set(mx, motes.position.y, mz)
  camera.userData.z = mz; fight(dt, t, sky.hw / sky.k, sky.hh / sky.k, (bounds.x1 - bounds.x0) / 2)
  machinery(dt, t)
  for (let i = ghosts.length; i--;) { const g = ghosts[i]; if (!g.robot.path.length) { g.robot.remove(); ghosts.splice(i, 1) } else g.robot.tick(dt, t, g, {}) }
  if (openId) { const p = agents.get(openId)?.robot?.root.position, tall = innerHeight > innerWidth; if (p) { if (held && !cam.kept) cam.kept = { ...cam.want }; cam.want = { x: p.x, z: p.z, y: p.y + 1.35, tilt: .24, turn: 0, dist: tall ? 17 : 14, ox: tall ? 0 : .21, oy: tall ? .25 : 0 } } }
  const lead = battle.swoop && battle.pair[0].position, talk = [], plates = [], heads = []
  for (const a of agents.values()) {
    const d = a.robot; if (!d) continue
    const near = lead && Math.hypot(lead.x - a.cell.x, lead.z - a.cell.z); d.tick(dt, t, a, { ship: lead && near < 9 ? lead : null, scare: lead ? clamp(1.5 - near / 4, 0, 1) : 0, crew: a.crew, close: (a.unit || 0) > 34 || !!openId, tilt: cam.now.tilt, turn: cam.now.turn, watched: openId == a.id ? (performance.now() - openedAt) / 1000 + .01 : 0 })
    const p = d.root.position, [fx, fy, fz] = toScreen(p.x, p.y, p.z), [hx, hy] = toScreen(p.x, p.y + TALL, p.z), [dx, dy] = toScreen(...(a.away = Math.hypot(p.x - d.home.x, p.z - d.home.z) > 1.3) ? [p.x, p.y, p.z + 1] : [a.cell.x - .3, a.cell.y, a.cell.z + (a.lead ? 1.5 : 1.95)]), [ex] = toScreen(a.cell.x - .3 + 1, a.cell.y, a.cell.z), [e0] = toScreen(a.cell.x - .3, a.cell.y, a.cell.z), unit = a.unit = Math.abs(ex - e0) / Math.max(.3, Math.abs(Math.cos(cam.now.turn))), off = fz > 1 || fx < -80 || fx > innerWidth + 80 || fy < -40 || hy > innerHeight + 60
    a.el.style.visibility = off ? "hidden" : ""; if (off) continue
    const w = clamp(unit * (CW - .35), 74, 250), tall = Math.max(24, fy - hy); const slim = w < 150 || a.crew.length > 2 && !a.hover && unit * ROW * Math.sin(cam.now.tilt) < tall + 52; if (Math.abs(w - (a.pw || 0)) > 1.5 || slim != a.slim) { a.pw = w; a.slim = slim; a.plate.style.maxWidth = w.toFixed(0) + "px"; a.plate.style.width = "max-content"; a.pl = 0; a.plate.classList.toggle("tiny", slim); a.bub.style.maxWidth = clamp(w * 1.3, 180, 290).toFixed(0) + "px"; a.bw = 0 }
    a.pl ||= a.plate.offsetWidth; at(a.plate, dx - a.pl / 2, dy); heads.push({ x: hx - tall * .24, y: hy + tall * .08, w: tall * .48, h: tall * .4, a }); a.hit.style.width = tall * .7 + "px"; a.hit.style.height = tall + "px"; at(a.hit, hx - tall * .35, hy); a.el.style.zIndex = Math.round(fy)
    a.deck.low = Math.max(a.deck.low || 0, dy + (slim ? 21 : 40)); plates.push({ x: dx - a.pl / 2, y: dy, w: a.pl, h: slim ? 19 : 38, a })
    if (!a.bw) { a.bw = a.bub.offsetWidth; a.bh = a.bub.offsetHeight }
    const news = performance.now() - (a.newsAt || 0) < 5000; talk.push({ a, x: clamp(hx - a.bw / 2, 4, Math.max(4, innerWidth - a.bw - 4)), y: Math.max(88, hy - a.bh - 13), want: a.hover || a.lead || a.st?.tone == "bad" || a.st?.tone == "slow" || a.state == "failed" || a.state == "working" || performance.now() - (a.doneAt || -1e9) < 7000, rank: (a.hover ? 100 : 0) + (a.lead ? 40 : 0) + (a.st?.word == "Needs you" ? 60 : 0) + (a.st?.tone == "bad" ? 20 : 0) + (a.state == "failed" ? 20 : 0) + (a.state == "working" ? 10 : 0) + (news ? 5 : 0) + (a.shown ? 3 : 0) })
  }
  { const set = [], rank = q => (q.a.hover ? 9 : 0) + (q.a.lead ? 5 : 0) + (q.a.st?.tone == "bad" ? 4 : 0) + (q.a.state == "working" ? 2 : 0); for (const q of plates.sort((m, n) => rank(n) - rank(m))) { const y0 = q.y; let ok = false; for (const dy of [0, 16, -18, 30]) { q.y = y0 + dy; if (!set.some(k => q.x < k.x + k.w + 4 && q.x + q.w + 4 > k.x && q.y < k.y + k.h + 2 && q.y + q.h + 2 > k.y)) { ok = true; break } } q.a.plate.style.opacity = ok || q.a.hover ? "" : 0; if (ok) { set.push(q); if (q.y != y0) at(q.a.plate, q.x, q.y) } else q.h = 0 } }
  /* bubbles: most important first, and none on top of another */
  let room = 3; const kept = []; for (const q of talk.sort((x, y) => y.rank - x.rank)) { const { a } = q; let x, y, clash = true; for (const [ox, oy] of [[0, 0], [-46, -6], [46, -6], [0, -30], [-80, -24], [80, -24]]) { x = clamp(q.x + ox, 4, Math.max(4, innerWidth - a.bw - 4)); y = Math.max(4, q.y + oy); clash = !q.want || room <= 0 && !a.hover && a.st?.word != "Needs you" || !a.hover && a.st?.word != "Needs you" && heads.some(k => k.a != a && x < k.x + k.w && x + a.bw > k.x && y < k.y + k.h && y + a.bh > k.y) || !a.hover && plates.some(k => k.a != a && x < k.x + k.w && x + a.bw > k.x && y < k.y + k.h && y + a.bh > k.y + 3) || kept.some(k => x < k.x + k.a.bw + 5 && x + a.bw + 5 > k.x && y < k.y + k.a.bh + 5 && y + a.bh + 5 > k.y); if (!clash || !q.want || room <= 0) break } a.shown = !clash; a.bub.style.opacity = clash ? 0 : 1; at(a.bub, x, y); if (!clash) kept.push(q), room-- }
  for (const d of decks.values()) if (d.at && d.D) { const [x, y] = toScreen(d.at.x, 0, d.at.z); at(d.el, clamp(x, 6, Math.max(6, innerWidth - 120)), clamp(Math.max(y + 5, (d.D.low || 0) + 5), 70, innerHeight - 30 - byId("log").offsetHeight)); if (d.D) d.D.low = 0 }
  if (caretaker) { caretaker.last = 0; caretaker.robot.tick(dt, t, caretaker, { close: true }) }
  film.uniforms.t.value = still ? 0 : t % 7; focus.enabled = !!openId; if (openId) { const p = agents.get(openId)?.robot?.root.position; if (p) focus.uniforms.focus.value = camera.position.distanceTo(V.set(p.x, p.y + 1.2, p.z + .5)) }
  composer.render(dt); if (!frame.shown) { frame.shown = true; document.body.classList.add("ready") }
}
async function start3d() {
  renderer = new THREE.WebGLRenderer({ canvas: byId("space"), antialias: true, powerPreference: "low-power" })
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .92
  scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(FOV, 1, 2, 1100); camera.userData.z = 0; scene.add(camera, world)
  const pm = new THREE.PMREMGenerator(renderer), room = new THREE.Scene(), pane = (c, k, w, h, x, y, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m) }
  room.add(new THREE.Mesh(new THREE.SphereGeometry(30, 32, 16), new THREE.MeshBasicMaterial({ color: 0x0C0F1C, side: THREE.BackSide }))); pane(0xFFF0DA, 11, 9, 5, -5, 11, 5); pane(0xFFE2BC, 5, 14, 1, 0, 7, -10); pane(0x9CBCFF, 6, 2.2, 10, 13, 4, -3); pane(0x7F9CE8, 2.4, 3, 9, -14, 2, -2); pane(0xFFA468, 3, 7, 3, 9, 3, 10); pane(0x39415E, 1, 34, 34, 0, -9, 0)
  scene.environment = pm.fromScene(room, .015).texture; scene.environmentIntensity = .95; pm.dispose()
  scene.add(new THREE.HemisphereLight(0xCFC8FF, 0x4A4E66, .42)); const rim = new THREE.DirectionalLight(0x9DBEFF, 3.2); rim.position.set(12, 8, -14); scene.add(rim)
  sun = new THREE.DirectionalLight(0xFFE6C6, 2.5); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); const s = sun.shadow.camera; s.left = -20; s.right = 20; s.top = 22; s.bottom = -22; s.near = 1; s.far = 60; sun.shadow.normalBias = .04; sun.shadow.radius = 3.2; scene.add(sun, sun.target)
  for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xFFD9A6, 0, 24, 1.7); lamps.push(l); scene.add(l) }
  composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 })); composer.addPass(new RenderPass(scene, camera)); ao = new Contact(scene, camera)
  composer.addPass(ao); focus = new BokehPass(scene, camera, { focus: 14, aperture: .0011, maxblur: .0075 }); focus.enabled = false; composer.addPass(focus)
  bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), .22, .4, 1.55); composer.addPass(bloom); composer.addPass(new OutputPass()); composer.addPass(new SMAAPass()); film = new ShaderPass({ uniforms: { tDiffuse: { value: null }, t: { value: 0 } }, vertexShader: "varying vec2 u; void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}", fragmentShader: "uniform sampler2D tDiffuse; uniform float t; varying vec2 u; float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);} void main(){ vec2 d=u-.5; vec2 o=d*dot(d,d)*.0035; vec3 c=vec3(texture2D(tDiffuse,u+o).r,texture2D(tDiffuse,u).g,texture2D(tDiffuse,u-o).b); c*=1.-dot(d,d)*.62; c+=(h(gl_FragCoord.xy*.7+t)-.5)*.007; gl_FragColor=vec4(c,1.); }" }); composer.addPass(film)
  size(); makeSpace(); await loadKit(); makeBattle(); byId("loading")?.remove(); { const n = 130, p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { p[i * 3] = rnd(-16, 16); p[i * 3 + 1] = rnd(.5, 7); p[i * 3 + 2] = rnd(-16, 16) } const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3)); motes = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xFFE9C0, size: 1.7, sizeAttenuation: false, transparent: true, opacity: .4, depthWrite: false })); world.add(motes) }
  renderer.setAnimationLoop(frame)
}
start3d().catch(e => { console.warn("3D is not available, showing a list instead:", e.message); document.body.classList.add("flat"); setInterval(() => { for (const a of agents.values()) paint(a) }, 1000) })

/* one tab, or every tab at once */
{ const q = new URLSearchParams(location.search), one = q.get("session"), from = q.get("from"), b = byId("scope"); if (one || from) { b.hidden = false; b.textContent = one ? "Show all tabs" : "Show this tab"; b.onclick = () => location.search = one ? `?from=${one}` : `?session=${from}` } }

/* ================= live feed ================= */
let version
const src = { quit: false, ws: null, close() { this.quit = true; this.ws?.close() }, open() {
  const ws = this.ws = new WebSocket(`ws://${location.host}/events${location.search}`)
  ws.onmessage = e => { if (!this.quit) this.onmessage(e) }; ws.onclose = () => { if (this.quit) return; this.onerror(); setTimeout(() => this.quit || this.open(), 2500) }
} }
src.onmessage = e => {
  const m = JSON.parse(e.data)
  if (m.clock) { clock = m.clock; seen = performance.now() }
  if (m.kind == "hello") { speed = m.speed; closed = false; replaying = !!m.replay; booting = !replaying; if (version && m.v && m.v !== version) return location.reload(); version = m.v || version; feed.length = 0; drawFeed(); for (const id of [...agents.keys()]) leave(id, true); if (booting) setTimeout(() => { booting = false; summary() }, 600) }
  else if (m.kind == "agent") upsert(m.agent, m.floor)
  else if (m.kind == "leave") leave(m.id)
  else if (m.kind == "end") { ended = true; src.close() }
  summary()
}
src.onerror = () => { if (!ended) { closed = true; booting = false; summary() } }
src.open()
window.station = { sound, get sharp() { return sharp }, decks, pulses, ghosts, openNote, cam, get kept() { return [...agents.values()].filter(a => a.shown).length }, agents, upsert, leave, summary, src, now, battle, get renderer() { return renderer }, ready() { booting = false } }
