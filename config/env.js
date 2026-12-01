import dotenv from "dotenv";

dotenv.config({ path: "./.env" });

export const PORT = Number(process.env.PORT) || 3000;
export const DB_URL = process.env.DB_URL;
export const NODE_ENV = process.env.NODE_ENV || "development";
export const JWT_SECRET = process.env.JWT_SECRET || process.env.jwtSecret;
export const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || process.env.jwtExpiresIn || "1h";

if (!DB_URL) {
  throw new Error("DB_URL is not defined in the environment variables.");
}

if (!JWT_SECRET) {
  throw new Error(
    "JWT_SECRET is not defined in the environment variables. Set JWT_SECRET in your .env file."
  );
}

