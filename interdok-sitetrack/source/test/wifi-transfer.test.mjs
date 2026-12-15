import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { MAX_TRANSFER_BYTES, receiveProject, sendProject } from '../wifi-transfer.js';

// Synthetic, ordered data channel. Deliver on the next turn like RTCDataChannel.
class Channel extends EventTarget {
  readyState = 'open';
  bufferedAmount = 0;
  peak = 0;
  frames = [];
  emit(data) { this.dispatchEvent(new MessageEvent('message', {data})); }
  send(value) {
    const frame = typeof value === 'string' ? value : value.slice().buffer;
    const bytes = typeof frame === 'string' ? frame.length : frame.byteLength;
    this.frames.push(frame);
    this.bufferedAmount += bytes;
    this.peak = Math.max(this.peak, this.bufferedAmount);
    setImmediate(() => {
      this.bufferedAmount -= bytes;
      this.peer?.emit(frame);
    });
  }
  close() {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    this.dispatchEvent(new Event('close'));
    this.peer?.close();
  }
}

function synthetic(count = 1) {
  const tags = Array.from({length:count}, () => ({ kind:'input', tag:crypto.randomUUID(), description:'x'.repeat(1024) }));
  const survey = { name:crypto.randomUUID(), createdAt:new Date().toISOString(), tags };
  const tagKey = 'input:' + tags[0].tag;
  const record = { tagKey, location:crypto.randomUUID(), updatedAt:survey.createdAt, photos:[] };
  return { survey, records:new Map([[tagKey,record]]) };
}

function pair() {
  const a = new Channel(), b = new Channel();
  a.peer = b;
  b.peer = a;
  return [a,b];
}

test('one encrypted project, ordered bounded writes and verified receipt on the paired channel', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network access'));
  const [a,b] = pair(), project = synthetic(1600);
  const steps = [];
  const receiving = receiveProject(b, {progress:(phase,fraction) => steps.push([phase,fraction])}).finally(() => b.close());
  const sending = sendProject(a,project).finally(() => a.close());
  const [copy] = await Promise.all([receiving,sending]);
  assert.equal(copy.name,project.survey.name);
  assert.equal(copy.tags.length,project.survey.tags.length);
  assert.equal(copy.records[0].location,[...project.records.values()][0].location);
  assert(a.peak <= 512 * 1024);
  for (const frame of a.frames.slice(1,-1)) {
    assert(frame.byteLength > 0 && frame.byteLength <= 16384);
    assert(!Buffer.from(frame).includes(project.survey.name));
  }
  assert.match(b.frames.at(-1),/^OK:[A-F0-9]{6}$/);
  assert.equal(a.frames.at(-1),'ACK');
  assert.deepEqual(steps.at(-1),['verify',1]);
  assert(steps.length < 220);
  for (const ch of [a,b]) for (const event of ['message','close','error']) {
    assert.equal(getEventListeners(ch,event).length,0);
  }
});

const header = n => 'STW1:' + n + ':' + 'F'.repeat(32);
test('reject malformed, oversized, truncated and unexpected messages before importing', async () => {
  for (const [messages,code] of [
    [[header(MAX_TRANSFER_BYTES + 1)],'too-large'],
    [[header(0)],'invalid-transfer'],
    [[new ArrayBuffer(12)],'invalid-transfer'],
    [[header(50),header(50)],'invalid-transfer'],
    [[header(50000),new ArrayBuffer(16385)],'invalid-transfer'],
    [[header(50),new ArrayBuffer(49)],'invalid-transfer'],
    [[header(50),new ArrayBuffer(50)],'invalid-transfer']
  ]) {
    const channel = new Channel();
    const result = receiveProject(channel);
    for (const data of messages) channel.emit(data);
    await assert.rejects(result,{code});
    assert.equal(channel.frames.length,0);
  }
});

test('altered encrypted blocks, unreadable photos and partial files never get a receipt', async t => {
  globalThis.Image = class { async decode() { throw Error(); } removeAttribute() {} };
  globalThis.FileReader = class { readAsDataURL() { this.onload(); } };
  t.after(() => { delete globalThis.Image; delete globalThis.FileReader; });
  for (const fault of ['tamper','photo','disconnect']) {
    const [a,b] = pair(), project = synthetic(70);
    if (fault === 'photo') {
      const blob = new Blob([new Uint8Array(64)],{type:'image/jpeg'});
      project.records.values().next().value.photos.push({id:crypto.randomUUID(),blob});
    } else {
      const emit = b.emit.bind(b);
      b.emit = data => {
        if (data instanceof ArrayBuffer) {
          if (fault === 'disconnect') return b.close();
          new Uint8Array(data)[88] ^= 1;
        }
        emit(data);
      };
    }
    const results = await Promise.allSettled([
      sendProject(a,project), receiveProject(b).finally(() => b.close())
    ]);
    assert(results.every(result => result.status === 'rejected'));
    if (fault === 'photo') assert.equal(results[1].reason.code,'invalid-photo');
    assert(!b.frames.some(message => message.startsWith('OK:')));
  }
});

test('cancel, lost connection and inactivity cleanly stop the current exchange', async t => {
  const channel = new Channel(), stop = new AbortController();
  const send = sendProject(channel,synthetic(),{signal:stop.signal});
  stop.abort();
  await assert.rejects(send,{code:'cancelled'});
  assert.equal(channel.frames.length,0);
  assert.equal(getEventListeners(stop.signal,'abort').length,0);
  t.mock.timers.enable({apis:['setTimeout']});
  const pending = receiveProject(channel);
  channel.emit(header(16385));
  channel.emit(new ArrayBuffer(16384));
  t.mock.timers.tick(91000);
  await assert.rejects(pending,{code:'timeout'});
  assert.equal(getEventListeners(channel,'message').length,0);
  channel.close();
  await assert.rejects(receiveProject(channel),{code:'disconnected'});
});
