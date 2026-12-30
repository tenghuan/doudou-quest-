import crypto from 'node:crypto';
import fs from 'node:fs';
import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import type { TaskAttachmentDTO } from '@doudou/shared';
import type { PinAuth } from '../auth/pinAuth';
import {
  MAX_ATTACHMENT_UPLOAD_BYTES,
  resolveAttachmentSpec,
  sanitizeDisplayFilename,
  verifyUploadedAttachmentMagicBytes,
  type AttachmentTypeSpec,
} from './attachmentValidation';
import { verifyUploadedImageMagicBytes } from './imageValidation';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const ALLOWED_MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

class UnsupportedFileTypeError extends Error {
  constructor(message = '仅支持上传 JPG、PNG 或 WebP 格式的图片') {
    super(message);
    this.name = 'UnsupportedFileTypeError';
  }
}

function safeUnlink(filePath: string): void {
  try {
    fs.unlinkSync(filePath);
  } catch {
    // ignore cleanup error if already removed
  }
}

export function createUploadRouter(uploadsDir: string, pinAuth?: PinAuth): Router {
  const router = Router();

  const imageStorage = multer.diskStorage({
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

  const uploadImage = multer({
    storage: imageStorage,
    limits: { fileSize: MAX_UPLOAD_BYTES },
    fileFilter: (_req, file, cb) => {
      if (!ALLOWED_MIME_EXTENSIONS[file.mimetype]) {
        cb(new UnsupportedFileTypeError());
        return;
      }
      cb(null, true);
    },
  });

  const handleImageUpload = (req: Request, res: Response, next: NextFunction) => {
    uploadImage.single('file')(req, res, (err: unknown) => {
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

  router.post('/', handleImageUpload, (req, res) => {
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
      safeUnlink(req.file.path);
      res.status(400).json({ error: '文件内容不是有效的 JPEG/PNG/WebP 图片' });
      return;
    }
    res.status(201).json({
      imageUrl: `/uploads/${req.file.filename}`,
    });
  });

  // Parent authenticated multi-type attachment upload (image / audio / video / document)
  const attachmentStorage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      try {
        fs.mkdirSync(uploadsDir, { recursive: true });
        cb(null, uploadsDir);
      } catch (err) {
        cb(err as Error, uploadsDir);
      }
    },
    filename: (req, file, cb) => {
      const spec = resolveAttachmentSpec(file.mimetype, file.originalname);
      if (!spec) {
        cb(
          new UnsupportedFileTypeError(
            '不支持该文件格式，请上传图片、PDF/Office文档、音频或常见视频文件',
          ),
          '',
        );
        return;
      }
      (req as Request & { attachmentSpec?: AttachmentTypeSpec }).attachmentSpec = spec;
      cb(null, `${crypto.randomUUID()}${spec.ext}`);
    },
  });

  const uploadAttachment = multer({
    storage: attachmentStorage,
    limits: { fileSize: MAX_ATTACHMENT_UPLOAD_BYTES },
    fileFilter: (req, file, cb) => {
      const spec = resolveAttachmentSpec(file.mimetype, file.originalname);
      if (!spec) {
        cb(
          new UnsupportedFileTypeError(
            '不支持该文件格式，请上传图片、PDF/Office文档、音频或常见视频文件',
          ),
        );
        return;
      }
      (req as Request & { attachmentSpec?: AttachmentTypeSpec }).attachmentSpec = spec;
      cb(null, true);
    },
  });

  const handleAttachmentUpload = (req: Request, res: Response, next: NextFunction) => {
    uploadAttachment.single('file')(req, res, (err: unknown) => {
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
          res.status(413).json({ error: '单个附件大小不能超过 50 MB' });
          return;
        }
        res.status(400).json({ error: '附件上传失败，请检查表单字段 file' });
        return;
      }
      console.error('[uploads:attachments]', err);
      res.status(500).json({ error: '附件保存失败' });
    });
  };

  const authGuard = pinAuth
    ? pinAuth.requireParent
    : (_req: Request, res: Response) => {
        res.status(401).json({ error: '需要家长口令验证' });
      };

  router.post('/attachments', authGuard, handleAttachmentUpload, (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: '请选择要上传的附件文件' });
      return;
    }
    const spec =
      (req as Request & { attachmentSpec?: AttachmentTypeSpec }).attachmentSpec ??
      resolveAttachmentSpec(req.file.mimetype, req.file.originalname);

    if (!spec) {
      safeUnlink(req.file.path);
      res.status(400).json({ error: '不支持该文件格式' });
      return;
    }

    if (req.file.size > spec.maxBytes) {
      safeUnlink(req.file.path);
      const maxMb = Math.round(spec.maxBytes / (1024 * 1024));
      res.status(413).json({ error: `该类型附件大小不能超过 ${maxMb} MB` });
      return;
    }

    let isValid = false;
    try {
      isValid = verifyUploadedAttachmentMagicBytes(req.file.path, spec);
    } catch {
      isValid = false;
    }
    if (!isValid) {
      safeUnlink(req.file.path);
      res.status(400).json({ error: '文件内容与格式不匹配或已损坏，请重新选择' });
      return;
    }

    const attachment: TaskAttachmentDTO = {
      id: crypto.randomUUID(),
      url: `/uploads/${req.file.filename}`,
      kind: spec.kind,
      name: sanitizeDisplayFilename(req.file.originalname, spec.ext),
      mimeType: spec.canonicalMime,
      sizeBytes: req.file.size,
    };

    res.status(201).json({ attachment });
  });

  return router;
}
