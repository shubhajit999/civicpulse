export const ALLOWED_IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;

const EXT_TO_FORMAT = {
  '.jpg': 'jpeg',
  '.jpeg': 'jpeg',
  '.png': 'png',
  '.webp': 'webp',
};

function getFileExtension(filename) {
  const idx = String(filename || '').lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx).toLowerCase() : '';
}

export async function detectImageSignature(file) {
  if (!file || typeof file.slice !== 'function') {
    return null;
  }
  const chunk = file.slice(0, 12);
  if (typeof chunk.arrayBuffer !== 'function') {
    return null;
  }
  const buffer = await chunk.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp';
  }
  return 'unknown';
}

export async function validateImageFile(file) {
  if (!file) {
    return { valid: true, error: '' };
  }

  const ext = getFileExtension(file.name);
  if (!ALLOWED_IMAGE_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: 'Unsupported file extension. Please upload a .jpg, .jpeg, .png, or .webp image.',
    };
  }

  if (file.size === 0) {
    return { valid: false, error: 'Selected image file is empty.' };
  }

  if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
    return { valid: false, error: 'Image exceeds the maximum allowed size of 5 MB.' };
  }

  const detected = await detectImageSignature(file);
  if (detected !== null && detected !== EXT_TO_FORMAT[ext]) {
    return { valid: false, error: 'File signature does not match its image extension.' };
  }

  return { valid: true, error: '' };
}
