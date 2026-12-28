import type { ChatCompletionParams, ChatCompletionResult, ChatProvider } from "./types.js";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

export class AnthropicProvider implements ChatProvider {
    constructor(private apiKey: string) {}

    async complete(params: ChatCompletionParams): Promise<ChatCompletionResult> {
        const res = await fetch(ANTHROPIC_URL, {
            method: "POST",
            headers: {
                "x-api-key": this.apiKey,
                "anthropic-version": ANTHROPIC_VERSION,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                model: params.model,
                max_tokens: params.maxTokens,
                temperature: params.temperature,
                ...(params.system ? { system: params.system } : {}),
                messages: params.messages,
            }),
        });

        if (!res.ok) {
            const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
            const message = body?.error?.message || `Anthropic request failed with status ${res.status}`;
            const err = new Error(message) as Error & { status?: number };
            err.status = res.status;
            throw err;
        }

        const data = (await res.json()) as {
            content?: { type?: string; text?: string }[];
            stop_reason?: string | null;
            usage?: { input_tokens?: number; output_tokens?: number };
        };

        const textBlock = data.content?.find((b) => b.type === "text");
        return {
            text: textBlock?.text ?? "",
            stopReason: data.stop_reason ?? null,
            usage: {
                inputTokens: data.usage?.input_tokens ?? 0,
                outputTokens: data.usage?.output_tokens ?? 0,
            },
        };
    }
}
