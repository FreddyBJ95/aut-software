import test from 'node:test';
import assert from 'node:assert/strict';
import { WifiLink, inspectOffer } from '../wifi-link.js';
import encode from '../vendor/qr.js';

const local = 'a=candidate:1 1 udp 2113937151 ' + crypto.randomUUID() + '.local 56000 typ host generation 0';

function simulate(t, candidates = [local], eventLines = []) {
  const peers = [];
  class Peer extends EventTarget {
    constructor(settings) {
      super();
      assert.deepEqual(settings, {iceServers:[]});
      peers.push(this);
      this.iceGatheringState = 'complete';
    }
    createDataChannel(label) {
      this.channel = Object.assign(new EventTarget(), {
        label, readyState:'connecting', close() { this.dispatchEvent(new Event('close')); }
      });
      return this.channel;
    }
    createOffer() { return {type:'offer'}; }
    createAnswer() { return {type:'answer'}; }
    setRemoteDescription(description) { this.remote = description; }
    setLocalDescription({type}) {
      const lines = [
        ...candidates, 'a=ice-ufrag:ABCD', 'a=ice-pwd:' + crypto.randomUUID().replaceAll('-',''),
        'a=fingerprint:sha-256 ' + Array(32).fill('AB').join(':'),
        'a=setup:' + (type === 'offer' ? 'actpass' : 'active')
      ];
      this.localDescription = {type, sdp:lines.join('\r\n')};
      for (const candidate of eventLines) {
        this.dispatchEvent(Object.assign(new Event('icecandidate'),{candidate:{candidate}}));
      }
    }
    close() { this.closed = true; }
  }
  globalThis.RTCPeerConnection = Peer;
  t.after(() => { delete globalThis.RTCPeerConnection; });
  return peers;
}

test('one QR each way exchanges only local UDP data channel parameters', async t => {
  const peers = simulate(t, [local, local.replace('typ host','typ relay'),local.replace(' udp ',' tcp ')]);
  const opened = [], errors = [];
  const master = new WifiLink({onChannel:c => opened.push(c), onError:e => errors.push(e)});
  const participant = new WifiLink({onChannel:c => opened.push(c), onError:e => errors.push(e)});
  const offer = await master.offer('receive');
  assert.deepEqual(await inspectOffer(offer), {direction:'receive'});
  const {direction,code} = await participant.answer(offer);
  assert.equal(direction, 'receive');
  for (const text of [offer, code]) {
    assert.ok(text.length < 300);
    assert.ok(encode(text,'raw',{border:4,ecc:'medium'}).length < 90);
  }
  await master.accept(code);
  for (const {remote} of peers) {
    assert.match(remote.sdp, /m=application 9 UDP\/DTLS\/SCTP webrtc-datachannel/);
    assert.equal(remote.sdp.match(/a=candidate:/g).length, 1);
    assert.match(remote.sdp, /\.local 56000 typ host/);
    assert.doesNotMatch(remote.sdp, /m=audio|m=video|typ relay| tcp /);
  }
  const outgoing = peers[0].channel;
  assert.deepEqual(opened, []);
  outgoing.dispatchEvent(new Event('open'));
  const incoming = peers[1].createDataChannel(outgoing.label);
  incoming.readyState = 'open';
  peers[1].ondatachannel({channel:incoming});
  incoming.dispatchEvent(new Event('open'));
  assert.deepEqual(opened, [outgoing,incoming]);
  assert.equal(incoming.binaryType, 'arraybuffer');
  master.close();
  participant.close();
  assert.deepEqual(errors, []);
});

test('wrong session, changed direction and duplicate answers are rejected', async t => {
  simulate(t);
  const a = new WifiLink({}), b = new WifiLink({}), other = new WifiLink({});
  const {code} = await b.answer(await a.offer('send'));
  await other.offer('send');
  await assert.rejects(other.accept(code), {code:'wrong-session'});
  await assert.rejects(a.accept(code.replace('send','receive')), {code:'wrong-session'});
  await a.accept(code);
  await assert.rejects(a.accept(code), {code:'wrong-session'});
  for (const link of [a,b,other]) link.close();
});

