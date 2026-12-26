/* search.js — query parsing and fuzzy ranking for the media browser.
 *
 * Pure functions only: no DOM, no fetch. Loaded as a classic script before app.js,
 * and required directly by the Node tests.
 *
 * Query syntax (a deliberately small subset of fzf's extended syntax):
 *   words            fuzzy match, ranked by best hit
 *   'word            exact substring
 *   ^word            prefix
 *   word$            suffix
 *   !word            negate — files matching this are rejected
 *   a | b            OR between groups; words inside a group AND together
 *   in:<path>        restrict to a folder subtree
 *   type:image       restrict to a media kind (image | video | audio)
 *   ext:mp4          restrict to a format (leading dot optional)
 *
 * Ranking rules, in order of importance:
 *   1. an exact/prefix/suffix hit always outranks a fuzzy hit
 *   2. a match in the file name outranks a match in the folder path (× 0.4)
 *   3. earlier matches, consecutive runs and word boundaries score higher
 *      (fzf-style bonuses: boundary, camelCase, consecutive, first-char anchor)
 */

const BOUNDARY = ' \\/_-.:,;()[]{}"\'|';   // chars that start a new word in a path

function isBoundary(ch) {
  return ch === undefined || BOUNDARY.includes(ch);
}

function isUpper(t, i) { return t[i] >= 'A' && t[i] <= 'Z'; }
function isLower(t, i) { return t[i] >= 'a' && t[i] <= 'z'; }

/* Single-pass subsequence scan with fzf-style bonuses.
 * `lower` is the pre-lowercased text (matching), `orig` keeps casing (bonus checks).
 * Returns -1 when the pattern is not a subsequence, else a score (higher is better). */
function fuzzyScore(lower, orig, pat) {
  if (!pat.length || lower.length < pat.length) return -1;
  let s = 0, from = 0, run = 0, first = true;
  for (let i = 0; i < pat.length; i++) {
    const idx = lower.indexOf(pat[i], from);
    if (idx < 0) return -1;
    const gap = idx - from;                       // chars skipped since the last hit
    let pts = 16;
    if (isBoundary(orig[idx - 1])) pts += 8;      // word start — what users aim for
    else if (isLower(orig, idx - 1) && isUpper(orig, idx)) pts += 8;  // camelCase hump
    if (gap === 0) { run++; if (run > 1) pts += 8; }        // consecutive run bonus
    else { run = 0; pts -= Math.min(gap + 2, 10); }         // gap penalty, cancels the
    if (first) { pts += 16; first = false; }                // bonus at gap ~8, like fzf
    s += pts;
    from = idx + 1;
  }
  return s;
}

/* Score one term against one text. Tiers: prefix 1200+, suffix 1100+, exact 1000+,
 * fuzzy below that — so exact hits always float to the top. */
const TIER = { prefix: 1200, suffix: 1100, exact: 1000 };
const DIR_WEIGHT = 0.4;   // a path hit is weaker than a name hit

function termScore(orig, lower, term) {
  switch (term.op) {
    case 'prefix':
      if (!lower.startsWith(term.text)) return -1;
      return TIER.prefix + term.text.length;
    case 'suffix':
      if (!lower.endsWith(term.text)) return -1;
      return TIER.suffix + term.text.length;
    case 'exact': {
      const i = lower.indexOf(term.text);
      if (i < 0) return -1;
      return TIER.exact + Math.max(0, 64 - i);   // earlier occurrence wins
    }
    default: {
      const s = fuzzyScore(lower, orig, term.text);
      if (s < 0) return -1;
      // a fuzzy hit that also contains the literal substring gets the exact tier
      const i = lower.indexOf(term.text);
      return i >= 0 ? TIER.exact + Math.max(0, 64 - i) : s;
    }
  }
}

/* Parse a query into OR-groups of terms plus scopes. */
function parse(q) {
  const scopes = {};
  const groups = [];
  for (const g of String(q).split('|')) {
    const terms = [];
    for (const tok of g.trim().split(/\s+/).filter(Boolean)) {
      const scope = /^(in|type|ext):(.*)$/i.exec(tok);
      if (scope) {
        const key = scope[1].toLowerCase();
        scopes[key] = key === 'ext' ? scope[2].replace(/^\./, '') : scope[2];
        continue;
      }
      let neg = false, op = 'fuzzy', text = tok;
      if (text[0] === '!') { neg = true; text = text.slice(1); }
      if (text[0] === "'") { op = 'exact'; text = text.slice(1); }
      else if (text[0] === '^') { op = 'prefix'; text = text.slice(1); }
      else if (text.endsWith('$')) { op = 'suffix'; text = text.slice(0, -1); }
      if (text) terms.push({ text: text.toLowerCase(), op, neg });
    }
    if (terms.length) groups.push(terms);
  }
  return { groups, scopes };
}

/* Folder scoping: a folder matches at any depth, on segment boundaries —
 * 'photos' matches 'D:\media\photos\…' and 'C:\a\b\photos', never 'photoshop'.
 * Absolute paths work too ('C:\media' matches its own subtree). */
function inFolder(dir, folder) {
  if (!folder) return true;
  const d = '\\' + dir.toLowerCase().replace(/[\\/]+/g, '\\') + '\\';
  const f = '\\' + folder.toLowerCase().replace(/^[\\/]+|[\\/]+$/g, '').replace(/[\\/]+/g, '\\') + '\\';
  return d.includes(f);
}

/* Query scopes as a filter. Kept here so all syntax knowledge lives in one file. */
function scopeOk(file, scopes) {
  const s = scopes || {};
  if (s.type && s.type !== 'all' && file.kind !== s.type) return false;
  if (s.ext && file.ext !== s.ext) return false;
  if (s.in && !inFolder(file.dir, s.in)) return false;
  return true;
}

/* Score a file against a parsed query. ok=false when any AND-term misses or a
 * negated term hits; score is the best group's total (0 when scopes only). */
function scoreFile(file, parsed) {
  if (!parsed.groups.length) return { ok: true, score: 0 };
  const nl = file._nl ??= file.name.toLowerCase();
  const dl = file._dl ??= file.dir.toLowerCase();
  let best = -1;
  for (const terms of parsed.groups) {
    let total = 0, ok = true;
    for (const t of terms) {
      const ns = termScore(file.name, nl, t);
      const ds = termScore(file.dir, dl, t);
      if (t.neg) {
        if (ns >= 0 || ds >= 0) { ok = false; break; }
        continue;
      }
      const hit = Math.max(ns, ds * DIR_WEIGHT);
      if (hit < 0) { ok = false; break; }
      total += hit;
    }
    if (ok && total > best) best = total;
  }
  return { ok: best >= 0, score: Math.max(best, 0) };
}

const Search = { parse, fuzzyScore, termScore, inFolder, scopeOk, scoreFile };

if (typeof module !== 'undefined') module.exports = Search;