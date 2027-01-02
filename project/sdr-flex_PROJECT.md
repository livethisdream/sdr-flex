# SDR Flex — project note

Where the build actually is, what has been decided in conversation but not yet written
into an ADR, and what is still open. `docs/adr/` records *why* each decision was made
and `docs/06-roadmap.md` records the plan as designed. Neither survives the gap between
one working session and the next, which is what this file is for.

Lives at `project/<repo-name>_PROJECT.md` by convention — same path in every repo, so
it is the first file to read and does not have to be found.

Update it at the end of a session, not the start of the next one.

**Last updated:** 2027-01-01 (for a classroom demo: saved stops, gain on a live radio, a first-time tutorial; retuning a command-line radio had always failed, fixed; the Pluto opens from the menu again; browse folders read-only in place; send a capture to a box elsewhere)

Previous: 2027-01-01 (retuning a Pluto starts the recording over, where it had shown the old frequency's samples under the new label)

Previous: 2026-10-27 (an assistant on the box answers questions about what is on screen; frames can be compared, URH-style, on any framer; out to other people: the hosted copy opens real example captures, and the full image is published, public, at `ghcr.io/livethisdream/sdr-flex`; the server finds GNU Radio on its own and uses any installation, checked with radioconda)

Previous: 2026-10-18 (the first real radio: a Pluto on a TX1→RX1 loopback. Two driver bugs the mock hid, fixed; the spectrum read 6 dB low under Hann, fixed on its own branch; how to run the whole suite)

Previous: 2026-10-03 (real streams open on `domain: both`; the view menu on a long press, so a touch screen can reach it — ADR-0036 amended)

Previous: 2026-09-29 (the bar is the transport and nothing else: every node's settings on a right-click; menu headings readable)

Previous: 2026-09-27 (the parked chrome, unparked and built: one path row, one deck, the picture on a right-click, the path in ovals) · merged to `main`

Previous: 2026-09-21 (`/version` and `check-build.mjs`: a rebuild that did not take is now answerable in one command)

Previous: 2026-09-18 (multimon's demodulators as a multiselect; the menu scrolls; M17 packet mode and the symbol sync it needs, ADR-0040; a reload no longer loses everything; the chrome measured and the layout parked) · merged to `main`

Previous: 2026-09-17 (the baseband spectrum; the redsea adapter that needed it; FM stereo; hotkeys; ADR-0038 built; the stereo decode drawn as a graph; ADR-0039 on the menu)
Previous: 2026-09-15 (`Dockerfile.full`; DSSS; BBC fixture; renaming; a real WBFM in the scene; the tuner derives its tap count)

**`main` is the default branch**, as of this session. It was
`claude/sdr-flex-toolkit-planning-c4ghl1` — the branch this project happened to be
started on, which had been trunk by accident ever since. `main` carries that whole
history and nothing was rebased or dropped, so the old branch is an ancestor of this one
rather than a fork of it. It was deleted on 2026-10-03, with every other branch whose
commits were all in `main`; nothing was lost. Work from a branch off `main`.

---

## Where it is

MVP in the browser, the same tool with its engine in a container, and live radio into a
ring recording. Static ES modules, no build step, no dependencies on either side.
40 ADRs.

Run it on a box: see `server/README.md`. Short version, on a tailnet:
`SDRFLEX_HOST_IP=$(tailscale ip -4) docker compose up -d`.

**GNU Radio is the engine (ADR-0044), used whenever the box has it.** The tuner,
FM, stereo, and the CW, AM, SSB, NRZ, Manchester, differential and symbol-sync recipes
(`recipes/*.grc`, ADR-0043) run in GNU Radio workers; the slicers' estimates (threshold, symbol
period, grid phase) stay SDR Flex's, and GNU Radio makes the decisions; the
synthetic scene is recorded once so GNU Radio reads it like a capture; every decoder's input is
resampled and converted by a GNU Radio flowgraph (`server/gr/feed.py`). Progress, measurements
and what is left: `project/gnuradio-migration.md`. At startup `server/gr/find.js` asks
`SDRFLEX_GR_PYTHON`, or else `python3` and then radioconda's default place, to import GNU Radio,
and the banner names what it found. `SDRFLEX_ENGINE=gnuradio` makes a missing GNU Radio fatal;
any other value, such as `js`, runs the JS engine.

Working end to end:

- Spectrum and waterfall with a resizable split; selection-driven flowgraph
- Tuner / filter / time-constraint blocks; channels lettered, blocks not
- FM, AM, SSB, CW demodulation, each showing the evidence for its auto parameters
- PWM/OOK and NRZ slicers; bytes and events stream types
- Audio as a flow block, not a transport button (ADR-0027)
- Capture open by drag-drop: cf32 / cs16 / cu8 / cs8, SigMF sidecar
- Export: WAV at a decoder's rate, or cf32 with a SigMF sidecar
- Plugin framework: drop a `.js` file, it registers against a stream type (ADR-0028)
- Dark / light / auto theme
- Command palette with `/` search, and a key for the operations you reach for
  constantly — `t f l` tunes a station and plays it. A key is a way into the same menu
  rather than a second way to build a graph, and it means whatever is valid where you
  are: `s` is SSB on IQ and Stereo decode on a composite (`web/src/keys.js`)
- Transport loops at the end of a capture by default, which a pinned clip always did
- Wave 2 decoding: a Manchester slicer that derives its own symbol rate, differential
  (NRZ-M/S), and a framer that finds frames at any bit offset and identifies the CRC by
  trying the catalog against them
- The engine over a WebSocket, in a container, reading captures off the box's disk —
  the page picks the server engine when one answers and the in-tab engine otherwise
- Live radio: a capture program writes a ring recording, the engine reads it exactly as
  it reads a file, and you can scrub back into what already went past
- Nine external decoders — rtl_433, multimon-ng, dump1090, direwolf, minimodem, M17
  stream mode, M17 packet mode, redsea, and LoRa as a GNU Radio flowgraph — each checked
  against the real program, not its docs
- `Identify`: one button runs every decoder that could read this stream and says what
  each found, what it declined to try, and what it decoded but refuses to count
- Decoders you add yourself: a directory of manifests in `SDRFLEX_ADAPTERS`, badged
  "yours" in the menu — `docs/10-adding-a-decoder.md` is the contract
- Frequency hopping: a hop map that derives the dwell, spacing and channel set and reports
  the sequence, and a de-hopper that follows it so the ordinary chain reads the payload
- OFDM: the resource grid as a picture, with the FFT size, cyclic prefix and symbol period
  all recovered from the signal — `grid` is a stream type with a canvas view of its own
- Raster: a screen leaking, folded back into a picture, with the line and frame periods
  derived and the frames averaged
- DSSS / CDMA: a despreader that finds the chip rate from the transitions, the carrier
  offset by squaring, and the code by correlating against a generated library of the
  standard families — every primitive polynomial to degree 11, the Gold sets, Barker,
  Walsh. 557 codes in about a second, and it says what it skipped and why (ADR-0035)
- The display auto-range snaps on a change of subject — new capture, channel, retune,
  FFT size — and eases only within one signal. It also ignores a frame with nothing in
  it, which is what was actually making it take seventeen seconds
- The tuner derives its own filter length by measuring what folds into the channel, and
  says how much. It was the constant 65 wearing an `auto` badge, which cost 13 of 16
  closely spaced carriers and was invisible because the bytes still arrived
- The synthetic scene has a real WBFM where a meaningless "wideband hump" used to be —
  ±65 kHz, 19 kHz pilot, pre-emphasized audio — and labels what is in the band, which
  `scene.SIGNALS` had described since it was written and nothing had ever rendered
- Nodes can be named. `A · Tuner` becomes `A · fan remote` — right-click or long-press
  the crumb or the tab. The letter and the operation both survive, and the operation is
  on hover, so a renamed node is never one nobody can identify
- BBC concurrent codes: the reference plugin (ADR-0028) now with both halves — `encode()`
  as well as `decode()` — a golden capture, and a cross-check against the upstream GNU
  Radio implementation
- `Dockerfile.full`: one command for Node, the five packaged decoders, the vendor capture
  programs, GNU Radio, gr-lora_sdr, m17-cxx-demod and rx_sdr. 1.9 GB, and the banner then
  reads **9 of 9 external decoders installed**
- The **baseband spectrum**: a `domain` pill on any demodulated stream swaps the waveform
  for a one-sided spectrum, DC to `fs/2`, in the same pane the IQ spectrum uses
  (ADR-0036). This is what makes wideband FM readable — the pilot at 19 kHz, whether
  there is anything at 38 kHz, whether RDS is riding at 57 kHz. The discriminator was
  never throwing any of it away; there was nowhere to look at it. Point it at the scene's
  own WBFM and the pilot stands about 39 dB over the floor and 38 kHz is empty, which is
  correct — that signal is mono
- **redsea**, reading RDS off the composite the view above finally made visible: station
  name, radiotext, program type, and the callsign a PI code becomes under the North
  American rules. The first adapter whose input is not something you could listen to,
  which is why it waited for the view
- **FM stereo.** `core.stereo` takes the composite and returns left and right — the
  38 kHz reference regenerated by doubling the pilot's *phase*, which is the only way to
  know it, and the two-by-two matrix after it. Two channels of `real`, because a channel
  count is a parameter of the type rather than a type of its own (ADR-0037), so nothing
  downstream had to learn anything: a slicer, an adapter and an export all still read the
  mono sum, which in FM stereo is the mono signal. The speaker grew a second channel.
  Measured separation is 54–62 dB in the browser on a synthetic station; a good receiver
  off the air manages thirty to forty. De-emphasis lives here too, and nowhere upstream
- **M17 packet mode**, which is a different program from a different upstream than the
  stream-mode decoder that was already here — and the first decoder that reads *symbols*
  rather than samples. `core.symbols` is the node in front of it: one sampling instant for
  the whole span, found by trying all of them, with the instant, the zero level and the
  scale carrying their evidence (ADR-0040)
- **multimon-ng's demodulators are a list you pick from**, probed out of the binary
  itself, rather than a text field where a comma made the program exit 2 and print a
  usage message about sample rates
- **A reload no longer loses everything.** The window asks on the way out when there is a
  chain to lose, and what is on screen is written down as a recipe every three seconds
  and offered back on the next load (`web/src/resume.js`)
- **Work outlives the tab.** The same recipe, named, listed and kept — on the box when
  there is one, in the browser when there is not, and the same JSON either way
  (`web/src/sessions.js`, ADR-0042)

Tests: 404 Node tests across `web/test/*.test.mjs` for pure logic, the wire format, the
socket, mock-versus-server parity, and every external decoder against the real program;
plus Playwright suites driving the real DOM. Headless `requestAnimationFrame` is unreliable, so the
browser suites step `app._frame(t)` by hand through `window.sdrflex`.

## Validated against the CTF captures

All seven open. Largest is 360 MB / 104 s / 2 MS/s: 5.5 s to load, 386 MB heap,
0.6 ms/frame p95. Four slots exported and decoded by the author's own decoders.
One challenge ran end to end inside the tool — the NRZ slicer derived the symbol
period from the capture (100% agreement across 6,153 runs) and a dropped-in plugin
returned all superimposed messages in 9 ms.

This is the near-term goal: a playtest toolset that replaces stringing together half
a dozen tools, evolving into a real analysis tool. Not a tool players are asked to use.

---

## The container, as built

All of this is now in the tree and tested; it is written up as
[ADR-0029](../docs/adr/0029-the-client-owns-the-clock.md).

- **Node, not Python.** `engine.js`, `dsp.js` and `capture.js` turned out to be pure —
  no DOM, no browser API — so they run in Node unchanged and the night went into the
  transport contract rather than re-deriving FFTs. The DSP core can move to Python or
  Rust later; the contract is the durable part. `MockEngine` is now the wrong name for
  what the server runs, and renaming it is the moment that happens.
- **The client owns the clock.** The server keeps no playhead; every read carries the
  moment it wants. That is what makes a reconnect lose pixels and nothing else, and it
  is also what makes the parity test possible.
- **The graph is mirrored, not queried**, so the synchronous accessors the paint path
  needs stay synchronous. Every mutating call returns a whole snapshot.
- **`frame` returns the latest answer**, or `{kind:'pending'}` before the first arrives.
  Live views run one round trip behind; the waterfall states its whole prefill plan up
  front and gets 260 rows in five round trips instead of 260.
- **No dependencies, either side.** The WebSocket server is ~150 lines of RFC 6455
  rather than `ws`, so the image is a Node base plus this repo and installs nothing.
- **Plugins stayed in the tab**, as planned. On the server they would be arbitrary code
  running as the server against every capture on the box.
- **Captures stay on the box**: the library is a directory scan, the client names a
  capture by id, and a path outside the directory is refused. Dropping a capture file
  on a remote engine says so and opens the library instead.
- **Bind answers on loopback and the tailnet**, never the LAN and never every
  interface. Binding to *only* the tailnet was the first attempt and locked the server
  out of its own machine — under WSL, with Tailscale inside the distro and the browser
  on Windows, that is the normal arrangement rather than a corner case. The compose
  port publish is still scoped to one host address so forgetting to set it fails closed.

Numbers, measured on loopback:

| | |
|---|---|
| One frame, request to reply | 0.67 ms median (0.35 ms in-process) |
| 64 frames in one batch | 0.36 ms per frame, 256 KB |
| A 260-row waterfall prefill | ~90 ms, five round trips |
| A 256 MB capture, resident | 18 MB — and flat, it does not track file size |

## Hardware, as built

[ADR-0030](../docs/adr/0030-a-radio-is-a-recording.md). A radio is a process writing raw
IQ into a ring on disk; everything below the source reads it as a file, so chains,
detectors, pinned clips and auto-derived parameters all work on live signal unchanged.

- **A driver is a row in a table** — what program to run, how to pass a frequency and a
  rate, what samples come out. RTL-SDR, Pluto, UHD and SoapySDR are four rows. No
  bindings, no native modules, still zero dependencies.
- **A synthetic driver is first-class**: the same scene the in-tab engine draws, at a
  real rate in real time. It is how the live path was tested here, and it is how anyone
  without an SDR can see the tool work.
- **The native Pluto has run on a real board** (2026-10-18, below). The RTL-SDR, UHD,
  Soapy and libiio-tool rows still have not: their command lines were checked against
  the real binaries, which parse them and get as far as looking for hardware.
- **A radio needs `Dockerfile.radio`**, not the default image — the default has none of
  the vendor capture programs in it. `SDRFLEX_DOCKERFILE=Dockerfile.radio docker
  compose up -d --build`.
- **A source has a span now, not just a duration.** A ring's past expires, so
  `span()` is `[first, last]`, it rides along on every frame reply, and the playhead is
  clamped into it. Past the head reads return zeros; before the window the ring throws
  rather than inventing silence.
- **Retuning restarts the recording**, because none of these programs retune in flight.
  The readout follows the pointer, the radio follows when it stops.
- **The ring is scratch** — sized up front, deleted with the tab. `SDRFLEX_RINGS` points
  it at a real disk when `/tmp` is a tmpfs.

## Wave 2, as built

- **Manchester** derives its symbol period from the one thing a transition-per-symbol
  line code cannot hide: runs come in exactly two lengths and never a third. It reports
  violations, which is how a wrong rate announces itself.
- **Polarity is not derivable** and is not pretended to be — the two conventions are
  exact inverses, so nothing in the signal distinguishes them. A sync word does, and
  the honest workflow is to try both and see which one finds it.
- **The framer searches bit by bit.** Nothing makes a second packet start a whole
  number of bytes after the first, so a byte-aligned search finds one frame in a
  capture full of them.
- **The CRC is derived, not configured.** Nine variants, both byte orders, against
  every frame; an answer only counts if it validates all of them. Where frames are
  separated by dead air it also works out where each one ends — shortest-wins, because
  most of these CRCs check out as zero once the remainder is appended, so a frame
  trailed by nulls validates at its true length and every pair beyond it.
- **Length search is refused below 16 bits.** Forty trials against an 8-bit CRC finds
  one in almost anything.

## The Pluto, natively

The driver speaks iiod over TCP rather than shelling out to libiio's tools, so a Pluto
needs **nothing installed** — not libiio, not `Dockerfile.radio`, not a Windows
installer. It is not a USB device to claim; it is a USB-ethernet gadget on
`192.168.2.1` with `iiod` on port 30431, and the driver is a socket.

- **It retunes without restarting**, which no other driver here does. A frequency is an
  attribute write, so the stream keeps running, where every process-based driver loses a
  second of air. The recording starts over either way (ADR-0030). Until 2027-01-01 the
  Pluto's did not, and the client, which opens a retuned radio at the start of what it
  holds, showed the old frequency's samples under the new label.
- **Two connections, not one.** A `READBUF` blocks on the server until the buffer fills,
  so a control command down the same socket has its reply eaten by the read already
  waiting. The symptom was a retune reporting an unintelligible answer and a session
  that never recovered. The stream gets one link and everything else the other.
- **Its samples go through GNU Radio** as of 2027-01-01. The engine's list of formats had no
  `cs12`, so every channel on a live Pluto fell to the JS engine without a word, and the
  session's closing line read "0 blocks".
- **The sample format is read off the device, not assumed.** A Pluto declares
  `le:S12/16>>0` — twelve significant bits in a sixteen-bit word — so full scale is
  2048. Reading it as `cs16` fails silently by making every signal 24 dB quiet, which
  looks exactly like a gain problem. There is now a `cs12` format and the driver picks
  it from what the board says.
- **`SDRFLEX_PLUTO_HOST`** points it somewhere other than the default address.
- The process-based driver stays as a second entry for a board in pure USB mode.

**How it was tested, since there is no Pluto here.** The protocol was read off the wire
between libiio's own client and a real `iiod`, not written from memory — which is how
the two framing details that would otherwise be wrong were found: a value reply ends
with a newline after its payload and a `READBUF` reply does not. Then a mock iiod was
built and **validated by libiio's own tools** — `iio_info`, `iio_attr` and `iio_readdev`
all drive it successfully — and only then used to test our client. A mock of a protocol
written from memory tests the memory.

### On a real board, 2026-10-18

A Pluto with TX1 cabled to RX1 through a 3 dB pad, on the box's own network (netplan
matches the board by MAC: `/etc/netplan/60-pluto.yaml`, DHCP, `optional: true`, or the
interface sits unmanaged and down). The board's built-in DDS made the test signal — a
tone at LO + offset is attribute writes on `cf-ad9361-dds-core-lpc`, no TX buffer — with
TX at −40 dB attenuation. Full TX into RX1 through 3 dB is about +4 dBm, over the AD936x's
+2.5 dBm input limit.

**The mock hid two bugs, and the first run found both.** It put the radio at
`iio:device1` with one I/Q pair. The real board has `ad9361-phy` at `iio:device0`, the
`xadc` temperature sensor at `iio:device1`, and four RX scan elements (two-receiver mode).
- The first tune ran before `phyId` was set and wrote to the fallback `iio:device1` —
  the sensor — so the server could not open the Pluto at all. The fallback is now the
  device name, which iiod accepts.
- All four scan elements were enabled, which interleaves RX1 and RX2 into one stream.
  Only RX1's I and Q are now.

The mock now refuses writes to attributes it does not have, as iiod does, and
`pluto-2r2t-context.xml` lays the devices out as the real board does.

**What held:** the tone where it was put and on the right side (I/Q orientation), the
`cs12` scale (samples clip at 2044–2048 at gain 50, so full scale is 2048 — the 24 dB
suspicion was unfounded), 10 dB per 10 dB of gain from 0 to 40, retuning without dropping
the stream, and exactly the asked-for rate at 2.4 and 4 MS/s, then through the whole
server path: ring, engine, socket, spectrum frame.

**What a loopback cannot say:** the frequency error. TX and RX share one reference, so
it cancels. That needs a known signal off the air.

**Not yet looked at:** each attribute write seemed to cost a few hundred ms of samples
(a run with seven gain changes and a retune averaged 2.12 MS/s against a steady 2.40).
If the stream really stalls on a write, the ring's timeline gains a gap it does not know
about. Measure it before relying on time across a retune.

### After another program, 2026-10-20

The Pluto would not open after another tool had used it: "setting voltage0/sampling_frequency:
invalid argument". That tool had left the radio at 22 MS/s with a 128-tap FIR filter
(decimate by 2) loaded and on, and its state machine (`ensm_mode`) asleep. Asleep, the board
refuses the rate and the filter alike. Awake, the filter turned off cleanly, but only through
the combined `out` channel (`voltage_filter_fir_en`), never receive alone. And woken, then
asked for 2.4 MS/s with that filter still on, the board **restarted itself** rather than
refusing. It came back at its power-on state: 30.72 MS/s, no filter, `fdd`, transmit
attenuation back at -10 dB. So check TX after any restart.

`PlutoSource.reclaim()` now runs before the first tune: wake it if asleep, filter off if on,
then the rate. Checked on the board for the sleep half. The filter half is checked in the
simulated board only, because after the restart no filter was loaded to turn off. The
container on 8722 was rebuilt from main the same day and streams the Pluto at 2.4 MS/s.

## Third-party decoders, as built

M4.5, and the roadmap was right that it is the best ratio in the plan.

- **An adapter is a table row** in `server/adapters.js`: what to run, what samples it
  wants on stdin, how to read its output. `rtl_433`, `multimon-ng`, `dump1090`,
  `direwolf`, `minimodem`, `m17-demod`, `m17-packet-decode`, `redsea` and a LoRa
  flowgraph — nine rows.
- **Format negotiation is derived and reported.** The engine resamples and converts the
  span to what the program wants, and the record pane says which, because it changes
  what the decoder sees.
- **These nodes are opaque** (ADR-0013) and the tab is drawn differently for it.
- **Adapters ship with the tool, not dropped in** — an adapter is a command line, so a
  droppable one is code execution on the box. Same line ADR-0029 drew for plugins.

### Every adapter is now checked against the real program

The first four rows were written from documentation. Every one of them was wrong, and
every one of them was wrong in a way that produces *silence* rather than an error —
which is the worst possible failure for a decoder, because silence is also what a
signal it does not recognize looks like:

- `dump1090` is installed as `dump1090-mutability` on Debian and `dump1090-fa` from
  FlightAware. Naming only the upstream binary meant the adapter reported "not
  installed" on every machine that actually had it. `command` is now a list of
  candidates and the menu names whichever one is there.
- `--quiet` on dump1090 does not suppress the banner, it suppresses **stdout** — where
  `--raw` puts the decodes. The shipped arguments asked for output and then turned it off.
- `-` is not stdin to direwolf; getopt eats it and the program is left with no file
  argument at all. The word is `stdin`.
- direwolf opens a sound card unless a config file says otherwise, and exits with
  "Pointless to continue without audio device" on anything headless — which is every
  machine this runs on. The adapter now writes a per-run config (`ADEVICE stdin null`,
  and `AGWPORT 0` / `KISSPORT 0` so a decode does not start listening on 8000 and 8001).
- `-q hd` on direwolf suppresses exactly the decoded lines we run it for.
- multimon-ng prints an AX.25 packet as two lines — a header and then the payload —
  so reading it as plain lines produced one record with no message and one with no sender.

`minimodem` is new, and it is the most CTF-relevant of the five: RTTY, Bell 103/202, and
any N-baud FSK with an arbitrary tone pair. It reads through libsndfile, which refuses
headerless samples on a pipe ("Format not recognised" — its words), so `convert()` grew a `container`
option that puts a WAV header in front. The header can carry a truthful length rather
than the streaming fiction of `0xffffffff`, because the whole span is in hand before the
program starts.

**How they are checked.** `web/test/support/modulate.mjs` holds modulators that are the
*inverse* of the decoders they feed: AX.25 with HDLC bit stuffing, NRZI and a CRC-16/X.25
frame check; Bell 202 as an async serial line; Mode S pulse-position with a correct
24-bit parity; DTMF; Morse. `web/test/adapters.test.mjs` builds a signal, runs the
adapter's own `run()` on it, and asserts the text comes back. The check is two-sided: if
a modulator drifts, the real program stops agreeing with it and says so. A program that
is not installed is skipped, loudly.

Nothing here is a protocol implementation for the tool to use. It exists so the adapters
can be *tested* rather than assumed.

**The conformance harness is in** (ADR-0025), and it covers native and external chains
alike: `fixtures/<name>/` holds a capture, a `fixture.json` saying what it must produce
and which parameters must be *derived*, and a README with license and provenance. All
captures are synthesized by `fixtures/make.mjs` from fixed seeds — CC0, byte-identical
on regeneration, no question about who transmitted them. A fixture whose program is not
installed skips rather than fails.

Four fixtures now: `rtl433-ook-pwm`, `manchester-crc`, `aprs-afsk1200` (AX.25 over FM —
spectrum, tuner, discriminator, direwolf, so it fails if the tuner or the decimator
regresses) and `adsb-modes` (Mode S straight off the root with no tuner at all, 3 kB).
`needs` in a `fixture.json` now names an *adapter* rather than a binary, since a binary
is not one name.

### The bug the APRS fixture found

Worth recording, because nothing else would have found it and it was silently eating
packets.

`readSpan` walks a capture in 65536-sample chunks so the frame loop can breathe between
them, and each chunk is an independent read that ends at its own moment. A tuner asks
its parent for the filter's length of extra samples ahead of every read, so the *first*
read of any capture reaches back past sample zero — and the source clamped that to zero
rather than padding the front. A clamped read ends *late* by however much was clamped.
So chunk one was shifted and every later chunk was not, and the seam between them
repeated the filter's length in samples.

Sixty-five samples is 0.68 ms: nothing to look at, and most of a symbol at 1200 baud.
The APRS fixture has two frames in it and the graph decoded exactly the one that did not
sit on top of a chunk boundary. No error anywhere, because as far as any single read
knew, nothing had gone wrong. At 96 kS/s a boundary falls every 0.68 s; at 250 kS/s,
every 0.26 s. Any decode of a capture longer than that was affected.

Fixed in `_readIQ`: before the beginning is silence, the same way past the end already
was. `web/test/span.test.mjs` is the regression — a tone whose phase advance is constant,
so a repeat or a gap is a measurable step rather than something to eyeball. Reverting the
fix fails three of its four tests.

## `Identify`, as built

ADR-0031. One button next to the `+` on the tab strip, on any node carrying IQ or audio.
Runs every decoder that could read the stream, eight seconds ending at the playhead (or
the pinned clip), rows filling in as each finishes. Clicking a row that found something
builds the chain — demodulator, then decoder, with the settings that produced the result
— and lands on its records. An audio decoder on IQ is tried behind an FM demod *and* an
AM one, because which is right is the question.

The running of decoders was the easy half. Everything that took work was about the
report being honest, and the first version of it was not:

- **What was not tried is in the report**, with the reason. Not installed, wrong kind of
  stream, or wanting more bandwidth than the capture ever had (`dump1090` wants 2.4 MS/s;
  Mode S is a megabit and cannot be hiding in 96 kHz).
- **An adapter says what "try everything" means for it** — a `sweep` field. multimon-ng
  defaults to three POCSAG rates because a default should be cheap; asked to identify, it
  wants its whole `-a` list. Running with no parameters at all, which is what the first
  version did, quietly asked every decoder for its least capable configuration and then
  reported that AX.25 was not AX.25.
- **A decode with almost nothing in it is not a decode.** multimon-ng's Morse demodulator
  reads a noise blip in an OOK capture as `E`. minimodem locks onto real APRS audio and
  hands back bytes at confidence 3.8 against 4.9 for a genuine Bell 202 decode — so
  confidence does not separate them, and what does is that one is text. Both are shown,
  neither counted, each says why.
- **The window is bounded and stated**, because "nothing in these eight seconds" and
  "nothing in this capture" are different claims.

Cost: 1.8 s for eight seconds at 250 kS/s, 4.8 s at 2.4 MS/s, first row back in about
half that. The [budget](../docs/08-ui-principles.md) asks 3 s; channel rates meet it and
dongle rate does not, and the measured number is in the table rather than the target.

Driven in a real browser against the real server before it was called done — one click,
progressive rows, click through to a built chain, on four fixtures, both themes and at
phone width.

### The bug chasing that cost found

Worth recording twice over, because it was two layers below anything Identify touches and
it was silently wrong in the field.

`resample()` scaled its cutoff with the ratio and did not scale the kernel's width. So
2.4 MS/s → 250 kS/s — which is exactly what `rtl_433` gets handed off a dongle-rate
capture — built a sinc stretched nine and a half times and then truncated it after three
zero crossings. That is not a low-pass filter. A 200 kHz tone came back at 50 kHz down
only 31 dB: **everything the radio heard between about 125 and 250 kHz was folding into
the band the decoder was reading**, and nothing said so.

Fixed by making the support stretch with the cutoff and precomputing the kernel on a grid
of fractional offsets — which also made it four times faster, since the old one was
evaluating three transcendentals per tap per output. `Identify` over eight seconds at
2.4 MS/s went 17 s → 4.8 s on the back of it.

This may well be the real answer to "if i just pick rtl433 from the spectrum view, i get
no decodes", which was put down to the flex spec at the time.

## GNU Radio, as built

ADR-0032. **A flowgraph is a program**, so it is an adapter: samples in on stdin, records
out on stdout, the same contract rtl_433 already satisfies. That needed one new idea and
two small ones.

- **`module`** — for every other adapter "is it installed" is a name on PATH. For a
  flowgraph the command is an interpreter, which is always there, and what has to exist
  is a module inside it. `available()` asks the interpreter to import it. Without that the
  palette offers a decoder that cannot run.
- **The interpreter is a candidate list**, like a binary is. GNU Radio builds its bindings
  against one CPython and this box has five: the bindings are for 3.12, `python3` is 3.11,
  and `python3 flowgraph.py` fails with ModuleNotFoundError.
- **`wants` may be a function of the parameters.** LoRa is sampled at a whole multiple of
  its bandwidth, so the bandwidth decides what the decoder is fed. A static `wants`
  starved every setting but the default.

Flowgraphs are written by hand in `server/flowgraphs/`, not exported from GNU Radio
Companion — a `.grc` export carries a GUI, a throttle and a live sample-rate variable,
none of which belong in a job that reads a span and exits. They print one JSON object per
record, which the `jsonl` parser already reads.

**Measured, in this container:**

- GNU Radio 3.10.9.2 installs from the Ubuntu archive. No source build.
- `gr-lora_sdr` clones, builds, installs and imports in about four minutes, first try.
- A flowgraph reading 200k samples off the pipe: 0.18 s, no X11, no temp file.
- LoRa over the fixture through the adapter: 9 frames in 240 ms. `Identify` ranks it
  first in 874 ms.

`fixtures/lora-sf7` is generated by gr-lora_sdr's own transmitter rather than by
`make.mjs` — a LoRa frame is CSS wrapped in whitening, Hamming, interleaving, a Gray map,
a header and a CRC, and writing that in JavaScript would mostly test our reimplementation
of LoRa. Two-sided instead: if either half drifts the other stops agreeing. It regenerates
byte-identically (checked), it is 176 kB, and the control is that the same capture read at
SF9 returns nothing.

### gr-tempest: builds fine, is not a decoder

Worth writing down because it changes how TEMPEST gets done. `gr-tempest` clones and
builds clean against the same GNU Radio. Its blocks import and its chain produces framed
output with correct line structure — the 800-of-1024 visible region is clearly distinct
from the blanking. But **no picture came out**, and chasing it found the reason:

- `normalize_flow` diverges to ±1e34 on short runs; `fine_sampling_synchronization`
  returns NaN on a clean signal.
- More to the point, its examples expose **five to seven live operator knobs** —
  `harmonic`, `epsilon_channel`, `horizontal_offset`, `lines_offset`, `inverted` — that a
  person turns until the picture locks. Even the "automatic" example keeps five.

gr-tempest is an interactive instrument, not a run-once decoder. It fits the adapter shape
only if those knobs become adapter parameters — which the parameter strip can already
draw, and which would make this tool the GUI gr-tempest is missing. Not done. The
alternative is the native raster fold, which was tried far enough to show structure and
not a picture.

## M17, as built

The third adapter shape, and the one that forced a change to the contract.

`m17-cxx-demod` builds in a couple of minutes from source — not packaged anywhere, but
it needs only libcodec2 and boost. It is a plain CLI, so no GNU Radio involved. M17 is
4FSK on the **discriminator output** rather than on IQ, so it goes after an FM demod, the
way direwolf does. The record is the link setup frame: source and destination callsigns,
stream type, channel access number, CRC.

**The contract change:** `m17-demod` writes decoded *voice* to stdout and its records to
**stderr**. Every other adapter is the other way around. So a row may now say
`recordsOn: 'stderr'`, and the engine stops accumulating stdout — it counts the bytes and
hands the count to the parser. That is not tidiness: a few seconds of 8 kHz audio coerced
into a JavaScript string is wrong, and on a long capture it is a way to run the server out
of memory.

**The gap this exposes, stated rather than hidden:** the voice is real and the node does
not carry it. The record says how many seconds there were, which is better than dropping
it silently, but carrying decoded audio back into the graph is a real missing feature and
not a small one. An adapter produces records today.

`fixtures/m17-lsf` is `m17-mod`'s own output, FM-modulated — same reasoning as LoRa, since
the alternative is implementing M17's convolutional coding, interleaving, scrambling and
Golay-protected link setup in JavaScript to test somebody else's M17 decoder. The vocoder
input is a tone pattern, not speech: ADR-0025 exists to keep recordings of people out of
the repository. Controls: noise decodes to nothing without erroring, and the chain runs
spectrum → tuner → discriminator → decoder, so it fails the way a user would see it.

`Identify` finds it behind the FM demod and ranks it first, in 862 ms.

## M17 packet mode, and the symbol sync (ADR-0040)

Reported from the field: `ext.m17` cannot decode an M17 SMS packet, and the reason is not
a flag. **M17's two modes are read by two programs from two different upstreams.** Stream
mode (voice) is `m17-demod`, from `mobilinkd/m17-cxx-demod`, which is what
`Dockerfile.full` built. Packet mode (SMS and data) is `m17-packet-decode`, from
`M17-Project/M17_Implementations`, which it did not. The blurb said "voice and data" and
the data half had never existed. Both halves of that are now true: the blurb says stream
mode, the empty-result note names packet mode instead of quoting "0.0 s of voice decoded"
— which on a packet burst is a true statement about the wrong mode, and a confident one.

**The new shape: a decoder that reads symbols.** `m17-packet-decode` does not take
samples. It takes one float per symbol, already on the symbol grid, because it correlates
for a syncword rather than recovering a clock. Nothing here produced that, and the
tempting answer — twenty lines inside the adapter — is the one this tool is against: the
sampling instant and the level fit are the two numbers that decide whether a decode
happens. So `core.symbols`, a node, which maps onto `symbol_sync_ff`.

It finds **one** instant for the whole span and holds it — right for a burst that is over
in a fifth of a second, wrong for hours of live radio, and a tracking loop is a second
mode on this node if that day comes. Thirty-two candidates across the symbol period,
scored by how tightly the symbols land on ±1/±3 once centered and scaled.

Three things measurement settled, each of which the obvious implementation gets wrong:

- **Percentiles, not the mean.** On `m17-packet-encode`'s own baseband the mean of the
  span is 0.43 where the signal's center is 0, because the symbol alphabet is not used
  evenly. Subtracting it turned a symmetric ±9.49 preamble into 2.25 against −3.00 and
  cost 12% of the eye — 0.997 down to 0.569.
- **Gate the fit to the burst.** A span is chosen by dragging on a spectrum, so it is
  wider than the signal in it. Fitted over everything, a burst padded with silence had its
  outer levels fitted to the noise and decoded nothing.
- **Derive over the whole span, not a peek window.** Every other auto parameter here is a
  property of a carrier and a quarter second tells you. A symbol grid is a property of a
  *burst*. Derived from a peek, the fixture reported an eye of 0.475 with complete
  confidence — the wrong answer, arrived at honestly.

Also settled: samples per symbol need not be a whole number. The tuner's own derivation
puts the fixture at 32 kS/s, so 6.67 samples a symbol, and the matched filter is built
for whatever it is handed with an odd tap count so its peak lands on a tap. Overriding
the tuner to suit a decoder would have been the wrong way round.

The RRC taps agree with `libm17/math/rrc.c` to 2.2e-5 across all 81, worst at the centre
tap where the closed form and their table differ; every other tap is better than a part
in ten thousand. That agreement is the evidence it is the same filter.

`fixtures/m17-packet` is `m17-packet-encode`'s own baseband, FM-modulated, with a quarter
second of quiet in front and half behind — the padding is the test, not scenery. Chain:
tuner → FM demod → **symbol sync** → decode. Eye 0.957 end to end, and the SMS comes back
with both CRCs matching.

**The trap, stated because it is quiet:** leave the symbol sync out and nothing errors.
`convert()` resamples 48 kS/s to 4800 and says so — but a resampler low-passes and
decimates and picks no instant, so the decoder reads a signal with no symbol grid in it.
The adapter now checks the conversion note and names the missing node when that happens.

### `Identify` can find it (and the M17 stream path is now exercised)

Two follow-ups, both reported after the node landed.

**The button could not find what the node made findable.** `Identify` demodulates a span
speculatively and hands the result to every decoder that could read it — samples, not
symbols. So `ext.m17_packet` was findable by hand and invisible to the one button whose
whole job is finding a decoder for you. `via` is a **chain** now rather than a single
demodulator, and the adapter declares what has to sit in front of it:

```js
after: [{ op: 'core.symbols', rate: 48_000 }],
minRate: 12_000,
```

The `rate` is not decoration. `Identify` narrows the IQ once and shares it, sized from
`wants.rate` — which for this decoder is 4800 **symbols** a second. Taken as a sample
rate it would have decimated a 96 kS/s capture to about 19 kS/s with a filter to match,
removing the 4FSK before the symbol sync saw it, and reported "nothing decoded" with
complete confidence. `minRate` is the floor from Carson: 4FSK at 4800 Bd with ±2.4 kHz
deviation is about 9.6 kHz occupied, so under 12 kS/s the signal is not in the channel.

Intermediate stages are cached by **prefix**, so one discriminator is shared between the
decoders that read it and the ones that read a symbol sync on top of it.

**And it produced a real false positive, which is the more interesting half.** Pointed at
the *envelope* of an M17 burst rather than its frequency — which `Identify` tries, because
which demodulator is right is the question it is asking — `m17-packet-decode` returned
**five packets** with plausible callsigns (`QJ.I67040`, `FJDX1-RLK`) and a failed link
setup CRC on every one, and outranked the one real decode five to one. Two fixes:

- `sweep: { errorfree: 'yes' }` — the program's own `-f`, and exactly what `sweep` is for.
  A person who wants to see the guesses can still turn it off.
- A general rule, since the next decoder may have no such flag: a row where *every* record
  failed its own checksum carries `suspect` and ranks with the thin ones — shown, never
  the headline. ADR-0031 applied to the rank rather than to a single decode. A rule
  watching only the payload CRC would have called all five clean; they never reached a
  payload, because the link setup failed first.

**The stream-mode path had never run here.** `m17-cxx-demod` built in a couple of minutes
against `libcodec2-dev` and `libboost-program-options-dev`; `fixtures/m17-lsf` passes, so
the `ext.m17` changes above did not break it. That it was silently untested is the real
finding, and it now has a guard: the conformance suite reports which decoders were not
exercised on this run, and **fails if every decoder fixture skipped** — a green suite that
tested nothing is the failure mode that looks like success. There is also a coverage test
that every adapter has a golden capture or is named in a short list of why not
(`ext.multimon` and `ext.minimodem` are the two, both covered in `adapters.test.mjs` but
not pinned as a chain).

### What a real capture found that a synthetic one could not

Two reports against the merged build, both reproduced, both mine.

**"Hotkeys aren't working — it just enters text into the search box."** Exactly right, and
the cause was two features that were each defensible alone. The menu draws the key on
every row it applies to (`press f to add this`) because a shortcut shown on the row you
were about to click is learned by the third time you click it. And every printable key
belonged to the menu's search box, so `f` could not mean both "FM demod" and "type an f".
Together: the menu advertised a key and then swallowed it. Since the drag that opens the
menu is the *main gesture*, that is the common path, not a corner. A row now answers to
the key it advertises while nothing has been typed; after that letters are a search again.
The rule lives in `keys.js` as `menuTakesKey` so it is written down once and testable
without a DOM.

**"M17 still doesn't decode the sigid M17 section."** Also right, and the fixture could
never have caught it. The slot is `m17.cf32`: 4FSK at 4800 sym/s, ±2.4 kHz deviation,
declared 9 kHz wide, at +170 kHz in a 500 kS/s composite, **13 dB SNR**, a 0.2 s burst
tiled across 90 s at 21% duty. Rebuilt here from the challenge's own `gen_m17.py` and
`fdm_combine.py` and measured. Three things were wrong:

- **Through an FM discriminator the burst is the *quiet* part.** Measured: 0.153 RMS in
  the burst, 0.51 in the dead air between bursts. Demodulated noise swings across the
  whole channel because there is no carrier holding it anywhere; a constrained ±3-unit
  signal does not. The gate kept the loud part — right on a baseband recording, backwards
  here — so it fitted the levels to the noise. Eye 0.508 where the answer is 0.78, and
  nothing decoded. Now the span is split into two populations by level (Otsu, the same
  split the slicers use) and *both* sides are fitted, along with the whole span; whichever
  lands on the levels best wins. Which part of a span is the burst is measured, not
  assumed. The per-symbol gate stays — the two catch different things, and taking it out
  regressed the clean fixture while fixing the composite.
- **`minRate: 12_000` was a round number above the real one.** Carson for this signal is
  9.6 kHz. A tuner sized to the slot's *own declared* 9 kHz width lands at 11.9 kS/s, so
  `Identify` skipped the decoder on the exact selection the metadata describes. Erring low
  costs an attempt that fails; erring high costs the answer, silently.
- **`after[0].rate` was being used as a floor as well as for sizing.** It is the rate the
  symbol sync would *like* in front of it, 48 kS/s, and testing 11.9 kS/s against it
  rejected the stream for being 4.03× short of a number that was never a requirement.
  `minRate` is the floor; the preference only sizes the shared decimation.

And one usability finding that only a long capture shows: with `errorfree` off, 90 seconds
containing a 0.2 s packet returned **362 records** — one the flag, the rest dead air where
demodulated noise correlates with a syncword. All carry a failed CRC and are marked
`suspect`, so none is ranked as a decode, but a pane you scroll 361 rows to read is not a
pane. The default is now `-f`; turn it off to see what was rejected.

End to end on the rebuilt composite the packet's text comes back intact — 95 records, one
per tiled burst, at 16 and 24 kHz selections, and 12 at the natural 9 kHz one. The text
itself is not written down here: it is a CTF flag, this repository is public, and
`.githooks/pre-commit` stopped the first draft of this paragraph for saying it. Which is
the control working, so the paragraph changed rather than the hook.

The regression test took two attempts and the first one is the lesson: a synthetic quiet
burst in *white* noise passes against the buggy code, because the matched filter throws
white noise away and the burst comes back out as the loud part. Real discriminator noise
has already been through the tuner's channel filter, so it lives in the same few kilohertz
the symbols do. With band-limited noise the separation is 0.996 against 0.590.

## Frequency hopping, as built

ADR-0033. Two nodes over one capability: **Hop map** (`iq` → `events`) reports the
sequence and derives the dwell time, channel spacing and channel count from the signal;
**De-hop** (`iq` → `iq`) follows the same dwells so the ordinary FM demod and NRZ slicer
read the payload without knowing anything happened.

Verified end to end on `fixtures/fhss-6ch`: the hop sequence comes back **exactly**
(14 of 14 dwells, `1 3 1 3 3 4 2 4 4 1 0 0 2 1`), dwell 6.67 ms, spacing 25.3 kHz against
25.0, and the payload decodes **26 of 26 bytes** — preamble, sync word and
`HOPPING PAYLOAD 12345`. The control is in the suite: the same chain pointed at the same
capture *without* de-hopping first gets nothing.

**De-hop corrects; it does not rearrange.** Cutting the dwells out and stitching them is
the obvious approach and is wrong twice — it invents a time base the rest of the graph
does not share, and a dwell edge known only to one analysis step loses a fraction of a
symbol per hop, which walks the clock and decodes to mush. Convincingly: the preamble came
back perfect and everything after it was garbage.

Three things in the detector are not obvious and each was a bug first:

- **Cluster the channels before grouping in time.** Grouping by "the peak has not moved
  much" splits every dwell at each bit transition, because the modulation moves the peak
  too — 24 dwells became 65.
- **Detect on peak-over-median, not on level.** A hopper that dwells back to back never
  goes quiet, so a level threshold has one population to work with and Otsu cheerfully
  cuts it in half: 59% of a continuous transmission was marked as noise.
- **Refine every boundary against the instantaneous frequency.** The FFT locates an edge
  to one step; the instantaneous frequency locates it to a few samples. 650 corrupted
  samples per capture became 7.

### Three bugs this found that have nothing to do with hopping

The valuable part. All three made decodes quietly worse rather than visibly broken, and
none would have been found by reading:

- **`otsuThreshold` ranged its histogram between min and max.** Seven bad samples in
  eighteen thousand stretched the range twentyfold, packed the whole signal into two bins
  and returned a threshold below all of it — the slicer read the entire capture as ones.
  Any capture with a click in it has that shape. Now ranged by percentile.
- **`estimateNrzSymbol` assumed the shortest run was one symbol.** A low percentile
  instead of the minimum survives one glitch, not a handful. Now it scores every candidate
  period against every run weighted by length, then refines by total elapsed samples over
  total symbols — which is how a clock is measured, and three times better than the
  least-squares fit that was the obvious alternative. 0.45% error → 0.06%, which is the
  difference between eleven bytes and twenty-six.
- **Auto parameters were derived from a window that could lie outside the medium.** A
  quarter second ending at the playhead is right on a long capture; on a 90 ms one with
  the playhead at 50 ms, four fifths of it is before the recording starts and the
  estimator reports "looks unmodulated" about silence.

## OFDM, as built

ADR-0034. `grid` is now a stream type alongside `iq`, `real`, `bits`, `bytes`, `events`
and `audio`, with a canvas view: time down the page, frequency across. `core.ofdm` takes
IQ and produces one.

**Nothing about the structure is supplied.** Every OFDM symbol carries a cyclic prefix — a
copy of its own tail pasted in front — so a stretch of samples identical to another
stretch exactly one FFT length later, recurring once per symbol, is a signature nothing
else in a signal has. Correlating against itself at each plausible lag recovers the FFT
size, the prefix and the symbol period, and each arrives with its evidence: *"the prefix
correlates at a lag of 64 samples, 0.66 against 0.09 elsewhere"*.

**Contrast, not just correlation.** A steady tone correlates with itself at *every* lag, so
"is the correlation high" would call a carrier OFDM. What separates them is whether it is
high *in a pattern*. The suite asserts a tone and noise both come back not confident.

`fixtures/ofdm-grid` lights the subcarriers that spell **SDR** across the grid, which is
the honest demonstration of what OFDM occupancy is *and* a failure mode you can see: a
grid recovered with the symbol boundaries slightly wrong smears the letters rather than
moving a percentage. Verified in a browser — it reads.

One bug worth remembering: the grid cache was keyed on the parameters, and this operation
*writes* the derived FFT size back into `fftN` — so the key changed the moment the work
was done and the cache never hit once. Keyed on the question now (was a size pinned, and
to what), not on the answer.

Also: both axes of a grid have to be scaled together. A cell is one subcarrier by one
symbol and has no natural aspect ratio; glyphs three subcarriers wide and fifteen symbols
tall are legible in a terminal and a smear on a screen.

### The raster, and its honest limit

`core.raster` takes IQ (or a demodulated stream) and gives a screen back: line period from
an autocorrelation, frame as the best whole number of lines, frames averaged. On
`fixtures/tempest-raster` it recovers **600.0 µs per line and 72 lines a frame** and the
screen reads `SDR` in the browser, with a 23.1 Hz refresh derived from the two.

Three things in it:

- **It takes IQ rather than a demodulated stream.** The AM detector's post-detection
  filter is 40 µs — right for speech, about eight pixels here — and through it the letters
  come out as bars. *That filter is arguably wrong for anything wider than audio and the
  AM node has no parameter for it; a separate thing to fix.*
- **The line period is fractional.** Rounded to a whole sample the picture shears a little
  more every line. The correlation peak is refined by a parabola through its neighbors.
- **Only whole numbers of lines are scored for the frame**, because searching the
  autocorrelation again lands on lags that are not multiples and the frame slides.

**What this does not prove:** that it reads a *real* leak. A genuine capture has an
unknown pixel clock, a harmonic carrier, interlace, and a receiver synchronized to none of
it — which is why gr-tempest has five live knobs. The fixture is the case where all of
that is already right. The node says "not confident" rather than drawing noise, and the
suite asserts that a moving picture finds a line but no frame.

### The direwolf flake, found and fixed

Written down last session as "seen once, suspect load". It recurred, so it got measured:
**20/20 at idle, 16/20 with eight busy cores.** direwolf is a real-time audio program and
drops the second AX.25 frame when the machine is loaded and the two are back to back.

Not our bug, but a flaky test is a liability. direwolf will not read a WAV *file* argument
in this build — it always wants an audio device — so stdin is the only path. The fix is in
the fixture instead: sixty-four HDLC flags between frames rather than the minimum eight.
Two packets eight flags apart is legal and nothing like the air, where a busy channel puts
seconds between them. **20/20 under the same load that gave 16/20** — more realistic
*and* deterministic, rather than a weaker assertion.

## Local adapters, as built

ADR-0026, which had been Proposed since the beginning and deferred "until three adapters
exist to generalize from". Six existed, so the condition was met — and the format came out
*smaller* than the sketch, because the six had already answered the open questions instead
of leaving them open.

`SDRFLEX_ADAPTERS` names a directory; one subdirectory per decoder, each holding
`adapter.json` (or `adapter.mjs` when it needs functions), optionally a flowgraph and a
golden capture. Read at startup, reported at startup, one bad pack does not take the
others with it. Badged **yours** rather than **ext** in the menu, and a local adapter
cannot take an id that ships with the tool.

Every field in the format was demanded by a real adapter rather than imagined: several
candidate binary names (dump1090), a module inside an interpreter (any flowgraph), a
container in front of the samples (minimodem), a config file written per run (direwolf),
a rate that follows a parameter (LoRa), and a flag omitted along with its value (rtl_433's
`-R`, where "no protocol" is not "all protocols").

Two things the ADR expected did **not** survive:

- **The transport field.** It was expected because direwolf was supposed to need KISS over
  TCP. It does not — it reads stdin and writes stdout like everything else, once it is
  given a config file. No transport field, and none until something needs one.
- **The version pin.** Checking one means parsing `--version` for six programs that each
  format it differently, to produce a warning nobody can act on, since the user has
  whatever their distribution gave them. The conformance fixture in the pack replaces it:
  it answers whether *this* version of *this* program still produces the expected records,
  which is what a version pin was a proxy for.

**The trust line, unchanged where it matters.** An adapter is a command line, so anything
that can write to that directory can run programs on the box — the loader refuses a
world-writable one, and that is the control. It is a directory on the box and *not* a drop
target in the browser; dropped code still runs in the tab and never on the server
(ADR-0029). The capture and plugin directories already sat at exactly this trust level.

Verified end to end: a pack wrapping minimodem at Baudot RTTY 45.45 decoded a signal built
by our own FSK modulator, through the real server, and showed up badged "yours" in a real
browser.

Also this pass: American spelling fixed throughout, including in files that predate the
house rule.

## Both axes at once, as built

`domain: both` on any `real` node draws the waveform and the baseband spectrum together
— stacked, the waveform under the waterfall, at every width (2026-10-27: side by side above
900px was reverted on request). It is no longer the default: a demodulator opens on `frequency`. ADR-0036 ruled out three ways to give a
real stream two readings: a WBFM node, a `Spectrum of` node, and a second tab. Showing
both at once was not among them, and it contradicts none of them: still one node, one
tab, one set of samples, drawn against two independent variables instead of one, which
is what that ADR's own closing line describes.

No third pane. The two existing panes stop being `position:absolute` and share the
space, so there is no second waterfall or second scope to keep in step.

**Two regressions it caused, found by driving it rather than by looking at it.** Five
places asked `view() === 'Spectrum'`, and in `both` the view is `Both`:

- The selection drag, both zooms and the double-click reset all stopped working. The
  stage was on screen and inert. Measured against `domain: frequency` as a control — the
  same drag there selected 36–62.4 kHz and opened the menu; under `both` it did nothing.
- Worse: neither view group was pushed to the strip, so there was no `domain` control at
  all. `both` was a mode you could enter and not leave by the bar you entered it from.

Both now go through one `hasSpectrum()` rather than five string comparisons that can
drift apart again.

**And a flake the suite caught on the way out.** The whole suite started hanging — not
failing, hanging, twice past a five-minute timeout. Serial it was green; parallel without
`streamout.test.mjs` it was green; parallel with it, green *sometimes*. Node's test runner
waits for each file's process to exit and an open socket keeps an event loop alive, so a
listener still holding one at the end of a test does not fail the run, it wedges it — and
only when the machine is busy enough for the timing to line up. The test listeners are
`unref`'d now, so such a handle can never be the last thing holding the loop open, and
they close from `t.after` so it happens even when an assertion throws first. Four
consecutive parallel runs afterwards: 450 passing in 28–33 s each.

## Wanted later

- **An inspectrum-style whole-signal view (asked 2026-10-27).** Part 1, the map, built
  2026-11-01 (see "The whole capture as a map"). Part 2, the symbol grid, built 2026-11-07
  (see "The symbol grid").
  Original ask: The whole
  capture at once as one long spectrogram you pan along, rather than a waterfall scrolling
  past a playhead; then select a region and take it back to the time domain (inverse FFT,
  filtered to the selection) to look at the waveform and symbols. docs/07-reuse.md already
  names inspectrum's cursor and symbol-period tool as the best in the field. Plan before
  building: how it relates to the waterfall and the playhead (ADR-0020, ADR-0029), whether
  a selection there is the same selection as a box on the waterfall (ADR-0002), and what the
  GNU Radio engine computes for a capture longer than memory holds.

- **A default signal that decodes to something real (asked 2026-10-14).** ~~Replace the
  scene with one whose decoders return real messages.~~ Built 2026-10-30, see "The default
  scene says something" below. Still wanted: drop the default altogether and open on the
  last signal the user had open.

- **Bug: the data stops while the clock keeps going (reported 2026-10-11).** Mid-session the
  spectrum goes blank, or keeps showing a smeared repeat of the last good data, while the
  playhead timer keeps moving. Reloading the page fixes it and restores the session. Not yet
  reproduced; the server logs show no errors around it, which points at the page's view loop
  or its link to the server rather than the GNU Radio worker. Chase it down.
  **Found, 2026-10-11:** a server session lives as long as its socket, and the page never
  reconnected: a dropped connection (a phone sleeping, a network change, a server restart)
  left the page drawing its last frames while the clock ran. A socket can also go quiet
  without closing, and a live view whose one request never came back stayed frozen. Now the
  page pings a quiet server, closes a connection that stops answering, re-asks a live frame
  after 5 s, and on a lost connection reloads itself once the server answers, restoring the
  chain and the playhead where data stopped. A radio is not restored. `?diag` in the address shows a
  connection readout. Waiting for a report from use to confirm it was this.

- ~~**Persistent sessions.**~~ Built (ADR-0042). The question it was waiting on —
  recipe written somewhere durable, or a live engine held open — is settled below, and
  the deciding argument was not effort.


- **The CTF's remaining modulations.** The 2026 challenge list is NBFM, WBFM, USB/LSB, CW,
  FHSS, OFDM, FSK, M17, AFSK1200, APRS, ADS-B, BBC (gr-bbc), the AOL handshake, CDMA,
  FLEX/POCSAG, LoRa and TEMPEST (gr-tempest). Covered and verified: AFSK1200/APRS, ADS-B,
  FLEX/POCSAG, CW, FSK, LoRa, M17, FHSS, OFDM, CDMA, BBC. Have a node but never tested against a real signal of that
  kind: NBFM, USB/LSB, WBFM — all three now have a synthetic signal to work against, and
  WBFM still has no de-emphasis, so broadcast audio will sound bright. Nothing at all: TEMPEST, the AOL handshake.
- **A real TEMPEST capture.** All three folds are built (ADR-0033, ADR-0034) and the
  raster reads a synthetic screen. What is untested is a genuine leak: unknown pixel
  clock, harmonic carrier, interlace, nothing synchronized. The likely shape is the
  gr-tempest adapter with its knobs exposed as parameters, which the strip can already
  draw — or a resolution search in the raster node, since it already scores candidate
  periods.
- ~~**The AM detector's post-detection filter is fixed at 40 µs.**~~ Built 2026-10-30: a
  `smoothing` setting (400, 100, 40, 10 µs or off), 40 by default, in both engines.
- ~~**The FM path has no de-emphasis.**~~ Built 2026-10-30, on Listen rather than the demod.
- ~~**Stereo and RDS are visible, not decoded.**~~ Answered: RDS by the `redsea`
  adapter, stereo by `core.stereo`. What is left of it is smaller and worth naming: the
  **AGC is still one gain across the pair**, which is right, but it is also still one
  *sink*, so there is no balance control and no way to solo a channel except by changing
  the view's `channel` pill, which changes the picture and not the sound.
- ~~**A node still has one input.**~~ Built (ADR-0038): `core.math` takes two, with the
  first as the primary that navigation follows. `children` is "what did I make from this"
  and `consumers` is "what reads this" — a merge is a consumer of its second input
  without being a child of it, which is what makes deleting a branch take a node nowhere
  below it. Cycles are refused where the input is chosen. Two branches of one signal
  subtract to 64 dB below either of them, which only happens if the shift is right and in
  the right direction.

  **The bug worth remembering:** reading the second input over a window ending at
  `tEnd + pad/rate` floors one input sample off, because `0.2502 × 480000` is
  `120095.99999999999`. At a decimation of four that is a quarter of an output sample —
  the read positioning was injecting the error the node exists to remove, and every test
  still passed, just at −25 dB instead of −64. Both inputs are read to the same `tEnd`
  now and the margin comes from asking for more samples.

  Not built: rate conversion inside a merge. Both inputs must be at the same rate and it
  says so, naming both — which makes setting two tuners to the same decimation a thing
  you do on purpose.
- ~~**The transparent stereo chain.**~~ Built and asserted
  (`web/test/drawn-stereo.test.mjs`). The tuner takes a demodulated stream directly, so
  three hand-drawn boxes on the composite give the sum, the pilot and the subcarrier;
  `core.math` squares the pilot to make the 38 kHz reference and takes the conjugate
  division by that reference; `core.real` comes back out, and a `core.gain` on each
  branch brings both to the same level so the matrix is a plain sum and difference.
  **48.8 dB of separation, against 40.7 dB for `core.stereo`.**

  A `core.analytic` node existed for about an hour and was removed by asking "which GNU
  Radio block is this": `freq_xlating_fir_filter_fcf` takes a float input, because a mixer
  does not need its input to be complex first. One node fewer, no transformer, and no
  image-rejection floor at the bottom of the band.

  **A measurement lesson, recorded because it cost two wrong numbers in two commit
  messages.** A branch decimated by eight reads eight times its own length from the
  source, so a 32768-sample window at 40 kS/s wanted 0.82 s of a 0.6 s capture and got the
  difference in zeros. Nothing failed — the assertions were ratios, and the zeros diluted
  both sides. It reported 85 dB where the honest answer is 49. Forty-nine is also the
  believable one: a good broadcast receiver manages thirty to fifty, and eighty-five
  should have been the tell.
- **The contextual menu is a wall, and clips.** Measured: 18 entries and 6 headings on
  `iq`, rendering 500 px tall — 69% of a 720 px laptop viewport — and 582 px with the
  adapters installed. `.ctx` is `overflow: hidden` with no scroll, so below about 590 px
  of viewport height rows are unreachable and nothing says so.
  [ADR-0039](../docs/adr/0039-the-menu-answers-the-gesture.md) decides the shape: two
  tiers with the fold in place, and what is in the first tier decided by *which gesture
  opened the menu* — which the code already knows, because `openMenu` has always taken the
  selection or null. **The tiering is still not built.**

  **The scroll is fixed.** Re-measured after the hiding below: the largest palette this
  can draw is 17 rows and 6 headings, 534 px, and opened 40 px from the bottom edge it ran
  44 px off screen at a 500 px-tall window and 154 px at 390 px — a phone held sideways.
  `.ctx` now has `max-height: calc(100vh - 1rem)` (the space the positioner has to place
  it in) with `overflow-y: auto` and a sticky search box, so it scrolls only when the list
  genuinely does not fit: at 600 px of viewport and above nothing changed.

  **Built already:** a decoder whose program is not on the box is not in the menu at all.
  18 entries on `iq` became 15 here, and 12 on `real`. `Identify` still names every one it
  could not try, which is where "what could this box do that it cannot" belongs. A
  decoder from *your* pack is the exception and stays, because you wrote that manifest
  expecting it to run. And `M4` means M4 again — it had been shared with "not installed",
  so a machine without rtl_433 was told rtl_433 arrives in a future milestone.

  **A correction worth keeping:** the greyed-row rule was never in ADR-0013. It lived in
  three documentation pages describing a behaviour nobody argued for. The one place it
  *was* argued — `server/README.md`, about radio drivers — makes a good case that turns on
  the surface: a short explicit list of eight radios you are deliberately browsing is not
  an eighteen-row menu opened over the signal by a gesture. The radio picker keeps its
  behaviour.

  The part worth remembering from writing it: **ADR-0017 derives values, not intentions.**
  Ranking the menu by what the signal looks like is the obvious next thought and it is
  wrong — a deviation has a correct answer in the samples, and "what do you want to do
  with this" does not. A guess at intent with an evidence line under it would be the first
  dishonest number in the product.
- **Nothing carries audio back into the graph**, which bites RDS too: `redsea --feed-through`
  echoes the composite while it decodes, and there is nowhere for that to go. Same gap
  as M17's decoded voice, listed below.
- **The baseband view does not label the subcarriers.** 19, 38 and 57 kHz are facts about
  broadcast FM, not about `real`, so they are not baked into a generic view — the same
  argument that keeps a bundled WBFM demod out of the palette. If markers are wanted they
  belong to something that knows what it is looking at, in the shape `scene.SIGNALS`
  already uses on the IQ spectrum.
- **An adapter cannot hand audio back to the graph.** M17 decodes voice and the node
  throws it away, saying how much there was. Every decoder that produces audio rather than
  records — M17, and anything vocoded — is half-connected until this exists. It wants an
  adapter whose `out` is `real` or `audio`, samples read back off stdout, and a rate
  declared the way `wants` declares the input rate.
- ~~**CDMA is unscoped.**~~ Answered: a standard spreading code, not GPS. Built as
  `core.despread` with a generated code library (ADR-0035) — the code is searched the way
  the framer searches the CRC catalog, and the search reports what it declined to try.
  What is **not** built, and is the honest limit: the chip timing is estimated before any
  despreading and so has none of the processing gain behind it, which means this works on
  a signal you can see and not on one under the noise. Below about 0 dB per chip the
  timing goes first and everything follows; the suite records the measured limit as an
  assertion. Fixing it means a joint acquisition search over code, timing and frequency
  together, which is a different and much larger machine.
- **`Identify` runs adapters, not the tool's own nodes.** So a spread signal comes back
  as "nothing decoded this" — true of every decoder it tried, and not the whole story,
  because `Despread (DSSS)` would have read it. Same for the hop map, the OFDM grid and
  the raster. `identify.js` plans over the adapter table; making it plan over native
  analyzers as well is a real feature and a structural change, not a line.
- **A spread signal that is spread twice.** IS-95 puts Walsh on top of a PN sequence, and
  that is why Walsh is in the catalog and out of the sweep: a Walsh row repeated is
  another Walsh row, so there is no measurement that separates them without already
  knowing where the code starts. Two despreaders in series would do it and nothing stops
  you chaining them today — except that the second one's input is bytes, not IQ. A real
  answer is a despreader whose output can be chips.

- **SoapySDR, for the long tail of hardware.** The `rx_sdr` process driver already
  covers whatever SoapySDR knows about, so this is not a coverage gap — it is the same
  question the Pluto answered, one level up, and the answer is probably different.
  SoapySDR is a C++ plugin host with no wire protocol, so "native" there would mean a
  binding rather than a socket, and a binding is exactly the dependency this project
  keeps declining. The likely shape: native drivers where a board has a protocol worth
  speaking (anything AD936x now is), and `rx_sdr` for everything else. Worth revisiting
  when a board turns up that `rx_sdr` handles badly.

## The tuner's output grid, as fixed

The root cause under the symbol-grid bug, found by chasing the last of it: the tuner's
output samples were anchored to the read rather than to the capture.
`xlateFilterDecimate` takes every `decim`-th sample counting from the start of what it is
handed, and that start was `Math.floor(tEnd * parentRate) - need` — whose remainder
modulo `decim` moves with `tEnd`. A read ending between two output samples therefore came
back on a different grid, shifted by up to `(decim - 1) / decim` of an output sample.

It is invisible until something cares about a fraction of a sample, which is why it
survived this long. On the M17 slot a 9 kHz selection decimates by 42 into 2.48 samples
per symbol: worst case 0.39 of a symbol, and the symbols a `core.symbols` node handed
over were a fifth of full scale from the ones a direct fit gave for the same seconds —
0 records against 10. The same signal at 24 kHz decimates by 16 into 6.5 samples a
symbol, worst case 0.14, and the two paths agreed to the bit.

Fixed by anchoring output sample `k` to input sample `k * decim` whatever window is
asking. Everything else about the window is unchanged, including the tuner being late by
half its filter. After: every fit window over the slot decodes 95 records where it used
to give 0–96 depending on where the fit landed, and the phases cluster at 2.39–2.48
instead of scattering across 1.46–2.31.

**This is also why the per-block symbol fit now looks like belt and braces.** With the
tuner fixed, one grid for a whole capture would probably have worked on this capture.
Keeping the blocks anyway: a real signal can drift where a synthesized one does not, and
a block is the unit the streamed decode is built on. It costs a fit per ten seconds.

**A reasoning error worth keeping.** The float round trip in `_readSymbols`' sample index
was dismissed earlier on the grounds that 31250 S/s — which worked — had *more* of those
errors than 11904.76, which failed. That compared how often the error happened instead of
what it cost, and one sample is 0.15 of a symbol at sps 6.51 against 0.40 at sps 2.48.
The conclusion happened to be right (the round trip is exact at both rates, measured),
but the argument was not, and the same "it cannot be that, the working case has more of
it" shape is what nearly hid the real bug.

## Decoding as it plays, as built

**Superseded for the decoders that stream (2026-10-07, ADR-0013).** multimon-ng, rtl_433,
dump1090 and direwolf are no longer fed five-second blocks while playing: the session keeps one
process per decoder node and feeds it up to the playhead (`decodeTo`), because a block boundary
cut a Morse character every fifth second and the signal-ID flag never read cleanly. What follows
still describes the decoders that stay jobs (redsea, whisper, HD Radio, M17, minimodem, LoRa).

A decoder used to answer once, for the whole capture, when it finished. On a 90 s file
that is a long wait for a packet that happened at eleven seconds. Now, while the Events
pane is open and the clock is running, each five-second block of capture is decoded as
the playhead finishes crossing it and its records are appended, each tagged with the
block it came from.

Blocks rather than a sliding window, and the reasons are the same ones that fixed the
symbol grid: they are disjoint so nothing needs de-duplicating, fixed so the same seconds
always decode the same way, and five divides the sync's ten-second fit blocks so a
decoding block never needs a grid that is not already measured. One at a time — an
external decoder is a process, and starting a second before the first answers is how a
slow decoder becomes a queue of them.

A whole-capture run and a streamed one do not fight: opening the pane while paused runs
the capture, opening it while playing streams, and `Run again` clears both. The header
says `8 of 18 blocks of 5 s`, so an empty list is readable — "nothing yet" and "nothing
in the forty seconds looked at so far" are different claims. It also reports the slowest
block and how far behind the playhead it is, because whether this keeps up is a real
question: measured on the M17 slot, blocks that also pay for a grid fit took 6.8 s to
cover 5 s, and the ones after 0.1 s.

## The speaker on the transport, as built

Listening used to cost a node: out to the menu, add `Listen`, land on its own tab, come
back. The block still exists and is still on the graph — a sink is a node (ADR-0027) and
hiding it would make the flowgraph a lie — but the speaker beside the loop button creates
it, and clicking does not move you off the tab you are on. Muting takes the voice out of
the mixer and leaves the block, because "not right now" and "I am done with this channel"
are different statements and the ✕ already means the second one. The button is hidden
when what is in front of you is not audio, and standing on the `Listen` tab itself means
the same thing as standing on its source.

Measured, because a button on that bar is not free: at 1440 it costs the scrub track
nothing, but at 430 it took the track from 112px to 76px and at 390 from 77px to 44px —
two seconds a pixel on a 90 s capture. Below 560px the track now gets its own row, which
puts it at 326px at phone width, better than the 77px it had before the speaker existed.
The pill is 64px tall there instead of 40px; that is the trade, and a usable scrubber is
worth 24px.

## Slowing the audio down, as built

`0.5×` and `0.25×` on the transport, beside the clock. Slowing a recording down is the
oldest trick in listening to radio — a weak voice through noise, or fast Morse, is
legible at half speed when it is not at full — and halving is the step the ear hears,
because each one is an octave down.

It is on the **clock**, not on the speaker. Everything here follows the clock: the
waterfall, the playhead, the decoders reading blocks as the capture plays. Audio that
slowed down on its own would drift away from the picture of it and then fight the
mixer's own drift resynchronizer. So `Graph.speed` scales the tick and the mixer sets
`playbackRate` on each chunk to match — `playbackRate` rather than a lower buffer sample
rate, because a browser refuses a buffer below 3 kHz and a quarter-speed 8 kHz channel is
under that. The pitch comes down with the speed, which is the point rather than a side
effect: a pitch-preserving stretch would throw away the thing being listened for.

Measured in a browser: 60 ms of wall clock advances the playhead 60.0 / 30.0 / 15.0 ms.
The control is a readout you click rather than another icon — the transport is fixed-size
buttons and one elastic track, so an icon costs the track about 36px on a phone. Below
400px the gaps tighten, because with the speaker *and* the speed the buttons wrapped to a
third row and the pill went from 64px tall to 94px at 360 wide; it is 65px at every
narrow width now.

## Speech recognition, as built (decode unexercised here)

`ext.whisper`: `real` audio in, `events` out, so a transcript rides the streamed decode
and appears as the capture plays. whisper.cpp, CPU only, built in `Dockerfile.full` with
`ggml-base.en.bin`.

**Its failure mode is being convincing, and that is the whole design problem.** Every
other program in the table either decodes a frame or does not — a CRC agrees or it does
not. Whisper always produces fluent, well-punctuated English, including from silence,
where "Thank you." and "Thanks for watching!" are its two famous inventions. So three of
its own gates are raised from their defaults (`-nth 0.3`, `-lpt -0.7`, `-sns`), the
temperature is pinned at 0 so the same samples answer the same way, the per-token
probabilities come back as the evidence for each record, and anything under the
confidence floor is marked `suspect` the way a failed CRC is — shown, not withheld, and
not allowed to be the headline.

**PocketSphinx was measured first and rejected.** It is in the Ubuntu archive *with* its
model, so it needed no download at all. On real broadcast speech it returned `have a hand
fed is you too soon to use it to the punches`; on synthesized speech it turned "control
this is dispatch requesting your position over" into `to truly is the new trick where the
a as the shoot old law`. A general language model emits fluent word salad; the only
question is whether it is fluent enough to fool you.

**What is not verified.** The weights live on huggingface.co, which this environment's
proxy denies by policy, so the decode has never been run here. What *is* verified: the
flags are real (`whisper-cli -m /nonexistent -f - -ojf -of - -nt` was run and fails only
on the missing model), the JSON shape is read out of whisper.cpp's own `output_json`
rather than guessed, and nine tests cover the parse, the confidence rules and the command
line. The gap is closed where it can be: `Dockerfile.full` pipes a synthesized WAV
through the real binary and the real model at build time and fails the image unless a
`transcription` array comes back — so the three things most likely to break silently (a
WAV on stdin via `-f -`, the model path, JSON on stdout via `-of -`) cannot ship broken.
`conformance.test.mjs` lists it under `NO_FIXTURE` with that reason.

## The dB range, as fixed

**The control closed itself when you used it.** The strip re-renders on every parameter
change, which rebuilds its pills, so an open popover has to be re-anchored afterwards —
and that looked up the pill belonging to the control. A *folded* control has no pill; it
lives behind its group's `more` chip. So the lookup found nothing and closed the popover.
`min` and `max` fold at every width anybody uses, so adjusting either one closed the
control doing the adjusting: the slider vanished the moment it moved.

Re-anchoring now falls back to the group chip. It deliberately does **not** rebuild the
popover: re-running `openPop` would replace the range input under the pointer, and a
native drag does not survive its element being swapped — the popover would stay on screen
and stop following the mouse, which looks like the control working and is worse. Four
tests drive the method against stub elements; two of them fail against the old version.

**Autoscale was there and unreachable.** `dbAuto` has existed since the beginning, on the
`min` and `max` controls — behind the fold chip, then a control, then a button inside it.
Double-clicking the colorbar now does it, which is the thing you have just dragged the
range out of shape with, and the bar's tooltip says so. Snapped rather than eased: easing
is right when the range is following a signal that is changing, and wrong as the answer
to somebody asking for it now.

**Inferno is the default colormap**, and now in one place. Both it and Viridis are
perceptually uniform and colorblind-safe, so that does not separate them; Inferno's dark
end is nearly black, so an empty waterfall reads as empty and a weak carrier is the first
thing that is not, where Viridis starts on a purple floor a faint signal has to
out-shout.

"The default colormap" was a literal in five places — three fallbacks in `colormap.js`,
the waterfall's own constructor, and the viewport defaults — and the first pass at this
changed one of them. The waterfall was still *built* Viridis and only became Inferno when
something happened to set it afterwards. There is one exported `DEFAULT_COLORMAP` now,
every fallback reaches for it, and it leads the picker's list, since the order of that
list is `Object.keys` on the table.

## Operator flowgraphs: built, and two holes closed

Asked whether GNU Radio plugin capability still needed building. It does not — ADR-0032
made a flowgraph an adapter and ADR-0026's packs let an operator supply one
(`SDRFLEX_ADAPTERS`, a directory with `adapter.json` and a `.py` beside it). What was
missing was that nobody had ever *run* one: the tests checked that a manifest compiles
and that its flowgraph path resolves, and both holes below lived in the seam between the
validator and `convert`, where a compile-time check cannot see them.

- **`f32` was convertible and rejected.** So an operator could not write a pack that
  reads one float per symbol — which is exactly what the M17 packet decoder that ships
  here does. A pack for it would have been refused with "not one of cu8, cs8, cs16,
  cf32, s16".
- **`cs8` was accepted and unimplemented.** Such a pack passed validation at startup and
  threw `no conversion to cs8` at the first click. Validating a pack at startup exists to
  stop exactly that, so this was the worse of the two. `cs8` is now implemented rather
  than dropped, since it is a real format a real radio produces.

Both came from `adapterdir.js` keeping its own copy of the format list. There is now one
exported list and a test asserting every entry can actually be produced and that every
shipped adapter asks for one of them.

The end-to-end test needs no GNU Radio, which is the point of ADR-0032: a flowgraph is a
program that reads samples and prints JSON, and a short Python script satisfies that
contract exactly. So the operator-facing path is now exercised on any machine with a
python3 rather than only on one with a full GNU Radio install.

## The hosted client

**It needs nothing ported.** `web/` is static ES modules with no build step, and the
client falls back to its in-tab engine when no websocket answers — so whatever is on the
deployed branch *is* the hosted version. Checked the way Pages actually serves it (a dumb
file server with no `/ws`, and no `?engine=mock`): it comes up in 0.8 s, Inferno is the
default, the speaker and the playback speed work, autoscale works, and `Identify`
correctly reports that it has nothing to run.

So everything client-side from the last two sessions is already there once the branch is
right: the symbol-grid and tuner-grid fixes, the reload recipe, the menu hotkeys, the
speaker, half and quarter speed, the dB popover fix, autoscale and Inferno.

What it cannot have is anything that runs as a process — the external decoders, a radio,
the capture library, and the streamed decode that drives them. That is not a gap to close;
it is what the two deployments are for.

**Deployed by Actions, on every push to `main` that touches `web/`.** The trigger used
to name `claude/sdr-flex-toolkit-planning-c4ghl1` — trunk by accident until `main` took
over, and unmoved since — which is a site that silently stops updating, the same shape as
the container that ran for 37 hours.

`web/` is the site root in this mode, so the app is at `/sdr-flex/` and **an old bookmark
to `/sdr-flex/web/` will 404**; the repository's root `index.html`, which redirects there
for the branch-serving mode, is not published at all. Checked before switching: everything
under `web/` refers to itself relatively, nothing there starts with an underscore, and the
websocket resolves to `wss://<host>/ws`, which closes without opening — the client reads
that as no engine and falls back to the in-tab one in about half a second rather than
waiting out a timeout.

## The network sink, as built

ADR-0027 named it three years of commits ago — "the audio sink, and later the file
writer, the network sink, the recorder" — so this implements a decision rather than
making one. `core.stream` on any node sends that node's output to a UDP port, GQRX's
defaults: 48 kHz s16 mono on 7355, which is what the tools that eat GQRX's audio expect.

**Why a sink and not another adapter.** An adapter is a *function*: reads a span, prints
records, exits, and the records come back with timestamps, a pane, `Identify` and a
golden capture. Some programs are *destinations* — a ground station drawing a drone's
flight is not a `parse()` anybody wants to write, its map is the point. Nothing comes
back, which is the trade, and it is why decoders worth parsing stay adapters.

Client-driven, one chunk per tick, exactly like the audio mixer and for the same reason:
the clock is the client's (ADR-0029), and a server-side send loop would be a second clock
disagreeing with the first. So a pinned clip streams the clip, and slowing the transport
slows what goes out.

**A measurement that decided a constant.** Nothing paces datagrams within a chunk —
`send` queues and returns, so a sink cannot stall the read loop for something that may
not be listening — so a chunk has to fit what a socket takes at once. On loopback, the
most forgiving path there is: 64 kB in one burst arrives whole, 96 kB loses 4 datagrams,
128 kB loses 36. The receiving buffer saturates a little over ninety. A quarter second of
48 kHz s16 is 24 kB, about 2.5x of headroom, and the loss when it comes is silent — which
is why the margin is not thinner. Found by a test that failed at 96 kB before the number
was chosen.

**The trap worth knowing**: in a container `127.0.0.1` is the container, and nothing on
your machine is listening there. `server/README.md` says so.

## HD Radio, as built (decode unexercised here)

`ext.nrsc5`: IQ in, events out. An NRSC-5 station carries more than audio — a station
name, the title and artist of what is playing, and through Advanced Application Services
*files*, which is a whole channel of content no amount of listening reveals. It reports
its own MER per sideband and a bit error rate, which ride every record as the evidence
for it (ADR-0017).

Its own receiver rather than gr-nrsc5: what this needs is the receiving half, and that is
a self-contained C program. gr-nrsc5 is the transmitter side and drags in a patched
fdk-aac to encode audio nothing here encodes.

**Read out of its source rather than guessed**, which is what the M17 `-h` line taught.
`-r -` reads stdin (`main.c:1060`). With `-r` set it wants the program number as its
*only* positional argument, not a frequency as well (`main.c:926` counts
`optind + (!input_name + 1)`) — passing both is a usage error and no decode at all. Its
logger writes to stderr with a wall-clock `HH:MM:SS` prefix, which is when the decode ran
rather than a time in the signal, so it comes off.

**What is verified**: eight tests over the parse, and the adapter run end to end against
the real binary — converting to cs16 at 744.2 kS/s, feeding stdin, coming back in 0.4 s
with the honest "never synchronized" note. **What is not**: a successful decode.
Synthesizing NRSC-5 needs gr-nrsc5 and argilo's patched fdk-aac, and building a
transmitter to test a receiver is a bigger dependency than the fixture is worth here.
`NO_FIXTURE` says so.

One thing the image would have shipped broken: nrsc5 links `libao` and `libfftw3f`, and a
binary copied out of the build stage does not bring its shared libraries. The runtime
stage now installs both, and the verification line runs noise through the real binary on
stdin so a rejected argument list fails the build rather than the first click.

## TEMPEST, as built — the raster against a real leak

The node existed; it could not read a real one. Tried against a 0.667 s synthetic capture
of a monitor's HDMI leak at 20 MS/s (640×480@59.94, pixel clock 25.175 MHz +3 ppm,
harmonic 11, 800×525 raster → **635.55 samples a line**, 525 lines, 40 frames). The
capture is not in the repository and is not going in it: a TEMPEST capture is a picture of
a screen. It lives in the scratchpad.

