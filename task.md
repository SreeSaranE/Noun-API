# Project: Centralized AI API Manager & Gateway

## Role

You are a senior full-stack engineer and software architect. Your task is to design and build a secure, self-hosted **AI API Manager & Gateway** that allows me to manage API keys from multiple AI providers, route API requests from my applications through a central service, track usage, and automatically switch API keys when rate limits or quota restrictions are encountered.

Build this as a production-quality application with a clean architecture, security, reliability, and maintainability in mind.

---

# 1. Problem Statement

I develop multiple applications that use external AI APIs, including:

- Google AI Studio (Gemini API)
- NVIDIA NIM
- Other providers that may be added in the future

Currently, each application manages its own API keys.

For example:

- App A uses Google AI Studio API Key 1.
- App B uses Google AI Studio API Key 2.
- App C may use NVIDIA NIM API Key 1.

This creates several problems:

1. I cannot easily monitor API usage across all my applications.
2. I don't know which API key is being consumed the most.
3. I have to manually manage API keys in every application.
4. If a key reaches its rate limit or quota, the application stops functioning.
5. I cannot centrally manage, disable, replace, or monitor API keys.
6. Adding another API key requires modifying application configurations.

---

# 2. Proposed Solution

Build a centralized API Manager service.

Instead of applications calling external AI providers directly:

```text
My Application
      |
      | API Request
      v
API Manager
      |
      | Selects an available API key
      | Tracks request and usage
      | Handles rate limits
      | Automatically rotates keys
      v
AI Provider
(Google AI Studio / NVIDIA NIM / etc.)
```

My applications should only need the API Manager's URL and an application-specific API key.

The API Manager handles the rest.

---

# 3. Core Objectives

The system must:

- Store and manage multiple API keys for different AI providers.
- Allow multiple applications to use the service.
- Provide a centralized API endpoint.
- Automatically select an appropriate upstream API key.
- Automatically switch to another key when the current key hits a rate limit or quota.
- Track API requests, tokens, errors, latency, provider usage, and key usage.
- Provide a dashboard for monitoring.
- Allow me to manage providers, keys, applications, models, and routing policies.
- Support streaming responses.
- Be self-hostable using Docker.
- Be extensible to support new providers.

---

# 4. Architecture

Build the application with clearly separated components.

## A. API Gateway

The gateway is responsible for:

- Receiving API requests from client applications.
- Authenticating client applications.
- Identifying the requested provider and model.
- Selecting an appropriate upstream API key.
- Forwarding requests to the external provider.
- Handling retries and key rotation.
- Returning responses to the client.
- Tracking request usage and metadata.
- Supporting streaming responses.

The gateway must not expose upstream API keys to client applications.

## B. Management Backend

Responsible for:

- Provider management.
- API key management.
- Application/client management.
- Usage statistics.
- Request logs.
- Routing policies.
- Configuration management.
- Authentication and authorization for the dashboard.

## C. Web Dashboard

Provide a modern dashboard for managing and monitoring the entire system.

---

# 5. Provider Management

Support multiple provider integrations.

Initially implement:

### Google AI Studio / Gemini API

Support Gemini API requests, including:

- Text generation
- Multimodal requests where supported by the API
- Streaming generation
- Model selection
- Token usage reporting
- Provider error handling

### NVIDIA NIM

Support NVIDIA NIM endpoints, including:

- Chat completions
- Streaming
- Model selection
- Compatible request/response formats
- Usage tracking when usage information is provided

### Future Providers

Design the architecture so additional providers can be implemented without rewriting the gateway.

Use a provider adapter/interface pattern.

Each provider adapter should handle:

- Authentication format
- Base URL
- Endpoint format
- Request transformation when necessary
- Response transformation when necessary
- Streaming
- Error classification
- Usage extraction

Do not tightly couple provider-specific logic to the main gateway.

---

# 6. API Key Management

I should be able to add multiple API keys for each provider.

Example:

```text
Google AI Studio
 ├── Gemini Key 1
 ├── Gemini Key 2
 ├── Gemini Key 3
 └── Gemini Key 4

NVIDIA NIM
 ├── NVIDIA Key 1
 └── NVIDIA Key 2
```

For each key, store:

- Key name/label
- Provider
- Encrypted API key
- Status
- Creation date
- Last used date
- Last successful request
- Last failure
- Total requests
- Successful requests
- Failed requests
- Rate-limit events
- Estimated token usage
- Cooldown status
- Optional notes

