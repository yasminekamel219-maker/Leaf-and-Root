import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from "@nestjs/common";
import { ContentWrite } from "../auth/auth-rate-limit.js";
import {
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import { Authenticated } from "../auth/auth.decorators.js";
import type { PublicUser } from "../auth/auth.service.js";
import { CurrentUser } from "../auth/session-auth.guard.js";
import {
  dateProp,
  envelopeOf,
  listEnvelopeOf,
  objectSchema,
  rejectedResponse,
  toOpenApiSchema,
  uuidProp,
} from "../common/openapi.js";
import { parseBody, parseQuery } from "../common/parse-body.js";
import {
  CARE_TASK_TYPES,
  CareTasksService,
  completeCareTaskSchema,
  createCareTaskSchema,
  listCareTasksQuerySchema,
  updateCareTaskSchema,
} from "./care-tasks.service.js";

const nullableString = { type: "string", nullable: true };
const taskFields = {
  id: uuidProp,
  plantId: uuidProp,
  type: { type: "string", enum: [...CARE_TASK_TYPES] },
  title: { type: "string" },
  notes: nullableString,
  dueAt: { ...dateProp, nullable: true, description: "Exactly what the user entered; no computed schedule" },
  completedAt: { ...dateProp, nullable: true },
  completionNote: nullableString,
  createdAt: dateProp,
  updatedAt: dateProp,
};
const taskSchema = objectSchema(taskFields);
const listedTaskSchema = objectSchema({ ...taskFields, plant: objectSchema({ id: uuidProp, name: { type: "string" } }) });
const notFound = { description: "Plant or task not found, not yours, or a malformed id", schema: rejectedResponse.schema };
const listDescription =
  "`status=pending` (soonest due first, undated last), `completed` (care history, most recent first) or `all`.";

@ApiTags("care tasks")
@Authenticated()
@Controller()
export class CareTasksController {
  constructor(private readonly tasks: CareTasksService) {}

  @Get("care-tasks")
  @ApiOperation({ summary: "List care tasks across all your plants", description: listDescription })
  @ApiOkResponse({ schema: listEnvelopeOf("tasks", listedTaskSchema) })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async listAll(@CurrentUser() user: PublicUser, @Query() query: unknown) {
    const { tasks, meta } = await this.tasks.listAll(user.id, parseQuery(listCareTasksQuerySchema, query));
    return { data: { tasks }, meta };
  }

  @Post("plants/:plantId/care-tasks")
  @ContentWrite()
  @ApiOperation({ summary: "Add a manual care task to one of your plants" })
  @ApiBody({ schema: toOpenApiSchema(createCareTaskSchema) })
  @ApiCreatedResponse({ schema: envelopeOf("task", taskSchema) })
  @ApiNotFoundResponse(notFound)
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async create(@CurrentUser() user: PublicUser, @Param("plantId") plantId: string, @Body() body: unknown) {
    return { data: { task: await this.tasks.create(user.id, plantId, parseBody(createCareTaskSchema, body)) } };
  }

  @Get("plants/:plantId/care-tasks")
  @ApiOperation({ summary: "List one plant's care tasks", description: listDescription })
  @ApiOkResponse({ schema: listEnvelopeOf("tasks", listedTaskSchema) })
  @ApiNotFoundResponse(notFound)
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async list(@CurrentUser() user: PublicUser, @Param("plantId") plantId: string, @Query() query: unknown) {
    const { tasks, meta } = await this.tasks.listForPlant(user.id, plantId, parseQuery(listCareTasksQuerySchema, query));
    return { data: { tasks }, meta };
  }

  @Get("plants/:plantId/care-tasks/:taskId")
  @ApiOperation({ summary: "View a care task" })
  @ApiOkResponse({ schema: envelopeOf("task", taskSchema) })
  @ApiNotFoundResponse(notFound)
  async detail(@CurrentUser() user: PublicUser, @Param("plantId") plantId: string, @Param("taskId") taskId: string) {
    return { data: { task: await this.tasks.get(user.id, plantId, taskId) } };
  }

  @Patch("plants/:plantId/care-tasks/:taskId")
  @ApiOperation({ summary: "Edit a pending care task (null clears notes or dueAt)" })
  @ApiBody({ schema: toOpenApiSchema(updateCareTaskSchema) })
  @ApiOkResponse({ schema: envelopeOf("task", taskSchema) })
  @ApiNotFoundResponse(notFound)
  @ApiConflictResponse({ description: "TASK_COMPLETED: completed tasks are history", schema: rejectedResponse.schema })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async update(
    @CurrentUser() user: PublicUser,
    @Param("plantId") plantId: string,
    @Param("taskId") taskId: string,
    @Body() body: unknown,
  ) {
    return { data: { task: await this.tasks.update(user.id, plantId, taskId, parseBody(updateCareTaskSchema, body)) } };
  }

  @Post("plants/:plantId/care-tasks/:taskId/complete")
  @HttpCode(200)
  @ApiOperation({ summary: "Mark a care task done (records the time and an optional note)" })
  @ApiBody({ required: false, schema: toOpenApiSchema(completeCareTaskSchema) })
  @ApiOkResponse({ schema: envelopeOf("task", taskSchema) })
  @ApiNotFoundResponse(notFound)
  @ApiConflictResponse({ description: "ALREADY_COMPLETED: the first completion is kept", schema: rejectedResponse.schema })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  async complete(
    @CurrentUser() user: PublicUser,
    @Param("plantId") plantId: string,
    @Param("taskId") taskId: string,
    @Body() body: unknown,
  ) {
    const { note } = parseBody(completeCareTaskSchema, body ?? {});
    return { data: { task: await this.tasks.complete(user.id, plantId, taskId, note) } };
  }
}
