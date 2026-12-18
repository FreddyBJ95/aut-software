export function paintCode(canvas, matrix) {
  const unit = 10;
  canvas.width = canvas.height = matrix.length * unit;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#000';
  matrix.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) context.fillRect(x * unit, y * unit, unit, unit);
  }));
}

export async function readQrPicture(file) {
  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    const { default: decode } = await import('./vendor/qr-decode.js');
    if (file.size > 20 * 1024 * 1024) throw new Error('size');
    image.src = url;
    await image.decode();
    const frame = document.createElement('canvas');
    const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
    frame.width = Math.round(image.naturalWidth * scale);
    frame.height = Math.round(image.naturalHeight * scale);
    const ctx = frame.getContext('2d');
    ctx.drawImage(image,0,0,frame.width,frame.height);
    const code = decode(ctx.getImageData(0,0,frame.width,frame.height));
    if (!code) throw new Error('no-code');
    return code;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Master will need the rear camera for the reply. Keep the permission live
// while gathering routes, even with a one-time permission. No frames are read.
// A late grant must release its stream even after cancellation or timeout.
export function prepareCamera(signal) {
  return new Promise(resolve => {
    if (signal.aborted || document.hidden || !navigator.mediaDevices?.getUserMedia) return resolve(null);
    let stream, finished = false;
    const timer = setTimeout(stop, 15000);
    function stop() {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener('abort',stop);
      document.removeEventListener('visibilitychange',hidden);
      stream?.getTracks().forEach(track => track.stop());
      resolve(null);
    }
    function hidden() { if (document.hidden) stop(); }
    signal.addEventListener('abort',stop);
    document.addEventListener('visibilitychange',hidden);
    navigator.mediaDevices.getUserMedia({
      audio:false, video:{facingMode:{ideal:'environment'}}
    }).then(input => {
      if (finished) return input.getTracks().forEach(track => track.stop());
      stream = input;
      resolve(stop);
    }).catch(stop);
  });
}

// Each camera start owns its stream. Permission may resolve after cancellation.
export function qrScanner(video) {
  let generation = 0;
  let timer;
  let release;
  const frames = new Map();
  function frameContext(side) {
    if (!frames.has(side)) {
      const frame = document.createElement('canvas');
      frame.width = frame.height = side;
      const ctx = frame.getContext('2d', {willReadFrequently:true});
      if (!ctx) throw new Error('no-camera-frame');
      frames.set(side,ctx);
    }
    return frames.get(side);
  }
  function stop() {
    generation++;
    clearTimeout(timer);
    release?.();
    release = undefined;
    video.srcObject = null;
    video.hidden = true;
    for (const ctx of frames.values()) ctx.canvas.width = 0;
    frames.clear();
  }
  async function start({ready, read, fail, detailed = false}) {
    stop();
    const current = generation;
    function active() {
      if (generation !== current) return false;
      if (!document.hidden) return true;
      stop();
      return false;
    }
    function failed() {
      if (!active()) return;
      stop();
      fail();
    }
    video.hidden = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: {
          facingMode: {ideal:'environment'}, width: {ideal:1280},
          ...(detailed ? {height:{ideal:960}} : {})
        }
      });
      if (!active()) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      const track = stream.getVideoTracks()[0];
      release = () => {
        track?.removeEventListener('ended',failed);
        stream.getTracks().forEach(item => item.stop());
      };
      if (!track || track.readyState === 'ended') return failed();
      track.addEventListener('ended',failed);
      video.srcObject = stream;
      await video.play();
      if (!active()) return;
      const { default: decode } = await import('./vendor/qr-decode.js');
      if (!active()) return;
      const normal = frameContext(640);
      let retry = false;
      ready();
      if (!active()) return;
      video.scrollIntoView({block:'center'});
      function scan() {
        if (!active()) return;
        const w = video.videoWidth, h = video.videoHeight;
        const size = Math.min(w,h);
        if (video.readyState >= 2 && size) {
          let value;
          try {
            // Dense Wi-Fi codes benefit from a second sampling scale. Alternate
            // on misses so the camera preview only does one decode per tick.
            const ctx = retry ? frameContext(1024) : normal;
            const side = ctx.canvas.width;
            ctx.drawImage(video, (w-size)/2, (h-size)/2, size, size, 0, 0, side, side);
            value = decode(ctx.getImageData(0,0,side,side));
          } catch { /* Wait for a readable frame. */ }
          retry = detailed && !value && !retry;
          if (value) read(value);
        }
        if (active()) timer = setTimeout(scan,220);
      }
      scan();
    } catch { failed(); }
  }
  return {start, stop};
}
