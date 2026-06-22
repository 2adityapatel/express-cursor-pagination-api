/**
 * api.test.js — Correctness & Consistency Test Suite
 *
 * Tests what actually matters for this task:
 *   1. Basic API behaviour
 *   2. Cursor pagination correctness
 *   3. ✅ Insertion stability — browse page 1, insert products, page 2 still has no overlap
 *   4. ✅ Update stability  — update a mid-list product, pagination stays clean
 *   5. Input validation
 *
 * Prerequisites:
 *   - Server must be running (npm run dev)
 *   - Database must be seeded (npm run seed)
 *
 * Run:
 *   node tests/api.test.js
 *   # or
 *   API_URL=https://your-render-url.onrender.com node tests/api.test.js
 *
 * Exit code:
 *   0 — all tests passed
 *   1 — one or more tests failed
 */

const BASE = process.env.API_URL || "http://localhost:3000";

// ─────────────────────────────────────────────────────────────────
// Minimal test runner (no external deps)
// ─────────────────────────────────────────────────────────────────
let pass = 0, fail = 0;
const results = [];

async function test(name, fn) {
  process.stdout.write(`  ${name}… `);
  try {
    await fn();
    pass++;
    results.push({ name, ok: true });
    console.log("✅");
  } catch (err) {
    fail++;
    results.push({ name, ok: false, reason: err.message });
    console.log(`❌  ${err.message}`);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function assertEqual(a, b, msg) {
  if (a !== b) throw new Error(`${msg} — expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
}

function assertNoOverlap(setA, arrB, msg) {
  const dupes = arrB.filter((id) => setA.has(id));
  if (dupes.length > 0) {
    throw new Error(`${msg} — duplicate IDs: ${dupes.join(", ")}`);
  }
}

// ─────────────────────────────────────────────────────────────────
// HTTP helpers
// ─────────────────────────────────────────────────────────────────
async function get(path) {
  const res = await fetch(`${BASE}${path}`);
  const body = await res.json();
  return { status: res.status, body };
}

async function post(path, data) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const body = await res.json();
  return { status: res.status, body };
}

async function patch(path, data) {
  const res = await fetch(`${BASE}${path}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const body = await res.json();
  return { status: res.status, body };
}

function buildUrl(params) {
  return "/products?" + new URLSearchParams(params).toString();
}

// ─────────────────────────────────────────────────────────────────
// Utility: fetch page 1 and return { ids, nextCursor }
// ─────────────────────────────────────────────────────────────────
async function fetchPage(cursor = null, limit = 20, category = null) {
  const params = { limit };
  if (category) params.category = category;
  if (cursor) {
    params.cursorUpdatedAt = cursor.updatedAt;
    params.cursorId = cursor.id;
  }
  const { status, body } = await get(buildUrl(params));
  assert(status === 200, `Expected 200, got ${status}: ${body.error}`);
  return body;
}

// ─────────────────────────────────────────────────────────────────
// Test suites
// ─────────────────────────────────────────────────────────────────

async function suite_health() {
  console.log("\n🏥  Suite: Health & Connectivity");

  await test("GET /health returns 200 with status ok", async () => {
    const { status, body } = await get("/health");
    assertEqual(status, 200, "status");
    assertEqual(body.status, "ok", "body.status");
    assert(body.timestamp, "timestamp missing");
  });
}

async function suite_listing() {
  console.log("\n📦  Suite: Product Listing");

  await test("GET /products returns data[], nextCursor, hasMore", async () => {
    const page = await fetchPage();
    assert(Array.isArray(page.data), "data should be an array");
    assert("nextCursor" in page, "nextCursor key missing");
    assert("hasMore" in page, "hasMore key missing");
  });

  await test("Default page size is 20 products", async () => {
    const { body } = await get("/products");
    assertEqual(body.data.length, 20, "data.length");
  });

  await test("?limit=5 returns exactly 5 products", async () => {
    const { body } = await get("/products?limit=5");
    assertEqual(body.data.length, 5, "data.length");
  });

  await test("?limit=101 is rejected with 400", async () => {
    const { status } = await get("/products?limit=101");
    assertEqual(status, 400, "status");
  });

  await test("?limit=0 is rejected with 400", async () => {
    const { status } = await get("/products?limit=0");
    assertEqual(status, 400, "status");
  });

  await test("Products are ordered newest first (updated_at DESC)", async () => {
    const page = await fetchPage(null, 20);
    const dates = page.data.map((p) => new Date(p.updated_at).getTime());
    for (let i = 1; i < dates.length; i++) {
      assert(
        dates[i - 1] >= dates[i],
        `Out of order at position ${i}: ${page.data[i - 1].updated_at} < ${page.data[i].updated_at}`
      );
    }
  });

  await test("nextCursor is null on the last page", async () => {
    // Fetch a small limit with a very old cursor to get the last page
    const reallyOldCursor = { updatedAt: "2000-01-01T00:00:00.000Z", id: "1" };
    const page = await fetchPage(reallyOldCursor, 20);
    // If there's nothing, nextCursor should be null and hasMore false
    if (!page.hasMore) {
      assertEqual(page.nextCursor, null, "nextCursor on last page");
    }
  });
}

async function suite_category() {
  console.log("\n🏷️   Suite: Category Filtering");

  await test("?category=Electronics returns only Electronics", async () => {
    const page = await fetchPage(null, 20, "Electronics");
    assert(page.data.length > 0, "No Electronics products found");
    page.data.forEach((p) => {
      assertEqual(p.category, "Electronics", "category mismatch");
    });
  });

  await test("Category filter + cursor pagination works correctly", async () => {
    // Get page 1 of Electronics
    const page1 = await fetchPage(null, 10, "Electronics");
    assert(page1.hasMore, "Need at least 2 pages of Electronics for this test");

    const page1Ids = new Set(page1.data.map((p) => p.id));

    // Get page 2 of Electronics
    const page2 = await fetchPage(page1.nextCursor, 10, "Electronics");

    // Page 2 must have only Electronics
    page2.data.forEach((p) => {
      assertEqual(p.category, "Electronics", "page 2 category mismatch");
    });

    // No overlap between page 1 and page 2
    assertNoOverlap(page1Ids, page2.data.map((p) => p.id), "Electronics page 1 vs page 2");
  });
}

async function suite_cursor_pagination() {
  console.log("\n📄  Suite: Cursor Pagination Correctness");

  await test("Page 2 has zero overlap with page 1", async () => {
    const page1 = await fetchPage(null, 20);
    assert(page1.nextCursor !== null, "page 1 has no nextCursor — is the DB seeded?");
    const page1Ids = new Set(page1.data.map((p) => p.id));

    const page2 = await fetchPage(page1.nextCursor, 20);
    assertNoOverlap(page1Ids, page2.data.map((p) => p.id), "page 1 vs page 2");
  });

  await test("Three consecutive pages have zero overlap with each other", async () => {
    const page1 = await fetchPage(null, 20);
    const page2 = await fetchPage(page1.nextCursor, 20);
    const page3 = await fetchPage(page2.nextCursor, 20);

    const allIds = new Set();
    for (const page of [page1, page2, page3]) {
      for (const p of page.data) {
        assert(!allIds.has(p.id), `Duplicate product ID across 3 pages: ${p.id}`);
        allIds.add(p.id);
      }
    }
  });

  await test("Products are ordered DESC by (updated_at, id) across page boundary", async () => {
    const page1 = await fetchPage(null, 20);
    const page2 = await fetchPage(page1.nextCursor, 20);

    const lastOfPage1  = page1.data[page1.data.length - 1];
    const firstOfPage2 = page2.data[0];

    const tsLast  = new Date(lastOfPage1.updated_at).getTime();
    const tsFirst = new Date(firstOfPage2.updated_at).getTime();

    assert(
      tsLast > tsFirst || (tsLast === tsFirst && BigInt(lastOfPage1.id) > BigInt(firstOfPage2.id)),
      `Page boundary ordering broken — last of page1 (${lastOfPage1.id}, ${lastOfPage1.updated_at}) should be > first of page2 (${firstOfPage2.id}, ${firstOfPage2.updated_at})`
    );
  });
}

async function suite_insertion_stability() {
  console.log("\n🧪  Suite: Insertion Stability (core correctness test)");

  /**
   * SCENARIO:
   *   A user is on page 1. While they're reading, 3 new products are inserted.
   *   The new products appear at the TOP of the feed (newest first).
   *   When the user clicks "Next Page", the cursor they hold from page 1 anchors
   *   correctly — they see the products AFTER page 1, with no overlap from page 1,
   *   and no skipping of mid-list products.
   *
   * EXPECTED: page 2 products ∩ page 1 products = ∅
   */
  await test("Inserting products during browsing causes no overlap on next page", async () => {
    // Step 1: Fetch page 1 and record the cursor
    const page1 = await fetchPage(null, 20);
    assert(page1.nextCursor !== null, "Need more than 20 products — is the DB seeded?");
    const page1Ids = new Set(page1.data.map((p) => p.id));
    const savedCursor = page1.nextCursor;

    // Step 2: Insert 3 new products (simulating concurrent inserts)
    const insertedIds = [];
    for (let i = 1; i <= 3; i++) {
      const { status, body } = await post("/products", {
        name: `[TEST-INSERT-${Date.now()}-${i}]`,
        category: "Electronics",
        price: i * 10.99,
      });
      assert(status === 201, `Insert ${i} failed: ${body.error}`);
      insertedIds.push(body.data.id);
    }

    // Step 3: Fetch page 2 using the cursor from BEFORE the inserts
    const page2 = await fetchPage(savedCursor, 20);
    const page2Ids = page2.data.map((p) => p.id);

    // Step 4: Assert no overlap
    assertNoOverlap(
      page1Ids, page2Ids,
      "After 3 inserts, page 2 still must not overlap with page 1"
    );

    // Step 5: The newly inserted products should NOT appear on page 2
    // (they are newer than the cursor, so they're in "page 1 territory")
    for (const id of insertedIds) {
      assert(
        !page2Ids.includes(id),
        `Newly inserted product ${id} incorrectly appeared on page 2 — it should be at the top of page 1`
      );
    }

    // Cleanup: the test products remain in DB but don't affect pagination correctness
  });
}

async function suite_update_stability() {
  console.log("\n🔄  Suite: Update Stability (core correctness test)");

  /**
   * SCENARIO:
   *   A user loads page 1 and page 2. One of the page-2 products gets a price update,
   *   which refreshes its updated_at to NOW — moving it to the very top of the feed.
   *   When the user fetches page 2 again with the original page-1 cursor, the updated
   *   product should NOT appear on page 2 (it's now before the cursor in time),
   *   and page-1 products should NOT appear on page 2 either.
   *
   * EXPECTED: no product appears twice; updated product is not re-shown on page 2.
   */
  await test("Updating a product during browsing causes no duplicate on next page", async () => {
    // Step 1: Fetch page 1
    const page1 = await fetchPage(null, 20);
    assert(page1.nextCursor !== null, "Need more than 20 products — is the DB seeded?");
    const page1Ids = new Set(page1.data.map((p) => p.id));
    const savedCursor = page1.nextCursor;

    // Step 2: Fetch page 2 to find a target product to update
    const page2 = await fetchPage(savedCursor, 20);
    assert(page2.data.length > 0, "Page 2 is empty");
    const targetProduct = page2.data[page2.data.length - 1]; // pick the LAST product on page 2

    // Step 3: PATCH the target product (this bumps updated_at to NOW, moving it to page 1)
    const { status, body: updBody } = await patch(`/products/${targetProduct.id}`, {
      price: 999.99,
    });
    assert(status === 200, `PATCH failed: ${updBody.error}`);

    // Verify updated_at actually changed
    const newTs = new Date(updBody.data.updated_at).getTime();
    const oldTs = new Date(targetProduct.updated_at).getTime();
    assert(newTs > oldTs, "updated_at should be newer after PATCH");

    // Step 4: Fetch page 2 AGAIN with the same original cursor
    const page2After = await fetchPage(savedCursor, 20);
    const page2AfterIds = page2After.data.map((p) => p.id);

    // Step 5: Page-1 products must NOT appear on re-fetched page 2
    assertNoOverlap(
      page1Ids, page2AfterIds,
      "After PATCH, page-1 products must not appear on page 2"
    );

    // Step 6: The updated product has a newer updated_at than the cursor.
    // The cursor filters: (updated_at, id) < (cursorUpdatedAt, cursorId)
    // Since the updated product is now NEWER than the cursor, it is correctly excluded.
    assert(
      !page2AfterIds.includes(targetProduct.id),
      `Updated product ${targetProduct.id} appeared on page 2 after PATCH — it moved to page 1, cursor should have excluded it`
    );
  });
}

async function suite_validation() {
  console.log("\n🛡️   Suite: Input Validation");

  await test("cursorUpdatedAt without cursorId returns 400", async () => {
    const { status } = await get("/products?cursorUpdatedAt=2025-01-01T00:00:00Z");
    assertEqual(status, 400, "status");
  });

  await test("cursorId without cursorUpdatedAt returns 400", async () => {
    const { status } = await get("/products?cursorId=12345");
    assertEqual(status, 400, "status");
  });

  await test("Invalid cursorUpdatedAt date returns 400", async () => {
    const { status } = await get("/products?cursorUpdatedAt=not-a-date&cursorId=123");
    assertEqual(status, 400, "status");
  });

  await test("POST /products with missing name returns 400", async () => {
    const { status } = await post("/products", { category: "Books", price: 9.99 });
    assertEqual(status, 400, "status");
  });

  await test("POST /products with missing price returns 400", async () => {
    const { status } = await post("/products", { name: "Test", category: "Books" });
    assertEqual(status, 400, "status");
  });

  await test("POST /products with all required fields returns 201", async () => {
    const { status, body } = await post("/products", {
      name: "[TEST-VALIDATION]",
      category: "Books",
      price: 1.0,
    });
    assertEqual(status, 201, "status");
    assert(body.data.id, "id missing in response");
    assertEqual(body.data.category, "Books", "category");
  });

  await test("PATCH /products/:id with non-existent id returns 404", async () => {
    const { status } = await patch("/products/999999999999", { price: 1.0 });
    assertEqual(status, 404, "status");
  });

  await test("PATCH /products/:id with no update fields returns 400", async () => {
    const { status } = await patch("/products/1", {});
    assertEqual(status, 400, "status");
  });

  await test("PATCH /products/:id partial update succeeds (only price changes)", async () => {
    // Use an existing product (ID 1 should exist in seeded data)
    const { status, body } = await patch("/products/1", { price: 777.77 });
    assertEqual(status, 200, "status");
    assertEqual(body.data.id, "1", "id");
    assertEqual(parseFloat(body.data.price), 777.77, "price");
  });
}

// ─────────────────────────────────────────────────────────────────
// Runner
// ─────────────────────────────────────────────────────────────────
async function run() {
  console.log(`\n🔗  API URL: ${BASE}`);
  console.log("=".repeat(60));

  await suite_health();
  await suite_listing();
  await suite_category();
  await suite_cursor_pagination();
  await suite_insertion_stability();
  await suite_update_stability();
  await suite_validation();

  console.log("\n" + "=".repeat(60));
  console.log(`\n📊  Results: ${pass} passed, ${fail} failed\n`);

  if (fail > 0) {
    console.log("❌  Failed tests:");
    results.filter((r) => !r.ok).forEach((r) => {
      console.log(`     • ${r.name}`);
      console.log(`       ${r.reason}`);
    });
    console.log();
  } else {
    console.log("✅  All tests passed! Cursor pagination is correct and stable.\n");
  }

  process.exit(fail > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error("\nFatal error:", err);
  process.exit(1);
});
