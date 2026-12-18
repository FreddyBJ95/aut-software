import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {paginate,reportData} from '../report.js';
import worker from '../worker/index.js';

test('the file-only app has no phone pairing, relay or sharing controls', async () => {
  const sources = await Promise.all(['app.js','file-import.js','qr-tools.js','transfer.js','team.js','report.js','sw.js','index.html'].map(
    path => readFile(new URL('../'+path,import.meta.url),'utf8')));
  assert.match(sources.at(-1), /connect-src 'none'/);
  assert.doesNotMatch(sources.join('\n'), /quick-share|sendQuick|receiveQuick|navigator\.share|\bfetch\(|sendBeacon|XMLHttpRequest|WebSocket|RTCPeerConnection|share-round|share-report|wifi-dialog|\bsealBackup\(/);
  for (const method of ['GET','POST','OPTIONS']) {
    const request = new Request('https://example.test/api/quick-share',{method});
    assert.equal((await worker.fetch(request, {})).status, 404);
  }
});

test('a photo alone is a registration, same-name inputs and outputs stay separate', () => {
  const tags = [{key:'input:pt'},{key:'output:pt'},{key:'input:tt'}];
  const record = {photos:[{},{}]};
  const result = reportData(tags, new Map([[tags[1].key,record],[tags[2].key,{photos:[]}]]));
  assert.deepEqual(result,{located:[{tag:tags[1],record,index:1}],missing:[tags[0],tags[2]],photos:2});
});

test('page breaks keep a tag intact, repeat headers, and never strand a checklist title', () => {
  const items = paginate([{heading:10,parts:[40]},{heading:10,parts:[20,40]},{heading:12,parts:[20,18],checklist:true}],90,100);
  assert.deepEqual(items,[[{from:0,to:1}],[{from:0,to:2}],[{from:0,to:2}]]);
  const large = paginate([{heading:10,parts:[30,36,36,30,30]}],80,90);
  assert.deepEqual(large, [[{from:0,to:2}],[{from:2,to:4}],[{from:4,to:5}]]);
  assert.throws(() => paginate([{heading:10,parts:[99]}],50,100));
});

test('every entry of a full 15000-tag checklist appears exactly once', () => {
  const parts=Array(15000).fill(10);
  const pages=paginate([{heading:15,parts,checklist:true}],98,108);
  let position=0;
  pages.forEach(([{from,to}],index) => {
    assert.equal(from,position);
    assert(to>from && (to-from)*10+15 <= (index?108:98));
    position=to;
  });
  assert.equal(position,15000);
});
