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

// Each camera start owns its stream. Permission may resolve after cancellation.
export function qrScanner(video) {
  let generation = 0;
  let timer;
  function stop() {
    generation++;
    clearTimeout(timer);
    video.srcObject?.getTracks().forEach(track => track.stop());
    video.srcObject = null;
    video.hidden = true;
  }
  async function start({ready, read, fail}) {
    stop();
    const current = generation;
    const active = () => generation === current && !document.hidden;
    video.hidden = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: {ideal:'environment'}, width: {ideal:1280} }
      });
      if (!active()) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      video.srcObject = stream;
      stream.getVideoTracks()[0].addEventListener('ended', () => { if (active()) fail(); });
      await video.play();
      const { default: decode } = await import('./vendor/qr-decode.js');
      if (!active()) return;
      const frame = document.createElement('canvas');
      frame.width = frame.height = 640;
      const ctx = frame.getContext('2d', { willReadFrequently:true });
      ready();
      video.scrollIntoView({block:'center'});
      function scan() {
        if (!active()) return;
        const w = video.videoWidth, h = video.videoHeight;
        const size = Math.min(w,h);
        if (video.readyState >= 2 && size) {
          let value;
          try {
            ctx.drawImage(video, (w-size)/2, (h-size)/2, size, size, 0, 0, 640, 640);
            value = decode(ctx.getImageData(0,0,640,640));
          } catch { /* Wait for a readable frame. */ }
          if (value) read(value);
        }
        if (active()) timer = setTimeout(scan,220);
      }
      scan();
    } catch { if (active()) fail(); }
  }
  return {start, stop};
}