The first run returned a picture two lines wide with no frame found, in **86 seconds**.
Four things were wrong and each was measured before it was changed.

**The autocorrelation was done by hand.** One multiply-add per sample per lag, forty
thousand lags, half a million samples: 86 s. Through the FFT — power spectrum, transform
again — it is 1.1 s and agrees to four decimal places at every lag checked. The transform
runs forward twice rather than forward-then-inverse, because the power spectrum is real
and non-negative so its transform is real and even; reversal does not matter and the scale
cancels. `dsp.autocorrelate`.

**The folded pixel clock beat the picture.** 25.175 MHz sampled at 20 MS/s lands at
5.175 MHz — 3.86 samples a cycle — and the envelope correlates with *that* at 0.71 against
0.37 with its own line structure. So the line came out 1271.03 samples, exactly twice the
truth, and the frame search settled on two lines. Averaging the signal over a quarter of
the shortest line the search will consider removes it: 635.67, and a 525-line frame.
Measured across windows: 10 still fails, 16 is marginal, 20 and up are solid.

**A parabola through one correlation peak is not precise enough.** 635.67 against 635.55
is 180 ppm — 60 samples of shear from the top of a frame to the bottom. Taking the line
period back *out* of the frame lag, which is 525 lines away, gives 635.5489: **2 ppm**,
and less than one sample of shear across the frame. Same peak, measured from 525 times
further away.

