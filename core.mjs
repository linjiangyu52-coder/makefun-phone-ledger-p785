// Extension-first digit ledger.
//
// One scan per line keeps a ledger of just the digits, in order, and
// settles everything else as it goes:
//   - the first letter or # opens a tail that must be a well-formed
//     extension (x / ext / ext. / extension / #, blanks, 1-6 digits,
//     blanks) or the line is INVALID; a good tail is dropped whole;
//   - before the tail, only digits, one + ahead of every digit, and
//     noise (space, tab, hyphen, dot, slash, brackets) may stand;
//   - the prefix is read in the rules' order: +, then 00, then 011,
//     then a bare trunk 0 (INVALID), then ten digits opening 2-9 as a
//     North American number, then a bare calling code;
//   - the calling code is one direct-indexed lookup: the first three
//     digits key a 1000-slot table (the 46 codes are prefix-free, so
//     shorter codes fill their whole hundred/thousand block), each
//     slot packing code length, trunk flag, allowed-length mask and
//     the code itself into one integer;
//   - one trunk 0 falls where the table has one, the national number
//     must fit the mask, open non-zero (Italy keeps its 0), and open
//     2-9 under +1.
// Answers are written as bytes into one preallocated buffer; no string
// is built per line.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

// [calling code, trunk 0?, allowed national lengths] — the 46 codes.
const TABLE = [
  [1, 0, [10]], [20, 1, [8, 9, 10]], [27, 1, [9]], [30, 0, [10]],
  [31, 1, [9]], [32, 1, [8, 9]], [33, 1, [9]], [34, 0, [9]],
  [39, 0, [6, 7, 8, 9, 10, 11]], [40, 1, [9]], [41, 1, [9]],
  [44, 1, [9, 10]], [45, 0, [8]], [46, 1, [7, 8, 9]], [47, 0, [8]],
  [48, 0, [9]], [49, 1, [6, 7, 8, 9, 10, 11]], [51, 1, [8, 9]],
  [52, 0, [10]], [55, 1, [10, 11]], [56, 0, [9]], [60, 1, [8, 9, 10]],
  [61, 1, [9]], [64, 1, [8, 9, 10]], [65, 0, [8]], [66, 1, [8, 9]],
  [81, 1, [9, 10]], [82, 1, [8, 9, 10]], [84, 1, [9, 10]],
  [86, 1, [10, 11]], [90, 1, [10]], [91, 1, [10]], [92, 1, [9, 10]],
  [94, 1, [9]], [212, 1, [9]], [234, 1, [8, 10]], [254, 1, [9]],
  [351, 0, [9]], [353, 1, [7, 8, 9]], [380, 1, [9]], [420, 0, [9]],
  [852, 0, [8]], [886, 1, [8, 9]], [966, 1, [9]], [971, 1, [8, 9]],
  [972, 1, [8, 9]],
];

// Direct index by the first three digits, zero-padded: a code shorter
// than three digits fills every slot its prefix covers, which is safe
// because no code in the table begins with another. A padded key can
// only match when fewer digits remain than the code needs, and then
// the national length check below rejects the line.
const SLOT = new Int32Array(1000);
for (const [code, trunk, lengths] of TABLE) {
  const codeLen = code < 10 ? 1 : code < 100 ? 2 : 3;
  let mask = 0;
  for (const len of lengths) mask |= 1 << len;
  const packed = codeLen | (trunk << 2) | (mask << 3) | (code << 16);
  const span = codeLen === 1 ? 100 : codeLen === 2 ? 10 : 1;
  const base = code * span;
  for (let k = 0; k < span; k += 1) SLOT[base + k] = packed;
}

// Byte classes for the number part: 1 noise, 2 plus, 3 tail opener,
// 0 anything else (INVALID). Digits are tested by range first.
const CLASS = new Uint8Array(128);
for (const c of [32, 9, 45, 46, 47, 40, 41]) CLASS[c] = 1;
CLASS[43] = 2;
CLASS[35] = 3;
for (let c = 65; c <= 90; c += 1) CLASS[c] = 3;
for (let c = 97; c <= 122; c += 1) CLASS[c] = 3;

