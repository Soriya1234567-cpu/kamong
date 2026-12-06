const express = require("express");
const { pool } = require("../config/db");
const { ok, fail, toMoney } = require("../utils/response");
const {
  authenticate,
  optionalAuth,
  authorize,
  resolveTenant,
  requireActiveSubscription
} = require("../middleware/auth");

const router = express.Router();
const VALID_CATEGORIES = ["mains", "drinks", "sides", "desserts"];

function mapMenu(row, includeCost = false) {
  const item = {
    id: row.id,
    name: row.name,
    nameKm: row.name_km || row.name,
    category: row.category,
    description: row.description || "",
    descriptionKm: row.description_km || row.description || "",
    imageUrl: row.image_url || "",
    price: toMoney(row.price),
    isAvailable: row.is_available,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
  if (includeCost) {
    item.unitCost = toMoney(row.unit_cost);
  }
  return item;
}

// GET /api/v1/menu (?restaurant=slug&category=mains&availableOnly=true)
router.get("/", optionalAuth, resolveTenant, async (req, res, next) => {
  try {
    const { category, availableOnly, search } = req.query;
    const params = [req.restaurant.id];
    const where = ["restaurant_id = $1"];

    if (category && category !== "all") {
      params.push(String(category).toLowerCase());
      where.push(`category = $${params.length}`);
    }
    if (String(availableOnly).toLowerCase() === "true") {
      where.push("is_available = TRUE");
    }
    if (search && String(search).trim()) {
      params.push(`%${String(search).trim()}%`);
      where.push(`(name ILIKE $${params.length} OR description ILIKE $${params.length})`);
    }

    const { rows } = await pool.query(
      `SELECT * FROM menu_items
       WHERE ${where.join(" AND ")}
       ORDER BY category ASC, name ASC`,
      params
    );

    const includeCost = Boolean(req.user && ["owner", "super_admin"].includes(req.user.role));
    return ok(res, rows.map((r) => mapMenu(r, includeCost)));
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/menu — Owner creates a menu item
router.post("/", authenticate, requireActiveSubscription, authorize("owner"), async (req, res, next) => {
  try {
    const { name, nameKm = "", category, description = "", descriptionKm = "", imageUrl = "", price, unitCost = 0, isAvailable = true } = req.body || {};
    if (!name || !category || price === undefined || Number(price) < 0) {
      return fail(res, 400, "VALIDATION_ERROR", "name, category, and non-negative price are required");
    }
    if (!VALID_CATEGORIES.includes(String(category).toLowerCase())) {
      return fail(res, 400, "VALIDATION_ERROR", `category must be one of: ${VALID_CATEGORIES.join(", ")}`);
    }

    const { rows } = await pool.query(
      `INSERT INTO menu_items (restaurant_id, name, name_km, category, description, description_km, image_url, price, unit_cost, is_available)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        req.user.restaurantId,
        String(name).trim(),
        String(nameKm || name).trim(),
        String(category).toLowerCase(),
        String(description).trim(),
        String(descriptionKm || description).trim(),
        String(imageUrl).trim(),
        toMoney(price),
        toMoney(unitCost),
        Boolean(isAvailable)
      ]
    );
    return ok(res, mapMenu(rows[0], true), "Menu item created", 201);
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/v1/menu/:id — Owner updates menu item or toggles availability
router.patch("/:id", authenticate, requireActiveSubscription, authorize("owner"), async (req, res, next) => {
  try {
    const { name, nameKm, category, description, descriptionKm, imageUrl, price, unitCost, isAvailable } = req.body || {};
    if (category && !VALID_CATEGORIES.includes(String(category).toLowerCase())) {
      return fail(res, 400, "VALIDATION_ERROR", "Invalid category");
    }

    const { rows } = await pool.query(
      `UPDATE menu_items
       SET name = COALESCE($1, name),
           name_km = COALESCE($2, name_km),
           category = COALESCE($3, category),
           description = COALESCE($4, description),
           description_km = COALESCE($5, description_km),
           image_url = COALESCE($6, image_url),
           price = COALESCE($7, price),
           unit_cost = COALESCE($8, unit_cost),
           is_available = COALESCE($9, is_available),
           updated_at = NOW()
       WHERE id = $10 AND restaurant_id = $11
       RETURNING *`,
      [
        name !== undefined ? String(name).trim() : null,
        nameKm !== undefined ? String(nameKm).trim() : null,
        category !== undefined ? String(category).toLowerCase() : null,
        description !== undefined ? String(description).trim() : null,
        descriptionKm !== undefined ? String(descriptionKm).trim() : null,
        imageUrl !== undefined ? String(imageUrl).trim() : null,
        price !== undefined ? toMoney(price) : null,
        unitCost !== undefined ? toMoney(unitCost) : null,
        isAvailable !== undefined ? Boolean(isAvailable) : null,
        req.params.id,
        req.user.restaurantId
      ]
    );
    if (!rows[0]) return fail(res, 404, "NOT_FOUND", "Menu item not found");
    return ok(res, mapMenu(rows[0], true), "Menu item updated");
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/menu/bulk-delete — Owner deletes multiple menu items at once
router.post("/bulk-delete", authenticate, requireActiveSubscription, authorize("owner"), async (req, res, next) => {
  try {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids = [...new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))];
    if (ids.length === 0) {
      return fail(res, 400, "VALIDATION_ERROR", "Select at least one menu item to delete");
    }
    const { rows } = await pool.query(
      `DELETE FROM menu_items WHERE restaurant_id = $1 AND id = ANY($2::uuid[]) RETURNING id`,
      [req.user.restaurantId, ids]
    );
    return ok(
      res,
      { deletedCount: rows.length, deletedIds: rows.map((r) => r.id) },
      `Deleted ${rows.length} menu item(s)`
    );
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/v1/menu/:id — Owner deletes menu item
router.delete("/:id", authenticate, requireActiveSubscription, authorize("owner"), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `DELETE FROM menu_items WHERE id = $1 AND restaurant_id = $2 RETURNING id`,
      [req.params.id, req.user.restaurantId]
    );
    if (!rows[0]) return fail(res, 404, "NOT_FOUND", "Menu item not found");
    return ok(res, null, "Menu item deleted");
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
