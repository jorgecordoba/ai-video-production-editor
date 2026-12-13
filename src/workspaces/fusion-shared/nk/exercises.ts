/**
 * Hands-on compositing exercises (Nuke workflow). Each one builds a start
 * graph from generated images (no media needed), states the goal, checks the
 * user's result with the float evaluator and can load a reference solution.
 * The tutorial in tutorials/nuke-compositing/ walks through the same tasks.
 */
import type { CompNode, CompParamValue, Composition } from '../compModel.ts';
import { addNode, connect, createComposition, createNode, getNode } from '../compModel.ts';
import { arrangeNuke } from '../compModelExt.ts';
import { nkDefaults } from './framework.ts';
import { evaluateNk, sampleAt } from './evaluate.ts';
import { getNkOp } from './registry.ts';
import { luma } from './image.ts';

export type CheckResult = { ok: boolean; message: string; details: string[] };

export type NkExercise = {
  id: string;
  title: string;
  level: 'Basics' | 'Intermediate' | 'Advanced';
  /** What to achieve, one paragraph. */
  goal: string;
  /** Why it matters (short theory). */
  theory: string;
  steps: string[];
  /** Hint shown after a failed check. */
  hint: string;
  build(): Composition;
  solution(): Composition;
  check(comp: Composition): CheckResult;
};

// ── Graph helpers ───────────────────────────────────────────────────────────

const W = 320;
const H = 180;

type G = { comp: Composition; n(op: string, name: string, params?: Record<string, CompParamValue>): string; wire(from: string | null, to: string, port?: string): void; out(from: string): void; done(): Composition };

function graph(name: string): G {
  const g: G = {
    comp: createComposition({ name, width: W, height: H, fps: 24, durationSeconds: 2 }),
    n(op, nodeName, params = {}) {
      const def = getNkOp(op);
      if (!def) throw new Error(`Unknown nk op ${op}`);
      const node = createNode('nk', { name: nodeName, params: { ...nkDefaults(def), op: def.id, ...params }, x: g.comp.nodes.length * 160, y: 0 });
      g.comp = addNode(g.comp, node);
      return node.id;
    },
    wire(from, to, port = 'input') {
      g.comp = connect(g.comp, from, to, port);
    },
    out(from) {
      g.comp = connect(g.comp, from, g.comp.outputNodeId, 'input');
    },
    done() {
      return { ...arrangeNuke(g.comp), name };
    },
  };
  g.comp = { ...g.comp, nodes: g.comp.nodes.map((node) => (node.type === 'output' ? { ...node, name: 'Write1' } : node)) };
  return g;
}

const rgba = (key: string, [r, g, b, a]: [number, number, number, number]) => ({ [`${key}_r`]: r, [`${key}_g`]: g, [`${key}_b`]: b, [`${key}_a`]: a });

const nkNodes = (comp: Composition, op?: string): CompNode[] => comp.nodes.filter((node) => node.type === 'nk' && node.enabled && (!op || String(node.params.op).toLowerCase() === op.toLowerCase()));
const fmt = (v: number) => v.toFixed(3);
const close = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
const result = (details: string[], fails: string[], okMessage: string): CheckResult =>
  fails.length ? { ok: false, message: fails[0], details: [...fails, ...details] } : { ok: true, message: okMessage, details };

/** Renders at the exercise size; wraps evaluation errors into a failed check. */
function render(comp: Composition) {
  return evaluateNk(comp, 0, { width: W, height: H });
}

// ── Shared scene pieces ─────────────────────────────────────────────────────

const ORANGE: [number, number, number, number] = [1, 0.42, 0.08, 1];

function premultScene(g: G) {
  const fg = g.n('Constant', 'FG_Color', rgba('color', ORANGE));
  const matte = g.n('Radial', 'Matte', { cx: 0.5, cy: 0.5, rx: 0.3, ry: 0.3, softness: 0.25 });
  const bg = g.n('CheckerBoard', 'BG', { boxsize: 40, lineWidth: 0 });
  return { fg, matte, bg };
}

// ── Exercises ───────────────────────────────────────────────────────────────

