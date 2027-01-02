// The parameter bar: a floating row of pills over the bottom of the canvas.
//
// Cells that had to be scrub-dragged were hard to change and, on a touch screen,
// fought the bar's own horizontal scroll. Tapping a pill now opens a popover with a
// control shaped to the parameter — a list for an enum, a slider for a number, and
// an Auto switch wherever something can derive the value (ADR-0017). Dragging a
// number pill still scrubs, so the fast path survives for a mouse.

export class Strip {
  constructor(el, tip) {
    this.el = el;
    this.tip = tip;
    this.onScrub = null;   // (groupKey, key, value)
    this.onMode = null;    // (groupKey, key, 'auto' | 'manual')
    this.pop = document.createElement('div');
    this.pop.className = 'pop';
    this.pop.hidden = true;
    document.body.appendChild(this.pop);

    addEventListener('pointerdown', (e) => {
      if (this.pop.hidden) return;
      if (!this.pop.contains(e.target) && !e.target.closest('.pill')) this.closePop();
    });
    addEventListener('keydown', (e) => { if (e.key === 'Escape') this.closePop(); });
  }

  closePop() {
    // Whatever was waiting to be committed is committed now, because closing is how
    // somebody says they are finished with it. Cleared first: `commit` re-renders, which
    // comes back through here, and a draft that commits itself twice renames twice.
    const p = this._pending;
    this._pending = null;
    this.pop.hidden = true;
    if (this._openPill && this._openPill.classList) this._openPill.classList.remove('open');
    this._openPill = null;
    if (p) p.commit(p.value);
  }

  render(groups) {
    this.groups = groups;
    const wasOpen = this._openKey;
    // A bar that shows everything is the old strip with round corners. Each group
    // keeps its most-used controls inline and folds the rest behind one pill.
    //
    // How many fit is a question about the window, not about the parameter, so the
    // bar measures itself and folds until it fits. A constant was comfortable on a
    // laptop and pushed the fold pill itself off the edge of a phone — the one
    // control that says there is more.
    for (let inline = 3; inline >= 1; inline--) {
      this._inline = inline;
      this.el.innerHTML = this._layout(groups, inline);
      if (this.el.scrollWidth <= this.el.clientWidth + 1) break;
    }
    this._wire();
    // scrolling with no edge to see is a bar that looks complete and is not
    this.el.classList.toggle('more-right', this.el.scrollWidth > this.el.clientWidth + 1);
    if (wasOpen && !this.pop.hidden) this._reopen(wasOpen);
  }

  _layout(groups, inline) {
    return groups.map((g) => {
      const shown = g.cells;
      if (!shown.length) return '';
      // A run reached by a gesture does not need a chip in the bar as well. It stays in
      // `this.groups`, so `openMore` still finds it; it just stops paying rent here.
      if (g.bar === false) return '';

      // A run you can only read folds away entirely. The source's center and rate are
      // facts about the capture, not controls — they were taking a third of the bar
      // away from the things you actually turn. Nothing inline, and the facts are one
      // tap away. It keeps the shape every other run has — title, then a fold chip —
      // so it sits on the same baseline and folds the same way they do.
      const allRo = foldsWhole(shown);
      const rest = allRo ? shown : shown.slice(inline);
      return `<div class="pgroup" data-g="${g.key}">
        <span class="ptitle">${g.title}</span>
        ${allRo ? '' : shown.slice(0, inline).map((c) => this._pill(g.key, c)).join('')}
        ${rest.length ? `<button class="pill more" data-g="${g.key}" title="${allRo ? `${g.title} — read-only` : `${rest.length} more`}">⋯</button>` : ''}
      </div>`;
    }).join('');
  }

  _mode(c) {
    if (c.type === 'action') return 'action';
    if (c.type === 'ro') return 'ro';
    if (c.type === 'text') return c.canAuto ? (c.mode || 'manual') : 'plain';
    return c.canAuto ? (c.mode || 'manual') : 'plain';
  }

