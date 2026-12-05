const ExcelJS = require("exceljs");
const { pool, withTransaction } = require("../config/db");
const { toMoney } = require("../utils/response");

const VALID_CATEGORIES = new Set(["mains", "drinks", "sides", "desserts"]);

const TEMPLATES = {
  menu: {
    key: "menu",
    filename: "kamong-menu-template.xlsx",
    sheetName: "Menu Items",
    columns: [
      { header: "name", key: "name", width: 28 },
      { header: "name_km", key: "name_km", width: 28 },
      { header: "category", key: "category", width: 16 },
      { header: "price", key: "price", width: 12 },
      { header: "unit_cost", key: "unit_cost", width: 12 },
      { header: "description", key: "description", width: 38 },
      { header: "description_km", key: "description_km", width: 38 },
      { header: "image_url", key: "image_url", width: 34 },
      { header: "is_available", key: "is_available", width: 14 }
    ],
    examples: [
      {
        name: "Charcoal Pork Broken Rice",
        name_km: "បាយសាច់ជ្រូកអាំងធ្យូង",
        category: "mains",
        price: 3.5,
        unit_cost: 1.3,
        description: "Grilled pork shoulder with jasmine broken rice, pickled vegetables, and broth.",
        description_km: "សាច់ជ្រូកអាំងធ្យូងជាមួយបាយសម្រិត ជ្រក់ និងទំពាំងបាយជូរ។",
        image_url: "",
        is_available: true
      },
      {
        name: "Iced Khmer Milk Coffee",
        name_km: "កាហ្វេទឹកដោះគោទឹកកក",
        category: "drinks",
        price: 2.25,
        unit_cost: 0.55,
        description: "Strong dark roast coffee with sweetened condensed milk over ice.",
        description_km: "កាហ្វេរសជាតិខ្លាំងជាមួយទឹកដោះគោខាប់ និងទឹកកក។",
        image_url: "",
        is_available: true
      },
      {
        name: "Crispy Spring Rolls",
        name_km: "ចៀនគួរក្រៀម",
        category: "sides",
        price: 2.75,
        unit_cost: 0.9,
        description: "Golden crispy rolls served with sweet chili dipping sauce.",
        description_km: "ចៀនគួរស្រួយល្អ ញ៉ាំជាមួយទឹកជ្រលក់ផ្អែមហឹរ។",
        image_url: "",
        is_available: true
      }
    ]
  },
  tables: {
    key: "tables",
    filename: "kamong-tables-template.xlsx",
    sheetName: "Tables",
    columns: [
      { header: "table_number", key: "table_number", width: 18 },
      { header: "seats", key: "seats", width: 12 }
    ],
    examples: [
      { table_number: "T01", seats: 4 },
      { table_number: "T02", seats: 4 },
      { table_number: "VIP01", seats: 8 }
    ]
  },
  inventory: {
    key: "inventory",
    filename: "kamong-inventory-template.xlsx",
    sheetName: "Inventory",
    columns: [
      { header: "item_name", key: "item_name", width: 28 },
      { header: "unit", key: "unit", width: 14 },
      { header: "quantity", key: "quantity", width: 14 },
      { header: "low_stock_threshold", key: "low_stock_threshold", width: 20 },
      { header: "unit_cost", key: "unit_cost", width: 14 }
    ],
    examples: [
      { item_name: "Jasmine Rice", unit: "kg", quantity: 50, low_stock_threshold: 10, unit_cost: 1.1 },
      { item_name: "Pork Shoulder", unit: "kg", quantity: 25, low_stock_threshold: 6, unit_cost: 4.5 },
      { item_name: "Roasted Coffee Beans", unit: "kg", quantity: 12, low_stock_threshold: 3, unit_cost: 9.0 }
    ]
  },
  expenses: {
    key: "expenses",
    filename: "kamong-expenses-template.xlsx",
    sheetName: "Expenses",
    columns: [
      { header: "expense_date", key: "expense_date", width: 16 },
      { header: "category", key: "category", width: 18 },
      { header: "description", key: "description", width: 36 },
      { header: "amount", key: "amount", width: 14 }
    ],
    examples: [
      { expense_date: new Date().toISOString().slice(0, 10), category: "ingredients", description: "Morning market fresh produce & spices", amount: 38.5 },
      { expense_date: new Date().toISOString().slice(0, 10), category: "utilities", description: "Electricity & water advance", amount: 45.0 }
    ]
  }
};