const ex1: NkExercise = {
  id: 'premult-basics',
  title: '1 · Premultiplied: copy alpha and premultiply',
  level: 'Basics',
  goal: 'The orange solid should sit over the checkerboard only inside the round matte – with a soft, clean edge.',
  theory:
    'An image is "premultiplied" when RGB is already multiplied by alpha (rgb ≤ alpha). Merge "over" computes A + B·(1−a) and assumes this. A solid with an alpha copied in afterwards is NOT premultiplied – only the Premult node makes it so.',
  steps: [
    'Select FG_Color, Tab → "Copy". Connect Matte to the A input of the Copy (Copy: A.a → a).',
    'Insert a "Premult" after the Copy (P).',
    'Connect Premult to the A input of the Merge; BG stays on B.',
    'Viewer: check channel A (white circle), then RGB: the corners show the checkerboard.',
  ],
  hint: 'Without Premult, RGB stays orange outside the circle: over then adds orange onto the background. Copy → Premult → Merge(A).',
  build() {
    const g = graph('Exercise 1 · Premult');
    const { fg, bg } = premultScene(g);
    const merge = g.n('Merge2', 'Merge1');
    g.wire(bg, merge, 'input');
    g.wire(fg, merge, 'a');
    g.out(merge);
    return g.done();
  },
  solution() {
    const g = graph('Exercise 1 · Solution');
    const { fg, matte, bg } = premultScene(g);
    const copy = g.n('Copy', 'Copy1');
    g.wire(fg, copy, 'input');
    g.wire(matte, copy, 'a');
    const pm = g.n('Premult', 'Premult1');
    g.wire(copy, pm, 'input');
    const merge = g.n('Merge2', 'Merge1');
    g.wire(bg, merge, 'input');
    g.wire(pm, merge, 'a');
    g.out(merge);
    return g.done();
  },
  check(comp) {
    const img = render(comp);
    const ref = render(this.solution());
    const details: string[] = [];
    const fails: string[] = [];
    for (const [u, v, what] of [[0.04, 0.06, 'Top-left corner'], [0.95, 0.9, 'Bottom-right corner'], [0.5, 0.5, 'Center'], [0.5 + 0.3 * (H / W) * 0.9, 0.5, 'Edge']] as Array<[number, number, string]>) {
      const a = sampleAt(img, u, v);
      const b = sampleAt(ref, u, v);
      const diff = Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
      details.push(`${what}: rgb ${fmt(a[0])} ${fmt(a[1])} ${fmt(a[2])} (expected ${fmt(b[0])} ${fmt(b[1])} ${fmt(b[2])})`);
      if (diff > 0.03) fails.push(`${what} differs – ${what.endsWith('corner') ? 'the checkerboard must be visible there' : 'color or edge are not right yet'}.`);
    }
    if (!nkNodes(comp, 'Premult').length && !nkNodes(comp, 'Copy').length) fails.push('The Copy and Premult steps are missing.');
    return result(details, fails, 'Clean! Copy brings in the alpha, Premult multiplies RGB by it, Merge over places the edge correctly.');
  },
};

const ex2: NkExercise = {
  id: 'double-premult',
  title: '2 · Find the double premult',
  level: 'Basics',
  goal: 'The circle over the light background has a dark fringe. Find the cause and fix it without changing the edge.',
  theory:
    'If an already premultiplied image is premultiplied again, RGB in semi-transparent areas is weighted by a² instead of a: the edge gets darker than it should – the typical "dark edge" against a light background.',
  steps: ['Switch the viewer to Premult1 and Premult2 and compare the edge (read the pixel values at the bottom left).', 'Disable (D) or delete the redundant Premult.', 'Check again.'],
  hint: 'There are two Premult nodes in a row. One has to go.',
  build() {
    return buildDoublePremult(true);
  },
  solution() {
    return buildDoublePremult(false);
  },
  check(comp) {
    return checkDoublePremult(comp);
  },
};

