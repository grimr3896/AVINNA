# AVINNA Independent MCP Server

Standalone Model Context Protocol (MCP) service built with `@modelcontextprotocol/sdk` and Streamable HTTP transport (`POST /mcp`).

## Environment Variables

- `MCP_PORT` — Port for the MCP server (default `3100`, Railway injects `PORT`).
- `AVINNA_API_URL` — Base URL of the main AVINNA backend API (e.g. `https://your-avinna-app.vercel.app` or `http://localhost:3000`).

## Local Start

```bash
npm run mcp:dev
```

## Authentication (ChatGPT & Claude)

Generate a scoped MCP Bearer token inside **AVINNA -> System -> MCP Connections**.
Pass that token in the `Authorization: Bearer avinna_mcp_...` header when configuring Claude or ChatGPT Streamable HTTP connectors.

## Initial Tools

- `avinna_status`
- `list_projects`
- `create_project`
- `list_generations`
- `generate_image`
- `get_generation_status`
- `get_available_models`
- `get_provider_status`
- `enhance_prompt`
- `list_characters`

## Planned Phase 2 Tools

- `generate_video`
- `create_advertisement`
- `create_video_clips`
- `create_short_film`
