/* Tests for static/search.js — run with: node --test tests/ */

import { test } from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';

const Search = createRequire(import.meta.url)('../static/search.js');

const f = (name, dir = 'C:\\media', kind = 'image', ext = name.split('.').pop()) =>
  ({ name, dir, kind, ext });

// ---------- parsing ----------

test('parse splits operators, negation and OR groups', () => {
  const p = Search.parse("'red ^sun photo$ !temp | dog");
  assert.equal(p.groups.length, 2);                       // '|' → two OR groups
  const sig = t => `${t.op}${t.neg ? '!' : ''}:${t.text}`;
  assert.deepEqual(p.groups[0].map(sig), ['exact:red', 'prefix:sun', 'suffix:photo', 'fuzzy!:temp']);
  assert.deepEqual(p.groups[1].map(sig), ['fuzzy:dog']);
});

test('parse extracts scopes', () => {
  const p = Search.parse('in:D:\\photos type:video ext:.mp4 sunset');
  assert.deepEqual(p.scopes, { in: 'D:\\photos', type: 'video', ext: 'mp4' });
  assert.equal(p.groups.length, 1);
  assert.equal(p.groups[0][0].text, 'sunset');
});

test('empty query parses to nothing', () => {
  const p = Search.parse('   ');
  assert.equal(p.groups.length, 0);
  assert.deepEqual(p.scopes, {});
});

// ---------- scoring ----------

test('fuzzy matches typos and ranks consecutive hits higher', () => {
  const good = Search.scoreFile(f('vacation_photo.jpg'), Search.parse('vctin_photo'));
  assert.equal(good.ok, true);
  assert.ok(good.score > 0);
  const scattered = Search.scoreFile(f('x_x_x_x_x.jpg'), Search.parse('vctin'));
  assert.equal(scattered.ok, false);   // no 'v' in that name at all
  // consecutive run beats the same chars spread out
  const tight = Search.termScore('photo.jpg', 'photo.jpg', { text: 'photo', op: 'fuzzy', neg: false });
  const loose = Search.termScore('p.h.o.t.o', 'p.h.o.t.o', { text: 'photo', op: 'fuzzy', neg: false });
  assert.ok(tight > loose);
});

test('exact hits outrank fuzzy hits', () => {
  const exact = Search.scoreFile(f('red.png'), Search.parse('red'));
  const fuzzyOnly = Search.scoreFile(f('r_e_d.png'), Search.parse('red'));
  assert.ok(exact.ok && fuzzyOnly.ok);
  assert.ok(exact.score > fuzzyOnly.score);
  // prefix beats exact
  const pref = Search.scoreFile(f('red.png'), Search.parse('^red'));
  assert.ok(pref.score > exact.score);
});

test('name matches outrank path-only matches', () => {
  const inName = Search.scoreFile(f('red.png', 'C:\\shots'), Search.parse('red'));
  const inDir = Search.scoreFile(f('clip.mp4', 'C:\\red_zone'), Search.parse('red'));
  assert.ok(inName.ok && inDir.ok);
  assert.ok(inName.score > inDir.score);
});

test('AND semantics: every term must hit', () => {
  const p = Search.parse('sunset beach');
  assert.equal(Search.scoreFile(f('sunset_beach.jpg'), p).ok, true);
  assert.equal(Search.scoreFile(f('sunset_canyon.jpg'), p).ok, false);
});

test('OR semantics: any group may hit', () => {
  const p = Search.parse('cat | dog');
  assert.equal(Search.scoreFile(f('cat.jpg'), p).ok, true);
  assert.equal(Search.scoreFile(f('dog.png'), p).ok, true);
  assert.equal(Search.scoreFile(f('bird.jpg'), p).ok, false);
});

test('negation rejects matching files', () => {
  const p = Search.parse('sunset !temp');
  assert.equal(Search.scoreFile(f('sunset.jpg', 'C:\\media'), p).ok, true);
  assert.equal(Search.scoreFile(f('sunset.jpg', 'C:\\temp_shots'), p).ok, false);
});

test('matching is case-insensitive', () => {
  const p = Search.parse('SUNSET');
  assert.equal(Search.scoreFile(f('Sunset_Beach.JPG'), p).ok, true);
});

// ---------- scopes ----------

test('inFolder matches at any depth, on segment boundaries', () => {
  assert.equal(Search.inFolder('C:\\media\\2024\\a.jpg', 'C:\\media'), true);   // absolute subtree
  assert.equal(Search.inFolder('C:\\media2\\a.jpg', 'C:\\media'), false);      // no prefix accident
  assert.equal(Search.inFolder('C:\\Media\\a.jpg', 'c:\\media\\'), true);      // case + trailing sep
  assert.equal(Search.inFolder('D:\\work\\photos\\a.jpg', 'photos'), true);    // bare name, any depth
  assert.equal(Search.inFolder('D:\\work\\photoshop\\a.jpg', 'photos'), false); // segment boundary
  assert.equal(Search.inFolder('C:\\a\\b\\c.jpg', 'b'), true);
  assert.equal(Search.inFolder('C:\\anything', ''), true);
});

test('scopeOk filters by type, ext and in', () => {
  const scopes = { type: 'video', ext: 'mp4', in: 'C:\\media' };
  assert.equal(Search.scopeOk({ kind: 'video', ext: 'mp4', dir: 'C:\\media\\x' }, scopes), true);
  assert.equal(Search.scopeOk({ kind: 'image', ext: 'mp4', dir: 'C:\\media\\x' }, scopes), false);
  assert.equal(Search.scopeOk({ kind: 'video', ext: 'avi', dir: 'C:\\media\\x' }, scopes), false);
  assert.equal(Search.scopeOk({ kind: 'video', ext: 'mp4', dir: 'C:\\other\\x' }, scopes), false);
});

// ---------- scale sanity ----------

test('scoring 100k files stays fast', () => {
  const files = Array.from({ length: 100_000 }, (_, i) =>
    f(`IMG_${String(i).padStart(6, '0')}.jpg`, `D:\\photos\\2024\\${i % 97}`));
  const p = Search.parse('img_0042');
  const t0 = performance.now();
  const hits = files.filter(x => Search.scoreFile(x, p).ok);
  const ms = performance.now() - t0;
  assert.ok(hits.length > 0);
  assert.ok(ms < 500, `scoring took ${ms.toFixed(1)}ms`);
});