**And the frames walk.** Nine samples from the first to the fortieth, because the
monitor's clock is not the radio's. A 4096-row cap meant only seven frames were being
averaged; lifting it to use all forty made the picture *smoother and blurrier*, and the
half-against-half measure used to check it said 0.85 against 0.51 — it could not see the
smear, because both halves were smeared the same way. Measuring horizontal detail instead
showed it plainly: forty frames stacked blind are **ninety times** less sharp than forty
aligned, and worse than seven on their own.

So each frame is now aligned against the stack before being added — and then the synthetic
fixture built to pin that down showed the opposite, because its folded harmonic lands near
two samples a cycle and the column correlation used to measure alignment has a peak every
two samples. Both results are real. The node builds the stack both ways and keeps the
sharper, which is **ADR-0041**.

Result: the screen reads, with its text legible, in about 5 s end to end through
`core.raster` with nothing told to it.

**`fixtures/tempest-leak`** (193 kB, synthesized) is the regression test: a fractional
number of samples a line, a pixel-clock harmonic folded into the passband, and frames that
walk and jitter. `mod.rasterLeak` generates it. Every one of the four fixes was checked to
fail against the code that came before it. `fixtures/tempest-raster` stays as the clean
case and its README now points next door rather than claiming the hard case is untested.

**What is still not claimed.** A harmonic that folds to within roughly twenty times the
line rate is not separable by smoothing and will still win — at that point it is
indistinguishable from the line's own twentieth harmonic. Interlace is not handled. A
moving picture has no frame to average and the node says so rather than smearing three
pictures together.

