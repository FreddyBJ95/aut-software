import assert from 'node:assert/strict';
import test from 'node:test';
import {qrScanner,prepareCamera} from '../qr-tools.js';
import encode from '../vendor/qr.js';

function camera(t,getUserMedia) {
  const video = {
    videoWidth: 960, videoHeight: 1280, readyState: 4,
    picture() { throw Error('frame pending'); },
    async play() {}, scrollIntoView() {}
  };
  const sizes = [];
  const canvas = () => ({
    getContext() {
      return {
        canvas: this,
        drawImage(...args) { sizes.push(args.slice(1)); },
        getImageData: (_, __, side) => video.picture(side)
      };
    }
  });
  const saved = Object.getOwnPropertyDescriptor(globalThis,'navigator');
  Object.defineProperty(globalThis,'navigator',{value:{mediaDevices:{getUserMedia}},configurable:true});
  globalThis.document = Object.assign(new EventTarget(),{hidden:false,createElement:canvas});
  t.mock.timers.enable({apis:['setTimeout']});
  const scanner = qrScanner(video);
  t.after(() => {
    scanner.stop();
    delete globalThis.document;
    if (saved) Object.defineProperty(globalThis,'navigator',saved);
    else delete globalThis.navigator;
  });
  return {scanner,video,sizes};
}

function stream() {
  const track = Object.assign(new EventTarget(),{stop(){ this.readyState = 'ended'; }});
  return {track,getVideoTracks:()=>[track],getTracks:()=>[track]};
}

test('dense camera retry decodes a QR on the next frame and stops when closed', async t => {
  const input = stream();
  const {scanner,video,sizes} = camera(t,async () => input);
  const text = 'STW1:O:' + 'z'.repeat(320);
  const matrix = encode(text,'raw',{border:4,ecc:'medium'});
  video.picture = side => {
    const data = new Uint8ClampedArray(side*side*4).fill(255);
    if (side > 640) {
      const at = pixel => Math.floor(pixel*matrix.length/side);
      for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
        const i = 4*(y*side+x);
        if (matrix[at(y)][at(x)]) data.fill(0,i,i+3);
      }
    }
    return {data,width:side,height:side};
  };
  const values = [];
  await scanner.start({detailed:true,ready(){},fail:assert.fail,read(value) {
    values.push(value);
    scanner.stop();
  }});
  assert.deepEqual(values,[]);
  t.mock.timers.tick(1000);
  assert.deepEqual(values,[text]);
  assert.deepEqual(sizes,[[0,160,960,960,0,0,640,640],[0,160,960,960,0,0,1024,1024]]);
  assert.equal(input.track.readyState,'ended');
  assert.equal(video.srcObject,null);
});

test('a superseded permission result cannot replace the new stream or read its code', async t => {
  const late = stream(), current = stream();
  const requests = [];
  const {scanner,video,sizes} = camera(t,() => new Promise(resolve => requests.push(resolve)));
  const old = scanner.start({ready:assert.fail,read:assert.fail,fail:assert.fail,detailed:true});
  const next = scanner.start({ready(){},read:assert.fail,fail:assert.fail});
  requests[1](current);
  await next;
  requests[0](late);
  await old;
  assert.equal(late.track.readyState,'ended');
  assert.equal(video.srcObject,current);
  t.mock.timers.tick(220);
  assert.deepEqual(sizes.map(args => args.at(-1)),[640,640]);
  scanner.stop();
  current.track.dispatchEvent(new Event('ended'));
  assert.equal(current.track.readyState,'ended');
  assert.equal(video.hidden,true);
});

test('camera is released on playback failure even before the first frame', async t => {
  const input = stream();
  const {scanner,video} = camera(t,async () => input);
  video.play = async () => { throw Error('interrupted'); };
  const fail = t.mock.fn();
  await scanner.start({ready:assert.fail,read:assert.fail,fail});
  input.track.dispatchEvent(new Event('ended'));
  assert.equal(fail.mock.callCount(),1);
  assert.equal(video.srcObject,null);
  assert.equal(input.track.readyState,'ended');
});

test('a permission grant that arrives after the app was hidden releases the camera', async t => {
  const input = stream();
  const {scanner,video} = camera(t,async () => input);
  const pending = scanner.start({ready:assert.fail,read:assert.fail,fail:assert.fail});
  document.hidden = true;
  await pending;
  assert.equal(video.hidden,true);
  assert.equal(video.srcObject,null);
  assert.equal(input.track.readyState,'ended');
});

test('master prepares only the camera and releases it before generating the first QR', async t => {
  const input = stream();
  camera(t,async opts => {
    assert.equal(opts.audio,false);
    assert.equal(opts.video.facingMode.ideal,'environment');
    return input;
  });
  const release = await prepareCamera(new AbortController().signal);
  assert.notEqual(input.track.readyState,'ended');
  release();
  assert.equal(input.track.readyState,'ended');
});

test('denied or delayed camera permission keeps picture selection possible and releases late streams', async t => {
  const late = stream();
  let allow;
  camera(t,() => new Promise(resolve => { allow=resolve; }));
  const attempt = prepareCamera(new AbortController().signal);
  t.mock.timers.tick(15000);
  assert.equal(await attempt,null);
  allow(late);
  await Promise.resolve();
  assert.equal(late.track.readyState,'ended');
  navigator.mediaDevices.getUserMedia = async () => { throw new Error('Permission denied'); };
  assert.equal(await prepareCamera(new AbortController().signal),null);
});

test('closing or hiding the master stops preparation and late grants cannot restart the camera', async t => {
  const ready = stream(), late = stream();
  camera(t,async () => ready);
  const controller = new AbortController();
  const stop = await prepareCamera(controller.signal);
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(ready.track.readyState,'ended');
  stop();
  document.hidden = false;
  let grant;
  navigator.mediaDevices.getUserMedia = () => new Promise(resolve => { grant = resolve; });
  const attempt = prepareCamera(controller.signal);
  controller.abort();
  assert.equal(await attempt,null);
  grant(late);
  await Promise.resolve();
  assert.equal(late.track.readyState,'ended');
});