// Is buf[i..end) a well-formed extension tail? buf[i] is a letter or #.
function extensionOk(buf, i, end) {
  const c = buf[i];
  if (c === 35 || (c | 32) === 120) {
    i += 1; // # or x
  } else if ((c | 32) === 101) { // e: ext, ext. or extension
    if (i + 2 >= end) return false;
    if ((buf[i + 1] | 32) !== 120 || (buf[i + 2] | 32) !== 116) return false;
    i += 3;
    if (i < end && buf[i] === 46) {
      i += 1;
    } else if (i + 6 <= end &&
               (buf[i] | 32) === 101 && (buf[i + 1] | 32) === 110 &&
               (buf[i + 2] | 32) === 115 && (buf[i + 3] | 32) === 105 &&
               (buf[i + 4] | 32) === 111 && (buf[i + 5] | 32) === 110) {
      i += 6;
    }
  } else {
    return false;
  }
  while (i < end && (buf[i] === 32 || buf[i] === 9)) i += 1;
  let count = 0;
  while (i < end && buf[i] >= 48 && buf[i] <= 57) { i += 1; count += 1; }
  if (count < 1 || count > 6) return false;
  while (i < end && (buf[i] === 32 || buf[i] === 9)) i += 1;
  return i === end;
}

let inPath = process.argv[2];
let outPath = process.argv[3];
if (!inPath) {
  const name = readdirSync("/input").find((f) => f.endsWith(".in"));
  inPath = "/input/" + name;
  outPath = "/output/" + name.slice(0, -3) + ".out";
}
const buf = readFileSync(inPath);
let out = Buffer.allocUnsafe(buf.length * 2 + 1024);
let o = 0;
const digits = new Uint8Array(64);

let pos = 0;
while (pos < buf.length) {
  let nl = buf.indexOf(10, pos);
  if (nl === -1) nl = buf.length;
  let end = nl;
  if (end > pos && buf[end - 1] === 13) end -= 1;

  if (o + 24 > out.length) {
    const grown = Buffer.allocUnsafe(out.length * 2);
    out.copy(grown);
    out = grown;
  }

  let n = 0;
  let plus = false;
  let bad = false;
  for (let i = pos; i < end; i += 1) {
    const c = buf[i];
    if (c >= 48 && c <= 57) {
      digits[n] = c - 48;
      n += 1;
      continue;
    }
    const cls = c < 128 ? CLASS[c] : 0;
    if (cls === 1) continue;
    if (cls === 2) {
      if (plus || n > 0) { bad = true; break; }
      plus = true;
      continue;
    }
    if (cls === 3) {
      if (!extensionOk(buf, i, end)) bad = true;
      break;
    }
    bad = true;
    break;
  }

  let s = 0; // where the calling code starts in the ledger
  let p = -1; // where the national number starts; -1 settles INVALID
  let codeLen = 0;
  if (!bad && n > 0) {
    if (!plus) {
      if (digits[0] === 0 && n > 1 && digits[1] === 0) s = 2;
      else if (digits[0] === 0 && n > 2 && digits[1] === 1 && digits[2] === 1) s = 3;
      else if (digits[0] === 0) bad = true;
      else if (n === 10 && digits[0] >= 2) {
        // Ten bare digits opening 2-9: North American, done.
        out[o] = 43; out[o + 1] = 49; o += 2;
        for (let k = 0; k < 10; k += 1) { out[o] = digits[k] + 48; o += 1; }
        out[o] = 10; o += 1;
        pos = nl + 1;
        continue;
      }
    }
    if (!bad) {
      const key = digits[s] * 100 +
        (s + 1 < n ? digits[s + 1] * 10 : 0) +
        (s + 2 < n ? digits[s + 2] : 0);
      const packed = SLOT[key];
      if (packed !== 0) {
        codeLen = packed & 3;
        p = s + codeLen;
        if ((packed & 4) !== 0 && p < n && digits[p] === 0) p += 1;
        const natLen = n - p;
        const code = packed >> 16;
        if (natLen < 6 || natLen > 11 ||
            ((packed >> 3) & (1 << natLen)) === 0 ||
            (digits[p] === 0 && code !== 39) ||
            (code === 1 && digits[p] < 2)) {
          p = -1;
        }
      }
    }
  }

  if (p < 0) {
    out[o] = 73; out[o + 1] = 78; out[o + 2] = 86; out[o + 3] = 65;
    out[o + 4] = 76; out[o + 5] = 73; out[o + 6] = 68; out[o + 7] = 10;
    o += 8;
  } else {
    out[o] = 43; o += 1;
    for (let k = s; k < s + codeLen; k += 1) { out[o] = digits[k] + 48; o += 1; }
    for (let k = p; k < n; k += 1) { out[o] = digits[k] + 48; o += 1; }
    out[o] = 10; o += 1;
  }
  pos = nl + 1;
}

writeFileSync(outPath, out.subarray(0, o));
