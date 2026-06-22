/**
 * Centralized error handling middleware.
 *
 * Express recognizes a 4-argument middleware as an error handler.
 * All errors thrown or passed to next() end up here.
 */
function errorHandler(err, req, res, next) {
  // Determine status code: use err.status if set, otherwise 500
  const statusCode = err.status || 500;

  // Never leak stack traces to clients in production
  const isProduction = process.env.NODE_ENV === "production";

  if (!isProduction) {
    console.error(`[${new Date().toISOString()}] ${err.stack || err.message}`);
  } else {
    console.error(`[${new Date().toISOString()}] ${statusCode} ${err.message}`);
  }

  res.status(statusCode).json({
    error: err.message || "Internal Server Error",
    ...(isProduction ? {} : { stack: err.stack }),
  });
}

module.exports = errorHandler;