test('rejects public or malformed addresses, oversized offers and injected SDP before creating a peer', async t => {
  const peers = simulate(t);
  const link = new WifiLink({});
  const code = await link.offer('send');
  const other = new WifiLink({});
  for (const address of ['example.org','192.0.2.1','127.0.0.1','::1','a.local\r\na=invalid','10.0.0.256']) {
    const data = JSON.parse(code.slice(7));
    data[6][0][0] = address;
    await assert.rejects(other.answer('STW1:O:' + JSON.stringify(data)),{code:'invalid-code'});
  }
  for (const invalid of [null, 'STW1:A:', code + ' '.repeat(900), code.replace('ABCD','ABCD\\r\\na=extra')]) {
    await assert.rejects(inspectOffer(invalid), {code:'invalid-code'});
  }
  assert.equal(peers.length,1);
  link.close();
  other.close();
});

test('no eligible candidates and pre-open disconnection fail cleanly', async t => {
  const candidates = [];
  const peers = simulate(t,candidates);
  const link = new WifiLink({});
  await assert.rejects(link.offer('send'), {code:'no-network'});
  link.close();
  candidates.push(local);
  const errors = [];
  const other = new WifiLink({onError:code => errors.push(code)});
  await other.offer('receive');
  peers.at(-1).channel.close();
  other.close();
  assert.equal(peers.at(-1).closed,true);
  assert.deepEqual(errors,['connection']);
});

test('event-only addresses reach the answer, with deduplication and no public routes', async t => {
  const direct = 'candidate:2 1 UDP 2113937151 192.168.30.12 56001 typ host';
  const peers = simulate(t, [], [
    direct, direct, direct.replace('192.168.30.12','203.0.113.2'),
    direct.replace('typ host','typ relay'), direct.replace(' UDP ',' TCP ')
  ]);
  const a = new WifiLink({}), b = new WifiLink({});
  const offer = await a.offer('send');
  const {code} = await b.answer(offer);
  await a.accept(code);
  for (const peer of peers) {
    const hosts = peer.remote.sdp.split('\r\n').filter(line => line.startsWith('a=candidate:'));
    assert.equal(hosts.length,1);
    assert.ok(hosts[0].includes('192.168.30.12 56001 typ host'));
  }
  assert.equal(b.namesOnly,false);
  a.close(); b.close();
});

test('a private IPv4 route will not be crowded out by other interfaces in a QR', async t => {
  const many = Array.from({length:10},() => local.replace(/[^ ]+\.local/,crypto.randomUUID()+'.local'));
  simulate(t, [...many, 'a=candidate:3 1 udp 2101234567 192.168.1.7 56999 typ host']);
  const a = new WifiLink({});
  const offer = await a.offer('receive');
  const rows = JSON.parse(offer.slice(7))[6];
  assert.equal(rows[0][0],'192.168.1.7');
  assert.equal(rows.length,8);
  assert.equal(a.namesOnly,false);
  a.close();
});

test('peer connection errors after the first scan are distinct from rejected replies', async t => {
  const peers = simulate(t);
  const a = new WifiLink({}), b = new WifiLink({});
  const offer = await a.offer('send');
  const {code} = await b.answer(offer);
  assert.equal(b.namesOnly,true);
  peers[0].setRemoteDescription = () => { throw Error('unusable answer'); };
  await assert.rejects(a.accept(code),{code:'accept-answer'});
  const c = new WifiLink({});
  Object.getPrototypeOf(peers[1]).setRemoteDescription = () => { throw Error('unusable offer'); };
  await assert.rejects(c.answer(offer),{code:'make-answer'});
  a.close(); b.close(); c.close();
});