**Two of my own measurements were worthless and were replaced.** Half-against-half
agreement rewarded smoothness and picked the wrong branch. And smoothing the
autocorrelation inside the frame search — the obvious next idea — was tried across four
widths and made every case worse; it is not in the code.

## Persistent sessions, as built

Asked for as "Todo: persistent sessions" and then "Tempest and then persistent". A graph
already survived a reload as a *recipe* — `resume.js`, one `localStorage` slot,
overwritten every three seconds. What it did not have was a name. Close the tab for good
and come back on Tuesday and there is nothing to come back to.

**The open question was recipe-versus-live-engine, and it is not close.** Holding a
session open on the server loses on the first argument and three more behind it:

- **This tool runs with no server at all** — `index.html` off a disk, the hosted copy,
  `?engine=mock`. A session living in a server process is a feature the primary
  deployment cannot have.
- It inverts ADR-0029. A held session holds a playhead, and the client owns the clock.
- It stores derived values, which ADR-0017 exists to prevent. A recipe re-derives them
  with fresh evidence; a held engine brings back a measurement of a capture that may
  have been replaced.
- Lifetimes, eviction, a memory budget, two clients on one session — all of it to avoid
  re-running a chain that rebuilds in under a second.

What a live session would genuinely buy is a long decode you do not want to repeat.
Nothing here is one. Written up as **ADR-0042**.

