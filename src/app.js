const path = require("path");
const express = require("express");
const productRoutes = require("./routes/productRoutes");
const errorHandler = require("./middleware/errorHandler");

const app = express();

// ── Built-in middleware ───────────────────────────────────────────────────────
app.use(express.json());

// ── Static files (the browser UI) ────────────────────────────────────────────
// Serves everything in /public — index.html, JS, CSS, etc.
app.use(express.static(path.join(__dirname, "..", "public")));

// ── Health check ──────────────────────────────────────────────────────────────
app.get("/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// ── API Routes ────────────────────────────────────────────────────────────────
app.use("/products", productRoutes);

// ── Serve UI for any unmatched non-API route (SPA fallback) ──────────────────
app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

// ── 404 handler for unknown API routes ───────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: "Route not found" });
});

// ── Centralized error handler (must be last) ──────────────────────────────────
app.use(errorHandler);

module.exports = app;
