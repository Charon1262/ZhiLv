import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ErrorCode } from '@zhilv/contracts';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/**
 * DeepSeek 客户端（OpenAI 兼容协议）。
 * 未配置 API Key 时明确报「未配置」，不伪造结果。
 */
@Injectable()
export class DeepseekClient {
  private readonly logger = new Logger(DeepseekClient.name);
  private readonly apiKey: string;
  private readonly baseUrl: string;
  readonly model: string;

  constructor(config: ConfigService) {
    this.apiKey = config.get<string>('DEEPSEEK_API_KEY') ?? '';
    this.baseUrl = config.get<string>('DEEPSEEK_BASE_URL') ?? 'https://api.deepseek.com';
    this.model = config.get<string>('DEEPSEEK_MODEL') ?? 'deepseek-chat';
  }

  get configured(): boolean {
    return this.apiKey.trim().length > 0;
  }

  /**
   * 需要结构化 JSON 的调用。
   * 失败重试一次；仍失败则抛出可读错误，交由上层转成 503。
   * maxTokens 按调用方需要覆盖（攻略解析要一次吐出整篇点位，默认 1200 不够）。
   */
  async chatJson<T>(
    messages: ChatMessage[],
    parse: (raw: unknown) => T,
    options: { maxTokens?: number } = {},
  ): Promise<T> {
    if (!this.configured) {
      throw new ServiceUnavailableException({
        code: ErrorCode.InternalError,
        message: 'AI 服务未配置（缺少 DEEPSEEK_API_KEY），请先配置后再使用',
      });
    }

    let lastError = '';
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const raw = await this.request(messages, options.maxTokens ?? 1200);
        return parse(raw);
      } catch (error) {
        lastError = (error as Error).message;
        this.logger.warn(`DeepSeek 调用失败（第 ${attempt + 1} 次）：${lastError}`);
        if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 600));
      }
    }

    throw new ServiceUnavailableException({
      code: ErrorCode.InternalError,
      message: `AI 服务暂时不可用：${lastError}`,
    });
  }

  private async request(messages: ChatMessage[], maxTokens: number): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25_000);
    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          messages,
          temperature: 0.2,
          max_tokens: maxTokens,
          response_format: { type: 'json_object' },
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text();
        throw new Error(`HTTP ${response.status} ${text.slice(0, 200)}`);
      }

      const body = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = body.choices?.[0]?.message?.content;
      if (!content) throw new Error('模型返回为空');

      return parseJsonLoose(content);
    } finally {
      clearTimeout(timer);
    }
  }
}

/** 模型偶尔会包 ```json 围栏，这里做一次容错剥离 */
export function parseJsonLoose(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  const candidate = fenced ? fenced[1] : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error('模型返回的不是合法 JSON');
  }
}
