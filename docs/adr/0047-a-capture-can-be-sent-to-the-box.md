# ADR-0047: A capture can be sent to the box, and a box on this machine opens it in place

**Status:** Accepted 2027-01-01. Revisits the stance in `server/library.js` that a dropped
capture is "a file in the wrong place" once the engine is on a box
([ADR-0029](0029-the-client-owns-the-clock.md)). Keeps
[ADR-0026](0026-decoder-packs.md)'s line: code is never sent to the box.

## Context

With the engine on a box, the library is one folder on that box. Opening a capture meant
putting it there first, by hand. On a laptop running the box in Docker that meant
restarting with the folder mounted. On a phone talking to hermes it was impossible.

A browser never tells a page where a dropped or picked file lives on disk. So the box
cannot open a dropped file in place. It can only be sent a copy.

## Decision

**Two ways in, for two situations.**

- **Same machine: browse, no copy.** `SDRFLEX_BROWSE` names folders the box may read.
  "Open from this computer…" walks them and opens a capture where it sits. It is off
  unless set. The images set `home=/browse`, which browses nothing until a folder is
  mounted there. Every id goes through `resolveInside`.
- **Another machine: send it.** Dropping or picking a capture on a box uploads it to
  `SDRFLEX_UPLOADS` (`/uploads` in the images), then opens it. It is listed in the library
  as "sent from a page", with the id `+name`.

**Uploads are data, in pieces, and never overwrite.**

- `PUT /uploads/<name>?offset&total[&done]`, 32 MB a piece. Memory stays flat, each request
  stays under a proxy's limit (Cloudflare's is 100 MB), and an upload that was cut off
  carries on from the partial file.
- The name must be a capture or a `.sigmf-meta`, in letters, digits, dot, dash and
  underscore. There is a size limit (`SDRFLEX_UPLOAD_MAX`, 4 GB) and 1 GB must stay free
  on the disk.
- A finished file is never replaced. The page skips a name taken by the same number of
  bytes, and picks `-2`, `-3`, … for one taken by something else. Nothing removes an
  upload. That is left to the person who owns the disk.

## Consequences

- There is no authentication, as with everything else on the box. Anyone who can reach
  the port can now fill the uploads folder up to the free-space margin, and, with
  browsing on, read the browsed folders. Browsing belongs on `127.0.0.1` only.
- Over a slow link a large capture takes as long as the link takes. Browsing does not
  help there, because the file is on the other machine.
