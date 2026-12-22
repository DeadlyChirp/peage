import { makeCustomers } from '../src/demo/customers.ts';
import { advance, band, rest, settled, UP, type Arm, type Drive, type Point } from './arm.ts';

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const BANDS = 11;
const SWEEP = 1.25;
const SVG = 'http://www.w3.org/2000/svg';

/** One flag per customer the agent wants to delete: does this one owe money? Taken from the real demo file. */
const owing = makeCustomers().filter((c) => c.last_order < '2021-12-31').map((c) => c.unpaid_eur > 0);

/**
 * The first screen's moving parts: the arm and the dots. Everything is drawn at once, without waiting for
 * a frame; frames are only used to move from one state to the next.
 */
export class Scene {
  readonly #gate: HTMLElement;
  readonly #field: HTMLElement;
  readonly #canvas: HTMLCanvasElement;
  readonly #svg: SVGSVGElement;
  readonly #onLift: () => void;
  readonly #shapes: { shadow: SVGPolygonElement; bands: SVGPolygonElement[]; hit: SVGPolygonElement; tab: SVGGElement; booth: SVGGElement };

  #arm: Arm = rest();
  #drive: Drive = 'drop';
  #gone = 0; // 0: every dot is there, 1: none
  #goal = 0;
  #pivot: Point = { x: 0, y: 0 };
  #length = 0;
  #small = false;
  #last = 0;
  #frame = 0;
  #free = true;

