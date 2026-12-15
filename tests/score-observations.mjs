// Score recorded coordinates, without running a model or touching any app.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const record = JSON.parse(fs.readFileSync(new URL('./terra-observations.json',import.meta.url),'utf8'));
const boxes = [
  ['panel-A.png',48,72,272,288],['panel-B.png',368,72,592,288],
  ['panel-B.png',48,72,272,288],['panel-A.png',368,72,592,288],
  ['ocr.png',40,40,380,150],['ocr.png',420,40,760,150],
];
assert.equal(record.trials.length,boxes.length);
for (const [i, [name,l,t,r,b]] of boxes.entries()) {
  const {image,action}=record.trials[i];
  const png=fs.readFileSync(new URL('../src-tauri/tests/fixtures/'+name,import.meta.url));
  assert.equal(image,name);
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],i<4?[640,360]:[800,200]);
  assert.deepEqual(Object.keys(action).sort(),['kind','x','y']);
  const {kind,x,y}=action;
  assert.equal(kind,'click');
  assert.ok(Number.isInteger(x) && Number.isInteger(y));
  assert.ok(l<=x && x<r && t<=y && y<b,'Missed target '+(i+1));
}
console.log('Six recorded points landed in their target rectangles. No model or OS actions ran.');
