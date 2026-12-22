import agent from '../results/agent.json' with { type: 'json' };
import { recompute, reseal, verify, type Entry } from '../src/core/audit.ts';
import { canonical } from '../src/core/canonical.ts';
import { openBooth, openLocalBooth, type Booth, type Refusal } from './booth.ts';
import { number, type Copy, type Lang } from './copy.ts';
import { openingRoll } from './opening.ts';
import { Scene } from './scene.ts';
import { rollHtml, type Roll } from './slips.ts';

export type State = 'waiting' | 'yes' | 'no' | 'forged' | 'resealed';

/** The first screen: one barrier, then the log that remembers who opened it. */
export class Gate {
  readonly #root: HTMLElement;
  readonly #scene: Scene;
  readonly #find = <T extends HTMLElement>(id: string) => this.#root.querySelector<T>(`#${id}`)!;
  #copy: Copy;
  #lang: Lang;
  #state: State = 'waiting';
  #answer: 'yes' | 'no' = 'yes';
  #roll: Roll = openingRoll();
  /** The log as the server wrote it, kept to put things right after a forgery. */
  #real: Roll | null = null;
  #booth: Promise<Booth> | null = null;
  #local: Refusal | false | null = null;
  #rubbing = 0;

  constructor(root: HTMLElement, copy: Copy, lang: Lang) {
    this.#root = root;
    this.#copy = copy;
    this.#lang = lang;
    this.#scene = new Scene(root, () => void this.#decide(true));
    this.render();
    // A visitor who does something gets a booth ready before they reach the lever. Robots and passers-by cost nothing.
    for (const event of ['pointerdown', 'pointermove', 'keydown', 'touchstart'] as const) {
      addEventListener(event, () => void this.booth().catch(() => undefined), { once: true, passive: true });
    }
    this.#find('roll').addEventListener('pointermove', (e) => this.#rub(e));
    this.#find('roll').addEventListener('pointerdown', () => { this.#rubbing = 0; });
  }

  speak(copy: Copy, lang: Lang): void {
    this.#copy = copy;
    this.#lang = lang;
    this.render();
  }

