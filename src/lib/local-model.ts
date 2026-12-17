import http from 'node:http'
import https from 'node:https'
import { Readable } from 'node:stream'

// Local model (Ollama or any OpenAI-compatible server): settings and transport.
// Free to run, but slow on a CPU-only PC, so the timeout is generous.
// Nothing here knows about estimates: the caller passes the prompts and the JSON schema.

export const OLLAMA_DEFAULTS = {
  baseUrl: 'http://localhost:11434/v1',
  model: 'qwen2.5:7b-instruct',
  timeoutMs: 600_000,
}

export type LocalModelConfig = { baseUrl: string; model: string; timeoutMs: number }

export function localModelConfig(env: Record<string, string | undefined>): LocalModelConfig {
  const timeout = Number(env.OLLAMA_TIMEOUT_MS)
  return {
    baseUrl: (env.OLLAMA_BASE_URL?.trim() || OLLAMA_DEFAULTS.baseUrl).replace(/\/+$/, ''),
    model: env.OLLAMA_MODEL?.trim() || OLLAMA_DEFAULTS.model,
    timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : OLLAMA_DEFAULTS.timeoutMs,
  }
}

/**
 * Reads an OpenAI-style chat completion: either one JSON body, or a
 * server-sent event stream of `data: {...}` chunks ending in `data: [DONE]`.
 * Streaming keeps bytes flowing, so a slow CPU-only model does not hit an
 * idle header timeout before the first token.
 */
export async function readChatCompletion(res: Response): Promise<string> {
  const contentType = res.headers.get('content-type') ?? ''
  if (!contentType.includes('text/event-stream')) {
    const body = (await res.json()) as { choices?: { message?: { content?: unknown } }[] }
    const content = body.choices?.[0]?.message?.content
    return typeof content === 'string' ? content : ''
  }
  const raw = await res.text()
  let content = ''
  for (const line of raw.split(/\r?\n/)) {
    const data = line.startsWith('data:') ? line.slice(5).trim() : ''
    if (!data || data === '[DONE]') continue
    const chunk = JSON.parse(data) as { choices?: { delta?: { content?: unknown } }[] }
    const piece = chunk.choices?.[0]?.delta?.content
    if (typeof piece === 'string') content += piece
  }
  return content
}

/**
 * POST with node:http instead of global fetch. Node's fetch gives up when
 * response headers take more than 300 s, and a CPU-only model can spend that
 * long before its first token (found in the local-model evaluation), so only
 * the caller's AbortSignal decides when to stop waiting.
 */
export const postWithoutHeaderTimeout: typeof fetch = (input, init = {}) =>
  new Promise<Response>((resolve, reject) => {
    const url = new URL(String(input))
    const transport = url.protocol === 'https:' ? https : http
    const req = transport.request(
      url,
      {
        method: init.method ?? 'POST',
        headers: init.headers as Record<string, string>,
        signal: init.signal ?? undefined,
      },
      (res) => {
        const headers = new Headers()
        for (const [key, value] of Object.entries(res.headers)) {
          if (typeof value === 'string') headers.set(key, value)
        }
        resolve(
          new Response(Readable.toWeb(res) as ReadableStream, { status: res.statusCode ?? 500, headers }),
        )
      },
    )
    req.on('error', reject)
    req.end(typeof init.body === 'string' ? init.body : undefined)
  })

/** Strip a ```json fence some small models add even in JSON mode. */
export function unfence(content: string): string {
  const match = content.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/)
  return match ? match[1] : content
}

/** The server answered, but not with a 2xx status. */
export class LocalModelHttpError extends Error {
  constructor(public readonly status: number) {
    super(`local model HTTP ${status}`)
    this.name = 'LocalModelHttpError'
  }
}

/**
 * One chat completion constrained to a JSON schema, streamed, at temperature 0.
 * Returns the raw message text; throws LocalModelHttpError on a non-2xx status
 * and whatever the transport throws (timeout, connection refused) otherwise.
 */
export async function requestJsonCompletion(
  config: LocalModelConfig,
  fetchImpl: typeof fetch,
  request: { system: string; user: string; schemaName: string; schema: unknown },
): Promise<string> {
  const res = await fetchImpl(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(config.timeoutMs),
    body: JSON.stringify({
      model: config.model,
      stream: true,
      temperature: 0,
      messages: [
        { role: 'system', content: request.system },
        { role: 'user', content: request.user },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: { name: request.schemaName, strict: true, schema: request.schema },
      },
    }),
  })
  if (!res.ok) throw new LocalModelHttpError(res.status)
  return readChatCompletion(res)
}
