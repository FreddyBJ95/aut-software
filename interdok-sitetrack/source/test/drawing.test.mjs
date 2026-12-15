import assert from 'node:assert/strict';
import test from 'node:test';
import { imagePlane, relativePoint, pathFor, validDrawing } from '../drawing.js';
import { makeBackup, readBackup, saveRecord } from '../storage.js';

const make = (tool, points) => ({ tool, color: 'red', width: 9, points });
const marks = [
  make('pen', [50, 60, 100, 120, 300, 400]),
  make('arrow', [1500, 2500, 8000, 5000]),
  make('ellipse', [2000, 2000, 8000, 8000]),
  make('box', [1000, 1000, 9000, 9000])
];

test('normalized points align after scaling and do not leave the photo', () => {
  const plane = imagePlane(900, 1600);
  assert.deepEqual(plane, imagePlane(225, 400));
  assert.deepEqual(relativePoint(plane.width / 2, plane.height / 2, plane), [5000, 5000]);
  assert.deepEqual(relativePoint(-20, plane.height + 10, plane), [0, 10000]);
  assert.equal(pathFor(make('box', [0, 0, 10000, 10000]), plane), 'M0 0H562.5V1000H0Z');
  assert.equal(pathFor(make('box', [0, 0, 10000, 10000]), imagePlane(1600,900)), 'M0 0H1000V562.5H0Z');
  assert.equal(pathFor(make('pen', [0, 0]), plane), 'M0 0h0');
  for (const mark of marks) assert.doesNotMatch(pathFor(mark, plane), /NaN|Infinity|undefined/);
  assert.match(pathFor(marks[1], plane), /L450 500/);
  assert.match(pathFor(marks[2], plane), /A168.75 300/);
});

const timestamp = '2026-12-15T09:00:00.000Z';
const sample = { name:'Prøve', createdAt:timestamp, tags:[{kind:'input',tag:'LT-101'}] };
const photo = {id:'one', blob:new Blob([new Uint8Array([255,216,255,217])], {type:'image/jpeg'}), caption:'Tank'};
const record = {tagKey:'input:lt-101', updatedAt:timestamp};

test('editable marks are local to each photo and do not change original bytes on restore', async () => {
  const backup = makeBackup(sample, [{...record, photos:[{...photo, marks}, {...photo,id:'two'}]}]);
  const result = await readBackup(backup);
  const [edited, original] = result.records[0].photos;
  assert.deepEqual(edited.marks, marks);
  assert.equal(original.marks, undefined);
  assert.equal(edited.caption, photo.caption);
  assert.deepEqual(await edited.blob.arrayBuffer(), await photo.blob.arrayBuffer());
  edited.marks = [];
  const cleared = await readBackup(makeBackup(result, result.records));
  assert.equal(cleared.records[0].photos[0].marks, undefined);
  assert.deepEqual((await readBackup(backup)).records[0].photos[0].marks, marks);
});

test('only bounded, numeric drawing data and known tools and colors are accepted', async () => {
  assert(validDrawing(marks));
  for (const drawing of [null, [null], [make('pen',[1])], [make('arrow',[1, 1])], [make('unknown',[0,0,1,1])],
    [make('pen',[1e6,0])], [make('pen',[2,-1])], [make('pen',[0,.5])], [make('pen',['10',0])],
    [{...marks[0], color:'url(https://example.org/)'}], [{...marks[0],width:0}],
    Array(201).fill(marks[0]), [make('pen',Array(48002).fill(1))]]) {
    assert(!validDrawing(drawing));
    const bad = {...record, photos:[{...photo,marks:drawing}]};
    await assert.rejects(saveRecord('s',bad), {code:'invalid-photo'});
    await assert.rejects(readBackup(makeBackup(sample,[bad])), {code:'invalid-backup'});
  }
});
