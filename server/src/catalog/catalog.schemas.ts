import { z } from "zod";
import { paginationShape } from "../common/query.js";

/**
 * Provisional limits (engineering assumptions): category name ≤ 80, product name ≤ 120,
 * descriptions ≤ 5000, price 1–10,000,000 minor units. `.strict()` rejects unknown fields.
 * Empty strings are invalid for optional text; send `null` to clear.
 */
export const text = (max: number) => z.string().trim().min(1).max(max);
export const atLeastOneField = (value: object) => Object.keys(value).length > 0;
export const atLeastOneMessage = { message: "Provide at least one field to update" };
const booleanQuery = z.enum(["true", "false"]).transform((value) => value === "true");

const categoryName = text(80);
const categoryDescription = text(1000).nullable();
export const createCategorySchema = z
  .object({ name: categoryName, description: categoryDescription.optional() })
  .strict();
export const updateCategorySchema = z
  .object({ name: categoryName.optional(), description: categoryDescription.optional() })
  .strict()
  .refine(atLeastOneField, atLeastOneMessage);

const productName = text(120);
const productDescription = text(5000).nullable();
const priceCents = z.number().int().min(1).max(10_000_000);
const categoryId = z.uuid().nullable();
export const createProductSchema = z
  .object({
    name: productName,
    priceCents,
    description: productDescription.optional(),
    categoryId: categoryId.optional(),
    isActive: z.boolean().optional(),
  })
  .strict();
export const updateProductSchema = z
  .object({
    name: productName.optional(),
    priceCents: priceCents.optional(),
    description: productDescription.optional(),
    categoryId: categoryId.optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine(atLeastOneField, atLeastOneMessage);

export const listProductsQuerySchema = z
  .object({ ...paginationShape, categoryId: z.uuid().optional(), q: text(80).optional() })
  .strict();
export const adminListProductsQuerySchema = z
  .object({ ...paginationShape, categoryId: z.uuid().optional(), isActive: booleanQuery.optional() })
  .strict();

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type ListProductsQuery = z.infer<typeof listProductsQuerySchema>;
export type AdminListProductsQuery = z.infer<typeof adminListProductsQuerySchema>;