function getTemplateMeta(type) {
  return TEMPLATES[String(type || "").toLowerCase()] || null;
}

async function buildTemplateWorkbookBuffer(type) {
  const meta = getTemplateMeta(type);
  if (!meta) return null;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Kamong Restaurant OS";
  const sheet = workbook.addWorksheet(meta.sheetName);

  sheet.columns = meta.columns;

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF97316" } };
  headerRow.alignment = { vertical: "middle", horizontal: "left" };
  headerRow.height = 24;

  for (const ex of meta.examples) {
    const r = sheet.addRow(ex);
    r.font = { name: "Kantumruy Pro", size: 11, color: { argb: "FF0F172A" } };
  }

  return workbook.xlsx.writeBuffer();
}

function cellToString(val) {
  if (val === null || val === undefined) return "";
  if (typeof val === "object" && val.text) return String(val.text).trim();
  if (typeof val === "object" && val.result !== undefined) return String(val.result).trim();
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val.toISOString().slice(0, 10);
  return String(val).trim();
}

function parseBool(val, defaultVal = true) {
  if (typeof val === "boolean") return val;
  const s = cellToString(val).toLowerCase();
  if (!s) return defaultVal;
  if (["true", "1", "yes", "y", "available", "active", "មាន"].includes(s)) return true;
  if (["false", "0", "no", "n", "sold_out", "inactive", "អស់"].includes(s)) return false;
  return defaultVal;
}

async function parseUploadedRows(buffer, originalName, meta) {
  const workbook = new ExcelJS.Workbook();
  const isCsv = String(originalName || "").toLowerCase().endsWith(".csv");
  if (isCsv) {
    const { Readable } = require("stream");
    await workbook.csv.read(Readable.from([buffer]));
  } else {
    await workbook.xlsx.load(buffer);
  }

  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount < 2) {
    return [];
  }

  const headers = [];
  const headerRow = sheet.getRow(1);
  for (let c = 1; c <= sheet.columnCount; c++) {
    const h = cellToString(headerRow.getCell(c).value).toLowerCase().replace(/\s+/g, "_");
    headers.push(h || meta.columns[c - 1]?.key || `col_${c}`);
  }

  const rows = [];
  for (let rIdx = 2; rIdx <= sheet.rowCount; rIdx++) {
    const row = sheet.getRow(rIdx);
    const obj = {};
    let hasAnyValue = false;
    for (let c = 1; c <= headers.length; c++) {
      const rawVal = row.getCell(c).value;
      const strVal = cellToString(rawVal);
      if (strVal !== "") hasAnyValue = true;
      obj[headers[c - 1]] = rawVal;
    }
    if (hasAnyValue) {
      rows.push({ rowNumber: rIdx, data: obj });
    }
  }
  return rows;
}

