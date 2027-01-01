# Running the engine on a box

The client and the engine are served from the same place on purpose. A page served from
somewhere else has to negotiate CORS, and — the trap that actually bites — a page served
over HTTPS may not open a `ws://` socket at all: it fails with a console line about
mixed content and no other symptom. Same origin means there is nothing to configure.

## Directly

```
node seed-captures.mjs     # optional: the two synthetic captures this repo ships
node server/main.js
```

It prints the address it bound to and why, how many captures it found, and how many
decoders. If it says `no tailnet found — loopback only`, that is the safe default doing
its job, not a failure.

No install step for the tool itself — the client is ES modules the browser loads as they
are, and the server is Node's own `http`, `net` and `crypto`. Node 22 or newer. The one
dependency is the Anthropic SDK, for the optional [assistant](#the-assistant); `npm ci` in
`server/` installs it, and without it the server runs exactly as before.

| Variable | Default | What it does |
|---|---|---|
| `SDRFLEX_PORT` | `8722` | Port to listen on |
| `SDRFLEX_BIND` | `auto` | Addresses to answer on. `auto` means loopback *and* the tailnet if there is one — never the LAN, never every interface. A comma-separated list is allowed |
| `SDRFLEX_CAPTURES` | `./captures` | Directory of captures to offer |
| `SDRFLEX_WEB` | `../web` | The client to serve |
| `SDRFLEX_RINGS` | the system temp directory | Where live recordings are kept |
| `SDRFLEX_PLUGINS` | unset | More decoders for every tab, beside the shipped `../web/plugins`: a list of directories, like `PATH` |
| `SDRFLEX_SESSIONS` | `<captures>/.sessions` | Saved sessions. Inside the capture directory because that is the directory you mounted — one beside the source tree is one a rebuild deletes. No capture directory, no sessions |
| `SDRFLEX_ENGINE` | found at startup | `gnuradio` requires GNU Radio and stops with the reason if there is none. Any other value, such as `js`, runs the built-in JavaScript engine. Unset, GNU Radio is used when it is found |
| `SDRFLEX_GR_PYTHON` | `python3`, then radioconda's | The Python that has GNU Radio. Any installation works, because the server starts that Python rather than linking against GNU Radio |
| `ANTHROPIC_API_KEY` | unset | Turns on the [assistant](#the-assistant). Unset, there is none |
| `SDRFLEX_ASSISTANT_MODEL` | `claude-opus-5-5` | The model it asks |
| `SDRFLEX_ASSISTANT_MAX_USD` | `0.5` | One question stops looking once it has cost this much |

## The assistant

With `ANTHROPIC_API_KEY` set, the top bar gains an **Ask** pill (key `i`, or **Ask…** in the
menu): a question about what is
on screen, answered by Claude using the tool's own readings — the chain and its derived
parameters, spectrum peaks, a decoder's records, frames compared, Identify. It reads and
does not change anything ([ADR-0022](../docs/adr/0022-conversational-control.md)).

- **The key stays on the box.** The page never sees it, and the hosted copy has no
  assistant. Keep it in a file only you can read, given to the container with
  `env_file:`, and out of git.
- **What leaves the box** is what the tools return: peak frequencies and levels, decoded
  text, frames as hex, parameter values. Never samples. Do not ask about a capture whose
  contents should not leave the box.
- **Anything that can reach the port can spend the key.** So run it only behind a login,
  or on a tailnet that is only you. Each answer shows what it cost, the panel keeps a
  running total, and one question stops at `SDRFLEX_ASSISTANT_MAX_USD`.
- Decoded text came off the air, and the model is told it is data, not instructions. In
  this read-only step the worst a hostile transmission can do is mislead the answer.

## In a container, on a tailnet

```
SDRFLEX_HOST_IP=$(tailscale ip -4) \
SDRFLEX_CAPTURES=/srv/captures \
docker compose up -d
```

Then open `http://<that address>:8722` from any device on the tailnet.

The left-hand side of the port publish is the host address the container is reachable
at. Scoped to the tailnet address, the port exists on the tailnet and nowhere else: not
on the LAN, not on hotel Wi-Fi, not on anything a router might forward. It defaults to
loopback so that forgetting to set it fails closed.

For real TLS — so `https://` and `wss://` work with no certificate warning:

```
tailscale serve --bg http://127.0.0.1:8722
```

**Never `tailscale funnel`.** That publishes to the whole internet, and there is no
authentication in front of this.

## Radios

A live source is a program writing raw IQ into a ring recording, which the engine reads
exactly as it reads a file ([ADR-0030](../docs/adr/0030-a-radio-is-a-recording.md)). So
support for a radio means having its capture program installed, and nothing else:

| Driver | Needs | From | Windows |
|---|---|---|---|
| **ADALM-PLUTO** | **nothing** | — | yes |
| RTL-SDR | `rtl_sdr` | `rtl-sdr` | yes |
| ADALM-PLUTO (via libiio) | `iio_readdev`, `iio_attr` | `libiio-utils` | yes |
| USRP (UHD) | `uhd_rx_cfile` | `uhd-host` | no — it writes to `/dev/stdout` |
| SoapySDR (anything else) | `rx_sdr` | **not packaged** — build [rx_tools](https://github.com/rxseger/rx_tools) | yes |
| Synthetic signal | nothing | built in | yes |

**SoapySDR is the one row with no package behind it.** `soapysdr-tools` sounds like the
answer and is not: it installs `SoapySDRUtil`, which enumerates devices and cannot record
one. The program that records is `rx_sdr`, from `rx_tools`, which no distribution ships —
so that row needs `cmake`, `libsoapysdr-dev` and five minutes, or `Dockerfile.full`, which
builds it. The driver's *probe* uses `SoapySDRUtil` and its capture uses `rx_sdr`, which is
why the menu can say a Soapy radio is there and still not record it.

**The Pluto needs nothing installed.** It is not a USB device to claim — it presents a
USB-ethernet gadget answering on `192.168.2.1`, and `iiod` listens on port 30431, so the
driver is a TCP client and the protocol is spoken directly. No libiio, no native module,
no `Dockerfile.radio`. Set `SDRFLEX_PLUTO_HOST` if the board is somewhere other than its
default address — behind a port forward, or given a real address on your network.

It is also the only driver that **retunes without restarting**: a frequency is an
attribute write rather than a new command line, so the stream keeps running. Every
other driver here loses a second of air to change frequency, because that is what killing
and respawning costs. The recording starts over on all of them, because one recording has
one center frequency.

The second Pluto entry, via libiio, is kept for the cases the socket cannot reach — a
board in pure USB mode rather than its ethernet gadget.

The server runs on Windows as well as Linux, and looks up these programs by PATHEXT
there, so `iio_readdev.exe` is found from the bare name. UHD is the exception: it takes
a filename rather than a stream and is pointed at `/dev/stdout`, which Windows does not
have, so that driver reports itself unavailable there rather than failing obscurely.

They show up under `src`, as "connect a radio…" — right-click the source chip in the
path row, which is where that run lives now rather than on the bottom bar. A driver whose
program is not installed is still listed, greyed, saying what it wants — that is a
five-second problem, and a menu that hides the option instead is a twenty-minute one.

**The synthetic source is not a radio.** It generates the same scene the in-tab engine
draws, at a real rate in real time, so you can see the whole live path work — recording,
scrubbing back into history, building a chain on a moving source — on a machine with
nothing plugged into it. It is also how the live path is tested.

Two things worth knowing before you rely on it:

- **The ring is scratch.** Sixty seconds by default, allocated up front, deleted when
  the tab goes away. Sixty seconds of 2.4 MS/s cu8 is 288 MB, so if `/tmp` is a tmpfs
  on your box, point `SDRFLEX_RINGS` at a real disk.
- **Retuning restarts the recording.** None of these programs can be retuned in flight,
  so a new center frequency means a new process and an empty ring. The frequency
  readout follows your pointer immediately; the radio follows when you let go.

### A radio in a container

The default image has none of these programs in it. Build the radio variant instead:

```
SDRFLEX_DOCKERFILE=Dockerfile.radio docker compose up -d --build
```

Or `Dockerfile.full`, which is that plus GNU Radio and the three decoders that have to be
built — see [everything in one command](#everything-in-one-command) below.

How the container reaches the radio depends on how the radio attaches:

- **Pluto** talks over its USB-ethernet gadget, so it is a *network* device at
  `192.168.2.1`. The container needs a route to that address and no USB access at all.
- **RTL-SDR and USRP** are claimed as USB devices, so the container needs
  `devices: ["/dev/bus/usb:/dev/bus/usb"]` in `docker-compose.yml`, and the host needs
  udev rules that let a non-root user open them (`rtl-sdr` and `uhd-host` install
  those). If you would rather not, run the server outside a container — it is one
  command and no privileges.

### Windows and a Pluto

The Pluto is a *network* device — its USB-ethernet gadget answers on `192.168.2.1`, and
libiio talks to it over TCP. So the only question is which machine can open that
socket, and the shortest answer is usually the one that already can.

**Run the server on Windows.** Node is cross-platform and so is everything in here.
Install libiio for Windows (Analog Devices ships an installer with `iio_info`,
`iio_attr` and `iio_readdev` in it), make sure `iio_info -u ip:192.168.2.1` answers
from PowerShell, then:

```
node server\main.js
```

No WSL, no container, no namespace to cross. If Tailscale is running on Windows this is
also the only arrangement where the tailnet address is found automatically, because it
is the machine that has one.

**Running the server in WSL with Tailscale inside WSL** works without anything special:
it answers on loopback as well as the tailnet, and Windows forwards its own localhost
into the distro, so Chrome on Windows reaches it at `http://localhost:8722` while your
phone reaches it at the `100.x` address. It says both on startup.

**If you would rather run it in WSL**, the remaining problem is the Pluto: WSL2 sits
behind its own NAT and cannot reach the Windows host's Pluto adapter. Pick the smallest
fix that works:

- **Forward the port from Windows.** `iiod` listens on 30431, so one `netsh` rule makes
  it reachable without changing how anything else on the machine is networked:

  ```
  netsh interface portproxy add v4tov4 ^
    listenaddress=0.0.0.0 listenport=30431 ^
    connectaddress=192.168.2.1 connectport=30431
  ```

  Then from WSL, point at the Windows host instead of the Pluto — the URI is
  `ip:<windows host address>`, and libiio's default port is the one you forwarded.

- **Attach the USB device to WSL** with `usbipd-win`, so the Pluto enumerates inside WSL
  and `192.168.2.1` is on a WSL interface directly. Clean when it works; it needs the
  WSL kernel to carry the USB-ethernet modules, which is not guaranteed.

- **Mirrored networking** (`networkingMode=mirrored` in `.wslconfig`) also fixes it, and
  is the largest hammer available: it changes networking for every WSL distro on the
  machine and is known to interact badly with VPNs and with anything that binds ports.
  Worth knowing about; not worth reaching for first.

**Then, and only then, consider a container.** Docker Desktop puts the container in yet
another namespace, and host networking there is not the same thing it is on Linux. If
you want it supervised, install Docker Engine inside WSL rather than Docker Desktop and
add `network_mode: host` — but get the Pluto answering first, or two problems debug as
one.

**Recommendation:** run it on Windows, or in WSL with the portproxy rule. Containerize
later, if at all — this is one command and no privileges.

### What has and has not been verified

**Only the synthetic driver has been tested.** The other four command lines are written
from documented interfaces, on a machine where none of those programs are installed.
They are the most likely thing here to be wrong, and the easiest to fix — each one is a
row in the table at the top of `server/radio.js`.

The Pluto and RTL-SDR command lines have since been checked against the real
`iio_attr`, `iio_readdev` and `rtl_sdr` binaries: the arguments parse and get as far as
looking for hardware. That is not the same as knowing they work, and one thing in
particular is worth checking first:

- **The Pluto's sample scaling.** `iio_readdev` writes the raw buffer, and the AD9361's
  channels are commonly 12 bits carried in a 16-bit word. This build reads them as
  `cs16`, so if the signal looks real but about 24 dB quieter than it should, that is
  why — and the fix is a scale factor, not a redesign. `iio_attr -u ip:192.168.2.1 -c
  ad9361-phy voltage0` will tell you what the channel actually reports.

## Updating

```sh
git pull
SDRFLEX_DOCKERFILE=Dockerfile.full docker compose up -d --build   # whichever image you use
curl -s localhost:8722/version
```

**The pull is the step, and leaving it out fails silently.** `docker compose` builds from
`context: .` — the checkout on the box, not anything on a registry — so a rebuild without
a pull rebuilds the code that is already there. That succeeds, produces a byte-identical
image, and compose then has no reason to recreate the container. Nothing is replaced and
nothing says so: `docker compose ps` still shows the container it showed before, with its
uptime still counting from whenever it actually started.

That is one of two ways a rebuild appears not to take, and they look nothing alike once
you know to check:

| | what you see | what happened |
|---|---|---|
| **no pull** | no output of note, uptime unchanged | built the same code; nothing to replace |
| **build failed** | an error, then uptime unchanged | compose leaves the running container alone when the build fails |

Either way the container's age gives it away:

```sh
docker compose ps                                              # STATUS — "Up 37 hours" is the tell
docker image inspect sdr-flex:latest --format '{{.Created}}'   # when the image was actually built
```

And to see a build failure plainly rather than scrolled past, build without starting
anything:

```sh
SDRFLEX_DOCKERFILE=Dockerfile.full docker compose build
```

## Which build is this?

After a rebuild, the question is whether the thing now running is the thing you built.
The decoder count answers a different question, and answers it the same way before and
after any change that is not about decoders.

```sh
curl -s localhost:8722/version
```

```json
{ "id": "500de02ecab6", "files": 78, "builtAt": "2026-09-21T01:26:25.742Z", "git": "a77d414" }
```

The same line is the second thing the server prints at startup, so `docker compose logs`
has it too, and the browser puts it on the console when the page connects. Press `m` for
the metrics strip and it is on the end of that row.

**`id` is a hash of the code, not a number somebody bumps.** There is no build step in
this project and nothing to increment, and a version maintained by hand is wrong exactly
when it matters — after the change somebody forgot to bump it for. This is a SHA-256 over
every `.js`, `.mjs`, `.css` and `.html` under `server/` and `web/`, so it changes when and
only when the code does. Captures and fixtures are data and are not in it: adding a
capture to the library is not a different build of the tool.

`git` is a hint and not the identity. The image has no `.git` in it at all — it copies
`web`, `server` and `fixtures` and nothing else — so the field is simply absent there.
A checkout with uncommitted edits reports a sha describing a tree that is not the one
running, which is the other reason the hash is what counts.

### If a rebuild seems not to have taken

Ask the machine rather than reasoning about it. On the host, in the checkout that
`docker compose` builds from:

```sh
node check-build.mjs                 # or: node check-build.mjs http://box:8722
```

It checks the three things that have to line up, and says which one is wrong:

| | |
|---|---|
| the checkout is current | `git pull` has been the missing step more than once |
| the build succeeded | `docker compose up -d --build` **leaves the running container alone when the build fails**, so a failed build and a build that did nothing look identical |
| the container was replaced | an image that rebuilds to the same bytes recreates nothing, which is correct and confusing |

It exits 0 when the running build is this checkout, 1 when it is not, and 2 when nothing
answered — and when the ids differ it prints the build command to run on its own, so the
error is the last thing on screen instead of one line in a ten-minute log.

A server with **no `/version` at all** is the same answer in a different shape: it is
older than the stamp itself, so nothing has replaced it since 2026-09-19.

Then check the decoder line:

```
[sdr-flex] 9 of 9 external decoders installed: ...
```

Nine is this version. If it says *of 8*, the container is older than M17 packet mode —
which is a second, independent way to notice the same thing, and the one that works when
you only have the log and not a shell.

## Handing a stream to something else

Some programs are not decoders you run, they are places you send things. A ground
station drawing a drone's flight, a live Wireshark capture, a decoder somebody else
maintains. Writing a parser for those gets you nothing — their own display is the point.

Add a **Stream out** block to any node and it sends that node's output to a UDP port:

| | |
|---|---|
| `to` / `port` | where the decoder is. Default `127.0.0.1:7355` |
| `format` | `s16`, `cs16`, `cu8`, `cf32`, `f32`, or `raw` |
| `rate` | what it is resampled to on the way out |
| `running` | sends while the transport plays |

The defaults are GQRX's — 48 kHz signed 16-bit mono on port 7355 — because that is the
convention the receiving end already knows:

```sh
nc -luk 7355 | multimon-ng -t raw -a POCSAG1200 -
```

**In a container, `127.0.0.1` is the container.** Nothing on your machine is listening
there. Point `to` at the host: `host.docker.internal` where Docker provides it, or the
address of the machine running the decoder. This is outbound traffic from the container,
which the compose file does not restrict — it scopes what can reach *in*, not what can
go out, so a sink can reach anything the container's network can.

**UDP does not answer**, so the pane counts what left rather than what arrived. A number
that climbs while the far end stays quiet means the far end. Datagrams are capped under
a typical MTU so nothing is fragmented, and a chunk is a quarter second, which is two
dozen datagrams — measured headroom against the ~90 that a receiving socket buffers
before it starts dropping them silently.

**Nothing comes back.** A sink is where data leaves the graph (ADR-0027), so there is no
Events pane, no `Identify`, and no golden capture for this path. That is the trade for
not having to write a parser, and it is why decoders that *are* worth parsing are
adapters instead.

## Decoders

Two places a decoder can come from, with deliberately different trust stories:

- **The box.** Every `.js` file in `web/plugins/` and in `SDRFLEX_PLUGINS` is sent to every tab that connects
  and loaded there. Those are the operator's own files — the same trust as the capture
  directory — and it is how a decoder that ships with the tool is actually in the tool.
- **Your browser.** A file dropped on the window is kept in that browser and nowhere
  else, so it survives a reload without putting code on a machine other people reach.

Neither changes where a decoder *runs*: always in the tab, never on the server
([ADR-0029](../docs/adr/0029-the-client-owns-the-clock.md)). Storing is not executing.

A stored decoder that stops loading — edited into something broken, or rejected by a
newer build — is forgotten rather than retried on every startup, with a notice saying
what happened.

`web/plugins/bbc.js` ships in that directory: BBC concurrent codes, the reference
implementation of the plugin boundary. It carries both halves — `encode()` as well as
`decode()` — and `fixtures/bbc-concurrent` is its golden capture, two messages
superimposed in one codeword. The hash is pinned against the published check value of the
upstream GNU Radio module, and `SDRFLEX_GRBBC=<checkout> node --test web/test/bbc.test.mjs`
compares codewords with it byte for byte.

## Decoders somebody else wrote

External programs are run as decoders, fed a span of samples on stdin and read back as
records ([ADR-0013](../docs/adr/0013-external-decoders-as-subprocesses.md)). Install the
program and the decoder appears in the menu wherever its input type fits.

| Adapter | Takes | Binary | Debian/Ubuntu package | Covers |
|---|---|---|---|---|
| rtl_433 | IQ | `rtl_433` | `rtl-433` | 250+ ISM device protocols |
| multimon-ng | audio | `multimon-ng` | `multimon-ng` | POCSAG, FLEX, AFSK, DTMF, ZVEI |
| dump1090 | IQ | `dump1090`, `dump1090-mutability`, `dump1090-fa` | `dump1090-mutability` | ADS-B |
| direwolf | audio | `direwolf` | `direwolf` | APRS / AX.25 |
| minimodem | audio | `minimodem` | `minimodem` | RTTY, Bell 103/202, any N-baud FSK |
| M17 | audio | `m17-demod` | build it, see below | M17 stream mode — 4FSK digital voice |
| M17 packet | symbols | `m17-packet-decode` | build it, see below | M17 packet mode — SMS and data |
| redsea | the FM composite | `redsea` | build it, see below | RDS — station name, radiotext, program type |
| LoRa | IQ | a GNU Radio module | see below | LoRa — chirp spread spectrum, SF7 to SF12 |

The first five at once:

```sh
sudo apt install rtl-433 multimon-ng dump1090-mutability direwolf minimodem
```

### M17

Not packaged anywhere yet, but it builds in a couple of minutes:

```sh
sudo apt install libcodec2-dev libboost-program-options-dev cmake g++
git clone --recursive https://github.com/mobilinkd/m17-cxx-demod && cd m17-cxx-demod
cmake -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build -j && sudo cmake --install build
```

M17 is 4FSK on the discriminator output rather than on IQ, so it goes after an FM demod —
tune the channel, drop an FM demod on it, and M17 appears. The record is the **link setup
frame**: source and destination callsigns, stream type, channel access number, CRC.

**It decodes the voice too, and this node does not carry it.** `m17-demod` writes 8 kHz
audio to stdout, and the record says how many seconds of it there were. If you need to
hear it, run `m17-demod` yourself against an exported channel. Carrying decoded audio back
into the graph is a real gap and not a small one — see
[ADR-0013](../docs/adr/0013-external-decoders-as-subprocesses.md).

**This is stream mode only.** M17 also has a packet mode — SMS and arbitrary data — and
nothing in `m17-cxx-demod` reads it. That is the next section, and it is a different
program from a different upstream.

### M17 packet mode

Two builds, because `m17-packet-decode` links against libm17:

```sh
sudo apt install libsndfile1-dev cmake gcc make git
git clone https://github.com/M17-Project/libm17 && cd libm17
cmake -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build -j && sudo cmake --install build && cd ..
git clone --recursive https://github.com/M17-Project/M17_Implementations
sudo make -C M17_Implementations/SP5WWP/m17-packet install
```

**This one does not read samples.** It reads one float per symbol, already on the symbol
grid, because it correlates for a syncword rather than recovering a clock. So the chain
has one more node in it than the others do:

> tune the channel → **FM demod** → **Symbol sync** → **M17 packet**

`Symbol sync` is where the sampling instant, the zero level and the scale are decided,
and it shows all three with the evidence behind them. Its `eye` — quoted in each of
those — is the number that says whether it worked: near 1 is every symbol dead on a
level, near 0.5 is a coin toss. If nothing decodes on a burst you can see, try its
`inverted` first; a receiver that inverts the discriminator turns every symbol upside
down and M17's syncword does not survive it.

Leave the `Symbol sync` out and nothing errors — the conversion in front of the decoder
will resample to 4800 S/s and say so — but nothing decodes either, because a resampler
low-passes and decimates and picks no sampling instant. The decoder says which node is
missing when that happens.

### redsea

Also unpackaged, and also a couple of minutes:

```sh
sudo apt install meson ninja-build build-essential libsndfile1-dev libliquid-dev nlohmann-json3-dev
git clone https://github.com/windytan/redsea && cd redsea
meson setup build --buildtype=release && sudo meson install -C build
```

**It reads the composite, not the audio.** RDS rides a suppressed 57 kHz subcarrier —
the third harmonic of the 19 kHz stereo pilot — so what this decoder needs is the FM
discriminator's whole output rather than the part of it you can hear. That has one
consequence and it is the only thing worth knowing about this adapter:

> **Draw the channel wide.** 200 kHz, not 20. A channel sized for listening has already
> filtered the subcarrier away before the demodulator runs, and the decode then finds
> nothing with no error anywhere to say why.

Put an FM demod on the wide channel and switch its `domain` to *frequency*
([ADR-0036](../docs/adr/0036-a-domain-is-a-view-parameter.md)) — if there is a spike at
57 kHz, there is RDS to read, and if there is not, no decoder setting will conjure one.
The same picture answers "is this station in stereo" from the 38 kHz subcarrier, which
nothing decodes yet.

Two knobs. **region** is `rds` or `rbds`: the same five bits are a different program type
in North America, and the PI code translates to a callsign there. **show partial** prints
a name or radiotext before all of its segments have arrived, which is wrong on a long
recording and the only useful setting on a short one — a station sends its name two
characters at a time and a receiver will not commit to one until it has seen all four
segments twice, which is about a second and a half of air.

Below 128 kHz redsea exits rather than decoding badly, and the adapter declares that
floor, so `Identify` skips it on a narrow channel and says why instead of guessing.

### Decoders that are GNU Radio flowgraphs

Most modern decoding in this field ships as a GNU Radio out-of-tree module rather than a
standalone program — LoRa, M17, TEMPEST, satellite telemetry. Those are reached the same
way as everything else: a flowgraph is a program, samples in on stdin and records out on
stdout ([ADR-0032](../docs/adr/0032-a-flowgraph-is-a-program.md)). The flowgraphs ship in
`server/flowgraphs/`.

```sh
sudo apt install gnuradio gnuradio-dev cmake g++ pybind11-dev python3-pil
git clone https://github.com/tapparelj/gr-lora_sdr && cd gr-lora_sdr
cmake -B build -DCMAKE_BUILD_TYPE=Release -DPYTHON_EXECUTABLE=$(which python3.12)
cmake --build build -j && sudo cmake --install build && sudo ldconfig
```

**Mind which Python.** GNU Radio builds its bindings against one CPython, and a machine
can have five. If `python3 -c "import gnuradio.gr"` fails but `python3.12 -c ...` works,
that is the reason — build the module with `-DPYTHON_EXECUTABLE` pointing at the one that
works, and the adapter will find it. The adapter tries `python3.12`, `python3.11`,
`python3.10`, `python3` in that order and reports the *module* as missing rather than the
interpreter, because installing Python is never the fix.

Checking the module is installed costs about half a second, so it is done once when the
server starts rather than on the first click. The startup banner says how many decoders
are actually here.

Only `Dockerfile.full` carries GNU Radio — it is about a gigabyte. A decoder whose
module is missing is not offered in the operation menu at all; `Identify` names it and
says what is absent, which is where that belongs (ADR-0039).

An adapter lists more than one binary where the program has more than one name: the
same dump1090 is `dump1090-mutability` on Debian and `dump1090-fa` from FlightAware, and
the menu names whichever one is actually here.

The ones that take audio go after a demodulator — tune the channel, drop an FM or AM
demod on it, and they appear. The ones that take IQ go straight on the spectrum.

The engine converts and resamples the span to whatever the program wants — `rtl_433`
takes cu8 at 250 kS/s, `multimon-ng` takes signed 16-bit at 22.05 kHz, `minimodem`
insists on a WAV header because it reads through libsndfile — and the record pane says
what it fed it, because that changes what the decoder sees.

Every one of these is checked against the real program rather than against its
documentation. `node --test web/test/adapters.test.mjs` builds a signal with the
matching modulator in `web/test/support/modulate.mjs` — AX.25 with HDLC bit stuffing and
NRZI, Bell 202 as an async serial line, Mode S pulse-position with a correct parity —
runs the adapter on it and asserts the text comes back. A program that is not installed
is skipped, loudly. This is not ceremony: every one of these adapters was first written
from documentation and every one of them was wrong in a way that produced silence
rather than an error — a binary under a different name, a `--quiet` that turns off
stdout rather than the banner, a `-` that getopt eats, a config file without which
direwolf will not start on a machine with no sound card.

### Identify — try all of them at once

One button, next to the `+` on the tab strip, on any node carrying IQ or audio. It runs
every decoder that could read the stream in front of it, over eight seconds ending at
the playhead (or the pinned clip, if there is one), and reports what each one found.
Rows fill in as the decoders finish. Clicking one that found something builds the chain
it describes — the demodulator, then the decoder, with the settings that produced the
result — and lands on its records.

An audio decoder on a channel of IQ is tried behind an FM demodulator *and* an AM one,
because which is right is the question being asked.

Two parts of the report matter more than the list of hits:

- **What was not tried, and why.** Not installed, wrong kind of stream, or wanting more
  bandwidth than the capture ever had. "Nothing decoded this" and "nothing that could
  decode this was tried" are opposite answers.
- **What it decoded and refuses to count.** Told to try everything, multimon-ng's Morse
  demodulator reads a noise blip as `E`, and minimodem will lock onto almost any audio
  and hand back bytes. Both are shown with what they produced and why it does not count,
  rather than ranked next to a real decode. See
  [ADR-0031](../docs/adr/0031-identify-says-what-it-will-not-claim.md).

It costs about 1.8 s for eight seconds at 250 kS/s and 4.8 s at 2.4 MS/s, with the first
row back in roughly half that.

**It runs decoders, not the tool's own nodes.** So the native chain is not in it, and
neither is the despreader — a spread signal comes back from `Identify` as "nothing
decoded this", which is true of every decoder it tried and is not the whole story. Drop
`Despread (DSSS)` on the node yourself; it searches the code catalog and takes about a
second. Folding the native analyzers into `Identify` is wanted and not built.

Three things are worth knowing:

- **These nodes are opaque.** You cannot drill into somebody else's decoder, adjust its
  slicer, or annotate a stage inside it, and the tab is drawn differently to say so.
  That is the trade for 250 protocols; the native chain is there for when you need to
  *understand* a decode rather than get one.
- **Adapters are not droppable.** They are a table in `server/adapters.js`, plus whatever
  is in `SDRFLEX_ADAPTERS` (below). An adapter is a command line, so a *droppable* one
  would be arbitrary code execution on the box — the same reason dropped plugins run in
  your browser instead.
- **A missing program is not in the operation menu** (ADR-0039). `Identify` lists it with
  the reason, and the startup banner counts it. A *radio driver* whose program is missing
  is still listed, greyed, naming what it wants — a short explicit list is a different
  surface from a menu opened over the signal by a gesture.

### Decoders you added

`SDRFLEX_ADAPTERS` names a directory of your own decoders
([ADR-0026](../docs/adr/0026-decoder-packs.md)). One directory per decoder, each holding a
manifest and optionally a flowgraph and a golden capture:

```
~/sdrflex-decoders/
  my-decoder/
    adapter.json      or adapter.mjs, when it needs functions
    flowgraph.py      optional
    fixture.json      optional, with the capture beside it
```

Read at startup. The banner says how many loaded; one that does not load is named with
the reason and skipped, so a typo does not take the others with it. A local decoder is
badged **yours** rather than **ext** in the menu, and cannot take an id that ships with
the tool.

**A world-writable directory is refused.** An adapter is a command line, so anything that
can write there can run programs on this box — the directory's permissions are the
control. `chmod o-w` it.

The full contract, with worked examples for a plain program and a GNU Radio flowgraph, is
in [adding a decoder](../docs/10-adding-a-decoder.md).

## Everything in one command

Ten programs, five of which have to be compiled, one of which is a gigabyte of GNU
Radio, and one of which has to be built against the right CPython or it installs
perfectly and does not import. That is a bad afternoon on a laptop and it is one line
here:

```
SDRFLEX_DOCKERFILE=Dockerfile.full docker compose up -d --build
```

Ten to twenty minutes, about 1.9 GB, and the startup banner then says **9 of 9 external
decoders installed**. There are four images and this is the largest of them:

| Image | Has |
|---|---|
| `Dockerfile` | Node and this repository, and nothing else |
| `Dockerfile.decoders` | ...plus the five packaged decoders |
| `Dockerfile.radio` | ...plus the vendor capture programs |
| `Dockerfile.full` | ...plus GNU Radio, gr-lora_sdr, both M17 builds, redsea and rx_sdr |

Take a smaller one if you know you do not need LoRa, M17, RDS or a Soapy radio — they build
in seconds, and the four are otherwise the same server.

Three things about the full image are worth knowing:

- **It is Ubuntu where the other three are Debian.** GNU Radio is the reason it exists,
  and 24.04 carries 3.10.9.2 where bookworm carries 3.10.5.1 — which is the version
  every flowgraph in `server/flowgraphs/` was checked against. The quieter reason: GNU
  Radio binds its Python against exactly one CPython, and the usual way this goes wrong
  is a machine with several. Here `python3` is 3.12 and it is the one the bindings were
  built for.
- **The from-source decoders are pinned**, not left at `HEAD` — two to commits and
  redsea to a release tag. They are the versions the adapters were checked against;
  moving a pin is a one-line change and a re-run of `web/test/adapters.test.mjs`.
- **The build fails rather than the first click.** The last step imports `lora_sdr`, runs
  `m17-demod`, runs `redsea` and looks for `rx_sdr`. A decoder that did not build shows up in this tool
  as a decoder that is simply not offered, which is the right behavior at runtime and a terrible way
  to find out that an image is wrong.

The image was checked by running the adapter conformance suite inside it —
`node --test web/test/adapters.test.mjs`, 31 of 31 — which is the same set of golden
captures every adapter is checked against on a workstation (ADR-0025).

## Security posture, stated plainly

There is no login. The network is the boundary. On a tailnet that is reasonable, because
only your own devices are on it. On any network with other people on it, it is not.

Two things follow that are worth knowing:

- **Captures are readable by anything that can reach the port.** The library is a
  directory scan of `SDRFLEX_CAPTURES`, and paths outside that directory are refused —
  but everything inside it is on offer.
- **Plugins run in the browser, not on the server** ([ADR-0029](../docs/adr/0029-the-client-owns-the-clock.md)).
  Dropping a `.js` file executes it in your tab's sandbox. It does not execute on the
  box, and that is deliberate.
- **Anything in `SDRFLEX_PLUGINS` runs in every connected browser.** It is a directory
  of JavaScript that the tool hands to tabs and asks them to execute. Treat it the way
  you would treat any directory whose contents run as you — which is to say, put your
  own files in it.
- **Anything that can reach the port can start a radio**, which means spawning one of
  the capture programs above and writing a ring to disk. The driver list is fixed and
  the arguments are built here rather than passed through, so this is not a way to run
  arbitrary commands — but it is a way to use up a dongle and some disk.
- **Anything that can reach the port can spend the assistant's API key**, when the box has
  one. See [The assistant](#the-assistant).
- **Anything that can reach the port can read, write and delete saved sessions.** This is
  the only thing the server writes on a client's behalf, so it is worth knowing what it
  is bounded by: one `.json` per session in `SDRFLEX_SESSIONS` and nowhere else, ids that
  have to match `[a-z0-9-]` before they become a path, and a body over a megabyte refused
  before it is read. A session holds a graph and a capture's name — no samples.

## Saved sessions

Name the work in the `session` box on the source's parameter bar and press enter, and it
is kept. `saved sessions…` next to it lists what is there, opens one, or forgets one.

What is stored is a **recipe** and not a result — the nodes, the parameters you turned by
hand, and which capture — so opening one rebuilds the chain and re-derives every measured
value against the capture as it is now ([ADR-0042](../docs/adr/0042-a-session-is-a-recipe-somewhere-durable.md),
[ADR-0017](../docs/adr/0017-auto-manual-parameters.md)). A few kilobytes each. Nothing is
written until you ask; the name wears an asterisk when the graph has moved since you last
did.

With this server running they live on the box, so the work follows you between browsers
and machines. In a tab with no server they live in that browser. Same JSON either way, so
they are also a `curl` away:

```bash
curl -s host:8722/sessions | jq                 # what is saved
curl -s host:8722/sessions/<id> > backup.json   # one of them
curl -X PUT host:8722/sessions/<id> \
     -H 'content-type: application/json' -d @backup.json
```

A live radio cannot be saved — the samples it was reading are gone, and a session that
can never be opened is worse in a list than one that was refused. Record a ring first and
save that.

## Is it working?

The page tells you which engine it is using — `window.sdrflex.remote` is `true` when it
is talking to a server. `?engine=mock` forces the in-tab engine, which is a complete
tool rather than a degraded mode, and is what the browser tests run against.

If nothing is listening, the page falls back to the in-tab engine in about 150 ms
rather than hanging.
