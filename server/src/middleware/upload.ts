import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { RequestHandler } from "express";
import multer from "multer";
import { config } from "../config";
import { IMAGE_MIME_TYPES, MAX_IMAGE_BYTES } from "../constants";

fs.mkdirSync(config.uploadDir, { recursive: true });

/** Rejected file type. A class of its own so the error handler can answer 400 instead of 500. */
export class UploadError extends Error {}

/**
 * Accepts one optional JPG/PNG image (max 10 MB) in the multipart field "image".
 * Use as route middleware for FR-03 / FR-04. The stored file name goes into item.image.
 */
export const uploadImage = multer({
  storage: multer.diskStorage({
    destination: config.uploadDir,
    filename: (_req, file, cb) => {
      const ext = file.mimetype === "image/png" ? ".png" : ".jpg";
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (IMAGE_MIME_TYPES.includes(file.mimetype)) cb(null, true);
    else cb(new UploadError("image: Only JPG or PNG images are allowed."));
  },
}).single("image");

/** Deletes an uploaded file, e.g. an image that was replaced or removed from an item. */
export async function removeUpload(fileName: string): Promise<void> {
  await fs.promises.rm(path.join(config.uploadDir, fileName), { force: true });
}

/**
 * Use right after uploadImage. A rejected request must leave no uploaded file behind (SRS 3.4.1), and the
 * file must already be gone when the client gets the error: deleting it after the response would let the
 * client see it for a moment. So any error response (status 400 or more, including the error handler's
 * 500) first deletes the uploaded file and only then is sent.
 * The route sets res.locals.keepUpload = true once the item that uses the file is committed, so a later
 * error (e.g. while reading the saved item back) does not delete a file that is in use.
 */
export const removeUploadOnError: RequestHandler = (req, res, next) => {
  const file = req.file;
  if (file) {
    const sendJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (res.statusCode < 400 || res.locals.keepUpload) return sendJson(body);
      removeUpload(file.filename)
        .catch((err: unknown) => console.error("Could not delete a rejected upload:", err))
        .finally(() => sendJson(body));
      return res;
    }) as typeof res.json;
  }
  next();
};