function buildDoublePremult(double: boolean): Composition {
  {
    const g = graph(double ? 'Exercise 2 · Double premult' : 'Exercise 2 · Solution');
    const { fg, matte } = premultScene(g);
    const bg = g.n('Constant', 'BG_light', rgba('color', [0.9, 0.9, 0.9, 1]));
    const copy = g.n('Copy', 'Copy1');
    g.wire(fg, copy, 'input');
    g.wire(matte, copy, 'a');
    const pm = g.n('Premult', 'Premult1');
    g.wire(copy, pm, 'input');
    let last = pm;
    if (double) {
      last = g.n('Premult', 'Premult2');
      g.wire(pm, last, 'input');
    }
    const merge = g.n('Merge2', 'Merge1');
    g.wire(bg, merge, 'input');
    g.wire(last, merge, 'a');
    g.out(merge);
    return g.done();
  }
}

function checkDoublePremult(comp: Composition): CheckResult {
  {
    const img = render(comp);
    const ref = render(buildDoublePremult(false));
    const details: string[] = [];
    const fails: string[] = [];
    // Scan the edge band left of the centre for the largest deviation.
    let worst = 0;
    for (let i = 0; i <= 20; i += 1) {
      const u = 0.5 - 0.3 * (H / W) * (0.6 + i * 0.03);
      const a = sampleAt(img, u, 0.5);
      const b = sampleAt(ref, u, 0.5);
      worst = Math.max(worst, Math.abs(luma(a[0], a[1], a[2]) - luma(b[0], b[1], b[2])));
    }
    details.push(`Largest deviation at the edge: ${fmt(worst)}`);
    if (worst > 0.02) fails.push('The edge is still too dark – it is still premultiplied twice.');
    if (!nkNodes(comp, 'Merge2').length) fails.push('The Merge is missing.');
    return result(details, fails, 'Right: an image may be premultiplied only once. Remember: Premult right after creating the alpha, never again after that.');
  }
}

const ex3: NkExercise = {
  id: 'grade-premult',
  title: '3 · Grade on premultiplied images',
  level: 'Basics',
  goal: 'The Grade should brighten the element (lift) without the area outside the circle spreading over the whole background.',
  theory:
    'Lift/offset add a value – even where alpha is 0. On a premultiplied image this creates color without alpha, which Merge over simply adds. Solution: enable "(un)premult by alpha" in the Grade (divides by alpha first and multiplies afterwards) – or move the Grade before the Premult.',
  steps: ['Viewer on the Merge: the whole area is brightened.', 'Turn on "(un)premult by alpha" in the Grade panel.', 'Compare: only the circle is still brighter, the background is unchanged.'],
  hint: 'Look at the corners: they must show exactly the background. The Grade needs (un)premult by alpha.',
  build() {
    const g = graph('Exercise 3 · Grade & Premult');
    const { fg, matte, bg } = premultScene(g);
    const copy = g.n('Copy', 'Copy1');
    g.wire(fg, copy, 'input');
    g.wire(matte, copy, 'a');
    const pm = g.n('Premult', 'Premult1');
    g.wire(copy, pm, 'input');
    const grade = g.n('Grade', 'Grade1', { lift: 0.15, unpremult: false });
    g.wire(pm, grade, 'input');
    const merge = g.n('Merge2', 'Merge1');
    g.wire(bg, merge, 'input');
    g.wire(grade, merge, 'a');
    g.out(merge);
    return g.done();
  },
  solution() {
    const comp = this.build();
    return { ...comp, name: 'Exercise 3 · Solution', nodes: comp.nodes.map((node) => (node.name === 'Grade1' ? { ...node, params: { ...node.params, unpremult: true } } : node)) };
  },
  check(comp) {
    const img = render(comp);
    const ref = render(this.solution());
    const details: string[] = [];
    const fails: string[] = [];
    const corner = sampleAt(img, 0.04, 0.06);
    const cref = sampleAt(ref, 0.04, 0.06);
    details.push(`Corner: ${fmt(corner[0])} (expected ${fmt(cref[0])})`);
    if (!close(corner[0], cref[0], 0.01)) fails.push('Outside the circle the Grade still changes the background.');
    const center = sampleAt(img, 0.5, 0.5);
    const plain = render(ex1.solution());
    const c0 = sampleAt(plain, 0.5, 0.5);
    details.push(`Center: ${fmt(luma(center[0], center[1], center[2]))} (without Grade ${fmt(luma(c0[0], c0[1], c0[2]))})`);
    if (luma(center[0], center[1], center[2]) <= luma(c0[0], c0[1], c0[2]) + 0.01) fails.push('The circle should be brighter with the Grade than without – do not disable the Grade.');
    return result(details, fails, 'Exactly. Always color-correct CG/keys with (un)premult – or before the Premult.');
  },
};

