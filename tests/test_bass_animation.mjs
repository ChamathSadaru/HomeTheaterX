import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
// Load this standalone ES module without changing the desktop project's package type.
const source = await readFile(new URL('../web/js/bass_animation.js', import.meta.url), 'utf8');
const { BassEnvelope } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
function run(hz) {
  const envelope = new BassEnvelope();
  const sample = { available: true, energy: .8, onset: 0, updatedAt: 0 };
  envelope.update(sample, 0);
  let last;
  for (let t=1000/hz; t<=200; t+=1000/hz) last = envelope.update({...sample, updatedAt:t}, t);
  return { envelope, last };
}
assert.ok(Math.abs(run(60).last.level - run(144).last.level) < .002);
const { envelope } = run(60);
let result;
for (let t=300; t<=2000; t+=16) result=envelope.update({available:true,energy:.8,onset:0,updatedAt:0},t);
assert.equal(result.level, 0, 'Disconnected or stale audio must settle at zero');
assert.equal(new BassEnvelope().update({available:false,energy:1,onset:1,updatedAt:0},0).level, 0);
assert.deepEqual(envelope.update({available:true,energy:1,onset:1,updatedAt:2000},2000,true), {level:0,kick:0});
console.log('Bass animation: frame-rate independence, stale data, unavailable data and mute passed.');