**So: the same recipe, named, in a place that is not one slot.** `web/src/sessions.js`
adds no new description of a graph — it is a record (`{id, name, at, nodes, source,
recipe}`), two stores with one shape, and a replay that is `resume.replay`.

- **With a box**, sessions are `.json` files in `.sessions` *inside the capture
  directory*. That is the directory somebody mounted; a sessions directory beside the
  source tree is one inside the image, and the first `--build` after a week's work would
  delete the thing the feature exists to keep. Asserted that the library's scan cannot
  see it.
- **Without one**, they are in the browser. Same JSON, so moving between the two is a
  copy rather than a conversion, and `curl host:8722/sessions/<id>` is a backup.
- **Over HTTP, not the socket.** The socket's dispatch table is deliberately the calls
  `MockEngine` already had — the whole point of that exercise, and only meaningful if the
  calls do not grow to make it true. A session is a document; it goes where `/version`
  goes.
- **`hello` says whether the box keeps them** rather than the client probing. A probe
  cannot tell "no session directory" from "not a box": on a static host `GET /sessions`
  answers with a 404 *page*.
- **Nothing autosaves under a name.** No undo here, and a session that wrote itself down
  continuously would eventually overwrite what you meant to keep with what you were
  about to abandon. The name wears an asterisk when the graph has moved. The
  three-second slot stays, doing the job it was built for.