  /**
   * A control is labeled with its current value, not with its own name — the
   * ece444 HUD's rule, where the page counter *is* the contents button because
   * "12/25" already says what it opens. `1024 bins` and `Viridis` identify
   * themselves; the parameter's name belongs in the popover it opens and in its
   * tooltip, not spent on the bar. The auto/manual state survives the loss of the
   * border as a leading dot.
   */
  _pill(gk, c) {
    const mode = this._mode(c);
    const cls = mode === 'auto' ? 'au' : mode === 'ro' ? 'ro' : mode === 'plain' ? 'pl' : 'mn';
    const val = c.fmt ? c.fmt(c.value) : c.value;
    const dot = (mode === 'auto' || mode === 'manual') ? '<i class="dot"></i>' : '';
    return `<button class="pill ${cls}${c.type === 'num' ? ' scrub' : ''}" data-g="${gk}" data-k="${c.key}"
              title="${c.label}${c.unit ? ' · ' + c.unit : ''}" ${c.type === 'ro' ? 'disabled' : ''}>
      ${dot}<span class="pv">${val}</span>${c.unit ? `<span class="pu">${c.unit}</span>` : ''}
    </button>`;
  }

  _find(gk, key) {
    const g = this.groups.find((x) => x.key === gk);
    return g && g.cells.find((c) => c.key === key);
  }

  _wire() {
    for (const more of this.el.querySelectorAll('.pill.more')) {
      more.addEventListener('click', () => this.openMore(more.dataset.g, more));
    }
    for (const pill of this.el.querySelectorAll('.pill:not(.more)')) {
      const gk = pill.dataset.g, key = pill.dataset.k;
      const spec = this._find(gk, key);
      if (!spec || spec.type === 'ro') continue;

      pill.addEventListener('pointerdown', (e) => {
        const start = { x: e.clientX, t: performance.now(), v: spec.value };
        let moved = false;
        try { pill.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ }

        const move = (ev) => {
          const dx = ev.clientX - start.x;
          if (Math.abs(dx) < 4) return;
          moved = true;
          if (spec.type !== 'num') return;
          let v = start.v + dx * (spec.step || 1);
          if (spec.min != null) v = Math.max(spec.min, v);
          if (spec.max != null) v = Math.min(spec.max, v);
          if (spec.integer) v = Math.round(v);
          this.onScrub && this.onScrub(gk, key, v);
        };
        const up = () => {
          pill.removeEventListener('pointermove', move);
          pill.removeEventListener('pointerup', up);
          // a tap opens the control; a drag was the control
          if (!moved && performance.now() - start.t < 600) this.openPop(gk, key, pill);
        };
        pill.addEventListener('pointermove', move);
        pill.addEventListener('pointerup', up);
      });
    }
  }

  /** The folded controls of one group, each opening its own popover. */
  openMore(gk, anchor) {
    const g = this.groups.find((x) => x.key === gk);
    if (!g) return;
    // The same test the layout used, or the chip opens a popover holding nothing.
    const rest = restOf(g, this._inline);
    this._openKey = null;
    if (this._openPill && this._openPill.classList) this._openPill.classList.remove('open');
    this._openPill = anchor;
    // The anchor is a pill when the chip opened it and a bare rect when a gesture did.
    // Only the first kind has a pressed state to show.
    if (anchor.classList) anchor.classList.add('open');

    this.pop.innerHTML = `<div class="pophead"><span>${g.title}</span></div>` +
      `<div class="morelist">${rest.map((c) => {
        const mode = this._mode(c);
        const dot = mode === 'auto' ? 'au' : mode === 'manual' ? 'mn' : 'pl';
        const val = `<span class="mv">${c.fmt ? c.fmt(c.value) : c.value}${c.unit ? ' ' + c.unit : ''}</span>`;
        // a read-only fact is still worth reading — it just does not open anything
        if (c.type === 'ro') return `<div class="moreitem ro"><span class="mk">${c.label}</span>${val}</div>`;
        if (c.type === 'action') return `<button class="moreitem act" data-act="${c.key}"><span class="mk">${c.label}</span></button>`;
        return `<button class="moreitem ${dot}" data-k="${c.key}">
          <span class="mk">${c.label}</span>${val}
        </button>`;
      }).join('')}</div>`;
    this.pop.hidden = false;

    for (const b of this.pop.querySelectorAll('.moreitem')) {
      if (b.dataset.act) {
        b.addEventListener('click', (e) => {
          this.closePop();
          this.onAction && this.onAction(gk, b.dataset.act, e);
        });
      } else {
        b.addEventListener('click', () => this.openPop(gk, b.dataset.k, anchor));
      }
    }
    this._place(anchor);
  }