  constructor(gate: HTMLElement, onLift: () => void) {
    this.#gate = gate;
    this.#field = gate.querySelector<HTMLElement>('#field')!;
    this.#canvas = gate.querySelector<HTMLCanvasElement>('#dots')!;
    this.#svg = gate.querySelector<SVGSVGElement>('#arm')!;
    this.#onLift = onLift;
    const make = <K extends 'polygon' | 'g'>(name: K, className: string) => {
      const node = document.createElementNS(SVG, name);
      node.setAttribute('class', className);
      this.#svg.append(node);
      return node;
    };
    const shadow = make('polygon', 'shadow');
    const booth = make('g', 'booth');
    booth.innerHTML = `<rect class="cabinet-shade" x="-40" y="-58" width="92" height="150" rx="7"/><rect class="cabinet" x="-46" y="-64" width="92" height="150" rx="7"/><rect class="foot" x="-54" y="82" width="108" height="10" rx="3"/>
      <rect class="lamp" x="-27" y="26" width="54" height="50" rx="5"/><path class="cross" d="M-13 38 13 64M13 38-13 64"/><path class="arrow" d="M0 66V38M-13 50 0 37l13 13"/>`;
    const bands = Array.from({ length: BANDS }, (_, i) => make('polygon', i % 2 ? 'white' : 'red'));
    const hub = make('g', 'hub');
    hub.innerHTML = '<circle r="25"/><circle class="bolt" r="8"/>';
    const tab = make('g', 'tab');
    tab.innerHTML = '<path d="M-50-52a8 8 0 0 1 8-8h84a8 8 0 0 1 8 8v26a8 8 0 0 1-8 8H9L0-9l-9-9h-33a8 8 0 0 1-8-8z"/><text y="-32"></text>';
    const hit = make('polygon', 'hit');
    this.#shapes = { shadow, bands, hit, tab, booth };
    this.#listen(hit);
    new ResizeObserver(() => this.#measure()).observe(gate);
    document.fonts.ready.then(() => this.#measure());
    this.#measure();
  }

  label(text: string): void {
    this.#shapes.tab.querySelector('text')!.textContent = text;
  }

  /** `gone`: whether the dots should be there. The arm and the dots move on their own clocks. */
  set(open: boolean, gone: boolean, locked: boolean): void {
    this.#drive = open ? 'lift' : 'drop';
    this.#goal = gone ? 1 : 0;
    this.#free = !locked;
    if (calm.matches) {
      this.#arm = rest(open ? UP : 0);
      this.#gone = this.#goal;
      this.#draw();
    } else this.#run();
  }

  #listen(hit: SVGPolygonElement): void {
    const angleAt = (e: PointerEvent) => {
      const box = this.#gate.getBoundingClientRect();
      return Math.atan2(this.#pivot.y - (e.clientY - box.top), this.#pivot.x - (e.clientX - box.left));
    };
    let from: number | null = null;
    hit.addEventListener('pointerdown', (e) => {
      if (!this.#free) return;
      from = angleAt(e) - this.#arm.angle;
      hit.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    hit.addEventListener('pointermove', (e) => {
      if (from === null) return;
      this.#drive = { held: Math.min(UP, Math.max(0, angleAt(e) - from)) };
      this.#run();
      if (this.#drive.held > 0.62) release();
    });
    const release = () => {
      if (from === null) return;
      from = null;
      const lifted = this.#arm.angle > 0.3 || (typeof this.#drive === 'object' && this.#drive.held > 0.3);
      this.#drive = lifted ? 'lift' : 'drop';
      this.#run();
      if (lifted) this.#onLift();
    };
    hit.addEventListener('pointerup', release);
    hit.addEventListener('pointercancel', release);
  }

  #measure(): void {
    const gate = this.#gate.getBoundingClientRect();
    const field = this.#field.getBoundingClientRect();
    if (gate.width === 0) return;
    const small = gate.width < 700;
    this.#small = small;
    this.#pivot = { x: gate.width - (small ? 40 : Math.max(108, (gate.width - 1240) / 2 + 60)), y: field.bottom - gate.top };
    this.#length = this.#pivot.x - (small ? 12 : 36);
    this.#svg.setAttribute('viewBox', `0 0 ${gate.width} ${gate.height}`);
    this.#shapes.booth.setAttribute('transform', `translate(${this.#pivot.x} ${this.#pivot.y})${small ? ' scale(.62)' : ''}`);
    this.#svg.querySelector('.hub')!.setAttribute('transform', `translate(${this.#pivot.x} ${this.#pivot.y})${small ? ' scale(.62)' : ''}`);
    this.#draw();
  }

  #run(): void {
    if (this.#frame) return;
    this.#last = performance.now();
    const tick = (now: number) => {
      const seconds = Math.min(0.05, (now - this.#last) / 1000);
      this.#last = now;
      this.#arm = advance(this.#arm, this.#drive, seconds);
      const step = seconds / SWEEP;
      // The dots leave once the way is open.
      if (this.#goal === 1 && this.#arm.angle > 0.5) this.#gone = Math.min(1, this.#gone + step);
      if (this.#goal === 0) this.#gone = Math.max(0, this.#gone - step * 2);
      this.#draw();
      const done = settled(this.#arm, this.#drive) && this.#gone === this.#goal;
      this.#frame = done ? 0 : requestAnimationFrame(tick);
    };
    this.#frame = requestAnimationFrame(tick);
  }

  #draw(): void {
    const { shadow, bands, hit, tab } = this.#shapes;
    const [arm, pivot, length] = [this.#arm, this.#pivot, this.#length];
    const write = (points: Point[], dx = 0, dy = 0) => points.map((p) => `${(p.x + dx).toFixed(1)},${(p.y + dy).toFixed(1)}`).join(' ');
    const start = 0.02;
    const slant = Math.min(0.022, 22 / length);
    const cut = (i: number) => start + ((1 - start) * i) / BANDS;
    for (const [i, shape] of bands.entries()) shape.setAttribute('points', write(band(arm, pivot, length, cut(i), cut(i + 1), slant)));
    const cuts = Array.from({ length: BANDS + 1 }, (_, i) => cut(i));
    const pieces = cuts.slice(1).map((c, i) => band(arm, pivot, length, cuts[i]!, c, 0));
    const outline = [...pieces.flatMap((p) => [p[0]!, p[1]!]), ...pieces.toReversed().flatMap((p) => [p[2]!, p[3]!])];
    const lift = 7 + arm.angle * 22; // the higher the arm, the further its shadow
    shadow.setAttribute('points', write(outline, lift, lift + 3));
    const near = band(arm, pivot, length, 0.05, 1, 0);
    const [nx, ny] = [Math.sin(arm.angle) * 22, -Math.cos(arm.angle) * 22];
    hit.setAttribute('points', [near[0]!, near[1]!].map((p) => `${p.x - nx},${p.y - ny}`).concat([near[2]!, near[3]!].map((p) => `${p.x + nx},${p.y + ny}`)).join(' '));
    const [a] = band(arm, pivot, length, 0.84, 0.85, 0);
    tab.setAttribute('transform', `translate(${a!.x} ${a!.y - (this.#small ? 11 : 20)}) rotate(${(arm.angle * 180) / Math.PI})${this.#small ? ' scale(.72)' : ''}`);
    this.#dots();
  }

  #dots(): void {
    const width = this.#canvas.clientWidth;
    const height = this.#canvas.clientHeight;
    if (width === 0 || height === 0) return;
    const scale = Math.min(3, devicePixelRatio || 1);
    if (this.#canvas.width !== Math.round(width * scale) || this.#canvas.height !== Math.round(height * scale)) {
      this.#canvas.width = Math.round(width * scale);
      this.#canvas.height = Math.round(height * scale);
    }
    const ink = this.#canvas.getContext('2d')!;
    ink.setTransform(scale, 0, 0, scale, 0, 0);
    ink.clearRect(0, 0, width, height);
    if (this.#gone >= 1) return;
    let cell = Math.sqrt((width * height) / owing.length);
    while (Math.floor(width / cell) * Math.floor(height / cell) < owing.length) cell *= 0.995;
    const columns = Math.floor(width / cell);
    const styles = getComputedStyle(this.#canvas);
    const colours = [styles.getPropertyValue('--dot'), styles.getPropertyValue('--dot-owing')];
    for (const kind of [0, 1]) {
      ink.fillStyle = colours[kind]!;
      ink.beginPath();
      for (const [i, owes] of owing.entries()) {
        if (Number(owes) !== kind) continue;
        const [column, row] = [i % columns, Math.floor(i / columns)];
        const x = (column + 0.5) * cell;
        const y = (row + 0.5) * cell;
        // The wave starts at the tip of the arm, where the way opens first.
        const late = (x / width) * 0.62 + ((i * 7919) % 97) / 97 * 0.12;
        const left = 1 - Math.min(1, Math.max(0, (this.#gone - late) / 0.26));
        const r = cell * (kind ? 0.43 : 0.31) * left;
        if (r <= 0.05) continue;
        const rise = (1 - left) * 30;
        ink.moveTo(x + r, y - rise);
        ink.arc(x, y - rise, r, 0, 6.2832);
      }
      ink.fill();
    }
  }
}
