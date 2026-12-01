import { Body, Controller, Get, HttpCode, HttpStatus, Module, Post, ServiceUnavailableException } from "@nestjs/common";
import { ApiBody, ApiOkResponse, ApiOperation, ApiResponse, ApiTags, ApiUnprocessableEntityResponse } from "@nestjs/swagger";
import { z } from "zod";
import { Authenticated } from "../auth/auth.decorators.js";
import { AuthModule } from "../auth/auth.module.js";
import { text } from "../catalog/catalog.schemas.js";
import { envelopeOf, objectSchema, rejectedResponse, toOpenApiSchema } from "../common/openapi.js";
import { parseBody } from "../common/parse-body.js";

/**
 * External capabilities that need services the project does not have yet. Nothing here calls a
 * model, stores a question, or invents a result: the user-facing routes validate input and answer
 * 503 `*_NOT_CONFIGURED`, so clients can build against a stable contract and show an honest message.
 * The contracts the AI and IoT teams must supply are in docs/ai-iot-integration-contracts.md.
 */
const capability = (reason: string) => ({ available: false, reason });
const STATUS = {
  plantAnalysis: capability("No AI plant-analysis provider is configured (AI-1)"),
  chatbot: capability("No chatbot answering service is configured (AI-1)"),
  iotSensors: capability("No device protocol or ingestion contract is available (IOT-1)"),
} as const;

export const chatbotMessageSchema = z
  .object({ message: text(2000), plantId: z.uuid().optional() })
  .strict();

const capabilitySchema = objectSchema({ available: { type: "boolean" }, reason: { type: "string" } });
const notConfigured = (code: string, message: string) => new ServiceUnavailableException({ code, message });

@ApiTags("integrations")
@Controller()
export class IntegrationsController {
  @Get("integrations/status")
  @ApiOperation({ summary: "Which external capabilities are actually available (public)" })
  @ApiOkResponse({
    schema: envelopeOf(
      "integrations",
      objectSchema({ plantAnalysis: capabilitySchema, chatbot: capabilitySchema, iotSensors: capabilitySchema }),
    ),
  })
  status() {
    return { data: { integrations: STATUS } };
  }

  @Post("plant-analyses")
  @Authenticated()
  @HttpCode(HttpStatus.SERVICE_UNAVAILABLE)
  @ApiOperation({
    summary: "Analyse a plant photo (NOT AVAILABLE: no AI provider configured)",
    description: "Always 503 PLANT_ANALYSIS_NOT_CONFIGURED. The request is not stored and no prediction is made.",
  })
  @ApiResponse({ status: 503, description: "PLANT_ANALYSIS_NOT_CONFIGURED", schema: rejectedResponse.schema })
  analyse(): never {
    throw notConfigured("PLANT_ANALYSIS_NOT_CONFIGURED", "Plant photo analysis is not available yet");
  }

  @Post("chatbot/messages")
  @Authenticated()
  @ApiOperation({
    summary: "Ask the plant chatbot (NOT AVAILABLE: no answering service configured)",
    description:
      "Validates the question, then answers 503 CHATBOT_NOT_CONFIGURED. Nothing is stored and no reply is generated.",
  })
  @ApiBody({ schema: toOpenApiSchema(chatbotMessageSchema) })
  @ApiResponse({ status: 503, description: "CHATBOT_NOT_CONFIGURED", schema: rejectedResponse.schema })
  @ApiUnprocessableEntityResponse(rejectedResponse)
  ask(@Body() body: unknown): never {
    parseBody(chatbotMessageSchema, body);
    throw notConfigured("CHATBOT_NOT_CONFIGURED", "The plant chatbot is not available yet");
  }
}

@Module({ imports: [AuthModule], controllers: [IntegrationsController] })
export class IntegrationsModule {}