test('manual Wi-Fi uses only this device’s masked host ports and keeps the original names', async t => {
  const second = local.replace('56000','56001').replace(/[^ ]+\.local/, crypto.randomUUID()+'.local');
  const peers = simulate(t, [local,second,local.replace('56000','56002').replace('typ host','typ relay')]);
  const a = new WifiLink({localIPv4:'192.168.3.5'});
  const b = new WifiLink({localIPv4:'10.1.2.3'});
  const offer = await a.offer('send');
  const {code} = await b.answer(offer);
  await a.accept(code);
  for (const [qr,ip] of [[offer,'192.168.3.5'],[code,'10.1.2.3']]) {
    const hosts = JSON.parse(qr.slice(7))[6];
    assert.deepEqual(hosts.filter(([address]) => address === ip).map(row => row[1]),[56000,56001]);
    assert.equal(hosts.filter(([address]) => address.endsWith('.local')).length,2);
    assert.equal(hosts.length,4);
    assert.ok(qr.length <= 900);
  }
  assert.match(peers[1].remote.sdp,/192\.168\.3\.5 56001 typ host/);
  for (const link of [a,b]) {
    assert.equal(link.diagnostics.manual,true);
    assert.equal(link.diagnostics.remote.mdns,true);
    assert.equal(link.diagnostics.remote.ipv4,true);
    assert.doesNotMatch(JSON.stringify(link.diagnostics),/192\.168|10\.1\.|\.local|5600|ABCD|STW1/i);
    link.close();
  }
});

test('manual entry cannot add a public address or change a known host address', async t => {
  const direct = local.replace(/[^ ]+\.local/,'192.168.30.12');
  simulate(t, [direct]);
  for (const localIPv4 of ['127.0.0.1','192.0.2.1','169.254.1.1','2001:db8::1','test.local','10.0.0.1:9000','10.0.0.1\r\n','192.168.1.255','172.32.2.3']) {
    const bad = new WifiLink({localIPv4});
    await assert.rejects(bad.offer('send'), {code:'invalid-address'});
  }
  for (const localIPv4 of ['172.16.0.1','192.168.30.12']) {
    const link = new WifiLink({localIPv4});
    const hosts = JSON.parse((await link.offer('send')).slice(7))[6];
    assert.equal(hosts.length,1);
    assert.equal(hosts[0][0],'192.168.30.12');
    assert.equal(link.diagnostics.manual,localIPv4 === hosts[0][0]);
    link.close();
  }
});

test('W5 distinguishes no pair, unanswered attempts and local contact without keeping raw stats', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const peers = simulate(t);
  const a = new WifiLink({}), b = new WifiLink({});
  const {code} = await b.answer(await a.offer('receive'));
  const rows = [];
  peers[0].getStats = async () => rows;
  await a.accept(code);
  assert.equal(a.diagnostics.pairs,false);
  assert.equal(a.diagnostics.sent,null);
  rows.push({type:'candidate-pair',requestsSent:3,responsesReceived:0,remoteCandidateId:'private'});
  t.mock.timers.tick(1000);
  await Promise.resolve();
  assert.equal(a.diagnostics.pairs,true);
  assert.equal(a.diagnostics.sent,true);
  assert.equal(a.diagnostics.replies,false);
  assert.equal(a.diagnostics.received,null);
  rows[0].responsesReceived = 1;
  t.mock.timers.tick(1000);
  await Promise.resolve();
  peers[0].iceConnectionState = 'connected';
  peers[0].oniceconnectionstatechange();
  rows.length = 0;
  t.mock.timers.tick(1000);
  await Promise.resolve();
  a.close(); b.close();
  t.mock.timers.runAll();
  assert.equal(a.diagnostics.connected,true);
  assert.equal(a.diagnostics.replies,true);
  assert.doesNotMatch(JSON.stringify(a.diagnostics),/private|CandidateId/);
});
