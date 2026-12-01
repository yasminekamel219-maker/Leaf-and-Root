import { describe, expect, it } from "vitest";
import { createBlogSchema, updateBlogSchema } from "../blogs/blogs.schemas.js";
import {
  adminListProductsQuerySchema,
  createProductSchema,
  listProductsQuerySchema,
  updateCategorySchema,
} from "./catalog.schemas.js";

describe("catalogue and blog schemas", () => {
  it("accepts integer minor-unit prices only", () => {
    expect(createProductSchema.safeParse({ name: "Pot", priceCents: 1999 }).success).toBe(true);
    for (const priceCents of [19.99, 0, -1, "1999", 10_000_001, null]) {
      expect(createProductSchema.safeParse({ name: "Pot", priceCents }).success).toBe(false);
    }
  });

  it("trims names and rejects unknown or server-controlled fields", () => {
    expect(createProductSchema.parse({ name: "  Pot  ", priceCents: 1 }).name).toBe("Pot");
    for (const field of ["id", "createdAt", "currency", "stock"]) {
      expect(createProductSchema.safeParse({ name: "Pot", priceCents: 1, [field]: "x" }).success).toBe(false);
    }
  });

  it("requires at least one field on updates", () => {
    expect(updateCategorySchema.safeParse({}).success).toBe(false);
    expect(updateBlogSchema.safeParse({}).success).toBe(false);
    expect(updateCategorySchema.safeParse({ description: null }).success).toBe(true);
  });

  it("applies pagination defaults and bounds", () => {
    expect(listProductsQuerySchema.parse({})).toEqual({ limit: 20, offset: 0 });
    expect(listProductsQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
    expect(listProductsQuerySchema.safeParse({ isActive: "false" }).success).toBe(false);
    expect(adminListProductsQuerySchema.parse({ isActive: "false" }).isActive).toBe(false);
    expect(adminListProductsQuerySchema.safeParse({ isActive: "no" }).success).toBe(false);
  });

  it("accepts only lower-case kebab-case blog slugs", () => {
    const valid = (slug: string) => createBlogSchema.safeParse({ slug, title: "T", content: "C" }).success;
    expect(valid("repotting-101")).toBe(true);
    for (const slug of ["Repotting", "a--b", "-a", "a-", "a b", "a/b", ""]) expect(valid(slug)).toBe(false);
  });
});
