const express = require("express");
const multer = require("multer");
const { authenticate, authorize, requireActiveSubscription } = require("../middleware/auth");
const { getTemplateMeta, buildTemplateWorkbookBuffer, importSpreadsheetData } = require("../services/spreadsheetImport");
const { ok, fail } = require("../utils/response");

const router = express.Router();

const uploadSpreadsheet = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const okExt = /\.(xlsx|csv)$/i.test(file.originalname || "");
    if (!okExt) {
      return cb(new Error("Only .xlsx or .csv spreadsheet files are allowed"));
    }
    cb(null, true);
  }
});

router.get("/template/:type", authenticate, authorize("owner"), async (req, res, next) => {
  try {
    const meta = getTemplateMeta(req.params.type);
    if (!meta) return fail(res, 404, "NOT_FOUND", "Unknown template type");

    const buf = await buildTemplateWorkbookBuffer(meta.key);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${meta.filename}"`);
    return res.send(Buffer.from(buf));
  } catch (err) {
    return next(err);
  }
});

router.post(
  "/:type",
  authenticate,
  authorize("owner"),
  requireActiveSubscription,
  uploadSpreadsheet.single("file"),
  async (req, res, next) => {
    try {
      const meta = getTemplateMeta(req.params.type);
      if (!meta) return fail(res, 404, "NOT_FOUND", "Unknown import type");
      if (!req.file) return fail(res, 400, "VALIDATION_ERROR", "Please select an .xlsx or .csv file to import");

      const mode = String(req.body?.mode || req.query?.mode || "upsert");
      const result = await importSpreadsheetData({
        type: meta.key,
        buffer: req.file.buffer,
        originalName: req.file.originalname,
        mode,
        restaurantId: req.user.restaurantId,
        planLimits: req.subscription?.plan || null
      });

      const parts = [];
      if (result.importedCount > 0) parts.push(`${result.importedCount} added`);
      if (result.updatedCount > 0) parts.push(`${result.updatedCount} updated`);
      if (result.skippedCount > 0) parts.push(`${result.skippedCount} skipped`);

      return ok(
        res,
        result,
        `Import finished: ${parts.join(", ") || "0 rows processed"}.`
      );
    } catch (err) {
      return next(err);
    }
  }
);

module.exports = router;
