import { t } from './i18n.js?v=12';
import { SiteTrackError } from './storage.js?v=12';

function dataSource(blob) {
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.onabort = () => reject(new Error('aborted'));
    reader.readAsDataURL(blob);
  });
}

// Try a standalone URL first. On a failed load use the local bytes directly,
// including for old projects. Never pass photo content to a remote service.
export function displayPhoto(image, photo, urls, onError) {
  const src = URL.createObjectURL(photo.blob);
  urls.push(src);
  const fail = () => {
    if (!image.isConnected) return;
    image.alt = t('Billedet kunne ikke åbnes');
    image.classList.add('photo-unavailable');
    onError?.();
  };
  image.addEventListener('error', async () => {
    try {
      const fallback = await dataSource(photo.blob);
      if (!image.isConnected || image.src !== src) return;
      image.addEventListener('error',fail,{once:true});
      image.src = fallback;
    } catch { fail(); }
  },{once:true});
  if (photo.unreadable) {
    image.alt = t('Billedet kan ikke læses. Importér en ny kopi.');
    image.classList.add('photo-unavailable');
    queueMicrotask(fail);
    return;
  }
  image.src = src;
}

// Validate that each decrypted photo can actually be displayed before accepting
// a transfer. Sequential decoding bounds memory on smaller phones.
export async function checkPictures(records, active = () => true, progress = () => {}) {
  const photos = records.flatMap(row => row.photos);
  for (let i = 0; i < photos.length; i++) {
    if (!active()) throw new Error('cancelled');
    progress(i + 1, photos.length);
    if (photos[i].unreadable) throw new SiteTrackError('invalid-photo');
    const image = new Image();
    try {
      image.src = await dataSource(photos[i].blob);
      await image.decode();
      if (!image.naturalWidth || !image.naturalHeight) throw new Error('empty image');
    } catch (cause) {
      throw new SiteTrackError('invalid-photo',cause);
    } finally {
      image.removeAttribute('src');
    }
  }
}