const ex4: NkExercise = {
  id: 'merge-ops',
  title: '4 · Merge operations: in, out, stencil, mask',
  level: 'Intermediate',
  goal: 'Show only the part of the blue rectangle (A) that lies inside the circle (B).',
  theory: 'in = A·b (A only where B has alpha), out = A·(1−b), mask = B·a, stencil = B·(1−a), atop = A·b + B·(1−a). With these operations you build mattes without painting pixels.',
  steps: ['Select Merge1.', 'Set operation from "over" to "in".', 'Then try out, mask, stencil and atop – and set it back to "in" for the check.'],
  hint: 'A = rectangle, B = circle. You want "A in B".',
  build() {
    return buildMergeOps('over');
  },
  solution() {
    return buildMergeOps('in');
  },
  check(comp) {
    const img = render(comp);
    const ref = render(this.solution());
    const details: string[] = [];
    const fails: string[] = [];
    for (const [u, v, what] of [[0.5, 0.5, 'Overlap'], [0.78, 0.5, 'Rectangle outside the circle'], [0.5, 0.12, 'Circle outside the rectangle']] as Array<[number, number, string]>) {
      const a = sampleAt(img, u, v);
      const b = sampleAt(ref, u, v);
      details.push(`${what}: a ${fmt(a[3])} (expected ${fmt(b[3])})`);
      if (!close(a[3], b[3], 0.03) || !close(a[2], b[2], 0.03)) fails.push(`${what}: not right yet.`);
    }
    return result(details, fails, 'Perfect – "in" cuts A with the alpha of B.');
  },
};

function buildMergeOps(operation: string): Composition {
  const g = graph(operation === 'in' ? 'Exercise 4 · Solution' : 'Exercise 4 · Merge operations');
  const rect = g.n('Rectangle', 'A_Rect', { x: 0.3, y: 0.3, r: 0.9, t: 0.7, ...rgba('color', [0.1, 0.35, 1, 1]) });
  const circle = g.n('Radial', 'B_Circle', { rx: 0.38, ry: 0.38, softness: 0, ...rgba('color', [0.9, 0.9, 0.9, 1]) });
  const merge = g.n('Merge2', 'Merge1', { operation });
  g.wire(circle, merge, 'input');
  g.wire(rect, merge, 'a');
  g.out(merge);
  return g.done();
}

/** Synthetic green screen: dark-green screen with an uneven light, a skin-tone subject and a soft edge. */
function greenPlate(g: G) {
  const screen = g.n('Constant', 'Screen', rgba('color', [0.05, 0.55, 0.1, 1]));
  const falloff = g.n('Radial', 'Light', { rx: 1.4, ry: 1.1, softness: 1, operation: 'over', ...rgba('color', [0.02, 0.05, 0.025, 0]) });
  g.wire(screen, falloff, 'input');
  const subject = g.n('Radial', 'Person', { cx: 0.5, cy: 0.62, rx: 0.32, ry: 0.42, softness: 0.08, ...rgba('color', [0.75, 0.48, 0.36, 1]) });
  g.wire(falloff, subject, 'input');
  return subject;
}