  /**
   * Keep an open popover open across a re-render of the strip.
   *
   * Two things were wrong here and they compounded.
   *
   * **A folded control has no pill**, so looking one up by key found nothing and this
   * closed the popover. `min` and `max` fold at every width anybody actually uses, so
   * adjusting either one closed the control that was adjusting it — which is what the
   * bug looked like from outside: the slider vanishes the moment you move it. The
   * anchor for a folded control is its group's `more` chip, which is where it was
   * opened from.
   *
   * **And the contents must not be rebuilt.** Re-running `openPop` replaces the range
   * input the pointer is currently dragging, and a native drag does not survive its
   * element being swapped: the popover would stay on screen and stop following the
   * mouse, which is a worse bug than the one being fixed because it looks like the
   * control working. So this re-anchors and repositions, and nothing else — `commit`
   * already keeps the readout current, and the only other thing that can change
   * underneath is the auto button, which is set here directly.
   */
  _reopen(k) {
    // A popover a gesture opened is anchored to the pointer, not to anything the bar
    // draws, so there is nothing to look up and the rect it came with is still right.
    // Looking anyway found nothing and closed the control on its first change.
    const held = this._openPill && !this._openPill.classList ? this._openPill : null;
    const anchor = this.el.querySelector(`.pill[data-g="${k.g}"][data-k="${k.k}"]`)
                || this.el.querySelector(`.pill.more[data-g="${k.g}"]`) || held;
    if (!anchor || !this._find(k.g, k.k)) { this.closePop(); return; }
    if (this._openPill && this._openPill.classList) this._openPill.classList.remove('open');
    this._openPill = anchor;
    if (anchor.classList) anchor.classList.add('open');
    const spec = this._find(k.g, k.k);
    const ab = this.pop.querySelector('[data-act=auto]');
    if (ab && spec) ab.classList.toggle('on', this._mode(spec) === 'auto');
    const note = this.pop.querySelector('.popnote');
    if (note && spec && spec.autoNote && !(spec.note && this._mode(spec) === 'manual')) note.hidden = this._mode(spec) === 'manual';
    this._place(anchor);
  }

  /**
   * Above the thing it belongs to, and on screen.
   *
   * `anchor` only has to answer `getBoundingClientRect`, so a zero-size rect at the
   * pointer is a legal anchor and the popover arrives at the cursor — which is the whole
   * difference between a control you travel to and one that comes to you.
   */
  _place(anchor) {
    const r = anchor.getBoundingClientRect();
    const pr = this.pop.getBoundingClientRect();
    this.pop.style.left = Math.max(8, Math.min(r.left, innerWidth - pr.width - 8)) + 'px';
    // Above, where the bar is; below when there is no room above, as from the source's
    // chip at the top, where clamping to the edge put it over the chip that opened it.
    const above = r.top - pr.height - 8;
    const top = above >= 8 ? above : Math.min(r.bottom + 8, innerHeight - pr.height - 8);
    this.pop.style.top = Math.max(8, top) + 'px';
  }