Key statuses:

- Active
- Disabled
- Rate Limited
- Quota Exhausted
- Invalid
- Cooldown
- Error

Requirements:

- API keys must never be displayed in full after being saved.
- Show only masked keys.
- API keys must be encrypted at rest.
- Keys must never appear in application logs.
- Allow testing a key.
- Allow disabling and enabling a key.
- Allow deleting a key.
- Allow manually resetting its status.
- Allow adding, editing, and replacing keys.

---

# 7. Key Selection and Rotation

Implement a configurable key-selection strategy.

Default strategy:

**Round Robin with Health-Aware Selection**

The gateway should select keys that:

- Are enabled.
- Are valid.
- Are not currently rate-limited.
- Are not in cooldown.
- Have not exhausted their known quota.

Possible selection strategies:

- Round Robin
- Least Recently Used
- Lowest Usage
- Random
- Priority Based

The strategy should be configurable per provider.

## Automatic Failover

When an upstream request fails because of a key-related issue, the gateway should identify the failure type.

Examples:

- HTTP 429 — Rate limit exceeded
- Quota exhausted
- API key invalid
- API key disabled
- Provider temporarily unavailable

For recoverable key-specific failures:

1. Mark the key as rate-limited, exhausted, or invalid as appropriate.
2. Calculate a cooldown period where applicable.
3. Select another eligible key.
4. Retry the request.
5. Continue until a usable key is found or the retry limit is reached.
6. Return the appropriate error if no keys remain available.

Important:

- Do not retry indefinitely.
- Do not retry authentication failures using the same key.
- Do not automatically disable keys for temporary provider-wide outages.
- Distinguish key-specific errors from provider-wide errors.
- Respect upstream Retry-After headers where available.
- Avoid retrying requests when the outcome is ambiguous and retrying could create duplicate costs.
- Implement configurable maximum retries.

The system should maintain key availability state so that requests do not repeatedly select known rate-limited keys.

---

# 8. Application Management

I should be able to register multiple applications.

Example:

```text
Applications

├── RSS Summarizer
├── Personal Assistant
├── Android Application
├── Document AI
└── Experimental Project
```

Each application should have:

- Application name
- Description
- Unique application ID
- Application API key
- Status
- Creation date
- Last request
- Request statistics
- Usage statistics

Each application should receive its own API key.

Example:

```text
Application: RSS Summarizer

API Key:
am_xxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

Client applications must authenticate using their assigned API key.

Requirements:

- Generate secure random API keys.
- Store only hashed client API keys where possible.
- Show the generated key only once, with an option to regenerate it.
- Allow revoking keys.
- Allow disabling applications.
- Track usage separately for each application.
- Support application-level usage limits.
- Support application-level model restrictions.
- Support application-level provider restrictions.

---

# 9. API Gateway Interface

Provide a developer-friendly API.

Prefer an OpenAI-compatible API interface where practical.

For example:

```http
POST /v1/chat/completions
Authorization: Bearer YOUR_APP_API_KEY
Content-Type: application/json
```

Example:

```json
{
  "model": "provider/model-name",
  "messages": [
    {
      "role": "user",
      "content": "Hello"
    }
  ],
  "stream": false
}
```

The gateway should determine the provider and model from the request or configured routing rules.

Also support provider-specific endpoints when necessary.

Potential API endpoints:

```text
/v1/chat/completions
/v1/models
/v1/responses
/v1/embeddings
```

Implement only endpoints that are actually supported by the selected provider adapters.

Do not pretend unsupported endpoints work.

Provide a clear API documentation page containing:

- Base URL
- Authentication method
- Supported endpoints
- Supported models
- Request examples
- Streaming examples
- Error responses
- SDK compatibility examples

---

# 10. Model Management

Provide a unified model registry.

Example:

```text
Google AI Studio

├── gemini-...
├── gemini-...
└── gemini-...

NVIDIA NIM

├── model-...
└── model-...
```

For each model:

- Model name
- Provider
- Status
- Capabilities
- Context limit, if known
- Whether streaming is supported
- Whether multimodal input is supported
- Whether the model is available to applications

Allow:

- Enabling/disabling models.
- Restricting models to specific applications.
- Defining model aliases.
- Mapping application-facing model names to upstream model names.

Example:

```text
Application requests:

model = fast-model

Gateway maps to:

