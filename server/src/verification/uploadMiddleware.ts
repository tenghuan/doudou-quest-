import crypto from 'node:crypto';
import fs from 'node:fs';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { verifyUploadedImageMagicBytes } from './imageValidation';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const ALLOWED_MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

class UnsupportedFileTypeError extends Error {
  constructor() {
    super('仅支持上传 JPG、PNG 或 WebP 格式的图片');
    this.name = 'UnsupportedFileTypeError';
  }
}

export function createUploadRouter(uploadsDir: string): Router {
  const router = Router();

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      try {
        fs.mkdirSync(uploadsDir, { recursive: true });
        cb(null, uploadsDir);
      } catch (err) {
        cb(err as Error, uploadsDir);
      }
    },
    filename: (_req, file, cb) => {
      const ext = ALLOWED_MIME_EXTENSIONS[file.mimetype];
      if (!ext) {
        cb(new UnsupportedFileTypeError(), '');
        return;
      }
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  });

  const upload = multer({
    storage,
    limits: { fileSize: MAX_UPLOAD_BYTES },
    fileFilter: (_req, file, cb) => {
      if (!ALLOWED_MIME_EXTENSIONS[file.mimetype]) {
        cb(new UnsupportedFileTypeError());
        return;
      }
      cb(null, true);
    },
  });

  const handleUpload = (req: Request, res: Response, next: NextFunction) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (!err) {
        next();
        return;
      }
      if (err instanceof UnsupportedFileTypeError) {
        res.status(400).json({ error: err.message });
        return;
      }
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({ error: '图片大小不能超过 5 MB' });
          return;
        }
        res.status(400).json({ error: '图片上传失败，请检查表单字段 file' });
        return;
      }
      console.error('[uploads]', err);
      res.status(500).json({ error: '图片保存失败' });
    });
  };

  router.post('/', handleUpload, (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: '请选择要上传的图片文件' });
      return;
    }
    let isValid = false;
    try {
      isValid = verifyUploadedImageMagicBytes(req.file.path, req.file.mimetype);
    } catch {
      isValid = false;
    }
    if (!isValid) {
      try {
        fs.unlinkSync(req.file.path);
      } catch {
        // ignore cleanup error if already removed
      }
      res.status(400).json({ error: '文件内容不是有效的 JPEG/PNG/WebP 图片' });
      return;
    }
    res.status(201).json({
      imageUrl: `/uploads/${req.file.filename}`,
    });
  });

  return router;
}
