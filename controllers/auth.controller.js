import jwt from "jsonwebtoken";
import argon2 from "argon2";
import { JWT_SECRET, JWT_EXPIRES_IN } from "../config/env.js";
import User from "../models/user.model.js";

// OWASP Password Storage Cheat Sheet baseline for Argon2id
const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456, // 19 MiB in KiB
  timeCost: 2,
  parallelism: 1,
};

const MAX_PASSWORD_LENGTH = 128;

const createHttpError = (message, status) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

// Public user DTO: explicit allowlist of safe fields returned to clients
const formatUserDTO = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  createdAt: user.createdAt,
});

export const signup = async (req, res) => {
  const { name, email, password } = req.body ?? {};

  if (typeof name !== "string" || typeof email !== "string" || typeof password !== "string") {
    throw createHttpError("Name, email, and password must be valid strings.", 400);
  }

  const trimmedName = name.trim();
  const normalizedEmail = email.trim().toLowerCase();

  if (!trimmedName || !normalizedEmail || !password) {
    throw createHttpError("Name, email, and password are required.", 400);
  }

  if (password.length < 6) {
    throw createHttpError("Password must be at least 6 characters long.", 400);
  }

  if (password.length > MAX_PASSWORD_LENGTH) {
    throw createHttpError(`Password must be at most ${MAX_PASSWORD_LENGTH} characters long.`, 400);
  }

  // Early check avoids running expensive Argon2id hashing for already-registered emails
  const existingUser = await User.findOne({ email: normalizedEmail });
  if (existingUser) {
    throw createHttpError("An account with this email already exists.", 409);
  }

  const hashedPassword = await argon2.hash(password, ARGON2_OPTIONS);
  const newUser = await User.create({
    name: trimmedName,
    email: normalizedEmail,
    password: hashedPassword,
  });

  const token = jwt.sign({ id: newUser._id }, JWT_SECRET, {
    expiresIn: JWT_EXPIRES_IN,
    algorithm: "HS256",
  });

  res.status(201).json({
    success: true,
    message: "User signed up successfully!",
    token,
    user: formatUserDTO(newUser),
  });
};

export const signin = async (req, res) => {
  const { email, password } = req.body ?? {};

  if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
    throw createHttpError("Email and password are required.", 400);
  }

  if (password.length > MAX_PASSWORD_LENGTH) {
    throw createHttpError("Invalid credentials.", 401);
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select("+password");

  if (!user || !user.password.startsWith("$argon2")) {
    throw createHttpError("Invalid credentials.", 401);
  }

  const isMatch = await argon2.verify(user.password, password);
  if (!isMatch) {
    throw createHttpError("Invalid credentials.", 401);
  }

  const token = jwt.sign({ id: user._id }, JWT_SECRET, {
    expiresIn: JWT_EXPIRES_IN,
    algorithm: "HS256",
  });

  res.status(200).json({
    success: true,
    message: "User signed in successfully!",
    token,
    user: formatUserDTO(user),
  });
};

export const signout = async (req, res) => {
  // This API uses stateless Bearer JWTs (no auth cookies).
  // The client must remove the stored token; the server acknowledges signout.
  res.status(200).json({
    success: true,
    message: "User signed out successfully!",
  });
};


