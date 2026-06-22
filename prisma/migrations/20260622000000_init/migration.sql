-- CreateTable
CREATE TABLE "products" (
    "id" BIGSERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: supports ORDER BY updated_at DESC, id DESC (no category filter)
CREATE INDEX "idx_products_updated_at_id" ON "products"("updated_at" DESC, "id" DESC);

-- CreateIndex: supports WHERE category = ? ORDER BY updated_at DESC, id DESC
CREATE INDEX "idx_products_category_updated_at_id" ON "products"("category", "updated_at" DESC, "id" DESC);
