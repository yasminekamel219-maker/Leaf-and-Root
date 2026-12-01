import { z } from "zod";
import { text } from "../catalog/catalog.schemas.js";

/** Provisional limits: post ≤ 5000 characters, comment ≤ 2000 (also enforced by DB CHECKs). */
export const postBodySchema = z.object({ content: text(5000) }).strict();
export const commentBodySchema = z.object({ content: text(2000) }).strict();

export type PostBody = z.infer<typeof postBodySchema>;
export type CommentBody = z.infer<typeof commentBodySchema>;
