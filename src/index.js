import { randomUUID } from 'node:crypto';

const VERSION = '0.1.0';
const MAX_WAIT_SECONDS = 30;

/** An error answer of the API. */
export class NoCallError extends Error {
  constructor(status, body, retryAfter) {
    const error = body?.error ?? {};
    super(error.message ?? `HTTP ${status}`);
    this.name = 'NoCallError';
    this.status = status;
    this.code = error.code ?? 'http_error';
    this.requestId = error.requestId ?? null;
    this.details = error.details ?? [];
    this.retryAfter = retryAfter;
  }
}

const sleep = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

export class NoCall {
  #apiKey;

  constructor({ apiKey = process.env.NOCALL_API_KEY, baseUrl = 'https://api.nocall.io', timeoutMs = 30_000, maxRetries = 2 } = {}) {
    if (!apiKey) throw new TypeError('Pass apiKey or set NOCALL_API_KEY');
    this.#apiKey = apiKey;
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.timeoutMs = timeoutMs;
    this.maxRetries = maxRetries;
  }

  /** Runs any tool, for example `call('sms-check', { message, country: 'GB' })`. */
  async call(tool, input = {}, { idempotencyKey } = {}) {
    if (!/^[a-z0-9-]+$/.test(tool)) throw new TypeError(`Invalid tool: ${tool}`);
    const { data, meta } = await this.#request('POST', `/v2/${tool}`, input, idempotencyKey);
    return { result: data.result, meta };
  }

  /** Who is calling: risk, reports and verified business of a number. */
  whoCalls(phone, country, options) {
    return this.call('who-calls', country ? { phone, country } : { phone }, options);
  }

  /** Up to 50 numbers in one request. Each item has its own data or error. */
  async bulk(product, inputs, { idempotencyKey } = {}) {
    const { data, meta } = await this.#request('POST', '/v1/data/bulk-lookups', { product, inputs }, idempotencyKey);
    return { result: data, meta };
  }

  /** Credits and key status. Free. */
  async account() {
    const { data, meta } = await this.#request('GET', '/v1/data/account');
    return { result: data, meta };
  }

  async #request(method, path, body, idempotencyKey = randomUUID()) {
    const headers = { Authorization: `Bearer ${this.#apiKey}`, Accept: 'application/json', 'User-Agent': `nocall-nodejs/${VERSION}` };
    // The key stays the same in every retry, so a lookup is never charged twice.
    if (method === 'POST') Object.assign(headers, { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey });
    for (let attempt = 0; ; attempt++) {
      const backoff = 0.5 * 2 ** attempt;
      let response;
      let payload;
      try {
        response = await fetch(this.baseUrl + path, {
          method, headers, redirect: 'error', body: body && JSON.stringify(body), signal: AbortSignal.timeout(this.timeoutMs),
        });
        payload = await response.text();
      } catch (error) {
        if (attempt >= this.maxRetries) throw error;
        await sleep(backoff);
        continue;
      }
      let json = null;
      try { json = JSON.parse(payload); } catch { /* not JSON: reported as http_error */ }
      if (response.ok && json) return json;
      const header = response.headers.get('retry-after');
      const retryAfter = header !== null && /^\d+$/.test(header) ? Number(header) : null;
      const retryable = response.status >= 500 || ((response.status === 409 || response.status === 429) && retryAfter !== null);
      const wait = retryAfter ?? backoff;
      if (!retryable || attempt >= this.maxRetries || wait > MAX_WAIT_SECONDS) throw new NoCallError(response.status, json, retryAfter);
      await sleep(wait);
    }
  }
}