Google AI Studio -> actual-model-name
```

Do not hardcode model availability.

---

# 11. Usage Tracking and Analytics

Track every API request.

Store relevant metadata:

- Request ID
- Application
- Provider
- Model
- Selected API key identifier
- Request timestamp
- Response timestamp
- Latency
- Status
- HTTP status code
- Error type
- Input tokens
- Output tokens
- Total tokens
- Estimated cost, if pricing information is available
- Retry count
- Whether failover occurred
- Streaming status

Do not store sensitive request content by default.

Request and response content logging should be optional and disabled by default.

## Dashboard Analytics

Provide:

### Overview

- Total requests
- Successful requests
- Failed requests
- Total tokens
- Estimated costs
- Active applications
- Active providers
- Active keys
- Rate-limit events

### Usage Charts

- Requests over time
- Tokens over time
- Provider usage
- Application usage
- Model usage
- API key usage
- Error rate
- Latency

### Filters

Allow filtering by:

- Date range
- Application
- Provider
- Model
- API key
- Status

---

# 12. Request Logs

Create a searchable request log.

Display:

- Timestamp
- Request ID
- Application
- Provider
- Model
- API key label
- Status
- Latency
- Token usage
- Retry count
- Failover status

Provide a detailed request view.

The detailed view should include:

- Request metadata
- Selected provider
- Selected key label
- Failover history
- Attempt history
- Error details
- Token usage
- Timing information

Never display raw upstream API keys.

Sensitive request content must not be logged unless explicitly enabled by the administrator.

---

# 13. Rate Limits and Quotas

Support configurable limits.

### Global limits

- Maximum concurrent requests
- Request rate limits
- Maximum retries
- Gateway timeout

### Application limits

- Requests per minute
- Requests per day
- Tokens per day
- Maximum concurrent requests

### Provider/key limits

- Cooldown period
- Maximum retries per key
- Priority
- Optional manually configured quota limits

The system must distinguish:

- Limits imposed by the gateway.
- Limits imposed by the external provider.
- Limits that are known from provider responses.
- Estimated limits configured manually.

Do not claim exact provider quota information when the provider does not expose it.

---

# 14. Admin Dashboard UI

Build a clean, modern, responsive dashboard.

Suggested navigation:

```text
Dashboard

