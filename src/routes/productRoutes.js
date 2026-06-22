const { Router } = require("express");
const {
  listProducts,
  createProduct,
  updateProduct,
} = require("../controllers/productController");

const router = Router();

// GET  /products              — list with cursor pagination
// POST /products              — create a new product
// PATCH /products/:id         — partial update of a product
router.get("/", listProducts);
router.post("/", createProduct);
router.patch("/:id", updateProduct);

module.exports = router;