  openPop(gk, key, pill, keepPosition) {
    const spec = this._find(gk, key);
    if (!spec) return;
    this._openKey = { g: gk, k: key };
    if (this._openPill && this._openPill.classList) this._openPill.classList.remove('open');
    this._openPill = pill;
    if (pill.classList) pill.classList.add('open');

    const mode = this._mode(spec);
    const auto = spec.canAuto
      ? `<button class="autobtn${mode === 'auto' ? ' on' : ''}" data-act="auto">⟲ auto</button>` : '';

    let body = '';
    if (spec.type === 'enum') {
      // Labelled through the cell's own formatter, so a list of node ids reads as the
      // nodes and `0 µs` does not read as `0`. The pill has always formatted its value;
      // the options beneath it were showing the raw one.
      const label = (v) => (spec.fmt ? spec.fmt(v) : v);
      body = `<div class="popopts">${spec.values.map((v) =>
        `<button class="opt${String(v) === String(spec.value) ? ' on' : ''}" data-v="${v}">${label(v)}</button>`).join('')}</div>`;
    } else if (spec.type === 'multi') {
      // A set, not a choice. The valid members are a fixed list the program itself
      // publishes, so typing them was asking somebody to remember two dozen
      // case-sensitive names and a separator — and getting either wrong produced no
      // decode and a usage message about sample rates.
      const on = new Set(String(spec.value || '').trim().split(/\s+/).filter(Boolean));
      body = `<div class="popopts multi">${(spec.values || []).map((v) =>
        `<button class="opt${on.has(v) ? ' on' : ''}" data-m="${v}">` +
        `<i class="tick">${on.has(v) ? '✓' : ''}</i>${spec.fmt ? spec.fmt(v) : v}</button>`).join('')}</div>` +
        (spec.hint ? `<div class="popnote">${spec.hint}</div>` : '');
    } else if (spec.type === 'text') {
      // A sync word is something you know and type, not something you slide to. It
      // had been falling through to the numeric control, which put a range slider
      // under a string of hex.
      body = `<div class="poptext">
          <input type="text" spellcheck="false" autocomplete="off"
                 placeholder="${spec.placeholder || ''}" value="${String(spec.value ?? '')}">
        </div>` + (spec.hint ? `<div class="popnote">${spec.hint}</div>` : '');
    } else if (spec.type === 'num') {
      const lo = spec.min != null ? spec.min : spec.value / 4;
      const hi = spec.max != null ? spec.max : spec.value * 4;
      body = `
        <div class="popnum">
          <button class="nudge" data-d="-1">−</button>
          <input type="range" min="${lo}" max="${hi}" step="${spec.integer ? 1 : (hi - lo) / 400}" value="${spec.value}">
          <button class="nudge" data-d="1">+</button>
        </div>
        ${spec.scale
          // A frequency is something you often know exactly, and a slider cannot land on
          // 433.920 MHz. So a cell that says what its unit is worth takes a typed value too,
          // in that unit; the phone brings up its number pad for it.
          ? `<div class="popval"><input class="popin" type="text" inputmode="decimal" spellcheck="false"
                 autocomplete="off" value="${typedValue(spec)}"><span>${spec.unit}</span></div>`
          : `<div class="popval">${spec.fmt ? spec.fmt(spec.value) : spec.value}${spec.unit ? ' ' + spec.unit : ''}</div>`}`;
    }

    this.pop.innerHTML =
      `<div class="pophead"><span>${spec.label}</span>${auto}</div>${body}` +
      (mode === 'auto' && spec.autoNote ? `<div class="popnote">from ${spec.autoNote}</div>`
        : mode === 'manual' && spec.note ? `<div class="popnote">${spec.note}</div>` : '');
    this.pop.hidden = false;

    const commit = (v) => {
      this.onScrub && this.onScrub(gk, key, v);
      const s = this._find(gk, key) || spec;
      const typed = this.pop.querySelector('.popin');
      if (typed) { if (document.activeElement !== typed) typed.value = typedValue({ ...s, value: v }); return; }
      const out = this.pop.querySelector('.popval');
      if (out) out.textContent = (s.fmt ? s.fmt(v) : v) + (s.unit ? ' ' + s.unit : '');
    };

    for (const b of this.pop.querySelectorAll('.opt[data-v]')) {
      b.addEventListener('click', () => { commit(b.dataset.v); this.closePop(); });
    }
    // A multi-select stays open: picking three of something is three clicks, and a
    // popover that closed after each one would be three trips back to the pill.
    for (const b of this.pop.querySelectorAll('.opt[data-m]')) {
      b.addEventListener('click', () => {
        const chosen = [...this.pop.querySelectorAll('.opt[data-m].on')].map((x) => x.dataset.m);
        const next = b.classList.contains('on')
          ? chosen.filter((v) => v !== b.dataset.m)
          : chosen.concat(b.dataset.m);
        // Kept in the order the list offers them rather than the order they were
        // clicked, so the same set always reads the same way.
        const ordered = (spec.values || []).filter((v) => next.includes(v));
        b.classList.toggle('on');
        b.querySelector('.tick').textContent = b.classList.contains('on') ? '✓' : '';
        commit(ordered.join(' '));
      });
    }
    const text = this.pop.querySelector('.poptext input');
    if (text) {
      // Two kinds of text, and the difference is whether a half-typed value means
      // anything. A sync word does: every character narrows the framing and you watch it
      // happen, so it commits as you type. A *name* does not — committing "t", "th",
      // "the" saves three times and calls the work "th" twice on the way. So a spec can
      // ask to be committed when the person says they are finished, which is Enter or
      // clicking away, and this holds the draft in the meantime.
      const onEnter = spec.commit === 'enter';
      if (onEnter) {
        this._pending = { gk, key, value: text.value, commit };
        text.addEventListener('input', () => { this._pending.value = text.value; });
      } else {
        text.addEventListener('input', () => commit(text.value));
      }
      text.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.closePop(); });
      // the caret belongs here the moment it opens; there is nothing else to do in it
      setTimeout(() => { text.focus(); text.select(); }, 0);
    }
    const range = this.pop.querySelector('input[type=range]');
    const typed = this.pop.querySelector('.popin');
    if (typed) {
      // Committed when the person says they are done, Enter or tapping away, not per key:
      // "4", "43", "433" on the way to 433.92 MHz would retune three times to nonsense.
      const done = () => {
        let v = parseFloat(typed.value.replace(',', '.')) * spec.scale;
        if (!Number.isFinite(v)) { typed.value = typedValue(this._find(gk, key) || spec); return; }
        if (spec.min != null) v = Math.max(spec.min, v);
        if (spec.max != null) v = Math.min(spec.max, v);
        if (spec.integer) v = Math.round(v);
        commit(v);
        typed.value = typedValue({ ...spec, value: v });
        if (range) range.value = v;
      };
      typed.addEventListener('change', done);
      typed.addEventListener('keydown', (e) => { if (e.key === 'Enter') { typed.blur(); } });
    }
    if (range) {
      range.addEventListener('input', () => {
        let v = parseFloat(range.value);
        if (spec.integer) v = Math.round(v);
        commit(v);
      });
    }
    for (const b of this.pop.querySelectorAll('.nudge')) {
      b.addEventListener('click', () => {
        const s = this._find(gk, key) || spec;
        const d = parseInt(b.dataset.d, 10);
        const stepAmt = s.integer ? 1 : ((s.max ?? s.value * 4) - (s.min ?? 0)) / 100;
        let v = s.value + d * stepAmt;
        if (s.min != null) v = Math.max(s.min, v);
        if (s.max != null) v = Math.min(s.max, v);
        commit(s.integer ? Math.round(v) : v);
        if (range) range.value = v;
      });
    }
    const ab = this.pop.querySelector('[data-act=auto]');
    if (ab) {
      ab.addEventListener('click', () => {
        this.onMode && this.onMode(gk, key, ab.classList.contains('on') ? 'manual' : 'auto');
      });
    }

    if (!keepPosition) this._place(pill);
  }
}