├── Overview
├── Applications
├── Providers
│   ├── Provider List
│   └── API Keys
├── Models
├── Usage Analytics
├── Request Logs
├── Routing
├── Settings
└── Documentation
```

UI requirements:

- Modern dashboard design.
- Responsive desktop and mobile layouts.
- Dark mode.
- Clear status badges.
- Interactive charts.
- Search and filters.
- Pagination for large datasets.
- Confirmation dialogs for destructive actions.
- Toast notifications.
- Loading, empty, and error states.
- Consistent component design.

Avoid unnecessarily complex UI.

---

# 15. Security

Security is a major requirement.

Implement:

- Secure API key encryption.
- Secure client API key generation.
- Client key hashing where possible.
- Authentication for the admin dashboard.
- Authorization checks.
- Input validation.
- Rate limiting.
- Protection against accidental API key exposure.
- Secrets excluded from logs.
- Secure environment configuration.
- CORS configuration.
- Request timeout protection.
- Safe error handling.

The admin dashboard must not be publicly accessible without authentication.

Do not trust application-provided provider names, model names, or routing configuration without validation.

---

# 16. Database

Use a relational database.

Design appropriate tables/entities for:

- Users/Admins
- Providers
- Provider API Keys
- Applications
- Application API Keys
- Models
- Routing Policies
- Requests
- Request Attempts
- Usage Records
- Settings

Use migrations.

Ensure relationships and indexes are appropriate for analytics and request-log queries.

Avoid storing unnecessary sensitive information.

---

# 17. Deployment

The application should be easy to self-host.

Provide Docker support.

Prefer a Docker Compose setup containing:

```text
API Manager
Database
Optional Redis
```

Redis may be used for:

- Distributed rate limiting
- Key cooldown state
- Request coordination
- Caching

The application should support:

- Environment-based configuration
- Persistent database storage
- Health-check endpoints
- Logging
- Database migrations
- Backup guidance

Provide:

```text
docker-compose.yml
.env.example
README.md
```

Never commit real secrets.

---

# 18. Reliability

Implement:

- Health checks.
- Provider health monitoring.
- Timeouts.
- Retry policies.
- Circuit breakers where appropriate.
- Rate-limit handling.
- Graceful shutdown.
- Structured logging.
- Error tracking.
- Database connection handling.

If a provider is unavailable, the gateway should avoid unnecessarily sending requests to it.

If all keys are unavailable, return a clear, structured error to the client.

---

# 19. Technology Stack

Before implementation:

1. Inspect the existing repository.
2. Identify existing technologies and conventions.
3. If this is a new repository, propose a suitable stack.
4. Prefer technologies that are stable, maintainable, and suitable for self-hosting.
5. Avoid unnecessary complexity.

Choose a stack suitable for:

- Backend API
- Frontend dashboard
- Database
- Authentication
- Streaming
- Docker deployment

Explain the selected architecture briefly before implementation.

Do not introduce excessive microservices. Initially, this should be a modular monolithic application unless there is a strong technical reason otherwise.

---

# 20. Development Workflow

Do not attempt to implement the entire application in one uncontrolled step.

Follow this process:

## Phase 1 — Analysis

- Inspect the repository.
- Identify existing code.
- Identify requirements.
- Identify architectural decisions.
- Identify potential security issues.
- Create a development plan.

## Phase 2 — Foundation

Implement:

- Project structure.
- Database.
- Migrations.
- Configuration.
- Authentication.
- Admin authentication.
- Docker setup.
- Health checks.

## Phase 3 — Provider System

Implement:

- Provider interface.
- Google AI Studio adapter.
- NVIDIA NIM adapter.
- API key management.
- Key encryption.
- Key health status.

## Phase 4 — Gateway

Implement:

- Client authentication.
- Request routing.
- Model routing.
- Key selection.
- Rate-limit detection.
- Automatic failover.
- Retry handling.
- Streaming.

## Phase 5 — Applications

Implement:

- Application registration.
- Client API key generation.
- Application-specific restrictions.
- Application-level usage limits.

## Phase 6 — Monitoring

Implement:

- Request logging.
- Usage tracking.
- Analytics.
- Request attempt history.

## Phase 7 — Dashboard

Implement all dashboard pages and management workflows.

## Phase 8 — Testing

Test:

- Provider adapters.
- API key selection.
- Rate-limit failover.
- Invalid key handling.
- Disabled key handling.
- Application authentication.
- Streaming.
- Usage tracking.
- Concurrent requests.
- Provider outage handling.
- Security-sensitive behavior.

## Phase 9 — Documentation

Provide:

- Installation instructions.
- Docker deployment.
- Configuration.
- API documentation.
- Application integration examples.
- Troubleshooting guide.
- Backup instructions.

---

# 21. Acceptance Criteria

The application is considered functional when:

1. I can create an admin account and access the dashboard.
2. I can add multiple Google AI Studio API keys.
3. I can add multiple NVIDIA NIM API keys.
4. I can create an application.
5. I can generate an API key for that application.
6. My application can make AI requests through the gateway.
7. The gateway automatically selects an upstream key.
8. If a key hits a rate limit, the gateway automatically attempts another eligible key.
9. My application does not need to know which upstream key was used.
10. I can see which application made each request.
11. I can see which provider and key were used.
12. I can see request, token, latency, error, and failover statistics.
13. I can disable or remove a provider key.
14. I can restrict models and providers per application.
15. Streaming requests work correctly.
16. The system can be deployed using Docker Compose.
17. Upstream API keys are never exposed to client applications.
18. The system has automated tests for the core gateway and key-rotation behavior.

---

# 22. Important Implementation Rules

- Prioritize functionality over unnecessary visual complexity.
- Use clean, modular, maintainable code.
- Do not hardcode API keys, credentials, URLs, or provider-specific assumptions.
- Do not expose upstream keys.
- Do not silently swallow errors.
- Do not fake API responses.
- Do not implement unsupported provider features as if they work.
- Avoid unnecessary abstractions.
- Avoid premature microservices.
- Use proper database migrations.
- Add tests for critical logic.
- Keep the application easy to deploy and maintain.
- Document important architectural decisions.
- Do not overwrite or delete existing project files without first understanding their purpose.

---

# Final Goal

Build a self-hosted service that becomes the central control point for all my AI-powered applications.

My applications should be able to use a single API endpoint and their own application API key, while the API Manager handles:

- Provider selection
- API key selection
- Key rotation
- Rate limits
- Failover
- Usage tracking
- Analytics
- Logging
- Security
- Model management

The end result should be reliable enough that I can add new applications without manually managing individual AI provider API keys inside each application.
