import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Exercise the actual DOM updater without loading unrelated audio integrations.
const source = readFileSync(new URL('../web/js/audio_effects.js', import.meta.url), 'utf8');
const body = source.slice(source.indexOf('export function updateFaderUI'),
  source.indexOf('export function updateMasterUI')).replace('export ', '');
const state = { isSystemMuted: true, startupAnimating: true };
const elements = new Map();
const document = { getElementById(id) {
  if (!elements.has(id)) elements.set(id, { style: {}, innerText: '', className: '' });
  return elements.get(id);
} };
const update = new Function('state', 'document', `${body}; return updateFaderUI;`)(state, document);
update('towerL', 47);
assert.equal(elements.get('val-towerL').innerText, '47%');
assert.equal(elements.get('track-towerL').style.width, '47%');
assert.equal(elements.get('thumb-towerL').style.left, '47%');
update('towerR', 0);
assert.equal(elements.get('track-towerR').style.width, '0%');
state.startupAnimating = false;
update('towerL', 47);
assert.equal(elements.get('val-towerL').innerText, 'MUTE');
assert.equal(elements.get('track-towerL').style.width, '0%');
state.isSystemMuted = false;
update('towerL', 100);
assert.equal(elements.get('thumb-towerL').style.left, '100%');
console.log('Startup fader display and normal mute behavior passed.');
