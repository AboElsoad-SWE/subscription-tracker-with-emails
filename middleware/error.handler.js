import { NODE_ENV } from "../config/env.js";

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  let status = err.status || 500;
  let message = err.message || "Internal Server Error";

  // Malformed JSON body from express.json()
  if (err.type === "entity.parse.failed") {
    status = 400;
    message = "Invalid JSON payload.";
  }

  // Invalid MongoDB ObjectId (e.g. /users/not-an-id)
  if (err.name === "CastError") {
    status = 400;
    message = "Invalid resource identifier.";
  }

  // MongoDB unique index violation
  if (err.code === 11000) {
    status = 409;
    const field = Object.keys(err.keyValue || {})[0];
    message = field ? `An account with this ${field} already exists.` : "Duplicate resource.";
  }

  // Mongoose schema validation failure
  if (err.name === "ValidationError") {
    status = 400;
    message = Object.values(err.errors)
      .map((e) => e.message)
      .join(", ");
  }

  // JWT verification failures
  if (err.name === "JsonWebTokenError") {
    status = 401;
    message = "Invalid authentication token.";
  }

  if (err.name === "TokenExpiredError") {
    status = 401;
    message = "Authentication token has expired.";
  }

  // Log safely without printing req.body (which may contain passwords)
  console.error(`[Error] ${req.method} ${req.originalUrl} -> ${status}: ${message}`);
  if (NODE_ENV === "development" && status >= 500) {
    console.error(err.stack);
  }

  const clientMessage =
    NODE_ENV === "production" && status >= 500 ? "Internal Server Error" : message;

  res.status(status).json({
    success: false,
    message: clientMessage,
  });
};

export default errorHandler;


