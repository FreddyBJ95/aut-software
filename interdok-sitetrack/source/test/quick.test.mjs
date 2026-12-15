import assert from 'node:assert/strict';
import test from 'node:test';
import {TestBucket} from './bucket.mjs';
import worker from '../worker/index.js';
import {sendQuick,receiveQuick,parseCode} from '../quick.js';
import {sealBackup,unsealBackup} from '../transfer.js';
import {makeBackup,readBackup} from '../storage.js';
import encode from '../vendor/qr.js';
import decode from '../vendor/qr-decode.js';

const origin = 'https://test.invalid';
const key = 'A'.repeat(32), invite = 'B'.repeat(32), receiver = 'C'.repeat(32);
function client(bucket) {
  return (message,source=origin) => worker.fetch(new Request(origin+'/api/quick-share',{
    method:'POST',headers:{Origin:source,'Content-Type':'text/plain'},body:JSON.stringify(message)
  }),{BUCKET:bucket});
}
test('one scan sends a multi-block registration with marks, without disclosing the QR key to the relay', async t=>{
  const bucket = new TestBucket();
  const post = client(bucket);
  const date = '2026-12-15T12:00:00.000Z';
  const photo = new Blob([new Uint8Array(820000).fill(52)],{type:'image/jpeg'});
  const marks = [{tool:'pen',color:'red',width:9,points:[5,8,7,3]}];
  const packet = await sealBackup(makeBackup(
    {name:'Confidential sample',createdAt:date,tags:[{kind:'input',tag:'PT-185'}]},
    [{tagKey:'input:pt-185',floor:'8',updatedAt:date,photos:[{blob:photo,id:'p',caption:'Pump house',marks}]}]
  ));
  const wire = [];
  t.mock.method(globalThis,'fetch',async (path,init)=>{
    assert.equal(path,'/api/quick-share');
    assert.equal(init.method,'POST');
    wire.push(init.body);
    assert(!init.body.includes(packet.secret));
    assert(!init.body.includes('Confidential sample'));
    return post(JSON.parse(init.body));
  });
  const sender = new AbortController(), target = new AbortController();
  const event = Promise.withResolvers();
  const sending = sendQuick(packet,sender.signal,event.resolve,()=>{});
  const code = await event.promise;
  assert(wire.every(raw=>['open','poll'].includes(JSON.parse(raw).op)));
  assert.equal(JSON.parse(wire[0]).op,'open');
  assert.equal([...bucket.objects.values()][0].customMetadata.state,'waiting');
  const matrix = encode(code,'raw',{border:4,ecc:'medium'});
  const width = 640;
  const data = new Uint8ClampedArray(width*width*4).fill(255);
  for (let y=0;y<width;y++) for (let x=0;x<width;x++) {
    if (matrix[Math.floor(y*matrix.length/width)][Math.floor(x*matrix.length/width)]) {
      const i=4*(y*width+x);
      data.fill(0,i,i+3);
    }
  }
  const scanned = decode({width,height:width,data});
  const receiving = receiveQuick(scanned,target.signal,()=>{},async (file,secret)=>{
    assert.equal(secret,packet.secret);
    const backup = await readBackup(await unsealBackup(file,secret));
    assert.equal(backup.records[0].floor,'8');
    assert.equal(backup.records[0].photos[0].blob.size,photo.size);
    assert.deepEqual(backup.records[0].photos[0].marks,marks);
    assert.equal(backup.name,'Confidential sample');
    return 'saved';
  });
  const [result] = await Promise.all([receiving,sending]);
  assert.equal(result,'saved');
  assert.equal(wire.filter(raw=>JSON.parse(raw).op==='write').length,2);
  assert.equal(bucket.objects.size,0);
  await assert.rejects(receiveQuick(code,target.signal,()=>{},()=>{}), /expired/);
});

test('locked rooms reject unscanned writes, incorrect credentials, foreign origins and a competing scan',async()=>{
  const bucket = new TestBucket();
  const post = client(bucket);
  const data = 'SITETRACK1:AAAA';
  const open = {op:'open',key,invite,size:data.length};
  assert.equal((await post(open,'https://foreign.invalid')).status,403);
  assert.equal((await post({...open,size:1e10})).status,400);
  const {id} = await (await post(open)).json();
  const write = {op:'write',key,id,index:0,data};
  assert.equal((await post(write)).status,400);
  assert.equal((await post({op:'join',key:receiver,invite:receiver,id})).status,410);
  const join = {op:'join',key:receiver,invite,id};
  const race = await Promise.all([post(join),post({...join,key:'D'.repeat(32)})]);
  assert.equal(race.filter(r=>r.ok).length,1);
  const active = race[0].ok ? receiver : 'D'.repeat(32);
  assert.equal((await post({...join,key:'E'.repeat(32)})).status,410);
  assert.equal((await post({...write,key:active})).status,403);
  assert.equal((await post(write)).status,200);
  assert.equal((await post(write)).status,200);
  assert.equal((await post({op:'read',key,id})).status,403);
  assert.equal((await post({op:'read',key:invite,id})).status,403);
  assert.equal((await (await post({op:'read',key:active,id})).json()).data,data);
  assert.equal((await post({op:'stop',key:invite,id})).status,403);
  assert.equal((await post({op:'stop',key,id})).status,200);
  assert.equal((await post(join)).status,410);
  assert.equal(bucket.objects.size,0);
});

test('stale or malformed codes cannot open a transfer and abandoned sessions are reaped',async t=>{
  const bucket = new TestBucket();
  const post = client(bucket);
  const initial = Date.now();
  const now = t.mock.method(Date,'now',()=>initial);
  const open = {op:'open',key,invite,size:100};
  const {id} = await (await post(open)).json();
  await post(open);
  assert.throws(()=>parseCode('SITETRACK:1:ABCDEF:'+invite),/invalid-qr/);
  now.mock.mockImplementation(()=>initial + 181000);
  assert.equal((await post({op:'join',id,key:receiver,invite})).status,410);
  assert.equal(bucket.objects.size,1);
  now.mock.mockImplementation(()=>initial + 901000);
  assert.equal((await post(open)).status,200);
  assert.equal(bucket.objects.size,1);
});
