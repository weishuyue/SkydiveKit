// Offline verification of published files and the model vs scripted records.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const live = require('./result.json');
const repeat = require('./repeat.json');
const recovery = require('./recovery.json');
const scripted = require('./scripted.json');
const jpeg = fs.readFileSync(path.join(__dirname, 'alpine.jpg'));

for (const run of [live, repeat, recovery]) {
  assert.equal(run.mode, 'deepseek-flash');
  assert.equal(run.planner_sha256, live.planner_sha256);
  assert.deepEqual(run.input, scripted.input);
  assert.deepEqual(run.output, scripted.output);
}
assert.equal(recovery.actions[0].control, null);
assert.equal(scripted.mode, 'scripted');
assert.equal(live.output.bytes, jpeg.length);
assert.ok(jpeg.length < 200000);
assert.equal(createHash('sha256').update(jpeg).digest('hex'), live.output.sha256);
assert.equal(jpeg.readUInt16BE(0), 0xffd8);
assert.equal(jpeg.readUInt16BE(jpeg.length - 2), 0xffd9);

// Read the actual JPEG frame header outside Chrome, regardless of metadata.
function size(data) {
  let pos = 2;
  while (pos + 9 <= data.length) {
    const marker = data.readUInt16BE(pos);
    const length = data.readUInt16BE(pos + 2);
    assert.ok(marker >= 0xff00 && length >= 2 && pos + 2 + length <= data.length);
    if (marker === 0xffc0 || marker === 0xffc2) {
      assert.ok(length >= 8);
      return [data.readUInt16BE(pos + 7), data.readUInt16BE(pos + 5)];
    }
    if (marker === 0xffda) break;
    pos += 2 + length;
  }
  throw new Error('Expected a JPEG frame');
}

assert.deepEqual(size(jpeg), [1200, 750]);
assert.deepEqual(size(jpeg), [live.output.width, live.output.height]);
for (const run of [live, repeat, recovery, scripted]) {
  assert.ok(run.actions.length <= 4);
  const used = run.actions.filter(a => a.control !== null).map(a => a.control);
  assert.deepEqual(used.sort(), ['quality', 'resize', 'width']);
  for (const { x, y, clip } of run.actions) {
    assert.ok(x >= clip.x && x < clip.x + clip.width && y >= clip.y && y < clip.y + clip.height);
  }
}
console.log('JPEG dimensions, size, SHA-256 and action records agree.');
