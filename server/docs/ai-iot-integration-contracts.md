# AI and IoT integration contracts (proposal, not implemented)

Status on 2026-12-02: **no AI model, chatbot service or IoT device is connected.** The API exposes only
`GET /integrations/status` (all `available: false`) and two routes that answer `503 *_NOT_CONFIGURED`
(`POST /plant-analyses`, `POST /chatbot/messages`). Nothing is stored and no result is ever fabricated.
Everything below is a **proposal from the backend team** that the AI and IoT teams must confirm or replace.
The original SRS/DFD were not available, so requirement wording comes from the requirements handoff
(FR-U09–FR-U19). Automatic water-pump control is **out of scope**.

## 1. Plant photo analysis (FR-U09–FR-U13)

What the backend needs from the AI team before anything can be built:

| Item | Needed answer |
|---|---|
| Endpoint | HTTPS URL of the model service, reachable from the API host (Render) |
| Authentication | A server-to-server secret (header such as `Authorization: Bearer <key>`); stored only as an env var on the API host |
| Cost | Must be **free** (zero-cost hosting rule): a self-hosted model on a free tier or a free API quota; state the quota |
| Input | Image formats (proposal: JPEG/PNG/WebP), max size (proposal: 5 MB), max dimensions, one image per request |
| Plant/image validation | How the model reports "this is not a plant" or "image too blurry" |
| Output | Fields and meaning (example below); every label with a confidence 0–1 and a model version |
| Latency | Typical and worst case (long calls may need asynchronous processing) |
| Errors | Status codes for invalid image, overload, model failure |
| Data handling | Whether images are retained by the AI service, for how long, and for what purpose |

Proposed response from the AI service (to be confirmed):

```json
{
  "modelVersion": "leaf-root-v1",
  "isPlant": true,
  "species": [{ "name": "Monstera deliciosa", "confidence": 0.91 }],
  "toxicity": { "label": "toxic_to_pets", "confidence": 0.84 },
  "diseases": [{ "name": "leaf spot", "confidence": 0.62 }],
  "warnings": ["low_light_image"]
}
```

Backend plan once confirmed: validate the upload (type by magic bytes, size), forward it to the service with a
timeout, persist only the result and model version against the user (and optionally a plant), show a clear
"AI estimate, not professional advice" disclaimer, and **never** return a result the model did not produce.
Durable image storage is **not** planned: Render's free filesystem is ephemeral and paid object storage is
excluded. If images must be kept, the team must first name a free durable store.

## 2. Chatbot (FR-U17–FR-U19)

| Item | Needed answer |
|---|---|
| Service | Which model/API answers, and that it is free at project scale |
| Input | Proposed `{ message (≤2000 chars), plantId? }` — already validated by `POST /chatbot/messages` |
| Output | Answer text, model id, optional sources; refusal behaviour for unsafe or off-topic questions |
| Safety | Plant-care disclaimer; for suspected poisoning only "contact a professional" |
| History | Per user or per plant? Retention period? Can users delete it? (needed before storing anything) |

Until a service exists, the API keeps answering `503 CHATBOT_NOT_CONFIGURED` and stores nothing.

## 3. IoT environment monitoring (FR-U14–FR-U16)

Devices are **not users** and must never reuse user session cookies or bearer tokens.

| Item | Needed answer |
|---|---|
| Hardware | Board and sensors (temperature, humidity, light), firmware owner |
| Transport | HTTPS POST from the device (proposed) or MQTT (needs a broker, which must be free) |
| Device identity | Proposed: the owner registers a device and receives a per-device secret once; the server stores only its hash (same pattern as sessions) |
| Device ↔ plant | Proposed: one device belongs to one user and is linked to at most one of that user's plants |
| Payload | Sample below; one fixed unit per field |
| Timestamps | Device clock source; proposed: device sends UTC ISO-8601, the server also records receive time and rejects readings far in the future |
| Validation | Plausible ranges (proposed: temperature −20–60 °C, humidity 0–100 %, light 0–200,000 lux) and handling of out-of-range or stale readings |
| Rate | Readings per device per hour (free-tier quotas are small; proposed ≤ 12/hour) |
| Retention | How long readings are kept (free database storage is limited; proposed raw readings 30 days) |

Proposed device request (to be confirmed):

```http
POST /api/v1/devices/readings
Authorization: Device <device-id>.<device-secret>
Content-Type: application/json

{ "recordedAt": "2026-12-02T09:30:00Z", "temperatureC": 23.4, "humidityPct": 58, "lightLux": 12500 }
```

Nothing is implemented for IoT: no device model, no ingestion route and no sample data exist, so building one
now would only invent a protocol the hardware may not follow.
