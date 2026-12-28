import { createChatProvider, type AIKeyConfig } from "./provider/index.js";
import { parseAIResponse } from "./review.js";

export type DeploymentLogAnalysis = {
    cause: string;
    file: string | null;
    line: number | null;
    fix: string;
};

export type GeneratedFileFix = {
    fixedContent: string;
    explanation: string;
};

export async function analyzeDeploymentLogs(
    logs: string,
    provider: string,
    key: AIKeyConfig,
): Promise<DeploymentLogAnalysis | null> {
    const client = createChatProvider(key.provider, key.apiKey);
    const res = await client.complete({
        model: key.model,
        maxTokens: 2048,
        temperature: 0,
        disableReasoning: true,
        system: `You are a senior DevOps engineer analyzing CI/CD failure logs from ${provider}.
Identify the root cause and return ONLY valid JSON in this exact format:
{
  "cause": "concise explanation of why the workflow failed",
  "file": "path to the failing file if identifiable, otherwise null",
  "line": 12,
  "fix": "specific actionable fix to resolve the failure"
}
No markdown or text outside the JSON.`,
        messages: [{ role: "user", content: `Here are the logs:\n\n${logs}` }],
    });

    const parsed = parseAIResponse(res.text) as Partial<DeploymentLogAnalysis> | null;
    if (!parsed?.cause || !parsed?.fix) return null;

    return {
        cause: String(parsed.cause),
        file: parsed.file ? String(parsed.file) : null,
        line: typeof parsed.line === "number" ? parsed.line : null,
        fix: String(parsed.fix),
    };
}

export async function generateFileFix(
    fileContent: string,
    cause: string,
    fix: string,
    fileName: string,
    key: AIKeyConfig,
): Promise<GeneratedFileFix | null> {
    const client = createChatProvider(key.provider, key.apiKey);
    const res = await client.complete({
        model: key.model,
        maxTokens: 8192,
        temperature: 0,
        disableReasoning: true,
        system: `You are a senior software engineer. Apply the requested fix to the given file and return the complete updated file content.
Return ONLY valid JSON in this exact format:
{
  "fixedContent": "complete corrected file content",
  "explanation": "one short sentence describing what changed"
}
No markdown or text outside the JSON.`,
        messages: [
            {
                role: "user",
                content: `File: ${fileName}\n\nProblem/Cause: ${cause}\n\nFix to apply: ${fix}\n\nCurrent file content:\n${fileContent}`,
            },
        ],
    });

    const parsed = parseAIResponse(res.text) as Partial<GeneratedFileFix> | null;
    if (!parsed?.fixedContent) return null;

    return {
        fixedContent: String(parsed.fixedContent),
        explanation: String(parsed.explanation ?? "Applied AI-suggested fix"),
    };
}
