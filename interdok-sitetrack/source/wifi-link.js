// Two local QR scans exchange the ICE credentials and DTLS fingerprints.
// No signalling service, STUN or TURN. Never pass arbitrary scanned SDP to
// WebRTC: both sides build a single data-only description from bounded fields.
const channelName = 'sitetrack-v1';
const codeLimit = 900;
const directions = ['send', 'receive'];

function failure(code) {
  return Object.assign(new Error(code), { code });
}

function localAddress(value) {
  if (typeof value !== 'string') return false;
  // Safari and Chrome normally supply per-session mDNS host names.
  if (/^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]\.local$/i.test(value)) return true;
  if (/^(?:f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):[0-9a-f:]{1,34}$/i.test(value)) {
    try {
      return new URL('http://[' + value + ']/').hostname.startsWith('[');
    } catch { return false; }
  }
  const octets = value.split('.');
  if (octets.length !== 4 || octets.some(n => !/^(0|[1-9]\d{0,2})$/.test(n) || Number(n) > 255)) return false;
  const [a,b] = octets.map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 169 && b === 254);
}

function candidateValid(row) {
  return Array.isArray(row) && row.length === 3 && localAddress(row[0]) &&
    Number.isInteger(row[1]) && row[1] >= 1024 && row[1] <= 65535 &&
    Number.isInteger(row[2]) && row[2] > 0 && row[2] <= 2147483647;
}

// Some mobile browsers report addresses as ICE events before updating SDP.
// Keep only private host candidates and prefer direct Wi-Fi addresses when
// there is not enough room in the QR for every network interface.
function localHosts(lines) {
  const unique = new Map();
  for (const line of lines) {
    const match = /^(?:a=)?candidate:\S+ 1 udp (\d+) (\S+) (\d+) typ host(?: |$)/i.exec(line);
    if (!match) continue;
    const host = match[2].replace(/\.local\.$/i,'.local');
    const row = [host,Number(match[3]),Number(match[1])];
    if (!candidateValid(row)) continue;
    const key = host + ' ' + row[1];
    if (!unique.has(key) || row[2] > unique.get(key)[2]) unique.set(key,row);
  }
  const rank = host => /\.local$/i.test(host) ? 3 : /^(169\.254\.|fe[89ab])/i.test(host) ? 2 : host.includes(':') ? 1 : 0;
  return [...unique.values()].sort((a,b) => rank(a[0]) - rank(b[0]) || b[2] - a[2]);
}

function pack(description, id, direction, events) {
  const {sdp, type} = description;
  const lines = sdp.split(/\r?\n/);
  const field = name => lines.find(line => line.startsWith(name))?.slice(name.length);
  const fingerprint = field('a=fingerprint:sha-256 ')?.replaceAll(':','');
  const hosts = [];
  const data = [id, direction, field('a=ice-ufrag:'), field('a=ice-pwd:'), fingerprint, field('a=setup:'), hosts];
  const prefix = type === 'offer' ? 'STW1:O:' : 'STW1:A:';
  for (const row of localHosts([...lines, ...events])) {
    hosts.push(row);
    if (prefix.length + JSON.stringify(data).length > codeLimit) hosts.pop();
    if (hosts.length >= 8) break;
  }
  if (!hosts.length) throw failure('no-network');
  const code = prefix + JSON.stringify(data);
  try { return {code, namesOnly:unpack(code,type).namesOnly}; }
  catch { throw failure('unsupported'); }
}

function unpack(code, type) {
  const prefix = type === 'offer' ? 'STW1:O:' : 'STW1:A:';
  if (typeof code !== 'string' || code.length > codeLimit || !code.startsWith(prefix)) throw failure('invalid-code');
  let fields;
  try { fields = JSON.parse(code.slice(prefix.length)); } catch { throw failure('invalid-code'); }
  if (!Array.isArray(fields) || fields.length !== 7) throw failure('invalid-code');
  const [id, direction, ufrag, pwd, hash, role, hosts] = fields;
  if (!fields.slice(0,6).every(value => typeof value === 'string') ||
      !/^[0-9a-f]{32}$/.test(id) || !directions.includes(direction) ||
      !/^[a-zA-Z0-9+/]{4,64}$/.test(ufrag) || !/^[a-zA-Z0-9+/]{22,64}$/.test(pwd) ||
      !/^[\dA-F]{64}$/i.test(hash) || (type === 'offer' ? role !== 'actpass' : !['active','passive'].includes(role)) ||
      !Array.isArray(hosts) || !hosts.length || hosts.length > 8 || !hosts.every(candidateValid)) {
    throw failure('invalid-code');
  }
  const sdp = [
    'v=0','o=- 1 2 IN IP4 127.0.0.1','s=-','t=0 0','a=group:BUNDLE 0',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel','c=IN IP4 0.0.0.0',
    ...hosts.map(([host,port,priority],i) => 'a=candidate:' + (i+1) + ' 1 udp ' + priority + ' ' + host + ' ' + port + ' typ host'),
    'a=end-of-candidates','a=ice-ufrag:' + ufrag, 'a=ice-pwd:' + pwd,
    'a=fingerprint:sha-256 ' + hash.match(/../g).join(':'), 'a=setup:' + role,
    'a=mid:0','a=sctp-port:5000','a=max-message-size:65536',''
  ].join('\r\n');
  return {id, direction, description:{type, sdp}, namesOnly:hosts.every(([host]) => /\.local$/i.test(host))};
}

