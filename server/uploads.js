'use strict';

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const { UPLOADS_DIR, MAX_IMAGE_SIZE_BYTES } = require('./config');

const ALLOWED_MIMES = new Map([
  ['image/jpeg', '.jpg'],
  ['image/jpg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
]);

function imageFileFilter(_req, file, cb) {
  if (!ALLOWED_MIMES.has(file.mimetype)) {
    return cb(
      Object.assign(new Error('Unsupported image format. Only JPG, JPEG, PNG, and WEBP are allowed.'), { status: 400 })
    );
  }
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
    return cb(
      Object.assign(new Error('Unsupported file extension. Only .jpg, .jpeg, .png, and .webp are allowed.'), { status: 400 })
    );
  }
  cb(null, true);
}

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_SIZE_BYTES,
    files: 1,
  },
  fileFilter: imageFileFilter,
});

const uploadQuestionImagesMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_SIZE_BYTES,
    files: 4,
  },
  fileFilter: imageFileFilter,
}).fields([
  { name: 'image1', maxCount: 1 },
  { name: 'image2', maxCount: 1 },
  { name: 'image3', maxCount: 1 },
  { name: 'image4', maxCount: 1 },
  { name: 'image', maxCount: 1 },
  { name: 'images', maxCount: 4 },
]);

/**
 * Inspect actual file magic bytes so spoofed extensions or MIME headers are rejected.
 */
function detectImageTypeFromBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: '.png' };
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: '.webp' };
  }

  return null;
}

function saveValidatedQuestionImage(file) {
  if (!file || !file.buffer) {
    throw Object.assign(new Error('Question image file is required'), { status: 400 });
  }
  const detected = detectImageTypeFromBuffer(file.buffer);
  if (!detected) {
    throw Object.assign(
      new Error('Invalid or corrupted image content. Upload a genuine JPG, PNG, or WEBP file.'),
      { status: 400 }
    );
  }
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  const filename = `q_${Date.now()}_${crypto.randomBytes(8).toString('hex')}${detected.ext}`;
  const fullPath = path.join(UPLOADS_DIR, filename);

  // Guard against path traversal
  const resolved = path.resolve(fullPath);
  const resolvedBase = path.resolve(UPLOADS_DIR);
  if (!resolved.startsWith(resolvedBase + path.sep)) {
    throw Object.assign(new Error('Invalid upload destination path'), { status: 400 });
  }

  fs.writeFileSync(resolved, file.buffer);
  return `/uploads/questions/${filename}`;
}

function deleteQuestionImage(imagePath) {
  if (!imagePath || typeof imagePath !== 'string') return;
  if (!imagePath.startsWith('/uploads/questions/')) return;
  const filename = path.basename(imagePath);
  const fullPath = path.resolve(UPLOADS_DIR, filename);
  const resolvedBase = path.resolve(UPLOADS_DIR);
  if (!fullPath.startsWith(resolvedBase + path.sep)) return;
  try {
    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
    }
  } catch (_) {
    // non-fatal cleanup error
  }
}

module.exports = {
  uploadMiddleware,
  uploadQuestionImagesMiddleware,
  detectImageTypeFromBuffer,
  saveValidatedQuestionImage,
  deleteQuestionImage,
};
