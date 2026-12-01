import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client.js";
import { isPrismaError, type PaginationQuery, requireUuid, STORE_CURRENCY } from "../common/query.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type {
  AdminListProductsQuery,
  CreateCategoryInput,
  CreateProductInput,
  ListProductsQuery,
  UpdateCategoryInput,
  UpdateProductInput,
} from "./catalog.schemas.js";

const categorySelect = { id: true, name: true, description: true, createdAt: true, updatedAt: true } as const;
const productSelect = {
  id: true,
  name: true,
  description: true,
  priceCents: true,
  isActive: true,
  category: { select: { id: true, name: true } },
  createdAt: true,
  updatedAt: true,
} as const;

type ProductRow = Prisma.ProductGetPayload<{ select: typeof productSelect }>;

/** Admin view: every exposed column plus the store currency. */
const adminProduct = (row: ProductRow) => ({ ...row, currency: STORE_CURRENCY });
/** Public view: only active products are ever returned, so `isActive` is omitted. */
const publicProduct = ({ isActive: _, ...row }: ProductRow) => ({ ...row, currency: STORE_CURRENCY });

const CATEGORY_NOT_FOUND = "Category not found";
const PRODUCT_NOT_FOUND = "Product not found";

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------- categories ----------

  async listCategories({ limit, offset }: PaginationQuery) {
    const [categories, total] = await this.prisma.$transaction([
      this.prisma.category.findMany({
        orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: offset,
        take: limit,
        select: categorySelect,
      }),
      this.prisma.category.count(),
    ]);
    return { categories, meta: { total, limit, offset } };
  }

  async getCategory(id: string) {
    const category = await this.prisma.category.findUnique({
      where: { id: requireUuid(id, CATEGORY_NOT_FOUND) },
      select: categorySelect,
    });
    if (!category) throw new NotFoundException(CATEGORY_NOT_FOUND);
    return category;
  }

  createCategory(input: CreateCategoryInput) {
    return this.categoryWrite(() => this.prisma.category.create({ data: input, select: categorySelect }));
  }

  updateCategory(id: string, input: UpdateCategoryInput) {
    return this.categoryWrite(() =>
      this.prisma.category.update({
        where: { id: requireUuid(id, CATEGORY_NOT_FOUND) },
        data: input,
        select: categorySelect,
      }),
    );
  }

  /** Data-safe policy: only an unused category can be deleted (FK RESTRICT); products are never touched. */
  async deleteCategory(id: string): Promise<void> {
    await this.categoryWrite(() =>
      this.prisma.category.delete({ where: { id: requireUuid(id, CATEGORY_NOT_FOUND) }, select: { id: true } }),
    );
  }

  private async categoryWrite<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (isPrismaError(error, "P2025")) throw new NotFoundException(CATEGORY_NOT_FOUND);
      if (isPrismaError(error, "P2002")) {
        throw new ConflictException({ code: "CATEGORY_NAME_TAKEN", message: "A category with this name already exists" });
      }
      if (isPrismaError(error, "P2003")) {
        throw new ConflictException({
          code: "CATEGORY_IN_USE",
          message: "Category still has products; move or delete them first",
        });
      }
      throw error;
    }
  }

  // ---------- products ----------

  async listPublicProducts({ limit, offset, categoryId, q }: ListProductsQuery) {
    const where: Prisma.ProductWhereInput = {
      isActive: true,
      categoryId,
      ...(q ? { name: { contains: q, mode: "insensitive" } } : {}),
    };
    const { rows, total } = await this.findProducts(where, limit, offset);
    return { products: rows.map(publicProduct), meta: { total, limit, offset } };
  }

  async getPublicProduct(id: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: requireUuid(id, PRODUCT_NOT_FOUND), isActive: true },
      select: productSelect,
    });
    if (!product) throw new NotFoundException(PRODUCT_NOT_FOUND);
    return publicProduct(product);
  }

  async listAdminProducts({ limit, offset, categoryId, isActive }: AdminListProductsQuery) {
    const { rows, total } = await this.findProducts({ categoryId, isActive }, limit, offset);
    return { products: rows.map(adminProduct), meta: { total, limit, offset } };
  }

  async getAdminProduct(id: string) {
    const product = await this.prisma.product.findUnique({
      where: { id: requireUuid(id, PRODUCT_NOT_FOUND) },
      select: productSelect,
    });
    if (!product) throw new NotFoundException(PRODUCT_NOT_FOUND);
    return adminProduct(product);
  }

  async createProduct(input: CreateProductInput) {
    return adminProduct(await this.productWrite(() => this.prisma.product.create({ data: input, select: productSelect })));
  }

  async updateProduct(id: string, input: UpdateProductInput) {
    return adminProduct(
      await this.productWrite(() =>
        this.prisma.product.update({
          where: { id: requireUuid(id, PRODUCT_NOT_FOUND) },
          data: input,
          select: productSelect,
        }),
      ),
    );
  }

  /**
   * Hard delete is only possible while no order references the product (order items use FK RESTRICT).
   * Otherwise 409: deactivate it with `isActive: false` instead, which keeps order history intact.
   */
  async deleteProduct(id: string): Promise<void> {
    try {
      await this.prisma.product.delete({ where: { id: requireUuid(id, PRODUCT_NOT_FOUND) }, select: { id: true } });
    } catch (error) {
      if (isPrismaError(error, "P2025")) throw new NotFoundException(PRODUCT_NOT_FOUND);
      if (isPrismaError(error, "P2003")) {
        throw new ConflictException({
          code: "PRODUCT_IN_USE",
          message: "Product is referenced by orders; deactivate it (isActive: false) instead",
        });
      }
      throw error;
    }
  }

  private async findProducts(where: Prisma.ProductWhereInput, limit: number, offset: number) {
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: offset,
        take: limit,
        select: productSelect,
      }),
      this.prisma.product.count({ where }),
    ]);
    return { rows, total };
  }

  private async productWrite(write: () => Promise<ProductRow>): Promise<ProductRow> {
    try {
      return await write();
    } catch (error) {
      if (isPrismaError(error, "P2025")) throw new NotFoundException(PRODUCT_NOT_FOUND);
      if (isPrismaError(error, "P2003")) {
        throw new UnprocessableEntityException({ code: "UNKNOWN_CATEGORY", message: "categoryId does not exist" });
      }
      throw error;
    }
  }
}
