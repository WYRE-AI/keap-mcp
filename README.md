# Keap CRM MCP Server

MCP server for [Keap](https://keap.com/) (formerly Infusionsoft) CRM **REST API v2**: contacts, companies, opportunities/pipeline stages, tags, tasks, notes, and user lookup. Runs over stdio for local use, or as a Conduit-hosted HTTP sidecar (`ghcr.io/wyre-ai/keap-mcp`) with per-tenant credentials passed on each request.

Keap’s hosted MCP was removed from Conduit because its dynamic client registration only allows Anthropic and OpenAI redirect URIs. This sidecar talks to Keap’s REST API directly.

## MSP admin setup

### 1. Create a Keap API key

1. In Keap, open your profile → **Settings** → **API settings**.
2. Create either:
   - **Personal Access Token (PAT)** — any user; inherits that user’s permissions. Good for limited / exploratory use.
   - **Service Account Key (SAK)** — admins only; full admin API access. Prefer a dedicated SAK for MSP automation, and treat it like a password.
3. Copy the key once (it cannot be shown again). Never commit it to git or bake it into an image.

Official guide: [Create API Keys for Third-Party Integrations](https://help.infusionsoft.com/hc/en-us/articles/44637898916493-Create-API-Keys-for-Third-Party-Integrations).

### 2. How this server authenticates

For PAT/SAK, every request to `https://api.infusionsoft.com` sends:

```http
X-Keap-API-Key: <your PAT or SAK>
```

Source: Keap’s help article above (and Keap’s PAT/SAK developer docs). OAuth2 Bearer tokens are structured in code for a future Keap OAuth2 app (`Authorization: Bearer`) but are not used by the current env/gateway credential path.

Rate limits for PAT/SAK (vendor-documented, not adjustable): 10 qps / 240 per minute / 30,000 per day.

### 3. Local / stdio (Cursor, Claude Desktop)

```bash
npm ci && npm run build
KEAP_API_KEY=... node dist/index.js
```

```json
{
  "mcpServers": {
    "keap": {
      "command": "node",
      "args": ["/path/to/keap-mcp/dist/index.js"],
      "env": {
        "KEAP_API_KEY": "<pat-or-sak>"
      }
    }
  }
}
```

### 4. Conduit / container (gateway mode)

```bash
export CONDUIT_S2S_SECRET="$(openssl rand -hex 32)"
docker compose up --build
```

Image: `ghcr.io/wyre-ai/keap-mcp`. Defaults: `AUTH_MODE=gateway`, `MCP_TRANSPORT=http`, admin tools off (`KEAP_TOOL_TIERS=read,write`).

Every `POST /mcp` must carry:

| Header | Purpose |
| --- | --- |
| `X-Gateway-S2S` | Conduit HMAC proof (`t=<unix>,v1=<hex>`) |
| `X-Keap-Api-Key` | Tenant PAT or SAK |
| `X-Conduit-Tool-Tiers` (optional) | Narrow tiers for this request only |

`GET /health` is unauthenticated liveness and reads no credentials.

## Tool tiers

| Tier | Count | Default | Contents |
| --- | --- | --- | --- |
| `read` | 16 | on | List/get contacts, companies, opportunities, opportunity stages, tags, contact tags, tasks, notes, users |
| `write` | 4 | on | Create/update contact, create task, create note |
| `admin` | 6 | **off** | Apply/remove tag (automation fan-out), create/delete tag, delete contact, update user |

Set `KEAP_TOOL_TIERS=read,write,admin` to enable admin. Every admin call also requires `"confirm": true`. A tool outside the enabled tiers behaves like an unknown tool. `X-Conduit-Tool-Tiers` can only **narrow** the configured set.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `KEAP_API_KEY` | none | PAT or SAK (stdio, or HTTP with `AUTH_MODE=env`) |
| `KEAP_BASE_URL` | `https://api.infusionsoft.com` | Local-mock override only with `KEAP_ALLOW_BASE_URL_OVERRIDE=1` (loopback bind, non-production) |
| `KEAP_ALLOW_BASE_URL_OVERRIDE` | unset | `1` enables `KEAP_BASE_URL` mocks; refused in production and when bind is not loopback |
| `KEAP_TOOL_TIERS` | `read,write` | Tiers to expose |
| `MCP_TRANSPORT` | `stdio` | `stdio` or `http` |
| `AUTH_MODE` | `env` | `gateway` takes credentials only from `X-Keap-Api-Key` |
| `CONDUIT_S2S_SECRET` | none | Required for HTTP (≥ 32 chars; placeholders refused) |
| `MCP_HTTP_HOST` / `MCP_HTTP_PORT` | `127.0.0.1` / `8080` | Bind address (image uses `0.0.0.0`) |
| `MCP_ALLOW_INSECURE_DEV` | unset | `1` allows HTTP without S2S, loopback only; refused in production |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |

See [`.env.example`](.env.example).

## Security notes

- **Fail-closed HTTP startup.** Empty/placeholder `CONDUIT_S2S_SECRET` refuses to listen. `AUTH_MODE=env` also refuses missing `KEAP_API_KEY`. `MCP_ALLOW_INSECURE_DEV=1` and `KEAP_ALLOW_BASE_URL_OVERRIDE=1` are refused when `NODE_ENV=production`; override also requires a loopback bind.
- **Request-scoped credentials.** Gateway keys live in `AsyncLocalStorage` for one stateless request; nothing is written to `process.env`. Gateway mode ignores `X-Keap-Base-Url` (always the hosted Keap API) and returns 400 if a non-default/unsafe value is sent.
- **Host allowlist.** Production traffic only goes to `api.infusionsoft.com` / `api.keap.com`. Redirects are never followed.
- **Input handling.** Only declared tool arguments reach handlers. Path segments reject `.`, `..`, `/`, and encoded separators.
- **Output hygiene.** Responses are redacted (including the caller’s API key) before truncation.

## Development

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npm run smoke:stdio
```

## Verifying the image

Release images on `ghcr.io/wyre-ai/keap-mcp` are signed with
[cosign](https://docs.sigstore.dev/cosign/overview/) keyless signing (Sigstore,
GitHub OIDC) by the shared
[release workflow](https://github.com/WYRE-AI/reusable-workflows#verifying-the-image).
Releases published before signing was turned on are not signed.

**cosign v3 or later is required.** Images are signed with cosign v3, which uses
the new Sigstore bundle format; cosign v2 does not find the signature.

Resolve the tag to a digest, then verify the digest:

```bash
IMAGE=ghcr.io/wyre-ai/keap-mcp
DIGEST=$(docker buildx imagetools inspect "$IMAGE:latest" --format '{{json .Manifest.Digest}}' | tr -d '"')

cosign verify "$IMAGE@$DIGEST" \
  --certificate-identity-regexp '^https://github\.com/WYRE-AI/reusable-workflows/\.github/workflows/mcp-server-release\.yml@.+$' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-github-workflow-repository WYRE-AI/keap-mcp \
  --certificate-github-workflow-ref refs/heads/main \
  --certificate-github-workflow-trigger push
```

Deploy by the `@sha256:...` digest, not a tag. Each release's workflow summary
prints the digest and this command with the values filled in.

## License

[Apache-2.0](LICENSE)
