// The first-time tutorial. It replaces a hint line that sat over the waterfall until the
// first channel was made: on a live radio that is the whole time you are only looking.
//
// Three steps, the three things the tool asks of a newcomer: drag, pick, listen. It plays
// once per browser, and the ? button plays it again. Doing a step moves it on, so somebody
// who follows along never has to press Next.

const KEY = 'sdrflex.tour';

export const STEPS = [
  { title: 'Pick out a signal',
    text: 'Drag across the waterfall, side to side, over a signal you want to look at.',
    until: 'menu' },
  { title: 'Choose what to do with it',
    text: 'A menu opens where you let go. Pick a step, such as FM demod, or Identify to try every decoder.',
    until: 'added' },
  { title: 'Listen',
    text: 'A demodulated channel plays through the speaker button at the bottom. The ? button there shows this again.',
    until: null },
];

export function tourSeen(store) {
  try { return store.getItem(KEY) === 'done'; } catch { return false; }
}

export function markTourSeen(store) {
  try { store.setItem(KEY, 'done'); } catch { /* no store */ }
}

export class Tour {
  constructor(el, store) {
    this.el = el;
    this.store = store;
    this.step = -1;
    // It sits on the waterfall, whose own press starts a drag and takes the pointer: without
    // this, a press on Next began a selection and the button never saw its click.
    if (el.addEventListener) el.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  get open() { return this.step >= 0; }

  show() {
    this.step = 0;
    this._render();
  }

  next() {
    if (!this.open) return;
    if (this.step + 1 >= STEPS.length) { this.close(); return; }
    this.step++;
    this._render();
  }

  /** Something happened that a step was waiting for: move on, as Next would. */
  saw(event) {
    if (this.open && STEPS[this.step].until === event) this.next();
  }

  close() {
    this.step = -1;
    this.el.hidden = true;
    markTourSeen(this.store);
  }

  _render() {
    const s = STEPS[this.step];
    const last = this.step === STEPS.length - 1;
    this.el.innerHTML = `<div class="tour-n">${this.step + 1} of ${STEPS.length}</div>
      <div class="tour-t">${s.title}</div>
      <div class="tour-x">${s.text}</div>
      <div class="tour-b">
        ${last ? '' : '<button class="tour-skip" type="button">skip</button>'}
        <button class="tour-next" type="button">${last ? 'done' : 'next'}</button>
      </div>`;
    this.el.hidden = false;
    this.el.querySelector('.tour-next').addEventListener('click', () => this.next());
    const skip = this.el.querySelector('.tour-skip');
    if (skip) skip.addEventListener('click', () => this.close());
  }
}