const ex5: NkExercise = {
  id: 'keying',
  title: '5 · Keying pipeline: Key → Despill → Premult → Merge',
  level: 'Intermediate',
  goal: 'Key the person out of the green screen and place them over the new background (gradient) – without a green edge.',
  theory:
    'A keying pipeline in Nuke: the keyer creates the alpha, Despill removes green spill from RGB, Premult (or "premultiply result") premultiplies the image, Merge over places it on the background. Order matters!',
  steps: [
    'Insert an IBKKeyer after "Person" (screen type green; pick = screen color 0.05/0.55/0.1; premultiply result on).',
    'Alternatively: Keyer (operation greenscreen keyer) → Despill → Premult.',
    'Connect the result to the A input of Merge1; BG_New is on B.',
    'Viewer on the A channel: person white, screen black.',
  ],
  hint: 'The corners must show exactly the new background, the center the person without a green cast.',
  build() {
    const g = graph('Exercise 5 · Keying');
    const plate = greenPlate(g);
    const bg = g.n('Ramp', 'BG_New', { p0x: 0, p0y: 0.5, p1x: 1, p1y: 0.5, ...rgba('color', [0.9, 0.55, 0.3, 1]) });
    const merge = g.n('Merge2', 'Merge1');
    g.wire(bg, merge, 'input');
    g.out(merge);
    void plate;
    return g.done();
  },
  solution() {
    const g = graph('Exercise 5 · Solution');
    const plate = greenPlate(g);
    const key = g.n('IBKKeyer', 'IBKKeyer1', { screenType: 'green' });
    g.wire(plate, key, 'input');
    const bg = g.n('Ramp', 'BG_New', { p0x: 0, p0y: 0.5, p1x: 1, p1y: 0.5, ...rgba('color', [0.9, 0.55, 0.3, 1]) });
    const merge = g.n('Merge2', 'Merge1');
    g.wire(bg, merge, 'input');
    g.wire(key, merge, 'a');
    g.out(merge);
    return g.done();
  },
  check(comp) {
    const img = render(comp);
    // 'BG_Neu' is the name used by comps saved before the UI was translated to English.
    const bgNode = comp.nodes.find((node) => node.name === 'BG_New') ?? comp.nodes.find((node) => node.name === 'BG_Neu');
    const details: string[] = [];
    const fails: string[] = [];
    if (!bgNode) return result(details, ['The background node BG_New is missing – rebuild the exercise or name the background Ramp BG_New.'], '');
    const bgOnly = evaluateNk(comp, 0, { width: W, height: H, nodeId: bgNode.id });
    for (const [u, v] of [[0.05, 0.08], [0.95, 0.08], [0.05, 0.92]] as Array<[number, number]>) {
      const a = sampleAt(img, u, v);
      const b = sampleAt(bgOnly, u, v);
      details.push(`Corner ${u}/${v}: g ${fmt(a[1])} (BG ${fmt(b[1])})`);
      if (Math.abs(a[1] - b[1]) > 0.06 || Math.abs(a[0] - b[0]) > 0.06) {
        fails.push('Green screen is still visible in the corners – the key is not clean or not connected to the Merge.');
        break;
      }
    }
    const c = sampleAt(img, 0.5, 0.62);
    details.push(`Person: rgb ${fmt(c[0])} ${fmt(c[1])} ${fmt(c[2])}`);
    if (c[1] > c[0]) fails.push('The person has a green cast (Despill missing?).');
    if (Math.abs(c[0] - 0.75) > 0.12 || Math.abs(c[2] - 0.36) > 0.12) fails.push('The person is missing from the result or discolored – check the A input of the Merge.');
    return result(details, fails, 'Clean key! Alpha from the keyer, spill out, premultiplied and over the new background.');
  },
};

