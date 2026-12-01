import { Controller, Get, Query } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags, ApiUnprocessableEntityResponse } from "@nestjs/swagger";
import { AdminOnly } from "../auth/auth.decorators.js";
import { dateProp, listEnvelopeOf, objectSchema, rejectedResponse, uuidProp } from "../common/openapi.js";
import { parseQuery } from "../common/parse-body.js";
import { paginationQuerySchema } from "../common/query.js";
import { PrismaService } from "../prisma/prisma.service.js";

const adminUserSchema = objectSchema({
  id: uuidProp,
  email: { type: "string", format: "email" },
  name: { type: "string" },
  role: { type: "string", enum: ["USER", "ADMIN"] },
  createdAt: dateProp,
  updatedAt: dateProp,
});

/**
 * Read-only "view user accounts" for administrators. Changing roles, creating admins and
 * suspending/deleting accounts are deliberately absent until the permission and retention policies
 * are approved (D5, D7). `passwordHash` and sessions are never selected.
 */
@ApiTags("admin: users")
@AdminOnly()
@Controller("admin/users")
export class AdminUsersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({ summary: "List user accounts (newest first)" })
  @ApiOkResponse({ schema: listEnvelopeOf("users", adminUserSchema) })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async list(@Query() query: unknown) {
    const { limit, offset } = parseQuery(paginationQuerySchema, query);
    const [users, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: offset,
        take: limit,
        select: { id: true, email: true, name: true, role: true, createdAt: true, updatedAt: true },
      }),
      this.prisma.user.count(),
    ]);
    return { data: { users }, meta: { total, limit, offset } };
  }
}
