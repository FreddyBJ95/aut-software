import { makeBackup, readBackup, SiteTrackError } from './storage.js?v=12';
import { checkPictures } from './photos.js?v=12';
import { sealBackup, unsealBackup, inspectTransfer } from './transfer.js';

export const MAX_TRANSFER_BYTES = 256 * 1024 * 1024;
const chunk = 16 * 1024;
const windowBytes = 32 * chunk;
const idleMs = 90000;

function invalid() {
  throw new SiteTrackError('invalid-transfer');
}

// One ordered DTLS channel, one encrypted backup. No file or key is written
// to storage here. Only the caller can start an import or a merge.
function exchange(channel, { signal, progress = () => {} }, start) {
  return new Promise((resolve, reject) => {
    let active = true, timer, last, confirmed = false;
    function finish(error, result) {
      if (!active) return;
      active = false;
      clearTimeout(timer);
      channel.removeEventListener('message', message);
      channel.removeEventListener('close', disconnected);
      channel.removeEventListener('error', disconnected);
      signal?.removeEventListener('abort', cancel);
      if (!error) resolve(result);
      else reject(error instanceof SiteTrackError ? error : new SiteTrackError('invalid-transfer'));
    }
    const fail = error => finish(error);
    const cancel = () => fail(new SiteTrackError('cancelled'));
    const disconnected = () => confirmed ? finish() : fail(new SiteTrackError('disconnected'));
    const timeout = () => fail(new SiteTrackError('timeout'));
    const session = {
      active: () => active,
      done: result => finish(null, result),
      check() {
        if (!active || channel.readyState !== 'open') throw new SiteTrackError('disconnected');
      },
      send(data) {
        session.check();
        try { channel.send(data); }
        catch { throw new SiteTrackError('disconnected'); }
      },
      report(phase, fraction, size) {
        session.check();
        const label = phase + Math.floor(fraction * 100);
        if (label === last) return;
        last = label;
        clearTimeout(timer);
        timer = setTimeout(timeout, idleMs);
        progress(phase, fraction, size);
        session.check();
      },
      // Leave the channel open for the last acknowledgement. The receiver
      // closes it after getting that message; allow for a delayed peer close.
      confirmed() {
        confirmed = true;
        clearTimeout(timer);
        timer = setTimeout(() => finish(), 1500);
      },
      input: invalid
    };
    function message(event) {
      try { session.input(event.data)?.catch(fail); }
      catch (error) { fail(error); }
    }
    if (signal?.aborted) return cancel();
    if (channel.readyState !== 'open') return disconnected();
    channel.binaryType = 'arraybuffer';
    signal?.addEventListener('abort', cancel, { once:true });
    channel.addEventListener('close', disconnected);
    channel.addEventListener('error', disconnected);
    channel.addEventListener('message', message);
    timer = setTimeout(timeout, idleMs);
    start(session).catch(fail);
  });
}

export async function sendProject(channel, project, options = {}) {
  return exchange(channel, options, async session => {
    const copy = makeBackup(project.survey, project.records.values());
    // The text envelope has at least 4/3 of the backup's size.
    if (copy.size * 4 / 3 > MAX_TRANSFER_BYTES) throw new SiteTrackError('too-large');
    const packet = await sealBackup(copy, fraction => session.report('prepare', fraction, copy.size));
    const { file, secret, id } = packet;
    if (file.size > MAX_TRANSFER_BYTES) throw new SiteTrackError('too-large');
    session.send('STW1:' + file.size + ':' + secret);
    session.report('transfer', 0, file.size);
    // Batch disk reads, but keep each SCTP user message small on both engines.
    for (let offset = 0; offset < file.size; offset += windowBytes) {
      const buffer = await file.slice(offset, offset + windowBytes).arrayBuffer();
      for (let index = 0; index < buffer.byteLength; index += chunk) {
        while (channel.bufferedAmount > windowBytes - chunk) {
          session.check();
          await new Promise(resolve => setTimeout(resolve, 15));
        }
        const size = Math.min(chunk, buffer.byteLength - index);
        session.send(new Uint8Array(buffer, index, size));
        session.report('transfer', (offset + index + size) / file.size, file.size);
      }
    }
    session.report('verify', 0, file.size);
    let previous = 0;
    session.input = data => {
      if (data === 'OK:' + id) {
        session.report('verify', 1, file.size);
        session.input = invalid;
        session.send('ACK');
        session.confirmed();
        return;
      }
      if (typeof data !== 'string' || !/^CHECK:[1-9][0-9]?$/.test(data)) invalid();
      const percent = Number(data.slice(6));
      if (percent <= previous) invalid();
      previous = percent;
      session.report('verify', percent / 100, file.size);
    };
  });
}

export async function receiveProject(channel, options = {}) {
  return exchange(channel, options, async session => {
    const parts = [], blocks = [];
    let size, secret, received = 0, previous = 0;
    session.report('prepare', 0, 0);
    function verifying(fraction) {
      session.report('verify', fraction, size);
      const percent = Math.floor(fraction * 100);
      if (percent > previous && percent < 100) {
        previous = percent;
        session.send('CHECK:' + percent);
      }
    }
    async function verify(file) {
      const plain = await unsealBackup(file, secret, f => verifying(f * .5));
      const backup = await readBackup(plain);
      await checkPictures(backup.records, session.active, (n, total) => verifying(.5 + .5 * (n - 1) / total));
      verifying(1);
      // Use the file identifier embedded in the authenticated envelope.
      const { id } = await inspectTransfer(file);
      session.input = data => {
        if (data !== 'ACK') invalid();
        session.done(backup);
      };
      session.send('OK:' + id);
    }
    session.input = data => {
      if (!size) {
        const header = typeof data === 'string' && /^STW1:([1-9][0-9]{0,8}):([A-F0-9]{32})$/.exec(data);
        if (!header) invalid();
        size = Number(header[1]);
        if (size > MAX_TRANSFER_BYTES) throw new SiteTrackError('too-large');
        secret = header[2];
        session.report('transfer', 0, size);
        return;
      }
      if (!(data instanceof ArrayBuffer) || data.byteLength !== Math.min(chunk, size - received)) invalid();
      received += data.byteLength;
      parts.push(data);
      if (parts.length * chunk === windowBytes || received === size) {
        blocks.push(new Blob(parts));
        parts.length = 0;
      }
      session.report('transfer', received / size, size);
      if (received === size) {
        session.input = invalid;
        const file = new Blob(blocks);
        blocks.length = 0;
        return verify(file);
      }
    };
  });
}