const ex6: NkExercise = {
  id: 'shuffle',
  title: '6 · Moving channels with Shuffle',
  level: 'Intermediate',
  goal: 'Turn the red channel of the gradient into a matte: alpha should equal red, RGB white and premultiplied.',
  theory: 'Nuke thinks in channels: Shuffle rearranges them (r → a, 1 → rgb …). That is how you build mattes for grades and merges from luminance, red or depth channels.',
  steps: ['Insert a Shuffle after "Gradient".', 'alpha ← r, red/green/blue ← 1.', 'Then insert a Premult. Check the viewer on A.'],
  hint: 'Alpha must be 0 on the left and 1 on the right, RGB = alpha (white × alpha).',
  build() {
    const g = graph('Exercise 6 · Shuffle');
    const ramp = g.n('Ramp', 'Gradient', { p0x: 0, p0y: 0.5, p1x: 1, p1y: 0.5, ...rgba('color', [1, 0.3, 0.1, 1]) });
    g.out(ramp);
    return g.done();
  },
  solution() {
    const g = graph('Exercise 6 · Solution');
    const ramp = g.n('Ramp', 'Gradient', { p0x: 0, p0y: 0.5, p1x: 1, p1y: 0.5, ...rgba('color', [1, 0.3, 0.1, 1]) });
    const sh = g.n('Shuffle', 'Shuffle1', { outR: '1', outG: '1', outB: '1', outA: 'r' });
    g.wire(ramp, sh, 'input');
    const pm = g.n('Premult', 'Premult1');
    g.wire(sh, pm, 'input');
    g.out(pm);
    return g.done();
  },
  check(comp) {
    const img = render(comp);
    const ref = render(this.solution());
    const details: string[] = [];
    const fails: string[] = [];
    for (const u of [0.1, 0.5, 0.9]) {
      const a = sampleAt(img, u, 0.5);
      const b = sampleAt(ref, u, 0.5);
      details.push(`x ${u}: rgba ${a.map(fmt).join(' ')} (expected ${b.map(fmt).join(' ')})`);
      if (a.some((value, c) => Math.abs(value - b[c]) > 0.03)) {
        fails.push(`At x = ${u} the channels are not right yet (expected: alpha = red of the gradient, rgb = alpha).`);
        break;
      }
    }
    return result(details, fails, 'Exactly: channels are just numbers – Shuffle turns any channel into a matte.');
  },
};

const ex7: NkExercise = {
  id: 'edges',
  title: '7 · Matte edges: erode and soft edge',
  level: 'Advanced',
  goal: 'The rectangle matte is 6 px too big. Shrink it by 6 px and give it a soft edge (about 4 px).',
  theory: 'Keys often have edges that are too big and hard. FilterErode/Dilate (negative) shrinks the matte, Blur on alpha only (channels alpha) or ErodeBlur softens it. Then Premult!',
  steps: ['Insert a FilterErode after "Matte_too_big" (size 6, channels alpha).', 'Then Blur with size 4 on alpha.', 'Finally Premult.'],
  hint: '15 px inside the original edge alpha must be 1; 1 px inside the oversized edge clearly below 0.5.',
  build() {
    const g = graph('Exercise 7 · Edges');
    const m = g.n('Rectangle', 'Matte_too_big', { x: 0.25 - 6 / W, y: 0.25 - 6 / H, r: 0.75 + 6 / W, t: 0.75 + 6 / H });
    g.out(m);
    return g.done();
  },
  solution() {
    const g = graph('Exercise 7 · Solution');
    const m = g.n('Rectangle', 'Matte_too_big', { x: 0.25 - 6 / W, y: 0.25 - 6 / H, r: 0.75 + 6 / W, t: 0.75 + 6 / H });
    const er = g.n('FilterErode', 'FilterErode1', { size: 6, channels: 'alpha' });
    g.wire(m, er, 'input');
    const bl = g.n('Blur', 'Blur1', { size: 4, channels: 'alpha' });
    g.wire(er, bl, 'input');
    const pm = g.n('Premult', 'Premult1');
    g.wire(bl, pm, 'input');
    g.out(pm);
    return g.done();
  },
  check(comp) {
    const img = render(comp);
    const details: string[] = [];
    const fails: string[] = [];
    const y = 0.5;
    const at = (px: number) => sampleAt(img, (0.25 * W + px) / W, y)[3];
    const outer = at(-4);
    const edge = at(0);
    const inner = at(15);
    details.push(`Alpha 4 px outside the target edge: ${fmt(outer)}, at the edge: ${fmt(edge)}, 15 px inside: ${fmt(inner)}`);
    if (outer > 0.15) fails.push('The matte is still too big.');
    if (inner < 0.95) fails.push('The matte has shrunk too much or is too soft.');
    if (edge > 0.85 || edge < 0.15) fails.push('At the target edge alpha should be about 0.5 (soft edge).');
    const rgb = sampleAt(img, 0.25 + 1 / W, y);
    if (rgb[0] > rgb[3] + 0.02) fails.push('RGB is greater than alpha – Premult is missing at the end.');
    return result(details, fails, 'Good edge! Shrink first, then soften, then premultiply.');
  },
};

