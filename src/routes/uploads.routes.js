const express = require("express");
const { ok, fail } = require("../utils/response");
const { authenticate, authorize, requireActiveSubscription } = require("../middleware/auth");
const { uploadMenuPhoto, uploadAboutPhoto } = require("../middleware/upload");

const router = express.Router();

// POST /api/v1/uploads/menu — Upload a food item photo
router.post(
  "/menu",
  authenticate,
  requireActiveSubscription,
  authorize("owner"),
  uploadMenuPhoto.single("photo"),
  (req, res) => {
    if (!req.file) {
      return fail(res, 400, "VALIDATION_ERROR", "Please select a food photo (JPG, PNG, or WEBP, max 5MB)");
    }
    return ok(
      res,
      {
        imageUrl: `/uploads/menu/${req.file.filename}`,
        filename: req.file.filename,
        size: req.file.size
      },
      "Food photo uploaded",
      201
    );
  }
);

// POST /api/v1/uploads/about — Upload an About Page cover or gallery photo
router.post(
  "/about",
  authenticate,
  requireActiveSubscription,
  authorize("owner"),
  uploadAboutPhoto.single("photo"),
  (req, res) => {
    if (!req.file) {
      return fail(res, 400, "VALIDATION_ERROR", "Please select an image (JPG, PNG, or WEBP, max 5MB)");
    }
    return ok(
      res,
      {
        imageUrl: `/uploads/about/${req.file.filename}`,
        filename: req.file.filename,
        size: req.file.size
      },
      "About page image uploaded",
      201
    );
  }
);

module.exports = router;
