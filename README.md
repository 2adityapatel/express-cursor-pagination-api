# Products API

A production-quality REST API for browsing 200,000+ products with **cursor-based (keyset) pagination**, built with Node.js, Express, PostgreSQL, and Prisma ORM.

---

## Table of Contents

- [Quick Start](#quick-start)
- [Setup](#setup)
- [API Reference](#api-reference)
- [Design Decisions](#design-decisions)
- [Database Indexes](#database-indexes)
- [Complexity & Performance](#complexity--performance)
- [Deployment (Render + Supabase)](#deployment-render--supabase)
- [Project Structure](#project-structure)

---

## Quick Start

```bash
git clone <your-repo>
cd products-api
npm install
cp .env.example .env   # fill in your DATABASE_URL
npx prisma migrate deploy
npm run seed
npm run dev
```

---

## Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy the example file and fill in your values:

```bash
cp .env.example .env
```

| Variable       | Description                                            | Example                                                   |
|----------------|--------------------------------------------------------|-----------------------------------------------------------|
| `DATABASE_URL` | PostgreSQL connection string                           | `postgresql://user:pass@localhost:5432/products_db`       |
| `PORT`         | Port for the HTTP server                               | `3000`                                                    |
| `NODE_ENV`     | Environment (`development` or `production`)            | `development`                                             |

> **Supabase note:** Use the **Transaction Mode** (port `6543`) pooler URL for `DATABASE_URL` at runtime, and the **Direct** (port `5432`) URL for migrations. See `.env.example` for details.

### 3. Run Migrations

```bash
# Production / CI (applies existing migrations)
npx prisma migrate deploy

# Development (creates and applies a new migration)
npx prisma migrate dev --name init
```

### 4. Seed the Database

Inserts 200,000 realistic product records in batches of 5,000:

```bash
npm run seed
```

Expected output:
```
Starting seed: 200,000 products in batches of 5,000...
  Batch 1/40 — inserted 5,000 / 200,000 (1.2s elapsed)
  Batch 2/40 — inserted 10,000 / 200,000 (2.3s elapsed)
  ...
Seed complete. 200,000 products inserted in 48.7s.
```

### 5. Start the Server

```bash
# Development (auto-restarts on file changes)
npm run dev

# Production
npm start
```

---

## API Reference

### `GET /products`

Returns a paginated list of products, ordered by newest first (`updated_at DESC, id DESC`).

#### Query Parameters

| Parameter        | Type   | Default | Description                                              |
|------------------|--------|---------|----------------------------------------------------------|
| `limit`          | number | `20`    | Products per page. Must be between 1 and 100.            |
| `category`       | string | —       | Filter by category name (exact match).                   |
| `cursorUpdatedAt`| string | —       | ISO 8601 timestamp from the previous page's `nextCursor`.|
| `cursorId`       | string | —       | Product id from the previous page's `nextCursor`.        |

> `cursorUpdatedAt` and `cursorId` must always be provided **together**.

#### Example Requests

```http
# First page, no filters
GET /products?limit=20

# Filter by category
GET /products?category=Electronics&limit=20

# Next page using cursor from previous response
GET /products?limit=20&cursorUpdatedAt=2025-06-01T10:00:00.000Z&cursorId=12345
```

#### Example Response

```json
{
  "data": [
    {
      "id": "199523",
      "name": "Premium Bluetooth Speaker",
      "category": "Electronics",
      "price": "149.99",
      "created_at": "2025-11-15T08:32:10.000Z",
      "updated_at": "2025-11-15T08:32:10.000Z"
    }
  ],
  "nextCursor": {
    "updatedAt": "2025-06-01T10:00:00.000Z",
    "id": "12345"
  },
  "hasMore": true
}
```

When there are no more records:
```json
{
  "data": [...],
  "nextCursor": null,
  "hasMore": false
}
```

---

### `POST /products`

Creates a new product.

#### Request Body

```json
{
  "name": "Wireless Earbuds",
  "category": "Electronics",
  "price": 79.99
}
```

All three fields are **required**.

#### Response `201 Created`

```json
{
  "data": {
    "id": "200001",
    "name": "Wireless Earbuds",
    "category": "Electronics",
    "price": "79.99",
    "created_at": "2026-06-22T10:00:00.000Z",
    "updated_at": "2026-06-22T10:00:00.000Z"
  }
}
```

---

### `PATCH /products/:id`

Partially updates a product. Only provided fields are changed; `updated_at` is automatically refreshed.

#### Request Body (all fields optional, at least one required)

```json
{
  "price": 59.99
}
```

#### Response `200 OK`

```json
{
  "data": {
    "id": "200001",
    "name": "Wireless Earbuds",
    "category": "Electronics",
    "price": "59.99",
    "created_at": "2026-06-22T10:00:00.000Z",
    "updated_at": "2026-06-22T11:30:00.000Z"
  }
}
```

---

### `GET /health`

```json
{ "status": "ok", "timestamp": "2026-06-22T10:00:00.000Z" }
```

---

### Error Responses

All errors follow the same structure:

```json
{ "error": "Descriptive error message" }
```

| Status | Meaning                                   |
|--------|-------------------------------------------|
| `400`  | Validation error (bad query param / body) |
| `404`  | Product not found                         |
| `500`  | Unexpected server error                   |

---

## Design Decisions

### Why OFFSET Pagination Was Rejected

OFFSET-based pagination (`LIMIT 20 OFFSET 40`) has fundamental correctness problems on live datasets:

**Skipped rows:** If a new row is inserted before the current page, all subsequent rows shift forward. The next page begins one position ahead — skipping one product entirely.

**Duplicate rows:** If a row is deleted or moved (e.g., `updated_at` changes its position), the same product may appear on two consecutive pages.

**Performance degrades at scale:** PostgreSQL must scan and discard all `OFFSET` rows to reach the desired window. At `OFFSET 100000` on 200,000 rows, this is a full half-table scan — regardless of indexes.

---

### Why Cursor (Keyset) Pagination Was Chosen

Cursor pagination works by remembering the position of the last seen row and using a `WHERE` clause to find everything after it:

```sql
WHERE (updated_at, id) < ($cursorUpdatedAt, $cursorId)
ORDER BY updated_at DESC, id DESC
LIMIT 20
```

**Stable results:** The cursor is a bookmark into an ordered sequence. New insertions or updates do not shift earlier rows — they appear at the front of their natural sort position, leaving already-seen pages untouched.

**Scalable:** PostgreSQL can use a B-tree index to seek directly to the cursor position. There is no wasted scan — every query is O(log N + limit), regardless of how deep into the dataset you are.

**Efficient index usage:** The composite index `(updated_at DESC, id DESC)` perfectly matches the query's `ORDER BY` and `WHERE` clause, allowing an index-only range scan.

---

### Why the Composite Cursor `(updated_at, id)`

A cursor on `updated_at` alone is not deterministic — many products share the same timestamp (especially in seeded data or bulk imports). Two products with the same `updated_at` could appear on either side of a page boundary depending on PostgreSQL's internal tie-breaking, which is not guaranteed to be stable.

Adding `id` as the tiebreaker solves this:

- `id` is a sequential `BIGINT` from `autoincrement()` — it is always unique.
- The pair `(updated_at, id)` is globally unique across the table.
- Ordering by `(updated_at DESC, id DESC)` is fully deterministic.
- Comparing `(updated_at, id) < ($cursorUpdatedAt, $cursorId)` uses PostgreSQL's **row value comparison**, which evaluates lexicographically — exactly the right semantics for a composite sort key.

---

## Database Indexes

### Index 1: `idx_products_updated_at_id`

```sql
CREATE INDEX idx_products_updated_at_id
ON products (updated_at DESC, id DESC);
```

**Used for:** `GET /products` without a `category` filter.

The query's `ORDER BY updated_at DESC, id DESC` and cursor `WHERE` clause align exactly with this index. PostgreSQL performs an index scan starting from the cursor position — it never touches the heap for rows outside the requested page.

---

### Index 2: `idx_products_category_updated_at_id`

```sql
CREATE INDEX idx_products_category_updated_at_id
ON products (category, updated_at DESC, id DESC);
```

**Used for:** `GET /products?category=Electronics`.

The `category` equality condition narrows the index to a single category prefix. Within that prefix, rows are already sorted by `(updated_at DESC, id DESC)` — matching the cursor WHERE and ORDER BY exactly. This is a **composite index range scan** with no additional sort step.

Without this index, a category-filtered query on 200,000 rows would require a full table scan followed by a sort — O(N log N). With the index, it is O(log N + limit).

---

## Complexity & Performance

| Operation                        | Expected complexity              | Notes                                                                        |
|----------------------------------|----------------------------------|------------------------------------------------------------------------------|
| Paginated read (no filter)       | O(log N + limit)                 | Index seek to cursor, then sequential read of `limit` rows                   |
| Paginated read (with category)   | O(log N + limit)                 | Index seek on `(category, updated_at, id)` — no full scan                    |
| First page (no cursor)           | O(limit)                         | Index scan from the beginning — extremely fast                               |
| Insert new product               | O(log N)                         | B-tree index insert; no table scan                                           |
| Update product (PATCH)           | O(log N)                         | Index entry moved on `updated_at` change; product surfaces at top of feed     |
| Seed 200,000 rows                | O(N) amortized                   | 40 batch inserts of 5,000 rows — far cheaper than 200,000 individual inserts |

**Key insight on updates:** When a product's `updated_at` changes (e.g., price update), its cursor position moves forward in time. Clients already past that position won't see it again, and clients who haven't reached that original position will still encounter it in its new position. This is expected and correct for a "newest first" feed.

---

## Deployment (Render + Supabase)

### Supabase (PostgreSQL)

1. Create a project at [supabase.com](https://supabase.com).
2. In **Project Settings → Database**, copy:
   - **Transaction Mode URI** (port `6543`) → use as `DATABASE_URL`
   - **Direct URI** (port `5432`) → use as `DIRECT_URL` (for migrations)
3. Enable the `DIRECT_URL` line in `prisma/schema.prisma`.

### Render (Backend)

1. Create a new **Web Service** pointing to your repository.
2. Set **Build Command:** `npm install && npx prisma generate && npx prisma migrate deploy`
3. Set **Start Command:** `npm start`
4. Add environment variables in the Render dashboard:

| Key            | Value                              |
|----------------|------------------------------------|
| `DATABASE_URL` | Supabase Transaction Mode URI      |
| `DIRECT_URL`   | Supabase Direct URI                |
| `NODE_ENV`     | `production`                       |
| `PORT`         | `3000` (Render sets this automatically) |

Render automatically sends `SIGTERM` on deploys — the server handles this gracefully via the `process.on('SIGTERM')` handler in `server.js`.

---

## Project Structure

```
products-api/
├── prisma/
│   ├── schema.prisma          # Data model, indexes, database config
│   └── seed.js                # 200k-row batch seeder
├── src/
│   ├── app.js                 # Express app, middleware, route registration
│   ├── server.js              # HTTP server entry point, graceful shutdown
│   ├── db/
│   │   └── prismaClient.js    # Singleton Prisma client
│   ├── middleware/
│   │   └── errorHandler.js    # Centralized error handling
│   ├── routes/
│   │   └── productRoutes.js   # Route definitions
│   ├── controllers/
│   │   └── productController.js  # Input validation, HTTP response shaping
│   └── services/
│       └── productService.js  # Database queries, pagination logic
├── .env.example
├── .gitignore
├── package.json
└── README.md
```