export async function inspectOffer(code) {
  const {direction} = unpack(code, 'offer');
  return {direction};
}

function gather(peer, signal, events) {
  if (peer.iceGatheringState === 'complete' || signal.aborted) return;
  return new Promise(resolve => {
    // Give a phone changing network interfaces more time if it is still
    // gathering and has not reported a usable address.
    let timeout = setTimeout(() => {
      if (localHosts([...events, ...(peer.localDescription?.sdp || '').split(/\r?\n/)]).length) done();
      else timeout = setTimeout(done, 4500);
    }, 3500);
    function done() {
      clearTimeout(timeout);
      peer.removeEventListener('icegatheringstatechange', check);
      signal.removeEventListener('abort', done);
      resolve();
    }
    function check() { if (peer.iceGatheringState === 'complete') done(); }
    peer.addEventListener('icegatheringstatechange', check);
    signal.addEventListener('abort', done);
  });
}

export class WifiLink {
  #peer;
  #channel;
  #session;
  #opened = false;
  #namesOnly = false;
  get namesOnly() { return this.#namesOnly; }
  #controller = new AbortController();
  #onChannel;
  #onError;

  constructor({onChannel, onError}) {
    this.#onChannel = onChannel;
    this.#onError = onError;
  }

  #failed = () => {
    if (this.#controller.signal.aborted || this.#opened) return;
    this.close();
    this.#onError('connection');
  };

  #attach(channel) {
    if (this.#controller.signal.aborted || this.#channel || channel.label !== channelName) {
      channel.close();
      return;
    }
    this.#channel = channel;
    channel.binaryType = 'arraybuffer';
    const open = () => {
      if (this.#opened || this.#controller.signal.aborted) return;
      // From here the transfer protocol handles receipts, errors and shutdown.
      this.#opened = true;
      this.#onChannel(channel);
    };
    channel.addEventListener('open', open, {once:true});
    channel.addEventListener('error', this.#failed);
    channel.addEventListener('close', this.#failed);
    if (channel.readyState === 'open') open();
  }

  async #start(id, direction, remote) {
    if (this.#controller.signal.aborted || this.#peer) throw failure('closed');
    try { this.#peer = new RTCPeerConnection({iceServers: []}); }
    catch { throw failure('unsupported'); }
    const peer = this.#peer;
    const events = [];
    function candidate(event) {
      const line = event.candidate?.candidate;
      if (line) events.push(line);
    }
    peer.addEventListener('icecandidate', candidate);
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === 'failed' || peer.connectionState === 'closed') this.#failed();
    };
    try {
      if (remote) {
        peer.ondatachannel = event => this.#attach(event.channel);
        await peer.setRemoteDescription(remote.description);
        await peer.setLocalDescription(await peer.createAnswer());
      } else {
        this.#attach(peer.createDataChannel(channelName));
        await peer.setLocalDescription(await peer.createOffer());
      }
      await gather(peer, this.#controller.signal, events);
      if (this.#controller.signal.aborted) throw failure('closed');
      const packed = pack(peer.localDescription, id, direction, events);
      this.#namesOnly = packed.namesOnly && (!remote || remote.namesOnly);
      return packed.code;
    } catch (error) {
      if (this.#controller.signal.aborted) throw failure('closed');
      this.close();
      if (error.code === 'no-network' || error.code === 'unsupported') throw error;
      throw failure(remote ? 'make-answer' : 'make-offer');
    } finally {
      peer.removeEventListener('icecandidate', candidate);
    }
  }

  async offer(direction) {
    if (!directions.includes(direction)) throw failure('invalid-code');
    const id = crypto.randomUUID().replaceAll('-','');
    const code = await this.#start(id, direction);
    this.#session = {id, direction};
    return code;
  }

  async answer(code) {
    const remote = unpack(code, 'offer');
    return {code:await this.#start(remote.id, remote.direction, remote), direction:remote.direction};
  }

  async accept(code) {
    const {id, direction, description, namesOnly} = unpack(code, 'answer');
    if (!this.#session || this.#session.id !== id || this.#session.direction !== direction) throw failure('wrong-session');
    this.#session = null;
    this.#namesOnly &&= namesOnly;
    try { await this.#peer.setRemoteDescription(description); }
    catch {
      if (this.#controller.signal.aborted) throw failure('closed');
      this.close();
      throw failure('accept-answer');
    }
  }

  close() {
    if (this.#controller.signal.aborted) return;
    this.#controller.abort();
    this.#session = null;
    this.#channel?.close();
    this.#peer?.close();
  }
}