function lightsGraph(g: G, operation: string, softclip: boolean) {
  const bg = g.n('Constant', 'Night', rgba('color', [0.01, 0.012, 0.02, 1]));
  const l1 = g.n('Radial', 'Light_1', { cx: 0.42, rx: 0.22, ry: 0.22, softness: 0.8, ...rgba('color', [2, 1.4, 0.8, 1]) });
  const l2 = g.n('Radial', 'Light_2', { cx: 0.58, rx: 0.22, ry: 0.22, softness: 0.8, ...rgba('color', [0.8, 1.2, 2, 1]) });
  const m1 = g.n('Merge2', 'Merge1', { operation });
  g.wire(bg, m1, 'input');
  g.wire(l1, m1, 'a');
  const m2 = g.n('Merge2', 'Merge2', { operation });
  g.wire(m1, m2, 'input');
  g.wire(l2, m2, 'a');
  let last = m2;
  if (softclip) {
    last = g.n('SoftClip', 'SoftClip1', { softclipMin: 0.6, softclipMax: 1 });
    g.wire(m2, last, 'input');
  }
  g.out(last);
}

const ex8: NkExercise = {
  id: 'linear-light',
  title: '8 · Light is linear: plus and SoftClip',
  level: 'Advanced',
  goal: 'Two lights should add up like real light (brighter where they overlap) and the highlights should roll off softly below 1.0.',
  theory:
    'In linear light, light sources add up: Merge "plus" instead of "over". Values above 1.0 are allowed (viewer: exposure down, clip warning on). For output, SoftClip compresses the highlights softly instead of clipping them hard.',
  steps: ['Set the operation of Merge1 and Merge2 to "plus".', 'Viewer: read the pixel values in the center – above 1.0!', 'Insert a SoftClip after Merge2.'],
  hint: 'The overlap must be brighter than a single light, but no channel may exceed 1.0.',
  build() {
    const g = graph('Exercise 8 · Linear light');
    lightsGraph(g, 'over', false);
    return g.done();
  },
  solution() {
    const g = graph('Exercise 8 · Solution');
    lightsGraph(g, 'plus', true);
    return g.done();
  },
  check(comp) {
    const img = render(comp);
    const details: string[] = [];
    const fails: string[] = [];
    const merges = nkNodes(comp, 'Merge2');
    if (merges.length < 2 || merges.some((node) => node.params.operation !== 'plus')) fails.push('Both Merges should use "plus".');
    let max = 0;
    for (let i = 0; i < img.d.length; i += 4) max = Math.max(max, img.d[i], img.d[i + 1], img.d[i + 2]);
    details.push(`Highest value in the image: ${fmt(max)}`);
    if (max > 1.001) fails.push('There are still values above 1.0 – SoftClip is missing.');
    const mid = sampleAt(img, 0.5, 0.5);
    const side = sampleAt(img, 0.3, 0.5);
    details.push(`Overlap ${fmt(luma(mid[0], mid[1], mid[2]))}, single light ${fmt(luma(side[0], side[1], side[2]))}`);
    if (luma(mid[0], mid[1], mid[2]) <= luma(side[0], side[1], side[2])) fails.push('The overlap is not brighter than a single light.');
    return result(details, fails, 'Exactly: light adds up linearly, and SoftClip brings it softly into the output range.');
  },
};

