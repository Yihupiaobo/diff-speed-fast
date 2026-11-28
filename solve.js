// Faster drop-in replacement for makefun-diff 1.0.0: returns the identical
// patch string for every input. Lines are cut after every "\n" ("\r" stays
// in the line); a trailing line without "\n" is a line of its own and counts
// as different from the same text with "\n". The patch format is
// makefun-diff/1: a header line, then hunks with up to 3 context lines,
// change runs merged across at most 6 kept lines, deletions listed before
// insertions inside a run, and a "%" line after any final line that has no
// trailing "\n".
//
// Method: lines are interned to integer ids, the common prefix/suffix are
// trimmed, and the middle is searched with Myers's greedy algorithm
// exactly as the reference runs it — furthest point per diagonal, the
// deletion's path winning an equal reach, no edge pruning, snakes followed
// to their end. The per-step furthest points are kept in a triangular
// snapshot trace (plain Int32Array scratch, reused between calls; no
// results are ever cached) and the script is recovered by backtracking
// through the trace, re-deriving each forward choice.

const CONTEXT = 3;

// Scratch buffers, grown on demand and reused across calls.
let vPrev = new Int32Array(0);
let vCurr = new Int32Array(0);
let vCap = 0; // diagonals -vCap..vCap are addressable
let trace = new Int32Array(0);
let traceCap = 0; // rows 0..traceCap are stored

function ensureScratch(needD) {
  if (needD > vCap) {
    let nd = vCap > 0 ? vCap * 2 : 4096;
    while (nd < needD) nd *= 2;
    vPrev = new Int32Array(2 * nd + 3);
    vCurr = new Int32Array(2 * nd + 3);
    vCap = nd;
  }
  if (needD > traceCap) {
    let nd = traceCap > 0 ? traceCap * 2 : 4096;
    while (nd < needD) nd *= 2;
    const nt = new Int32Array(((nd + 1) * (nd + 2)) / 2);
    nt.set(trace.subarray(0, ((traceCap + 1) * (traceCap + 2)) / 2));
    trace = nt;
    traceCap = nd;
  }
}

/** Split a text into raw line bodies; `last` is the final part's index. */
function splitLines(text) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const count = parts[last] === '' ? last : parts.length;
  return { parts, count, last };
}

/** Intern line bodies to ids; a line's token is bodyId*2 + (hasNL ? 1 : 0). */
function internTokens(split, map) {
  const { parts, count, last } = split;
  const tokens = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    const body = parts[i];
    let id = map.get(body);
    if (id === undefined) {
      id = map.size;
      map.set(body, id);
    }
    tokens[i] = id * 2 + (i < last ? 1 : 0);
  }
  return tokens;
}

/**
 * The edit runs of A[0..n) -> B[0..m) under the reference Myers rule,
 * as { kinds, counts } with kind 0 keep, 1 delete, 2 insert, in forward
 * order, merged. Null when both are empty.
 */