  /** The visitor's booth, with the recorded calls already made: the last one is waiting at the barrier. */
  booth(): Promise<Booth> {
    this.#booth ??= (async () => {
      let booth = await openBooth();
      try {
        await this.#play(booth);
      } catch {
        booth = await openLocalBooth('down');
        await this.#play(booth);
      }
      this.#local = booth.local;
      this.#renderProof();
      return booth;
    })();
    return this.#booth;
  }

  async #play(booth: Booth): Promise<void> {
    for (const { tool, args } of agent.shown.before) await booth.call(tool, args);
    const { log } = await booth.state();
    if (this.#state === 'waiting') {
      this.#roll = { ...log };
      this.#renderRoll();
    }
  }

  async #decide(yes: boolean): Promise<void> {
    if (this.#state !== 'waiting') return;
    this.#answer = yes ? 'yes' : 'no';
    this.#state = this.#answer;
    this.#root.dataset.busy = 'true';
    // The arm obeys the hand at once. The words and the dots wait for the server's answer.
    this.#scene.set(yes, false, true);
    this.#root.dataset.open = String(yes);
    this.#renderControls();
    try {
      await this.#settle(await this.booth(), yes);
    } catch {
      // The booth went away in between (an hour passed, or the network did): the same scene again, inside the page.
      this.#booth = openLocalBooth('down').then(async (booth) => { await this.#play(booth); this.#local = booth.local; return booth; });
      await this.#settle(await this.#booth, yes);
    }
    delete this.#root.dataset.busy;
    this.render();
    this.#show();
  }

  async #settle(booth: Booth, yes: boolean): Promise<void> {
    const asked = agent.shown.before.at(-1)!;
    const find = async () => (await booth.state()).pending.find((w) => w.tool === asked.tool && canonical(w.args) === canonical(asked.args));
    let waiting = await find();
    if (!waiting) { // a request expires after ten minutes: an agent that is still there asks again
      await booth.call(asked.tool, asked.args);
      waiting = await find();
    }
    if (!waiting) throw new Error('nothing is waiting at the barrier');
    await booth.answer(waiting, yes);
    let passed = false;
    for (const { tool, args } of agent.shown.after) passed = !(await booth.call(tool, args)).isError;
    // What the screen is about to say must be what happened.
    if (passed !== yes) throw new Error('the barrier did not follow the answer');
    const { log } = await booth.state();
    this.#roll = {
      ...log, target: log.entries.findIndex((e) => e.kind === 'approval'),
      verdict: await verify(log.entries, log.checkpoint, booth.publicKey), hashes: await recompute(log.entries),
    };
    this.#real = this.#roll;
  }

  #rub(e: PointerEvent): void {
    const slip = (e.target as Element).closest<HTMLElement>('.slip.target');
    if (!slip || (e.pointerType === 'mouse' && e.buttons === 0)) return;
    this.#rubbing += Math.abs(e.movementX) + Math.abs(e.movementY);
    slip.querySelector<HTMLElement>('.word')!.style.opacity = String(Math.max(0, 1 - this.#rubbing / 160));
    if (this.#rubbing > 160) void this.#forge();
  }

  /** Rubs out the yes, or turns the no into a yes, in a copy of the log. Then checks it as anybody could. */
  async #forge(): Promise<void> {
    if (!this.#real || (this.#state !== 'yes' && this.#state !== 'no')) return;
    this.#state = 'forged';
    const at = this.#real.target;
    const entries = this.#real.entries.map((entry, i) => (i === at ? { ...entry, data: { ...entry.data, answer: this.#answer === 'yes' ? '' : 'yes' } } : entry));
    await this.#check(entries);
  }

  async #reseal(): Promise<void> {
    this.#state = 'resealed';
    await this.#check(await reseal(this.#roll.entries));
  }

  async #check(entries: Entry[]): Promise<void> {
    const { publicKey } = await this.booth();
    const { checkpoint, target } = this.#roll;
    this.#roll = {
      entries, checkpoint, verdict: await verify(entries, checkpoint, publicKey), hashes: await recompute(entries),
      ...(target === undefined ? {} : { target, ...(this.#answer === 'yes' ? { rubbed: target } : {}) }),
    };
    this.render();
    this.#show();
  }

  #restore(): void {
    if (!this.#real) return;
    this.#state = this.#answer;
    this.#roll = this.#real;
    this.render();
    this.#show();
  }

  #again(): void {
    this.#booth = null;
    this.#real = null;
    this.#local = null;
    this.#state = 'waiting';
    this.#roll = openingRoll();
    this.render();
    this.#root.scrollIntoView({ block: 'start' });
    void this.booth();
  }

  /** On a wide screen the strip is longer than the road: bring the ticket in question into view. */
  #show(): void {
    const roll = this.#find('roll');
    const slip = roll.querySelector<HTMLElement>('.mine');
    if (slip && roll.scrollWidth > roll.clientWidth) roll.scrollLeft = slip.offsetLeft - roll.offsetLeft - 12;
  }

  render(): void {
    const t = this.#copy;
    const busy = this.#root.dataset.busy === 'true';
    const shown = busy ? 'waiting' : this.#state;
    const open = this.#state !== 'waiting' && this.#answer === 'yes';
    this.#root.dataset.state = this.#state;
    this.#root.dataset.open = String(open);
    this.#root.dataset.gone = String(open && !busy);
    this.#scene.label(t.tab);
    this.#scene.set(open, open && !busy, this.#state !== 'waiting');
    this.#find('dots').setAttribute('aria-label', open ? t.dotsLabel.none : t.dotsLabel.all);
    const left = this.#roll.entries.map(({ data }) => (data.figures as { left?: number } | undefined)?.left).find((n) => n !== undefined);
    this.#root.querySelector('.legend')!.textContent = open && !busy && left !== undefined ? t.dotsGone(number(this.#lang, left)) : t.dots;
    this.#find('headline').textContent = t.headline[shown];
    this.#find('under').textContent = shown === 'forged' ? t.under.forged(this.#roll.verdict?.broken.length ?? 0) : t.under[shown];
    this.#renderControls();
    this.#renderRoll();
    this.#renderProof();
  }

  #renderRoll(): void {
    // Before the answer the stopped ticket comes last: the stamp has nothing to protect yet.
    const roll = this.#state === 'waiting' ? { ...this.#roll, checkpoint: null } : this.#roll;
    this.#find('roll').innerHTML = rollHtml(roll, this.#copy, this.#lang);
  }

  #renderProof(): void {
    const { proof } = this.#copy;
    this.#find('proof').textContent = `${proof.before} ${this.#local === null ? '' : this.#local ? `${proof.why[this.#local]} ${proof.local}` : proof.live}`;
  }

  #renderControls(): void {
    const t = this.#copy;
    const busy = this.#root.dataset.busy === 'true';
    const button = (text: string, act: () => unknown, quiet = false) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = quiet ? 'button quiet' : 'button';
      b.textContent = text;
      b.disabled = busy;
      b.addEventListener('click', () => void act());
      return b;
    };
    const say = (text: string) => Object.assign(document.createElement('p'), { textContent: text });
    const parts: Record<State, () => HTMLElement[]> = {
      waiting: () => [button(t.lift, () => this.#decide(true)), button(t.keep, () => this.#decide(false), true)],
      yes: () => (busy ? [] : [say(t.dare[this.#answer]), button(t.rub[this.#answer], () => this.#forge()), button(t.again, () => this.#again(), true)]),
      no: () => parts.yes(),
      forged: () => [button(t.reseal, () => this.#reseal()), button(t.restore, () => this.#restore(), true), button(t.again, () => this.#again(), true)],
      resealed: () => [button(t.restore, () => this.#restore()), button(t.again, () => this.#again(), true)],
    };
    const controls = this.#find('controls');
    const hadFocus = controls.contains(document.activeElement);
    controls.replaceChildren(...parts[this.#state]());
    if (hadFocus) controls.querySelector('button')?.focus({ preventScroll: true });
  }
}