async function importSpreadsheetData({ type, buffer, originalName, mode = "upsert", restaurantId, planLimits }) {
  const meta = getTemplateMeta(type);
  if (!meta) {
    const err = new Error("Unsupported import type");
    err.statusCode = 400;
    throw err;
  }

  const importMode = mode === "skip_duplicates" ? "skip_duplicates" : "upsert";
  const parsedRows = await parseUploadedRows(buffer, originalName, meta);

  if (parsedRows.length === 0) {
    return {
      importedCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      totalRows: 0,
      errors: [{ row: 2, message: "No data rows found in spreadsheet" }]
    };
  }

  if (parsedRows.length > 500) {
    const err = new Error("Maximum 500 rows allowed per single import");
    err.statusCode = 400;
    throw err;
  }

  let importedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const errors = [];

  if (type === "menu") {
    for (const item of parsedRows) {
      const d = item.data;
      const name = cellToString(d.name || d.dish_name);
      const nameKm = cellToString(d.name_km || d.namekm);
      const catRaw = cellToString(d.category).toLowerCase();
      const category = VALID_CATEGORIES.has(catRaw) ? catRaw : "mains";
      const price = Number(cellToString(d.price).replace(/[^0-9.-]/g, ""));
      const unitCost = d.unit_cost !== undefined && cellToString(d.unit_cost) !== ""
        ? Number(cellToString(d.unit_cost).replace(/[^0-9.-]/g, ""))
        : 0;
      const description = cellToString(d.description);
      const descriptionKm = cellToString(d.description_km || d.descriptionkm);
      const imageUrl = cellToString(d.image_url || d.imageurl) || null;
      const isAvailable = parseBool(d.is_available, true);

      if (!name) {
        errors.push({ row: item.rowNumber, message: "Dish name is required" });
        skippedCount++;
        continue;
      }
      if (!Number.isFinite(price) || price <= 0) {
        errors.push({ row: item.rowNumber, message: `Invalid price for '${name}' (must be > 0)` });
        skippedCount++;
        continue;
      }

      const existing = await pool.query(
        `SELECT id FROM menu_items WHERE restaurant_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1`,
        [restaurantId, name]
      );

      if (existing.rows[0]) {
        if (importMode === "skip_duplicates") {
          skippedCount++;
          continue;
        }
        await pool.query(
          `UPDATE menu_items
           SET name = $1,
               name_km = COALESCE(NULLIF($2, ''), name_km),
               category = $3,
               price = $4,
               unit_cost = $5,
               description = COALESCE(NULLIF($6, ''), description),
               description_km = COALESCE(NULLIF($7, ''), description_km),
               image_url = COALESCE($8, image_url),
               is_available = $9,
               updated_at = NOW()
           WHERE id = $10 AND restaurant_id = $11`,
          [name, nameKm, category, toMoney(price), toMoney(Math.max(0, unitCost)), description, descriptionKm, imageUrl, isAvailable, existing.rows[0].id, restaurantId]
        );
        updatedCount++;
      } else {
        await pool.query(
          `INSERT INTO menu_items (restaurant_id, name, name_km, category, price, unit_cost, description, description_km, image_url, is_available)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [restaurantId, name, nameKm, category, toMoney(price), toMoney(Math.max(0, unitCost)), description, descriptionKm, imageUrl, isAvailable]
        );
        importedCount++;
      }
    }
  } else if (type === "tables") {
    const maxTables = planLimits?.maxTables ?? null;
    const countRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM tables WHERE restaurant_id = $1`, [restaurantId]);
    let currentTablesCount = countRes.rows[0].cnt;

    for (const item of parsedRows) {
      const d = item.data;
      const tableNumber = cellToString(d.table_number || d.tablenumber || d.table).toUpperCase();
      const seats = parseInt(cellToString(d.seats), 10) || 4;

      if (!tableNumber) {
        errors.push({ row: item.rowNumber, message: "table_number is required" });
        skippedCount++;
        continue;
      }
      if (seats < 1 || seats > 50) {
        errors.push({ row: item.rowNumber, message: `Invalid seats (${seats}) for table ${tableNumber}` });
        skippedCount++;
        continue;
      }

      const existing = await pool.query(
        `SELECT id FROM tables WHERE restaurant_id = $1 AND UPPER(table_number) = $2 LIMIT 1`,
        [restaurantId, tableNumber]
      );

      if (existing.rows[0]) {
        if (importMode === "skip_duplicates") {
          skippedCount++;
          continue;
        }
        await pool.query(
          `UPDATE tables SET seats = $1, updated_at = NOW() WHERE id = $2 AND restaurant_id = $3`,
          [seats, existing.rows[0].id, restaurantId]
        );
        updatedCount++;
      } else {
        if (maxTables !== null && currentTablesCount >= maxTables) {
          errors.push({ row: item.rowNumber, message: `Plan table limit (${maxTables}) reached for table ${tableNumber}` });
          skippedCount++;
          continue;
        }
        await pool.query(
          `INSERT INTO tables (restaurant_id, table_number, seats, status) VALUES ($1,$2,$3,'available')`,
          [restaurantId, tableNumber, seats]
        );
        currentTablesCount++;
        importedCount++;
      }
    }
  } else if (type === "inventory") {
    for (const item of parsedRows) {
      const d = item.data;
      const itemName = cellToString(d.item_name || d.name);
      const unit = cellToString(d.unit) || "kg";
      const quantity = Number(cellToString(d.quantity).replace(/[^0-9.-]/g, ""));
      const lowThreshold = d.low_stock_threshold !== undefined && cellToString(d.low_stock_threshold) !== ""
        ? Number(cellToString(d.low_stock_threshold).replace(/[^0-9.-]/g, ""))
        : 5;
      const unitCost = d.unit_cost !== undefined && cellToString(d.unit_cost) !== ""
        ? Number(cellToString(d.unit_cost).replace(/[^0-9.-]/g, ""))
        : 0;

      if (!itemName) {
        errors.push({ row: item.rowNumber, message: "item_name is required" });
        skippedCount++;
        continue;
      }
      if (!Number.isFinite(quantity) || quantity < 0) {
        errors.push({ row: item.rowNumber, message: `Invalid quantity for '${itemName}'` });
        skippedCount++;
        continue;
      }

      const existing = await pool.query(
        `SELECT id FROM inventory_items WHERE restaurant_id = $1 AND LOWER(item_name) = LOWER($2) LIMIT 1`,
        [restaurantId, itemName]
      );

      if (existing.rows[0]) {
        if (importMode === "skip_duplicates") {
          skippedCount++;
          continue;
        }
        await pool.query(
          `UPDATE inventory_items
           SET unit = $1, quantity = $2, low_stock_threshold = $3, unit_cost = $4, updated_at = NOW()
           WHERE id = $5 AND restaurant_id = $6`,
          [unit, Math.max(0, quantity), Math.max(0, lowThreshold), toMoney(Math.max(0, unitCost)), existing.rows[0].id, restaurantId]
        );
        updatedCount++;
      } else {
        await pool.query(
          `INSERT INTO inventory_items (restaurant_id, item_name, unit, quantity, low_stock_threshold, unit_cost)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [restaurantId, itemName, unit, Math.max(0, quantity), Math.max(0, lowThreshold), toMoney(Math.max(0, unitCost))]
        );
        importedCount++;
      }
    }
  } else if (type === "expenses") {
    await withTransaction(async (client) => {
      for (const item of parsedRows) {
        const d = item.data;
        const rawDate = cellToString(d.expense_date || d.date);
        const dateMatch = rawDate.match(/^\d{4}-\d{2}-\d{2}$/);
        const expenseDate = dateMatch ? rawDate : new Date().toISOString().slice(0, 10);
        const category = (cellToString(d.category) || "other").toLowerCase();
        const description = cellToString(d.description);
        const amount = Number(cellToString(d.amount).replace(/[^0-9.-]/g, ""));

        if (!description) {
          errors.push({ row: item.rowNumber, message: "description is required" });
          skippedCount++;
          continue;
        }
        if (!Number.isFinite(amount) || amount <= 0) {
          errors.push({ row: item.rowNumber, message: `Invalid amount for '${description}'` });
          skippedCount++;
          continue;
        }

        await client.query(
          `INSERT INTO expenses (restaurant_id, expense_date, category, description, amount)
           VALUES ($1,$2,$3,$4,$5)`,
          [restaurantId, expenseDate, category, description, toMoney(amount)]
        );
        importedCount++;
      }
    });
  }

  return {
    importedCount,
    updatedCount,
    skippedCount,
    totalRows: parsedRows.length,
    mode: importMode,
    errors
  };
}

module.exports = {
  getTemplateMeta,
  buildTemplateWorkbookBuffer,
  importSpreadsheetData
};
