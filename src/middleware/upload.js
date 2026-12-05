const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const multer = require("multer");

const UPLOAD_ROOT = path.join(__dirname, "..", "..", "public", "uploads");

function createUploader(subfolder, maxSizeMb = 5) {
  const destDir = path.join(UPLOAD_ROOT, subfolder);
  fs.mkdirSync(destDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, destDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || "").toLowerCase();
      const safeExt = [".jpg", ".jpeg", ".png", ".webp"].includes(ext) ? ext : ".jpg";
      const rand = crypto.randomBytes(8).toString("hex");
      cb(null, `${subfolder}-${Date.now()}-${rand}${safeExt}`);
    }
  });

  const fileFilter = (_req, file, cb) => {
    const allowed = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      const err = new Error("Only JPG, PNG, and WEBP image files are allowed");
      err.statusCode = 400;
      err.code = "VALIDATION_ERROR";
      cb(err, false);
    }
  };

  return multer({
    storage,
    fileFilter,
    limits: { fileSize: maxSizeMb * 1024 * 1024 }
  });
}

module.exports = {
  uploadMenuPhoto: createUploader("menu", 5),
  uploadAboutPhoto: createUploader("about", 5),
  uploadReceiptPhoto: createUploader("receipts", 5)
};