- **A live radio is refused with a reason.** `canReplay` already declined to restore one;
  this declines at save time, where somebody can still do something about it.

**The server now writes on a client's behalf for the first time**, which with no
authentication in front of it is worth bounding out loud: one `.json` per id in one
directory, ids matched against `[a-z0-9-]` *on the server* and not merely generated
safely on the client, writes through a rename so a full disk cannot leave a truncated
session where a whole one was, and a body over a megabyte refused before it is read.

**Found by smoke-testing rather than by the suite, which is the note worth keeping.**
Twenty-one tests passed against a server that kept no sessions at all. They each built a
server by naming a few options; `start()` hands over `CONFIG` whole, and `CONFIG` carried
an explicit `sessionDir: null` — which is a different thing from leaving the key out, and
took the destructuring default away. Four `curl` calls against the real binary found it in
a minute. There is now a test that constructs the server the way `start` does.

**One UI change went with it.** The strip's text control committed on every keystroke,
which is right for a sync word — each character narrows the framing and you watch it
happen — and wrong for a name: typing "work" saved four times and called it "wor" on the
way. `commit: 'enter'` holds the draft until the popover closes, and clears it before
committing, because committing re-renders and a draft that survives that renames twice.

**Not verified here.** There is no browser in this environment and the Playwright suites
are not in this checkout, so the click path — the `session` box, the `saved sessions…`
menu — is exercised only as far as its parts. The stores, the routes, the id safety and
the replay round trip are tested; the wiring between the strip and those is not.

## Identify, as fixed — it had gone missing on the hosted copy

Reported: "I was looking at the new web version, and it's working very well. Where did the
'identify' capability go?" It had not gone anywhere; it had never been drawn there. Three
separate faults, found while answering:

**The button required an installed adapter.** `canIdentify` returned false unless some
adapter was `available`, and adapters are processes the box owns (ADR-0013) — `MockEngine`
never sets `this.adapters` at all. No box, no adapters, no button. **A button that is not
drawn cannot say why it is not there**, which is the one thing ADR-0031 asks of this
feature. The panel now opens on any `iq`, `real` or `bytes` node and says **"no decoders
available"** when it has none.

**The doc claimed the fix that was not there.** The Pages workflow comment said
"`Identify` knows this and says so rather than offering a decoder that cannot run." It did
not. Written last session, by me, about behavior that did not exist. Corrected in place.

**The one decoder that could have run there was never loaded.** `web/plugins/bbc.js` is
deployed to the site and executes entirely in the tab (ADR-0029), but `loadPlugins` only
fetched plugins when a *server* advertised a plugin directory. A static host cannot list a
directory, so there is now `web/plugins/index.json` naming them and `plugins.loadSite()`
fetching it. The drift this invites is silent — add a decoder, it works on a box because
the box scans, and is simply absent from the hosted copy — so a test asserts the manifest
and the directory agree, and it was checked to fail when they do not.

**And Identify could not have run it anyway.** `identifyPlan` only ever saw
`engine.adapters`. Plugins are now planned too, marked `plugin: true`, and skipped *with a
reason* when they take a different kind rather than being left out of the report. Two
things fell out of doing it:

- **The plugin half runs in the client, always.** A plugin is a file dropped on this
  window; on a box the server has never seen it. So `app.openIdentify` builds one plan and
  hands each half to whoever can run it, and calls `engine.identify` only when there are
  adapter candidates — asking an engine to identify a byte stream answers "nothing to
  identify on a bytes stream", which is true of the engine and false of the report.
- **Identify now works on a `bytes` node**, which is where a plugin reads. That is the
  only kind this tool can identify with no box at all. `runPlugin` has always been
  bytes-only regardless of what a manifest declares, so this is the honest scope rather
  than the advertised one.

`MIN_DECODE_CHARS` and `textLength` moved from `engine.js` into `identify.js`, because a
plugin row and an adapter row sit in the same sorted list and a threshold that differed
between them would rank rows by which code path produced them.

**Not verified here.** No browser in this environment and the Playwright suites are not in
this checkout, so the button appearing and the panel filling are tested only as far as
their parts: the planner, the runner, the loader, and the engine's message. The click path
is not.

## Plugins are fed what they declare, as built

Asked as "what's the difference between plugin and decoder?", which turned into a real
finding. The vocabulary answer: **adapter** is the subprocess kind (`server/adapters.js`,
ADR-0013), **plugin** in the code means the JS kind (`web/src/plugins.js`), and
**decoder** is a *category* in `docs/04-plugins.md` — while ADR-0028 says all of them are
plugins and the category is defined by the stream types it sits between. The code had
drifted back into the conflation ADR-0028 was written to end.

**And the decision had only ever been half-implemented.** The manifest declared `in`, the
palette filtered on it, `Identify` planned on it — and `runPlugin` fetched bytes whatever
it said. A plugin declaring `real` was offered in the menu, built a node, and then
reported "nothing upstream has produced bytes yet". Invisible, because the only plugin
that existed read bytes.

**The "just convert it in the plugin" option did not exist.** The bytes a plugin received
are the *output of a slicer*, several nodes downstream of the audio — not a serialized
form of it. There was never a buffer to reinterpret, so the choice was never
engine-converts versus plugin-converts; it was fed versus cannot run. Worth writing down
because it looked like a genuine fence for a while.

Built:

- **`Graph.pluginFeed(nodeId, at, span)`** — reads the node's output by its kind:
  `readSpan` for `iq`/`real`, `sliceBytes` for `bytes`. On `Graph` rather than in either
  engine, because `Identify` runs the plugin half in the client (ADR-0029) whichever
  engine is behind it. Whole span or the pinned clip, the same rule an adapter gets.
- **`decode(data, params, info)`** — a third argument carrying `{kind, sampleRate,
  centerHz, count, t0, t1}`. Backward compatible; the two-argument plugins still work.
  Anything on samples needs the rate, and a decoder that assumed 8 kHz and was handed 48
  would report every digit as a different one.
- **`out` bounded where `in` was widened.** A manifest declaring `out: 'real'` is
  declaring itself a stage, and everything downstream would read it through `readSpan`,
  cached, on the engine's clock — nothing routes a read through a JS function, so that
  node would build, appear in the menu and produce nothing. Refused at load, with the
  reason. The general block is a different piece of work.
- **`Identify` passes its own bounded window** to the plugin half. A plugin runs
  *synchronously in the tab*; handed a hundred seconds it would lock the window, and the
  report would be claiming something about a span it never read.
- **`web/plugins/dtmf.js`** — the second shipped plugin, and the first that reads `real`,
  so the path has a test that is not hypothetical. Eight Goertzel filters on a 12 ms grid.
  All sixteen digits at 8/22.05/44.1/48 kHz; rejects noise, a single tone, and a sweep
  through the band; decodes at −12 dB wideband SNR (unsurprising — eight narrow filters
  is about 25 dB of processing gain — but measured, and the number to argue with if it
  regresses).

**One thing measured and corrected on the way.** A 36 ms tone passed a 40 ms floor,
because `round(40/12)` happens to be 3. The fix was not to round differently — a tone is
only seen on the block grid, so a real 40 ms tone measures as 36 or 48 depending on where
it starts, and requiring the larger count would reject a legal tone on alignment alone.
The rule is now stated: keep it if it *could* have been long enough, and report the
measured length so the doubt is visible.

**The test suite found one of my own errors too.** The graph test encoded its `cu8`
fixture as though zero were byte zero, ignoring the 127.5 offset — so the "envelope" came
back centred on zero, the detector rectified it, and nothing decoded. Written out
longhand in the test now rather than folded into a constant.

**Not verified here.** No browser, so the palette offering a `real` plugin and the panel
filling are tested through the engine and the planner rather than by clicking.

## Open, needs a decision

- **For a Pluto on a Windows machine, the shortest path is running the server on
  Windows** — the Pluto is a network device on `192.168.2.1`, and Windows is already
  the machine that can reach it. WSL sits behind its own NAT and needs a port forward
  (or usbipd) first; mirrored networking also works but changes networking for every
  distro on the machine and is not worth reaching for. Written up in
  `server/README.md`.
- **The image has never been built.** There is no Docker daemon in the environment this
  was written in, so `Dockerfile`, `Dockerfile.radio`, `Dockerfile.decoders` and
  `docker-compose.yml` are unverified. The runtime they describe was verified by running
  the server with the same environment variables and capture directory, and the five
  decoder package names were verified on Ubuntu 24.04 (all five installed and driven).
  First thing to try on a real box.
- **`Dockerfile.decoders` is the image for working on recordings** — the five external
  decoders and no radio programs. `Dockerfile.radio` now carries both, because a radio
  with nothing to decode what it hears is half a tool.
- ~~History rewrite.~~ **Decided 2026-10-18: leave it.** A commit in pushed history
  contains a symlink target naming a private repository path; it stays.
- ~~Challenge names~~ in code comments and one test fixture. **Decided 2026-10-18: they
  stay.** The CTF has been played, so there is nothing left to spoil.
- **The `view` group label** on the parameter bar may want a more generic name, since
  its contents change with context.
- **Where a decoder's records are shown (asked 2026-10-07, not yet answered).** Can a person
  choose between a decoder's records as a third pane beside spectrum and time, and the Events
  tab of its own it has now? 2026-10-18: no better idea, and a pane feels like clutter.
  Proposed instead: a marker on the waterfall at each record's time and frequency, its
  text on hover, a click going to the row in Events. Not decided.

## The chrome was too tall (measured 2026-09-18, built 2026-09-27)

Reported: "the bottom pills are stacked and are different sizes, there's lots of wasted
space around them. Same with the top bar — a ton of wasted space up and to the right."

Measured in Chromium with a tuner and an FM demod on screen, which is the shallowest
chain anybody actually has:

| | 1440 x 900 | 1280 x 720 |
|---|---|---|
| crumb row | 38 px, **8% covered**, 1214 px of nothing to the right of it | 38 px, 9% |
| tab row | 30 px, 18% covered, all of it in the first 240 px | 30 px, 20% |
| dock | 105 px: a 588 px transport pill above a 552 px strip pill, both centred | 105 px |
| **total chrome** | **173 px = 19% of the window** | **173 px = 24%** |

So both halves of the report are right, and the "different sizes" is literal. One thing
in the report is not: the 2 px the two strip groups sit apart is not a misalignment. The
strip shares a baseline across its groups on purpose, and the two group *boxes* round to
26 and 28 px around it. The only real problem at the bottom is that there are two pills.

**A prototype was built and thrown away**, deliberately, because the decision is the
user's and a half-agreed layout in the tree is worse than none. What it did, and what it
measured, so it does not have to be rediscovered:

- **One top row.** The tabs become a run inside `.topbar` — no background, no border of
  their own — with `flex:1 1 20rem` and the whole row `flex-wrap:wrap`. That basis is the
  entire responsive story: below it the tabs take a line of their own, which is today's
  layout, so a phone degrades to what it already has.
- **One bottom bar.** A `.deck` pill holds the transport and the strip as two runs with
  the same hairline the strip already puts between its own groups; the strip loses its
  own border, shadow and blur. `flex-wrap` again, and the rule hides under 860 px because
  a vertical rule between two stacked runs points the wrong way.
- Chrome came to **92 px (10%) at 1440**, 157 px at 430. A full-width variant — square,
  no shadow, spanning the window like the axis — came to **74 px (8%)** and 139 px, and
  buys noticeably more room for cells before the fold, at the cost of reading like a
  status bar rather than a floating control (docs/08: "chrome sits beside the signal").

Parked at the user's request to keep working on function. The open question is which of
those two the bar should be, or a third thing; the measurements above are the input to
that, and nothing else is blocked on it.

### Unparked, 2026-09-27 — and the same numbers found twice

Picked up again without knowing this section existed, from the same report, and
re-derived it from scratch: **174 px, 19% at 1440x900 and 25% at 1024x700**, against the
173 px / 19% / 24% above. Two independent measurements of the same screen agreeing to a
pixel is worth more than either of them alone, so the number is not in doubt.

**This time it is built rather than thrown away** — at the user's word, "ok, let's port
it — start with the layout". The top row went in as this section describes: the tabs are
a run inside the path row with no background or border of their own.

What the earlier prototype got right and the port did not, at first: *"the only real
problem at the bottom is that there are two pills."* The first port put the transport and
the strip side by side as **two** pills and called it done, which halves the height and
leaves the thing actually complained about. Corrected to one pill holding two runs,
separated by the same hairline the strip already puts between its own groups.

**Still open, and still the user's:** floating pill at ~90 px versus the full-width
square variant at **74 px (8%)**. Nothing is blocked on it; the floating one is in the
tree because it is the smaller change from what was there, not because it won.

### What went in

Merged to `main`. Verified against the real server as well as the mock, which is where
`hasLibrary` and `hasRadios` are true and the source popover grows its other two
entries — a path the in-tab engine never takes.

- **One path row, one deck.** 174 px of chrome to 90, and the spectrum from 705 px to
  789 at 1440x900.
- **The bottom bar is the transport.** The picture's controls are a right-click on the
  picture; the source's are a right-click on the source. Every other node keeps its run,
  because its numeric parameters still have nowhere else to go.
- **The path is ovals**, the shape the deck already had, with a coral wash on the channel
  you are in and a cool one on the view you are looking through — `--view`, its own
  token, because the accent means *you placed this* and a view is not something you
  placed.
- **Identify leads the operations menu** instead of owning a button, `+` follows the last
  tab instead of the far edge, theme moved to the transport, and `o` opens a file while
  `?` identifies.

### 2026-09-29: the bar is the transport

The user asked for "maximum simplicity" across every view: sample rate, FFT bins and the
like did not belong in the bottom bar. A sweep of every operation in the mock engine
found every node except the source still putting its whole run there — the tuner's
decim and taps, the hop map's bins, an `out` rate on every node.

- **Every node's run left the bar.** Right-click (or long-press) a crumb or tab opens
  that node's settings at the pointer: its parameters, then rename and remove, which
  used to be a separate menu on the same gesture. A node you are not looking at is
  brought on screen first. The hover on every crumb and tab says where settings went.
- **Two bugs in gesture-opened popovers**, both live since the view group moved to a
  right-click: clicking an item threw (`classList` on a bare rect), and the first value
  change closed the popover, because `_reopen` looked for a pill the bar no longer draws.
- **The time view takes a right-click too** (the fix merged just before this): the scope
  had no binding, so `domain` was unreachable on a demodulator.
- **Menu headings** are larger, brighter and ruled, and items indent under them. They
  were smaller than the items and flush with them, so they read as disabled rows.

**The operations menu has an order** (ADR-0039, built). It had been the order operations
happened to be written into `OPS`, which the user rightly called random: De-hop under
Narrow, Export before Analyze on one stream and after it on another. Now every operation
carries a `rank`; under 50 advances the chain and leads, at most six of them, with the rest
under `more…` in chain-ordered groups (Narrow, Demodulate, Decode, Listen, Analyze,
Convert, Export). Shipped decoders rank right after the framer; plugins and your own
decoders are unranked and fold. Identify is its own lead row, under no heading. Keys still
reach folded rows — `e` adds Export from a folded menu — and search sees everything.

Still open: the sigid walk-through, which the user is doing by hand and reporting slot by
slot. `grcon26-ctf` can be attached for its generators; its capture data is not committed
there, and nothing from it comes into this repository.

