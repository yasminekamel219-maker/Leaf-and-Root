import { Controller, Get, Module, Query } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags, ApiUnprocessableEntityResponse } from "@nestjs/swagger";
import { AdminOnly } from "../auth/auth.decorators.js";
import { AuthModule } from "../auth/auth.module.js";
import { authorOpenApiSchema, dateProp, listEnvelopeOf, objectSchema, rejectedResponse, uuidProp } from "../common/openapi.js";
import { parseQuery } from "../common/parse-body.js";
import { AuditService, listAuditLogsQuerySchema } from "./audit.service.js";

const auditLogSchema = objectSchema({
  id: uuidProp,
  action: { type: "string", example: "product.update" },
  entityType: { type: "string", example: "Product" },
  entityId: { ...uuidProp, nullable: true },
  metadata: { type: "object", nullable: true, description: "Safe change details (no credentials)" },
  createdAt: dateProp,
  actor: authorOpenApiSchema,
});

/** Read-only: there is deliberately no route that edits or deletes audit records. */
@ApiTags("admin: audit")
@AdminOnly()
@Controller("admin/audit-logs")
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @ApiOperation({ summary: "List audit records (newest first); filter by entityType, entityId, actorId, action" })
  @ApiOkResponse({ schema: listEnvelopeOf("logs", auditLogSchema) })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async list(@Query() query: unknown) {
    const { logs, meta } = await this.audit.list(parseQuery(listAuditLogsQuerySchema, query));
    return { data: { logs }, meta };
  }
}

@Module({
  imports: [AuthModule],
  controllers: [AuditController],
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