const ex9: NkExercise = {
  id: 'lens-look',
  title: '9 · Lens look with the Lens node',
  level: 'Advanced',
  goal: 'Give the clean CG image an anamorphic look: a horizontal light streak on the bright light and darkened corners.',
  theory:
    'CG is "too perfect". Real lenses distort, vignette, scatter light (flare, halation) and have bokeh shaped by the aperture. The Lens node bundles all of this; presets set every control. Always at the end of the comp, on the finished image – and linear, so highlights bloom correctly.',
  steps: ['Insert a "Lens" before the Write (L).', 'Choose the preset "Anamorphic Blue Streak" – or set streak and vignette yourself.', 'Viewer: briefly raise the exposure and look at the streak.'],
  hint: 'Wanted: streak > 0 and vignette > 0 in the Lens node, inserted between CG and Write.',
  build() {
    const g = graph('Exercise 9 · Lens');
    const cg = lensScene(g);
    g.out(cg);
    return g.done();
  },
  solution() {
    const g = graph('Exercise 9 · Solution');
    const cg = lensScene(g);
    const lens = g.n('Lens', 'Lens1', { _preset: 'ana-blue', streak: 0.8, streakLength: 1500, vignette: 0.4, bokehSqueeze: 0.62, distSqueeze: 1.6, k1: -0.03 });
    g.wire(cg, lens, 'input');
    g.out(lens);
    return g.done();
  },
  check(comp) {
    const details: string[] = [];
    const fails: string[] = [];
    const lens = nkNodes(comp, 'Lens')[0];
    if (!lens) return result(details, ['There is no active Lens node yet.'], '');
    const img = render(comp);
    const raw = evaluateNk(comp, 0, { width: W, height: H, nodeId: lens.inputs.input ?? undefined });
    const corner = luma(...(sampleAt(img, 0.03, 0.05).slice(0, 3) as [number, number, number]));
    const cornerRaw = luma(...(sampleAt(raw, 0.03, 0.05).slice(0, 3) as [number, number, number]));
    const streak = sampleAt(img, 0.5, 0.4);
    const streakRaw = sampleAt(raw, 0.5, 0.4);
    details.push(`Corner: ${fmt(corner)} (before ${fmt(cornerRaw)}) · streak blue: ${fmt(streak[2])} (before ${fmt(streakRaw[2])})`);
    if (corner >= cornerRaw * 0.97) fails.push('The corners are not darker – increase vignette.');
    if (streak[2] <= streakRaw[2] + 0.005) fails.push('No horizontal light streak at the height of the light – increase streak.');
    return result(details, fails, 'Nice look! Lens flaws make CG believable – use them sparingly.');
  },
};

function lensScene(g: G) {
  const bg = g.n('Ramp', 'Sky', { p0x: 0.5, p0y: 1, p1x: 0.5, p1y: 0, ...rgba('color', [0.18, 0.2, 0.26, 1]) });
  const grid = g.n('Grid', 'Grid', { operation: 'over' });
  g.wire(bg, grid, 'input');
  const light = g.n('Radial', 'Lamp', { cx: 0.62, cy: 0.4, rx: 0.025, ry: 0.025, softness: 0.4, operation: 'plus', ...rgba('color', [6, 5, 4, 1]) });
  g.wire(grid, light, 'input');
  return light;
}

export const NK_EXERCISES: NkExercise[] = [ex1, ex2, ex3, ex4, ex5, ex6, ex7, ex8, ex9];

export const getExercise = (id: string) => NK_EXERCISES.find((ex) => ex.id === id) ?? null;

/** Exercise id stored on comps created by an exercise (so the panel can check the right one). */
export const EXERCISE_TAG = 'nkExercise';

export function withExerciseTag(comp: Composition, id: string): Composition {
  return { ...comp, [EXERCISE_TAG]: id } as Composition;
}

export const exerciseOf = (comp: Composition): NkExercise | null => {
  const id = (comp as Composition & Record<string, unknown>)[EXERCISE_TAG];
  return typeof id === 'string' ? getExercise(id) : null;
};

/** Safe check (never throws). */
export function checkExercise(ex: NkExercise, comp: Composition): CheckResult {
  try {
    return ex.check(comp);
  } catch (error) {
    return { ok: false, message: `Check failed: ${error instanceof Error ? error.message : String(error)}`, details: [] };
  }
}

export { getNode };