/**
 * Does this whole run fold away, or does it keep controls on the bar?
 *
 * A run you can only read has nothing to turn, so all of it goes behind one chip. An
 * action is not a control either — it opens something rather than holding a value — so
 * a run of facts with a door at the end still folds like a run of facts. Both the
 * layout and the popover have to agree about this: when they did not, the chip drew
 * correctly and opened onto an empty list.
 */
/**
 * What the fold chip opens.
 *
 * Normally the inline pills are the first few and the popover holds the remainder. Two
 * runs have no inline pills at all and the remainder is the whole thing: one whose cells
 * are all facts, and one that has left the bar entirely for a gesture. Slicing the first
 * three off the second kind silently dropped fft, colormap and speed — the three you
 * reach for most — out of the surface that had just become their only home.
 */
function restOf(g, inline) {
  return (foldsWhole(g.cells) || g.bar === false) ? g.cells : g.cells.slice(inline);
}

function foldsWhole(cells) {
  // A run holds nothing worth an inline pill when none of it is a control you would
  // turn *while watching the signal*. Read-only facts and actions were the original
  // two; a name you type and commit with enter is the third, and leaving it out had a
  // consequence nobody intended. The session cell landed in the source's run, the
  // `every` went false, and the source's center and rate — the two facts the comment
  // above this file's layout says are "not controls" and should fold — came back inline.
  // An unrelated feature un-hid them, and the rule was right the whole time.
  return cells.every((c) => c.type === 'ro' || c.type === 'action'
                         || (c.type === 'text' && c.commit === 'enter'));
}

/** A number cell's value in the unit it is shown in, for typing over: 433.92, not 433.9200. */
function typedValue(spec) {
  return String(+(spec.value / spec.scale).toFixed(6));
}

