import { z } from "zod";
import { atLeastOneField, atLeastOneMessage, text } from "../catalog/catalog.schemas.js";
import { paginationShape } from "../common/query.js";

/** Provisional limits: slug ≤ 160 (lower-case kebab-case), title ≤ 160, content ≤ 50,000 characters. */
const slug = z
  .string()
  .max(160)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lower-case letters, digits and single hyphens");
const status = z.enum(["DRAFT", "PUBLISHED"]);

export const createBlogSchema = z
  .object({ slug, title: text(160), content: text(50_000), status: status.optional() })
  .strict();
export const updateBlogSchema = z
  .object({ slug: slug.optional(), title: text(160).optional(), content: text(50_000).optional(), status: status.optional() })
  .strict()
  .refine(atLeastOneField, atLeastOneMessage);
export const adminListBlogsQuerySchema = z.object({ ...paginationShape, status: status.optional() }).strict();

export type CreateBlogInput = z.infer<typeof createBlogSchema>;
export type UpdateBlogInput = z.infer<typeof updateBlogSchema>;
export type AdminListBlogsQuery = z.infer<typeof adminListBlogsQuerySchema>;
