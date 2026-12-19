export interface NoCallOptions {
  /** Defaults to the NOCALL_API_KEY environment variable. */
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  maxRetries?: number;
}

export interface CallOptions {
  /** 8 to 128 characters. Generated when left out. */
  idempotencyKey?: string;
}

export interface Meta {
  requestId: string;
  unitsCharged?: number;
  usage?: { periodStart: string; unitLimit: number; unitsUsed: number; unitsRemaining: number };
  [key: string]: unknown;
}

export interface NoCallResponse<T = any> {
  result: T;
  meta: Meta;
}

export type BulkProduct = 'phone-lookup' | 'phone-risk' | 'carrier-lookup' | 'reverse-phone-lookup' | 'phone-exposure';

export class NoCallError extends Error {
  status: number;
  code: string;
  requestId: string | null;
  details: unknown[];
  retryAfter: number | null;
}

export class NoCall {
  constructor(options?: NoCallOptions);
  call<T = any>(tool: string, input?: Record<string, unknown>, options?: CallOptions): Promise<NoCallResponse<T>>;
  whoCalls<T = any>(phone: string, country?: string, options?: CallOptions): Promise<NoCallResponse<T>>;
  bulk<T = any>(product: BulkProduct, inputs: { phone: string; country?: string }[], options?: CallOptions): Promise<NoCallResponse<T>>;
  account<T = any>(): Promise<NoCallResponse<T>>;
}