Two things to do on a box: `docker compose up -d --build`, then `node check-build.mjs` —
which exists precisely because a failed build and a build that did nothing look
identical. The Pages deploy needs nothing; it triggers on a push to `main` touching
`web/**`.

### The rest of the study, on a branch

Four measuring pages under `docs/mockups/` — `layout/`, `surfaces/`, `menu/`,
`threshold/` — none of which touch `web/`. Read them in that order. What they settle
beyond the layout:

- **Travel, not clicks.** `docs/08` already said clicks are the wrong metric. Changing
  the colormap costs 386 px today and 234 px in the proposal *with one more click*.
  Swept across four cursor positions, one column does not move: a menu that arrives at
  the cursor costs 234 px from anywhere. Everything anchored to a bar slides with the
  cursor.
- **A numeric parameter goes on the plot of its input, never its output.** Built in
  `threshold/` against the production `otsuThreshold` and `pwmSlice`. That is why Bits,
  Bytes and Events having nothing to draw on does not matter — a slice threshold belongs
  over the envelope, one pane up. Decided by looking at it: the line is the thing, and
  the prior art is Universal Radio Hacker.
- **Right-click, not a merged menu.** Canvas `contextmenu` is entirely unclaimed — the
  only binding is `wireNodeMenu` on crumbs and tabs — while a bare left click is already
  `clearSelection()` at `app.js:2215` and cannot be taken. Operations stay on the drag,
  the picture goes on right-click, and they never share a list. This **retires** the
  question of whether one menu can hold two kinds of row, which `menu/` was built to
  answer.
- **What survives of that is the fold.** "+ 15 more" says nothing, so the only move is to
  open it. The fold row should name what it holds, and by ADR-0039's rank it was hiding
  an entire category: a bare click on `iq` folded all fourteen operations. The candidate
  is to fold by *depth* — one row per group, variants folded — which on `iq` is 5 groups
  plus Export, exactly the budget. Not decided.
- **Eighteen of twenty numeric node parameters still have no home.** See
  `docs/mockups/surfaces/parameter-census.md`. Threshold and symbol period work on the
  object; a de-emphasis constant, a BFO offset and a volume have no natural axis.

## A build says which build it is

Asked for after a rebuild that did not take: "how do i know if it worked? i think we need
a version somewhere". Right, and nothing here could answer it — the banner's decoder
count is a good functional check and a bad identity check, since it reads the same before
and after any change that is not about decoders.

**The version is a hash of the code, not a number somebody bumps.** There is no build step
in this project and nothing to increment, and a hand-maintained version is wrong exactly
when it matters: after the change somebody forgot to bump it for. `server/version.js`
takes a SHA-256 over every `.js`, `.mjs`, `.css` and `.html` under `server/` and `web/` —
77 files today — so it changes when and only when the code does. Captures and fixtures
are data and stay out of it.

A git sha rides along when there is a `.git` to read one from, and it is a hint rather
than the identity for two reasons that are both real: the image has no `.git` in it (it
copies `web`, `server`, `fixtures` and nothing else), and a checkout with uncommitted
edits reports a sha describing a tree that is not the one running.

Four surfaces, no new chrome:

- `curl -s localhost:8722/version` — the check that needs no browser and no websocket.
- The second line of the startup banner, so `docker compose logs` has it.
- `console.info` when the page connects. "Which build is this" gets asked about twice a
  month and a permanent line on screen answering it is the accretion docs/08 warns about.
- The metrics strip (`m`), where the rest of the instrumentation already lives.

The page and the engine are served by the same process, so one number covers both.

Two ways a rebuild appears not to take, and neither announces itself:

- **`docker compose up -d --build` leaves the running container alone when the build
  fails.** A failed build and a build that changed nothing look identical from outside.
- **A rebuild without a `git pull` is a silent no-op.** `build: context: .` is the
  checkout on the box, so rebuilding unchanged source produces a byte-identical image and
  compose has no reason to recreate anything. This one prints nothing at all.

The second was ours to fix and it was a documentation hole: `git pull` appeared nowhere
in `server/README.md`, which said `docker compose up -d --build` in three places and left
the reader to know that it builds local files. There is an *Updating* section now, with
the two failure shapes side by side and `docker compose ps` as the tell — a container's
uptime is the one indicator that works on every version, including the ones too old to
have `/version`.

## The symbol grid (2026-11-07)

Part 2 of the inspectrum-style view (ADR-0046). The plan was approved with a separate Time tab
and one PR. Mid-plan the person changed one thing: "I don't always want it set by hand. I
want both options." So the grid measures itself first and can then be taken over by hand.

- **A Time tab on every channel** plots its IQ as amplitude or frequency (`plot` in the view
  group). It is a view, not a block. Frames go over the wire with `quantity` in the key.
- **`g` or the `grid` button**, then a box. The auto period starts from the downstream
  slicer's estimator and is refined from the edges (`dsp.refineSymbol`). On the scene's OOK
  it reads 417.0 µs with the lines ±5.7 µs from the edges. The estimator alone read 389 µs.
- **By hand:** slide, stretch, `−`/`+` or the wheel for the count, arrows to nudge. The readout
  keeps the edges' RMS distance from the lines.
- **Zoom (follow-up, same day):** pinch or ctrl+wheel zooms the Time pane, a sideways scroll
  pans, a double tap or `0` resets. Asked for on a phone: pinch-to-count worked, but there was
  no way to get close enough to see a line against an edge. The pinch now zooms, and the count
  moved to buttons. `TimeSeries.draw` takes a `view`; zoomed past a sample per pixel it draws
  through the samples, with dots. Also fixed: in light mode the readout and the `grid` button
  were near-white on white, because they used `--on-stage`, which follows the waterfall's
  colormap, on a pane whose background follows the theme.
- **Then (2026-11-08):** on a real phone the readout over the plot hid the tops of the pulses,
  and there was no amplitude zoom. The label, zoom, `grid` button and readout moved to a strip
  above the waveform (`.thead`); on a phone the reason line hides behind a tap on the mode.
  The pinch's vertical gap zooms amplitude, alt+wheel too, with labels down the left.
- **Slice as (2026-11-08):** asked "how do I go from 'drag across a few symbols' to a fully
  sliced string of bits/bytes?" With no slicer below, there was no path from the grid. Now
  the readout offers PWM · NRZ · Manchester, highlights a guess from the runs in the box, and
  builds AM demod plus slicer with the grid's period, then opens the bits. On the scene: PWM,
  "SDR FLEX". Open: on a phone the Bits view's hex and text columns are off the right edge.
- **For a live classroom demo (2027-01-01):** three additions, asked for in another thread.
  - **Saved stops:** a row of frequencies above the bar while a radio is live, one tap to
    retune (`web/src/stops.js`). Saved per browser; "save as a stop" on the source names the
    current frequency, as a session is named. `?stops=FM:100.1,ADS-B:1090` hands a list to
    another browser once and is then dropped from the address; "copy a link with these stops"
    makes one. A stock Pluto tunes 325 MHz–3.8 GHz, so the tour's 100.1 and 162.475 MHz need
    the board's wider range unlocked. hermes's Pluto is unlocked (70 MHz–6 GHz), and all seven
    stops tuned on it, about 0.2 s each, with the transmit output looped back to the input.
  - **Gain** on a live radio: auto by default, or dB. On a Pluto it is set on the running
    stream and the recording is kept (a gain change is not a retune); on a command-line radio
    it restarts with the new gain and the recording starts over.
  - **A first-time tutorial** replaced the "drag across the waterfall" hint, which on a live
    radio never went away (`web/src/tour.js`). Three steps, drag, pick, listen; doing a step
    moves it on. Once per browser; the ? beside the theme button and "Show the tutorial" in
    the drag menu play it again. The ? is hidden under 480 px: measured at 390, speed already
    overlapped ▶▶ by 12 px and the ? made it 30.
- **The Pluto would not open from the radio menu (2027-01-01, #40).** The menu asked for
  2 MS/s; with the FIR filter off, which `reclaim` always does, the AD9363 takes only 2.083 MS/s
  and up and refused the write ("invalid argument"). Default is now 2.4 MS/s and the lowest
  allowed rate 2.083. WBFM sound from the Pluto is still unconfirmed: the board was on a
  loopback, so there was no station to hear.
- **Open captures where they sit (2027-01-01).** A box on the same machine as the files can
  browse folders read-only: `SDRFLEX_BROWSE` names them (`name=/path`, comma-separated), and
  the images set `home=/browse`, so `-v "$HOME:/browse:ro"` is the one flag. "Open from this
  computer…" and O walk the folders when the box browses, and fall back to the file dialog when
  it does not. Ids are `@root/rel/path`, checked by `resolveInside`; hidden folders and links
  out are refused. Off on hermes, which mounts nothing there.
- **Send a capture to a box elsewhere (2027-01-01, ADR-0047).** Dropping or picking a capture
  on a box uploads it to `SDRFLEX_UPLOADS` (`/uploads` in the images; `uploads/` beside the
  repo otherwise, gitignored) and opens it; the library lists it as "sent from a page", id
  `+name`. 32 MB pieces over `PUT /uploads/<name>?offset&total[&done]`, so it stays under
  Cloudflare's 100 MB request limit and resumes after a cut. Never overwrites: the same bytes
  are reused, a different file gets `-2`. 4 GB limit (`SDRFLEX_UPLOAD_MAX`), 1 GB kept free.
  Nothing removes uploads. Not yet tried through the real tunnel.
- **To do: the window's look.** Some white-on-gray the user does not like; waiting on a
  screenshot of where. Measure contrast first, then propose colors with before-and-after.
  - **Found on the way:** every retune of a command-line radio (synthetic, RTL-SDR, USRP)
    failed with "exited (SIGTERM)". The old process's exit arrived after the new one started
    and was read as the new one failing. Fixed, with a test.
  - The other thread's seven GNU Radio test failures (AM, SSB, slicers) do not happen here: all
    pass on hermes with GNU Radio 3.10.9.2. They belong to that machine, not the code.
- **Waterfall over a slow link (2026-12-12):** over the tunnel the waterfall drew tall blocks.
  A live view had one spectrum request out at a time, and each took a 0.4 s round trip, so
  each spectrum filled about 24 rows. A view now keeps up to 16 in flight (`LIVE_INFLIGHT`),
  and the waterfall draws each arrival once (`takeFresh`, `pushLiveRow`), drawing the newest
  again only when more than 8 rows short, so it keeps time. Measured through a delay proxy
  adding 200 ms each way, live radio: 2.4 distinct spectra a second before, 35 after. Costs
  about 2 Mbit/s to a phone, up from 1. Not yet confirmed through the real tunnel.
  - The `?diag` readout on the phone showed the link healthy (retried 0, pings 0). The
    earlier "lost the server" drop did not recur and is not explained; the box never logs
    "client gone" for some connections, which is worth a look if it comes back.
- **Audio over a slow link, recipes without a box (2026-12-01):** WBFM skipped over the
  tunnel. The sink pulled 120 ms at a time and waited for each, so any round trip over 120 ms
  fell behind. It now asks for several pulls at once and plays them in order. A radio has
  nothing past its newest sample, so when the queue still runs dry the sound is held behind
  the playhead, up to 1.2 s. Measured through a local delay proxy: 60 s at 100 ms each way,
  23 s of silence before, none after. Not yet confirmed through the real tunnel.
  - github.io had no recipes: a box reads `.grc` with Python and a static host has none.
    `web/recipes.json` is what `recipes.py` prints, committed; a test fails when it is stale.
  - The Anthropic key on hermes was replaced 2026-11-28 with one that has no expiry. The
    account has no card, so spend stops at the plan's included API credit.
- **Private plugins (2026-11-23):** asked to slice with their own decoders, kept private.
  `SDRFLEX_PLUGINS` is now a list that adds to `web/plugins/` instead of replacing it, and
  its files are badged **yours**. "Slice as" lists every loaded `real` plugin and hands it
  the grid as `info.grid`. Three bugs on a box surfaced on the way and are fixed: plugins
  were only ever fed bytes, a tab-only plugin node vanished at the next snapshot, and a
  plugin pane showed "nothing decoded" while the capture played.
  - On hermes the user's folder is `~/sdrflex-plugins`, mounted read-only at `/plugins` by
    the local override. Their Hunter fan decoder lives there and nowhere in this repository.
    Fixed from the user's encoder hier block: 13 bits a frame, a 0 is low-high-high and a 1
    low-low-high, and the first bit's lows merge into the quiet. 200/200 on a round trip.
    It reports raw bits and leaves the address split as a setting.
  - Open: on a phone, a record row with several fields squeezes its text into a narrow
    column. It's the same problem as the Bits view.
- **Use for …:** a hand grid pins `symbolUs` with a note; an auto grid keeps it auto and points
  it at the box (`symbolUs.span`), where NRZ and Manchester measure with the same refinement.
  `setParam` gained a fifth argument, `{ from, span }`, carried over the socket.
- **Checked** in a headless browser at 1280 and 390 wide (`web/test/symgrid.test.mjs`, plus a
  parity test for the IQ time frame).

## The whole capture as a map (2026-11-01)

Part 1 of the inspectrum-style view (ADR-0045). The plan was approved with time down the
screen rather than across, and in two PRs: this map, then a Time tab on a channel with symbol
cursors.

- **A mode of the waterfall, not a tab:** `whole` button on the stage, `w`, or the
  `waterfall` cell in the view group. IQ channels only. Newest at the top, as when it follows.
- **A row is a peak hold** over at most 64 FFTs spread across its slice (`HOLD_FFTS`), and the
  badge says what fraction that read when it is under 100%. A 20 ms burst between two rows'
  moments shows 30 dB up (`web/test/whole.test.mjs`).
- **A box on it is the ordinary selection**, times included; a click moves the playhead; wheel
  pans time, ctrl+wheel or a pinch zooms it, with the old rows stretched until the new ones
  arrive (`Waterfall.setRowView`).
- **Measured:** a full map of a minute at 480 kS/s in about 1.6 s in the tab, 1.9 s for a
  tuner. The in-tab scene reads 8 windows per row, since it is computed per sample; a tuner on
  it takes about 13 s. On the server the scene's rows read its recording.
- **The exception to ADR-0044, on purpose:** the server computes a tuner's map rows with the
  JS tuner, because GNU Radio blocks are 0.25 s and a row wants 64 short windows. Display
  only. The fix is a worker call over a list of windows; ADR-0045 says so.
- **Part 2** came from the person's words, mid-build: "The best part of Inspectrum was doing
  the symbol alignment by hand." Built as the symbol grid, above.

## The WBFM station speaks and names itself (2026-10-31)

Asked for after the scene got its messages: "TTS would be better and real rds wouldn't
hurt". Stacked on the default-scene PR.

- **Voice:** "This is SDR Flex. You are listening to a synthetic FM broadcast." Made once
  with Piper 1.8.0 and the en_US-ljspeech-high voice (LJ Speech, public domain), run in a
  throwaway `python:3.12-slim` container because this host has no venv. Stored inline in
  `web/src/voice.js` as 16 kHz μ-law base64, 105 kB, with its provenance. Piper itself is
  GPL-3; it is not a dependency and its output is not covered.
- **Decoded by hand, not with Buffer or atob.** Measured: decoding with Node's Buffer left
  the scene's generator about 40% slower for the rest of the process, though the loop never
  touched it. With the hand decoder the scene runs at main's speed (about 570 ms of CPU per
  second of scene in the timing script).
- **A broadcast chain, because raw speech read as narrowband.** Speech leveled by its
  single highest spike deviated the carrier by 14 kHz, under Listen's 15 kHz wideband
  cutoff. Now: a 4:1 compressor, exact 75 µs pre-emphasis in the frequency domain (a
  neighbor-difference at 16 kHz under-lifted 4 kHz by about 2 dB), leveled at the 99.5th
  percentile and soft-limited above 80%. Measured deviation is about 30 kHz.
- **RDS from the real encoder**, moved from `web/test/support/modulate.mjs` into
  `web/src/rds.js` (fixtures rebuild byte-identical). PS `SDR FLEX`, radiotext "Synthetic
  broadcast from SDR Flex", 76 groups per 6.656 s loop. redsea reads both within 5 s, on the
  box only; the hosted copy has no RDS decoder.
- **Still a pure function of time.** The voice is a Catmull-Rom curve with a closed-form
  integral; RDS half-bits start on zeros of sin(2π·57 kHz·t); the loop is a whole number of
  pilot, subcarrier and voice periods.
- **Spill** measured against the two-tone version: at the noise floor everywhere outside the
  signal, slightly lower near +50 kHz.
- Test lesson: feed redsea through the app's FM demod. The bare discriminator is in hertz,
  and redsea's input has no levelling, so it arrives clipped flat and nothing decodes.

## The default scene says something (2026-10-30)

Asked 2026-10-14: the scene a new session opens on decoded to nothing meaningful. Built
with three smaller fixes, all in one PR.