function editRuns(A, B, n, m) {
  if (n === 0) return m === 0 ? null : { kinds: [2], counts: [m] };
  if (m === 0) return { kinds: [1], counts: [n] };

  ensureScratch(Math.min(n + m, 4096));
  let prev = vPrev;
  let curr = vCurr;
  const shift = vCap + 1;

  let oldPos = -1;
  let newPos = -1;
  while (oldPos + 1 < n && newPos + 1 < m && A[oldPos + 1] === B[newPos + 1]) {
    oldPos++;
    newPos++;
  }
  prev[shift] = oldPos;
  trace[0] = oldPos;
  let finalD = -1;
  let finalK = 0;
  if (oldPos + 1 >= n && newPos + 1 >= m) finalD = 0;

  for (let d = 1; finalD < 0; d++) {
    if (d > vCap || d > traceCap) {
      // Rare: the search runs past the scratch size. Grow and restart the
      // row bookkeeping from the snapshots already in the trace.
      ensureScratch(d);
      // Rebuild prev (row d-1) from the trace into the new buffers.
      const nshift = vCap + 1;
      const po = ((d - 1) * d) / 2;
      for (let k = -(d - 1); k <= d - 1; k += 2) vPrev[nshift + k] = trace[po + (k + d - 1) / 2];
      prev = vPrev;
      curr = vCurr;
    }
    const sh = vCap + 1;
    const rowOff = (d * (d + 1)) / 2;
    let ti = rowOff;
    let ci = sh - d;
    for (let k = -d; k <= d; k += 2, ti++, ci += 2) {
      let remOld = -2;
      let addOld = -2;
      if (k > -d) remOld = prev[ci - 1];
      if (k < d) addOld = prev[ci + 1];
      const canRem = remOld !== -2 && remOld + 1 < n;
      const canAdd = addOld !== -2 && addOld - k < m;
      if (!canRem && !canAdd) {
        curr[ci] = -2;
        trace[ti] = -2;
        continue;
      }
      const byDel = canRem ? remOld + 1 : -2;
      const byIns = canAdd ? addOld : -2;
      let o = byDel >= byIns ? byDel : byIns;
      let w = o - k;
      while (o + 1 < n && w + 1 < m && A[o + 1] === B[w + 1]) {
        o++;
        w++;
      }
      curr[ci] = o;
      trace[ti] = o;
      if (o + 1 >= n && w + 1 >= m) {
        finalD = d;
        finalK = k;
        break;
      }
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  // Backtrack through the snapshots, re-deriving each forward choice.
  const revKinds = [];
  const revCounts = [];
  let X = trace[(finalD * (finalD + 1)) / 2 + (finalK + finalD) / 2] + 1;
  let Y = X - finalK;
  for (let d = finalD; d >= 1; d--) {
    const k = X - Y;
    const prevOff = ((d - 1) * d) / 2;
    let remOld = -2;
    let addOld = -2;
    if (k > -d) remOld = trace[prevOff + (k - 1 + (d - 1)) / 2];
    if (k < d) addOld = trace[prevOff + (k + 1 + (d - 1)) / 2];
    const canRem = remOld !== -2 && remOld + 1 < n;
    const canAdd = addOld !== -2 && addOld - k < m;
    const byDel = canRem ? remOld + 1 : -2;
    const byIns = canAdd ? addOld : -2;
    const isDel = byDel >= byIns;
    const predK = isDel ? k - 1 : k + 1;
    const predOld = trace[prevOff + (predK + (d - 1)) / 2];
    const predX = predOld + 1;
    const predY = predX - predK;
    const editX = predX + (isDel ? 1 : 0);
    const editY = predY + (isDel ? 0 : 1);
    const snake = X - editX;
    if (snake > 0) {
      revKinds.push(0);
      revCounts.push(snake);
    }
    revKinds.push(isDel ? 1 : 2);
    revCounts.push(1);
    X = predX;
    Y = predY;
  }
  if (X > 0) {
    revKinds.push(0);
    revCounts.push(X);
  }
  const kinds = [];
  const counts = [];
  for (let i = revKinds.length - 1; i >= 0; i--) {
    const kd = revKinds[i];
    if (kinds.length > 0 && kinds[kinds.length - 1] === kd) counts[counts.length - 1] += revCounts[i];
    else {
      kinds.push(kd);
      counts.push(revCounts[i]);
    }
  }
  return { kinds, counts };
}

/** makefun-diff's patch of input.old into input.new, as one string. */
export function run(input) {
  const aSplit = splitLines(input.old);
  const bSplit = splitLines(input.new);
  const map = new Map();
  const A = internTokens(aSplit, map);
  const B = internTokens(bSplit, map);
  const n = A.length;
  const m = B.length;

  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;

  const midA = A.subarray(prefix, n - suffix);
  const midB = B.subarray(prefix, m - suffix);

  // Change runs between kept lines.
  const chO = [];
  const chP = [];
  const chD = [];
  const chI = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  const applyRun = (kind, count) => {
    if (kind === 0) {
      o += count;
      p += count;
      return;
    }
    const lastIdx = chO.length - 1;
    if (lastIdx < 0 || chO[lastIdx] + chD[lastIdx] !== o || chP[lastIdx] + chI[lastIdx] !== p) {
      chO.push(o);
      chP.push(p);
      chD.push(0);
      chI.push(0);
    }
    const idx = chO.length - 1;
    if (kind === 1) {
      chD[idx] += count;
      o += count;
      deleted += count;
    } else {
      chI[idx] += count;
      p += count;
      inserted += count;
    }
  };

  if (prefix > 0) applyRun(0, prefix);
  const mid = editRuns(midA, midB, midA.length, midB.length);
  if (mid !== null) for (let i = 0; i < mid.kinds.length; i++) applyRun(mid.kinds[i], mid.counts[i]);
  if (suffix > 0) applyRun(0, suffix);

  // Hunks: change runs at most 2*CONTEXT kept lines apart share one.
  const hunkStart = [];
  const hunkEnd = [];
  for (let i = 0; i < chO.length; i++) {
    const hLast = hunkStart.length - 1;
    if (hLast >= 0) {
      const prevIdx = hunkEnd[hLast];
      if (chO[i] - (chO[prevIdx] + chD[prevIdx]) <= 2 * CONTEXT) {
        hunkEnd[hLast] = i;
        continue;
      }
    }
    hunkStart.push(i);
    hunkEnd.push(i);
  }

  const aParts = aSplit.parts;
  const bParts = bSplit.parts;
  const aLast = aSplit.last;
  const bLast = bSplit.last;
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunkStart.length} deleted=${deleted} inserted=${inserted}\n`];
  for (let h = 0; h < hunkStart.length; h++) {
    const fi = hunkStart[h];
    const li = hunkEnd[h];
    const firstO = chO[fi];
    const firstP = chP[fi];
    const oldStart = Math.max(0, firstO - CONTEXT);
    const newStart = firstP - (firstO - oldStart);
    const after = Math.min(CONTEXT, n - (chO[li] + chD[li]));
    const oldEnd = chO[li] + chD[li] + after;
    const newEnd = chP[li] + chI[li] + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let ci = fi; ci <= li; ci++) {
      const co = chO[ci];
      const cp = chP[ci];
      for (; at < co; at++) out.push(at < aLast ? `=${aParts[at]}\n` : `=${aParts[at]}\n%\n`);
      const de = co + chD[ci];
      for (let i = co; i < de; i++) out.push(i < aLast ? `-${aParts[i]}\n` : `-${aParts[i]}\n%\n`);
      const ie = cp + chI[ci];
      for (let i = cp; i < ie; i++) out.push(i < bLast ? `+${bParts[i]}\n` : `+${bParts[i]}\n%\n`);
      at = de;
    }
    for (; at < oldEnd; at++) out.push(at < aLast ? `=${aParts[at]}\n` : `=${aParts[at]}\n%\n`);
  }
  return out.join('');
}
