const prisma = require("../db/prismaClient");

/**
 * Fetches a paginated list of products using keyset (cursor) pagination.
 *
 * Cursor pagination is based on the composite key (updated_at DESC, id DESC).
 * This guarantees stable results even when rows are inserted or updated between
 * page requests — something OFFSET pagination cannot guarantee.
 *
 * We use prisma.$queryRaw because Prisma's query builder does not support
 * row-value comparisons: (updated_at, id) < ($1, $2).
 * Raw SQL with parameterized values keeps this safe from SQL injection.
 *
 * @param {object} options
 * @param {number}  options.limit           - Number of products per page (max 100)
 * @param {string}  [options.category]      - Optional category filter
 * @param {Date}    [options.cursorUpdatedAt] - Cursor: updated_at of last seen row
 * @param {bigint}  [options.cursorId]      - Cursor: id of last seen row
 * @returns {{ data: Product[], nextCursor: object|null, hasMore: boolean }}
 */
async function getProducts({ limit, category, cursorUpdatedAt, cursorId }) {
  // Fetch one extra row to determine whether another page exists
  const fetchLimit = limit + 1;
  const hasCursor = cursorUpdatedAt !== undefined && cursorId !== undefined;
  const hasCategory = category !== undefined && category !== null;

  let rows;

  if (hasCursor && hasCategory) {
    // Category filter + cursor
    rows = await prisma.$queryRaw`
      SELECT id, name, category, price, created_at, updated_at
      FROM products
      WHERE category = ${category}
        AND (updated_at, id) < (${cursorUpdatedAt}, ${cursorId})
      ORDER BY updated_at DESC, id DESC
      LIMIT ${fetchLimit}
    `;
  } else if (hasCursor && !hasCategory) {
    // No category filter, cursor only
    rows = await prisma.$queryRaw`
      SELECT id, name, category, price, created_at, updated_at
      FROM products
      WHERE (updated_at, id) < (${cursorUpdatedAt}, ${cursorId})
      ORDER BY updated_at DESC, id DESC
      LIMIT ${fetchLimit}
    `;
  } else if (!hasCursor && hasCategory) {
    // Category filter, first page (no cursor)
    rows = await prisma.$queryRaw`
      SELECT id, name, category, price, created_at, updated_at
      FROM products
      WHERE category = ${category}
      ORDER BY updated_at DESC, id DESC
      LIMIT ${fetchLimit}
    `;
  } else {
    // First page, no filters
    rows = await prisma.$queryRaw`
      SELECT id, name, category, price, created_at, updated_at
      FROM products
      ORDER BY updated_at DESC, id DESC
      LIMIT ${fetchLimit}
    `;
  }

  const hasMore = rows.length === fetchLimit;

  // Trim the sentinel row used only to detect hasMore
  const data = hasMore ? rows.slice(0, limit) : rows;

  // Serialize BigInt ids to strings so JSON.stringify doesn't throw
  const serialized = data.map(serializeProduct);

  let nextCursor = null;
  if (hasMore && serialized.length > 0) {
    const last = serialized[serialized.length - 1];
    nextCursor = {
      updatedAt: last.updated_at,
      id: last.id,
    };
  }

  return { data: serialized, nextCursor, hasMore };
}

/**
 * Creates a new product.
 *
 * @param {{ name: string, category: string, price: number }} payload
 * @returns {Product}
 */
async function createProduct({ name, category, price }) {
  const product = await prisma.product.create({
    data: { name, category, price },
  });
  return serializeProduct(product);
}

/**
 * Partially updates a product by id.
 * Only provided fields are updated; updated_at is refreshed automatically
 * by Prisma's @updatedAt directive.
 *
 * @param {bigint|string} id
 * @param {{ name?: string, category?: string, price?: number }} payload
 * @returns {Product}
 */
async function updateProduct(id, payload) {
  const product = await prisma.product.update({
    where: { id: BigInt(id) },
    data: payload,
  });
  return serializeProduct(product);
}

/**
 * Converts a raw Prisma/pg row into a JSON-safe object.
 * BigInt ids are converted to strings to avoid JSON serialization errors.
 * Decimal prices are converted to strings (standard practice for financial data).
 */
function serializeProduct(product) {
  return {
    id: product.id.toString(),
    name: product.name,
    category: product.category,
    price: product.price.toString(),
    created_at: product.created_at,
    updated_at: product.updated_at,
  };
}

module.exports = { getProducts, createProduct, updateProduct };
