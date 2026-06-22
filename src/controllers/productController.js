const productService = require("../services/productService");

/**
 * GET /products
 *
 * Query params:
 *   limit         {number}  default 20, max 100
 *   category      {string}  optional
 *   cursorUpdatedAt {string} ISO 8601 timestamp
 *   cursorId        {string} numeric id as string
 */
async function listProducts(req, res, next) {
  try {
    const { category, cursorUpdatedAt, cursorId } = req.query;

    // ── Validate & parse limit ────────────────────────────────────────────────
    let limit = 20;
    if (req.query.limit !== undefined) {
      limit = parseInt(req.query.limit, 10);
      if (isNaN(limit) || limit < 1) {
        return res
          .status(400)
          .json({ error: "limit must be a positive integer" });
      }
      if (limit > 100) {
        return res.status(400).json({ error: "limit cannot exceed 100" });
      }
    }

    // ── Validate cursor ───────────────────────────────────────────────────────
    // Both cursor parts must be provided together or not at all
    const hasCursorUpdatedAt = cursorUpdatedAt !== undefined;
    const hasCursorId = cursorId !== undefined;

    if (hasCursorUpdatedAt !== hasCursorId) {
      return res.status(400).json({
        error:
          "cursorUpdatedAt and cursorId must both be provided together to paginate",
      });
    }

    let parsedCursorUpdatedAt;
    let parsedCursorId;

    if (hasCursorUpdatedAt && hasCursorId) {
      parsedCursorUpdatedAt = new Date(cursorUpdatedAt);
      if (isNaN(parsedCursorUpdatedAt.getTime())) {
        return res
          .status(400)
          .json({ error: "cursorUpdatedAt must be a valid ISO 8601 timestamp" });
      }

      parsedCursorId = BigInt(cursorId);
      if (cursorId.trim() === "" || isNaN(Number(cursorId))) {
        return res
          .status(400)
          .json({ error: "cursorId must be a valid numeric id" });
      }
    }

    const result = await productService.getProducts({
      limit,
      category: category || undefined,
      cursorUpdatedAt: parsedCursorUpdatedAt,
      cursorId: parsedCursorId,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
}

/**
 * POST /products
 *
 * Body: { name, category, price }
 * All three fields are required.
 */
async function createProduct(req, res, next) {
  try {
    const { name, category, price } = req.body;

    // ── Validate required fields ──────────────────────────────────────────────
    const missingFields = [];
    if (!name) missingFields.push("name");
    if (!category) missingFields.push("category");
    if (price === undefined || price === null) missingFields.push("price");

    if (missingFields.length > 0) {
      return res.status(400).json({
        error: `Missing required fields: ${missingFields.join(", ")}`,
      });
    }

    if (typeof name !== "string" || name.trim() === "") {
      return res
        .status(400)
        .json({ error: "name must be a non-empty string" });
    }

    if (typeof category !== "string" || category.trim() === "") {
      return res
        .status(400)
        .json({ error: "category must be a non-empty string" });
    }

    const parsedPrice = parseFloat(price);
    if (isNaN(parsedPrice) || parsedPrice < 0) {
      return res
        .status(400)
        .json({ error: "price must be a non-negative number" });
    }

    const product = await productService.createProduct({
      name: name.trim(),
      category: category.trim(),
      price: parsedPrice,
    });

    res.status(201).json({ data: product });
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /products/:id
 *
 * Body: any subset of { name, category, price }
 * At least one field must be provided.
 * updated_at is refreshed automatically by Prisma's @updatedAt.
 */
async function updateProduct(req, res, next) {
  try {
    const { id } = req.params;

    // ── Validate id ───────────────────────────────────────────────────────────
    if (!id || isNaN(Number(id)) || Number(id) < 1) {
      return res
        .status(400)
        .json({ error: "id must be a positive integer" });
    }

    const { name, category, price } = req.body;

    // ── Build partial update payload ──────────────────────────────────────────
    const payload = {};

    if (name !== undefined) {
      if (typeof name !== "string" || name.trim() === "") {
        return res
          .status(400)
          .json({ error: "name must be a non-empty string" });
      }
      payload.name = name.trim();
    }

    if (category !== undefined) {
      if (typeof category !== "string" || category.trim() === "") {
        return res
          .status(400)
          .json({ error: "category must be a non-empty string" });
      }
      payload.category = category.trim();
    }

    if (price !== undefined) {
      const parsedPrice = parseFloat(price);
      if (isNaN(parsedPrice) || parsedPrice < 0) {
        return res
          .status(400)
          .json({ error: "price must be a non-negative number" });
      }
      payload.price = parsedPrice;
    }

    if (Object.keys(payload).length === 0) {
      return res.status(400).json({
        error:
          "Request body must contain at least one field to update: name, category, or price",
      });
    }

    const product = await productService.updateProduct(id, payload);
    res.json({ data: product });
  } catch (err) {
    // Prisma throws P2025 when the record to update is not found
    if (err.code === "P2025") {
      return res
        .status(404)
        .json({ error: `Product with id ${req.params.id} not found` });
    }
    next(err);
  }
}

module.exports = { listProducts, createProduct, updateProduct };