- **The scene's signals carry messages**, all readable with no box. The OOK bursts carry
  `SDR FLEX` after the `aa aa` preamble, and the PWM view has a **text** column when the
  bytes after the preamble are at least 80% printable. The NBFM signal sends the DTMF
  digits `7373539` (SDRFLEX on a keypad), 120 ms on and 50 ms off, repeating after 250 ms,
  which the shipped DTMF plugin reads. The CW carrier sends `CQ CQ DE SDRFLEX` at about
  11 wpm. Labels: "CW, Morse call", "NBFM, touch-tones", `OOK, "SDR FLEX"`; the longer CW
  label ran into the NBFM one and was shortened.
- **The deviation estimator judged a keyed carrier unmodulated.** Idle carrier between
  digits put the median near zero, failing `p98 < 4 × median`. It now compares p98 against
  the upper quartile. Noise across the scene's empty spots still comes back not confident.
  The tone timing is tight on purpose: tones need to fill most of a 2 s look.
- **The noise test's window moved** to 0.5–0.85 s: the longer OOK burst at 0.9 s splatters
  into +2–18 kHz.
- **De-emphasis is on Listen, not on the FM demod.** The demod's output feeds Stereo decode
  and RDS, which need the composite as sent. Listen has `deemphasisUs` (auto, 75, 50, off);
  auto is 75 straight after an FM demod with more than 15 kHz deviation, and says why. The
  page's mixer applies it, with filter state carried across chunks, so it works on both
  engines. An exported GNU Radio program ending in Listen gets `analog_fm_deemph`.
- **AM smoothing is a setting**, `smoothUs` on the AM node and a `smoothUs` parameter on
  `recipes/am.grc`; GNU Radio and JS agree at 0, 40 and 400 µs.
- **A rejected API key says so in plain words** (401), as do 403, 429 and 529. A failed
  question is rolled back out of the conversation, so the next one is not sent after half
  a turn.

## The assistant, step one (2026-10-27)

Asked as "a little agent that uses some of my API tokens, for helping with analysis".
ADR-0022 had designed it and deferred it. Built in three steps by agreement, of which this
is the first: **questions only**. It reads and changes nothing; building chains for you and
"do that to the other three bursts" are steps two and three, once questions have earned it.

- **On the box only.** `ANTHROPIC_API_KEY` in the server's environment turns it on, and
  `hello` says so; the hosted copy never has one, because a key in a page is public. On
  hermes the key lives in `assistant.env` beside the compose file, mode 600, git-excluded,
  given to the container by `env_file:` in the local override.
- **Five tools, all the engine's own reads:** `describe_session` (chain, parameters, the
  evidence for derived ones), `spectrum_peaks` (averaged over a span, median floor),
  `read_records`, `compare_frames` (the Compare view as data, counters called out),
  `identify`. Summaries only; no samples leave the box.
- **Claude Opus 5.5 at effort medium**, with `fallbacks: "default"` so a cyber-category
  decline is rerun rather than returned. A question stops after eight rounds of tools or
  $0.50 (`SDRFLEX_ASSISTANT_MAX_USD`); every answer shows its cost and the panel a total.
- **The project's first dependency**: `@anthropic-ai/sdk`, pinned to 0.133.0 (the 1.x line
  was six days old) in `server/package.json` with a lockfile. Loaded on first question,
  so a clone without `npm ci` runs as before. Both images install it; `Dockerfile.full` in
  a `deps` stage so npm stays out of the final image.
- **The panel** floats like Identify's (docs/08 rules out a pinned one): `i`, or **Ask…**
  under Identify in the menu, which now takes more than one leading row.
- **Moved to a pill in the top bar (2026-10-28).** On a phone the floating box was the
  whole screen, so reading an answer and acting on it could not happen together. Asked for
  "at the top. Like a tuner or something, but in its own space", and mocked up first. The
  pill sits at the end of the path after a rule, appears only when `hello` has an
  assistant, and pulses while a question runs. The panel drops from the bar's right end at
  40vh (measured 37% of the screen with one answer, desktop and phone), full width on a
  phone, drags sideways by its head on a desktop, and folds back on Escape, the pill, or
  any touch outside it, keeping the conversation. `i` and the menu row still open it. The
  README now has "With the Assistant" for anyone running their own.

Tested without spending: the tools against the Manchester fixture, the loop against a
scripted model (tool errors, refusals, the spend stop), and the page against the real
server with the SDK pointed at a local stand-in API.

## Comparing frames, as built (2026-10-22)

Asked as "could we integrate the URH capabilities?" Yes for the analysis half, which M6
already called for; no for URH's generator, fuzzer and simulator, which transmit (the vision
says this is not a transmitter). Message diffing first, because it is the URH view that
finds fields in a protocol nobody documented, and it needs no new data model.

**A `list | compare` switch on a framer's Events pane, not a tab.** A tab here is a node; this
is one node read two ways, which is what ADR-0036 made a view parameter (`frames` in the
view parameters). Compare groups frames by length — a nine-byte message and a twelve-byte
one are two message types, and diffing them marks everything — lines each group up at bit 0,
dims the columns that never change, and reads a dragged-out field from every frame, saying
when it counts up by a fixed step. Bits or hex; frames that fail their CRC can be hidden.

**The framer's result carries `frames`**: each one as a string of bits, through its CRC and
no further, or a slicer's whole burst when nothing trimmed it, since packing to bytes drops a
trailing part-byte. Runs in the engine both builds share, so the server sends the same frames
(a parity test says so).

**Found on the way: the framer's list had been broken since 75b016a.** Its records carry `at`
as text ("1.234 s", "bit 96") and the Events pane called `toFixed` on it, so any framer with
a frame in it sat on "running Frames…" forever. Fixed in the same change.

Next, if this earns its keep: names for fields, kept on the node and written into SigMF
annotations (ADR-0007, M6's open item); aligning on a sync word rather than bit 0. On a phone a
sideways drag on the grid selects rather than scrolls; the row labels scroll it.

## Loose ends

- **Running the whole suite.** On this box's host, GNU Radio 3.10.9 from apt and radioconda
  3.10.12 both pass every GNU Radio test (2026-10-19, `SDRFLEX_GR_PYTHON` picks the second); the
  decoder tests skip, because only the container has the decoders, and the guard that wants at
  least one decoder exercised fails unless LoRa is there (radioconda has it). The 300 ms worker
  start gate in `grworker.test.mjs` failed once at 477 ms under the full parallel suite; alone
  it is 163-189 ms on either install. In the container, `SDRFLEX_ENGINE=gnuradio` is in
  the environment and five mock-versus-server parity tests fail on it, by a few dB that
  change run to run. Clean (all pass but the one that needs a gr-bbc checkout): `docker exec -e SDRFLEX_ENGINE= -w <a copy of the
  tree> sdr-flex-gr node --test "web/test/*.test.mjs"`. Decoders need GNU Radio in practice
  (`feed.py` converts their input), which is one reason the server now uses GNU Radio
  whenever it finds one.

- ~~Plugins do not survive a reload.~~ Fixed: the box serves every `.js` in
  `SDRFLEX_PLUGINS` (default `web/plugins`, so `bbc.js` is finally live) to every tab,
  and a file dropped on the window is kept in that browser. Both still *run* in the
  tab, never on the server.
- ~~That plugin has no ADR-0025 conformance fixture.~~ Fixed: `fixtures/bbc-concurrent`
  carries two messages OR'd into one codeword, and the harness now loads `web/plugins/*.js`
  the way the box serves them — which was the actual blocker. The gap looked like a missing
  fixture and was a missing mechanism: a chain ending in a plugin could not be built at all.
  The codec is anchored on two things that are not our own encoder: upstream's published
  glowworm check value, and byte-for-byte agreement with
  [xeno00/gr-bbc](https://github.com/xeno00/gr-bbc) when `SDRFLEX_GRBBC` points at a
  checkout.
- `web/test/plugin.mjs` (Playwright) depends on capture files that were removed in the
  security cleanup, so it fails for that reason rather than a regression. Needs
  re-pointing at a fixture that can live in a public repo.
- One capture in the set is 0.1 s long, which the author believes is a packaging bug
  on their side.
- ~~A reload lost everything.~~ Fixed, in two halves, because it is two problems.
  `beforeunload` asks when there is a chain to lose, which stops the mis-click; and
  `web/src/resume.js` writes what is on screen down every three seconds and offers it
  back on the next load, which covers the ones a prompt cannot stop — a crash, a closed
  tab, a container restart. What is written is a **recipe**: nodes, operations, the
  parameters somebody turned by hand, and which capture. Not samples, not spectra, and
  *not one derived value* — re-deriving gives the same answer with fresh evidence, and a
  stored copy of a measurement is a copy that can go stale against the signal it
  measured. An offer rather than an action, since there is no undo. Measured: the bar
  clears the dock at every window height down to 360 × 500.

  Found on the way: `withNode` was being dropped by `remote.addNode`, so a Math node
  built from the menu on a **server** engine arrived with one input instead of two
  (ADR-0038). Never noticed because the mock engine, which the tests mostly drive,
  passes it straight through.
- The remote engine has no reconnect. If the socket drops the page says so and keeps
  showing its last frames, but recovering means a reload. Less painful now that a reload
  brings the chain back, but still a gap.
- `readSpan` on a long channel still builds the whole span in the tab's memory. The
  server chunks it over the wire, but export is the one path that still wants all of it
  at once.
- The live window only refreshes while the client is asking for frames. The app does
  that sixty times a second in every view, so it does not matter in practice — but a
  backgrounded tab's idea of where history starts goes stale.
- "Promote this ring to a permanent capture" does not exist, and is the obvious next
  thing to want the first time you hear something interesting go past.
- One radio per session. Two tabs are two radios, and on one dongle the second fails
  with whatever the driver says about a busy device.

## Deferred on purpose

- **WebUSB.** Discussed and deliberately postponed. It is real — RTL-SDR has working
  prior art in a browser — but it fights the architecture twice over: samples would
  arrive in the tab with the engine on the box, and a tab has nowhere to write the ring
  that ADR-0005 depends on. Worth building later as a *second* mode ("laptop, dongle,
  no server"), RTL-only, not as the way in. Chrome and Edge only, and needs a secure
  context, so it would force the `tailscale serve` TLS setup.

- Slot-map overlay — until the CTF has been played blind.
- **`Identify` over the native chain.** The external decoders are in (ADR-0031); a
  Manchester slicer and a CRC search over the catalog is the obvious next tier, and
  `fixtures/manchester-crc` is exactly the case it would catch — it is currently a clean
  negative, which is the right answer today and the wrong one once this exists. The
  report shape already has room: a row is a chain, not a decoder.


- The flow rail. Built once, then removed: it complicated the interface without
  earning its space.

- **Run it on an unfolded foldable, on the device itself.** Wanted; not planned yet.

  Some of this already works and is worth separating from the part that does not.
  Browsing to the box from a phone works today over the tailnet, and the in-tab engine
  is a complete tool with no server at all — so a phone can already open the tool, drop
  a capture on it, and decode. What is new is two things.

  **The screen is a shape nothing here was designed for.** The layout is responsive and
  has been tested at 320, 390, 420, 1000 and 1100 px — all of them wide-and-short or
  narrow-and-tall. An unfolded Pixel Fold is close to *square* and large, which is a
  third case: the spectrum-over-waterfall split assumes vertical room is the scarce
  thing, and the dock assumes horizontal room is. Neither assumption holds. There is
  also the fold seam itself (`env(fold-*)`, the viewport-segments API) and the
  fold/unfold transition, which is a live resize across a hinge rather than a rotation.

  **With a Pluto, the hard part of "locally" disappears.** This was written first around
  an RTL-SDR, which was the wrong radio to reason from. An RTL dongle on a phone is a
  USB device somebody has to claim: Android's permission model, `/dev/bus/usb` under
  Termux, WebUSB as the alternative — all of it awkward.

  A Pluto is not a USB device to claim. It presents a USB-ethernet gadget answering on
  `192.168.2.1`, and libiio talks to it over TCP on port 30431. The phone does not have
  to open a device; it has to bring up a network interface, which is the kernel's job
  rather than an app's. Everything above that is a socket.

  That makes the shape of it:

  - **Node under Termux, a Pluto on the USB-C port, and no native code at all.** The
    server already has no dependencies and no build step, which is exactly what runs
    under Termux.
  - **A browser alone still cannot do it**, and that is the sharp edge worth knowing: a
    page cannot open a raw TCP socket, so the in-tab engine can never speak to a Pluto
    however good the phone is. Something has to hold the socket, and on the phone that
    is Node.
  - **The unknown is Android, not us.** Whether the Pixel Fold brings up a USB-ethernet
    interface for the Pluto in host mode, and whether an app can route to `192.168.2.x`
    while cellular or Wi-Fi is also up. That is the first thing to try, and it needs no
    code: `iio_info -u ip:192.168.2.1`, or just a TCP connect to port 30431.

  This also settles the WebUSB question above rather than changing it: with a Pluto
  there is nothing for WebUSB to do. It stays relevant only for RTL-style dongles,
  which is a smaller prize than it looked.


---

## Standing rules learned the hard way

- **`git stash` in the middle of a merge throws the merge away.** Not the work — the
  *merge*. It clears `MERGE_HEAD`, and `stash pop` puts the files back without it, so the
  next `git commit` quietly makes an ordinary one-parent commit out of a resolution that
  was correct. The content is right and the ancestry is a lie: `merge-base --is-ancestor`
  says the branch was never merged, and merging it onward replays every one of those
  commits against itself. It cost nothing here only because it was caught before the push
  to `main`. The tell is in the reflog, which reads `commit:` where a merge reads
  `commit (merge):`. If it happens, the repair does not touch a file —
  `git commit-tree HEAD^{tree} -p HEAD -p <other>` records the missing parent and nothing
  else. The rule: finish or abort a merge before stashing, and use a second worktree when
  something needs checking against another ref.

- **A pane that reads a node after an await is reading the wrong node.** A snapshot
  replaces every object, so results land on the replacement. The tell is that the
  *first* run of something shows nothing and the second shows everything — because by
  then the render happened to pick up the object the previous call wrote to.
- **A stream type with nothing downstream is a dead end a person will find in five
  minutes.** `bits` had only Export for months. Check what consumes each kind.

- **A control loop that works better with more noise is not a control loop.** An
  early-late gate went into the Manchester slicer to fix erratic decoding; the fault
  was actually the phase search choosing between two inequivalent grids at random.
  Measure the thing you added against the thing you think it fixed.
- **Node identity is not node identity once there is a server.** A snapshot replaces
  every object, so `this.node() !== n` is always true afterwards. Compare ids, and keep
  client-only `_` state across a swap.

- **The session boundary is not a trust boundary.** Recovered flag values were once
  written into a public roadmap file and staged; symlinks naming a private repo path
  were actually committed. `.githooks/pre-commit` now rejects flag-shaped strings in
  staged diffs. It is a backstop, not the control.
- **Measure before adjusting anything visual.** Comparing element rectangles is not
  comparing baselines — a zero-height inline-block probe sits exactly on the baseline
  and is the tool for this. Two rounds were lost to guessing.
- **Auto parameters must show their evidence** (ADR-0017). Twice, an estimator was
  confidently wrong in a way only its own stated reasoning exposed.
- **A contract honored in three places out of four is a contract that lies.** The plugin
  manifest's `in` was read by the palette, the planner and the type filter, and ignored
  by the runner. Every consumer agreeing except the one that does the work is worse than
  no declaration at all, because everything upstream of it says the thing will work.
- **A capability that hides itself when it cannot run reads as a capability that was
  removed.** `Identify` required an installed decoder before it would draw its own
  button, so on the hosted copy it did not exist — and the person looking for it had no
  way to tell "nothing to run" from "gone". Four words in a panel beat an absence.
  The same applies to a file that ships and is never loaded.
- **A comment describing behavior is a claim, and claims rot.** The Pages workflow said
  `Identify` "knows this and says so" about behavior that was never written. Nothing
  tests a comment. When one describes what the code does rather than why, it is worth
  asking whether it still does.
- **A default that is `null` is not a default that is missing.** Twenty-one passing
  tests each named their own options; the shipped `CONFIG` passed `sessionDir: null`,
  which is present, so the destructuring default never ran and the real server kept no
  sessions. Tests that construct a thing by hand do not test the way it is constructed
  for real — build it the way `start` does, at least once.
- **Pick the measure before you pick the winner, and check the measure can see the
  failure.** Stacking forty TEMPEST frames scored 0.85 on half-against-half agreement
  against 0.51 for seven — and looked visibly blurrier. The measure rewarded smoothness,
  which is what the failure produces. Horizontal detail showed a 90× difference in the
  other direction. A metric that cannot distinguish the two outcomes is not evidence.
- **"The rebuild did not take" is three separate questions, and guessing picks the wrong
  one.** A container ran 37 hours across a dozen `docker compose up -d --build` runs.
  Three theories were wrong in order — the build is failing, `git pull` is missing, the
  checkout is on a stale branch — before the timeline placed the image's birth *before*
  the commit that broke the build, which had been failing at one line at the end of a
  ten-minute log ever since. **`docker compose up -d --build` leaves the running
  container alone when the build fails**, so a failed build and a no-op build are the
  same picture. `/version` and `node check-build.mjs` exist so the next one is a
  question asked of the machine rather than reasoned about.
