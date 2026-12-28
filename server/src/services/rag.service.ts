import type { Octokit } from "@octokit/rest";
import { db } from "../lib/prisma.js";
import { getOctokit } from "../github/client.js";
import { getQueueRedisConnection } from "../lib/redis.client.js";
import {
    isSupportedSourceFile,
    parseChangedFilesFromDiff,
    parseChangedSymbolsFromDiff,
    parseFileToCodeChunks,
    type ASTCodeChunk,
} from "../ast/parser.js";

const PINECONE_API_BASE = "https://api.pinecone.io";
const PINECONE_API_VERSION = "2025-04";
const EMBEDDING_MODEL = "llama-text-embed-v2";
const EMBEDDING_DIMENSION = 1024;
const EMBED_BATCH_SIZE = 96;
const UPSERT_BATCH_SIZE = 100;
const MAX_FULL_INDEX_FILES = 150;
const LOCK_TTL_MS = 10 * 60 * 1000;

const SKIP_DIR_SEGMENTS = ["node_modules/", ".git/", "dist/", "build/", ".next/", "coverage/", "generated/prisma/"];

export type RAGJobData = {
    installationId: number;
    owner: string;
    repo: string;
    trigger?: "pr_opened" | "push";
    headSha?: string;
};

export type RelevantCodeMatch = {
    id: string;
    score: number;
    content: string;
    filePath: string;
    nodeType?: string | undefined;
    symbolName?: string | undefined;
    startLine?: number | undefined;
    endLine?: number | undefined;
};

function getPineconeApiKey(): string | null {
    return process.env.PINECONE_API_KEY?.trim() || null;
}

export function isRAGConfigured(): boolean {
    return Boolean(getPineconeApiKey());
}

export function toIndexName(owner: string, repo: string): string {
    return `${owner}-${repo}`
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, "-")
        .slice(0, 45);
}

function pineconeHeaders(): Record<string, string> {
    const apiKey = getPineconeApiKey();
    if (!apiKey) throw new Error("PINECONE_API_KEY is not configured");
    return {
        "Api-Key": apiKey,
        "Content-Type": "application/json",
        "X-Pinecone-API-Version": PINECONE_API_VERSION,
    };
}

type PineconeIndexMeta = { name: string; host: string; status?: { ready?: boolean } };

async function listIndexes(): Promise<PineconeIndexMeta[]> {
    const res = await fetch(`${PINECONE_API_BASE}/indexes`, { headers: pineconeHeaders() });
    if (!res.ok) {
        throw new Error(`Pinecone listIndexes failed (${res.status}): ${await res.text()}`);
    }
    const data = (await res.json()) as { indexes?: PineconeIndexMeta[] };
    return data.indexes ?? [];
}

async function getIndexHost(indexName: string): Promise<string | null> {
    const indexes = await listIndexes();
    return indexes.find((idx) => idx.name === indexName)?.host ?? null;
}

async function ensureIndexHost(indexName: string): Promise<string> {
    const existingHost = await getIndexHost(indexName);
    if (existingHost) return existingHost;

    const createRes = await fetch(`${PINECONE_API_BASE}/indexes`, {
        method: "POST",
        headers: pineconeHeaders(),
        body: JSON.stringify({
            name: indexName,
            dimension: EMBEDDING_DIMENSION,
            metric: "cosine",
            spec: { serverless: { cloud: "aws", region: "us-east-1" } },
        }),
    });

    if (!createRes.ok && createRes.status !== 409) {
        throw new Error(`Pinecone createIndex failed (${createRes.status}): ${await createRes.text()}`);
    }

    // Poll until the serverless index is ready and exposes its host.
    for (let i = 0; i < 30; i++) {
        const indexes = await listIndexes();
        const found = indexes.find((idx) => idx.name === indexName);
        if (found?.host && (found.status?.ready ?? true)) {
            console.log(`Pinecone index "${indexName}" is ready`);
            return found.host;
        }
        await new Promise((r) => setTimeout(r, 2000));
    }

    throw new Error(`Timed out waiting for Pinecone index "${indexName}"`);
}

async function embedTexts(texts: string[], inputType: "passage" | "query"): Promise<number[][]> {
    const res = await fetch(`${PINECONE_API_BASE}/embed`, {
        method: "POST",
        headers: pineconeHeaders(),
        body: JSON.stringify({
            model: EMBEDDING_MODEL,
            inputs: texts.map((text) => ({ text })),
            parameters: { input_type: inputType, truncate: "END" },
        }),
    });

    if (!res.ok) {
        throw new Error(`Pinecone embed failed (${res.status}): ${await res.text()}`);
    }

    const data = (await res.json()) as { data?: { values?: number[] }[] };
    return (data.data ?? []).map((item) => item.values ?? []);
}

async function upsertChunks(host: string, chunks: ASTCodeChunk[]): Promise<number> {
    if (chunks.length === 0) return 0;

    const vectors: {
        id: string;
        values: number[];
        metadata: Record<string, string | number>;
    }[] = [];

    for (let i = 0; i < chunks.length; i += EMBED_BATCH_SIZE) {
        const batch = chunks.slice(i, i + EMBED_BATCH_SIZE);
        const embeddings = await embedTexts(
            batch.map((c) => c.content),
            "passage",
        );

        for (let j = 0; j < batch.length; j++) {
            const chunk = batch[j]!;
            const values = embeddings[j];
            if (!values || values.length === 0) continue;
            vectors.push({
                id: chunk.id,
                values,
                metadata: {
                    content: chunk.content,
                    filePath: chunk.filePath,
                    chunkIndex: chunk.chunkIndex,
                    nodeType: chunk.nodeType,
                    symbolName: chunk.symbolName,
                    startLine: chunk.startLine,
                    endLine: chunk.endLine,
                    imports: JSON.stringify(chunk.imports),
                },
            });
        }
    }

    for (let i = 0; i < vectors.length; i += UPSERT_BATCH_SIZE) {
        const batch = vectors.slice(i, i + UPSERT_BATCH_SIZE);
        const res = await fetch(`https://${host}/vectors/upsert`, {
            method: "POST",
            headers: pineconeHeaders(),
            body: JSON.stringify({ vectors: batch }),
        });
        if (!res.ok) {
            throw new Error(`Pinecone upsert failed (${res.status}): ${await res.text()}`);
        }
    }

    return vectors.length;
}

async function deleteVectorsForFile(host: string, filePath: string): Promise<void> {
    const res = await fetch(`https://${host}/vectors/delete`, {
        method: "POST",
        headers: pineconeHeaders(),
        body: JSON.stringify({ filter: { filePath: { $eq: filePath } } }),
    });
    if (!res.ok) {
        console.warn(`Failed to delete stale vectors for ${filePath} (${res.status})`);
    }
}

async function queryIndex(
    host: string,
    text: string,
    topK: number,
    filter?: Record<string, unknown>,
): Promise<RelevantCodeMatch[]> {
    const [vector] = await embedTexts([text], "query");
    if (!vector || vector.length === 0) return [];

    const res = await fetch(`https://${host}/query`, {
        method: "POST",
        headers: pineconeHeaders(),
        body: JSON.stringify({
            vector,
            topK,
            includeMetadata: true,
            ...(filter ? { filter } : {}),
        }),
    });

    if (!res.ok) {
        throw new Error(`Pinecone query failed (${res.status}): ${await res.text()}`);
    }

    const data = (await res.json()) as {
        matches?: { id?: string; score?: number; metadata?: Record<string, unknown> }[];
    };

    return (data.matches ?? []).map((m) => ({
        id: m.id ?? "",
        score: m.score ?? 0,
        content: String(m.metadata?.content ?? ""),
        filePath: String(m.metadata?.filePath ?? ""),
        nodeType: m.metadata?.nodeType as string | undefined,
        symbolName: m.metadata?.symbolName as string | undefined,
        startLine: m.metadata?.startLine as number | undefined,
        endLine: m.metadata?.endLine as number | undefined,
    }));
}

function dedupeAndScore(
    matches: RelevantCodeMatch[],
    changedFiles: string[],
    changedSymbols: string[],
): RelevantCodeMatch[] {
    const seen = new Set<string>();
    const unique: RelevantCodeMatch[] = [];

    for (const m of [...matches].sort((a, b) => b.score - a.score)) {
        const key = `${m.filePath}::${m.symbolName ?? m.id}`;
        if (seen.has(key)) continue;
        seen.add(key);

        let boost = m.score;
        if (changedFiles.some((f) => m.filePath.endsWith(f) || f.endsWith(m.filePath))) {
            boost += 0.15;
        }
        if (
            m.symbolName &&
            changedSymbols.some(
                (s) => s === m.symbolName || m.symbolName?.includes(s) || s.includes(m.symbolName ?? ""),
            )
        ) {
            boost += 0.2;
        }
        unique.push({ ...m, score: boost });
    }

    return unique.sort((a, b) => b.score - a.score);
}

export async function retrieveContextForDiff(options: {
    diff: string;
    semanticQuery: string;
    indexName: string;
    topK?: number;
}): Promise<RelevantCodeMatch[]> {
    if (!isRAGConfigured()) return [];

    const host = await getIndexHost(options.indexName);
    if (!host) return [];

    const topK = options.topK ?? 8;
    const changedFiles = parseChangedFilesFromDiff(options.diff);
    const changedSymbols = parseChangedSymbolsFromDiff(options.diff);

    const semanticMatches = await queryIndex(host, options.semanticQuery, topK * 2);

    const fileMatches: RelevantCodeMatch[] = [];
    for (const filePath of changedFiles.slice(0, 5)) {
        const matches = await queryIndex(host, `${options.semanticQuery} ${filePath}`, 4, {
            filePath: { $eq: filePath },
        });
        fileMatches.push(...matches);
    }

    const symbolMatches: RelevantCodeMatch[] = [];
    for (const symbol of changedSymbols.slice(0, 5)) {
        const matches = await queryIndex(host, `${options.semanticQuery} ${symbol}`, 3);
        symbolMatches.push(...matches);
    }

    return dedupeAndScore(
        [...semanticMatches, ...fileMatches, ...symbolMatches],
        changedFiles,
        changedSymbols,
    ).slice(0, topK);
}

function shouldIndexPath(filePath: string): boolean {
    if (!isSupportedSourceFile(filePath)) return false;
    return !SKIP_DIR_SEGMENTS.some((seg) => filePath.includes(seg));
}

async function fetchFileContent(
    octokit: Octokit,
    owner: string,
    repo: string,
    filePath: string,
    ref: string,
): Promise<string | null> {
    try {
        const { data } = await octokit.repos.getContent({ owner, repo, path: filePath, ref });
        if (Array.isArray(data) || data.type !== "file" || !("content" in data)) return null;
        return Buffer.from(data.content, "base64").toString("utf-8");
    } catch {
        return null;
    }
}

async function getDefaultBranchHead(
    octokit: Octokit,
    owner: string,
    repo: string,
): Promise<{ branch: string; sha: string }> {
    const { data: repoData } = await octokit.repos.get({ owner, repo });
    const branch = repoData.default_branch;
    const { data: branchData } = await octokit.repos.getBranch({ owner, repo, branch });
    return { branch, sha: branchData.commit.sha };
}

async function runFullIndex(
    octokit: Octokit,
    owner: string,
    repo: string,
    host: string,
    sha: string,
): Promise<void> {
    const { data: tree } = await octokit.rest.git.getTree({
        owner,
        repo,
        tree_sha: sha,
        recursive: "1",
    });

    const paths = (tree.tree ?? [])
        .filter((f) => f.type === "blob" && f.path && shouldIndexPath(f.path))
        .map((f) => f.path!)
        .slice(0, MAX_FULL_INDEX_FILES);

    const chunks: ASTCodeChunk[] = [];
    for (const filePath of paths) {
        const content = await fetchFileContent(octokit, owner, repo, filePath, sha);
        if (content) chunks.push(...parseFileToCodeChunks(filePath, content));
    }

    const upserted = await upsertChunks(host, chunks);
    console.log(`Full RAG index for ${owner}/${repo}: ${paths.length} files → ${upserted} vectors`);
}

async function runIncrementalIndex(
    octokit: Octokit,
    owner: string,
    repo: string,
    host: string,
    baseSha: string,
    headSha: string,
): Promise<void> {
    const { data } = await octokit.repos.compareCommitsWithBasehead({
        owner,
        repo,
        basehead: `${baseSha}...${headSha}`,
    });

    const files = data.files ?? [];
    if (files.length === 0) return;

    const toDelete = new Set<string>();
    const toEmbed: string[] = [];

    for (const f of files) {
        if (f.status === "removed" || f.status === "renamed") {
            toDelete.add(f.previous_filename ?? f.filename);
        }
        if (f.status !== "removed" && shouldIndexPath(f.filename)) {
            toDelete.add(f.filename);
            toEmbed.push(f.filename);
        }
    }

    for (const filePath of toDelete) {
        await deleteVectorsForFile(host, filePath);
    }

    const chunks: ASTCodeChunk[] = [];
    for (const filePath of toEmbed) {
        const content = await fetchFileContent(octokit, owner, repo, filePath, headSha);
        if (content) chunks.push(...parseFileToCodeChunks(filePath, content));
    }

    const upserted = await upsertChunks(host, chunks);
    console.log(
        `Incremental RAG update for ${owner}/${repo}: ${toDelete.size} cleared, ${toEmbed.length} updated → ${upserted} vectors`,
    );
}

async function acquireRepoLock(indexName: string): Promise<string | null> {
    const client = await getQueueRedisConnection();
    const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const ok = await client.set(`rag-lock:${indexName}`, token, {
        condition: "NX",
        expiration: { type: "PX", value: LOCK_TTL_MS },
    });
    return ok ? token : null;
}

async function releaseRepoLock(indexName: string, token: string): Promise<void> {
    const client = await getQueueRedisConnection();
    const current = await client.get(`rag-lock:${indexName}`);
    if (current === token) {
        await client.del(`rag-lock:${indexName}`);
    }
}

export async function runRAGPipeline(data: RAGJobData): Promise<void> {
    if (!isRAGConfigured()) {
        console.log("PINECONE_API_KEY not configured — skipping RAG indexing");
        return;
    }

    const { installationId, owner, repo } = data;
    const trigger = data.trigger ?? "push";
    const indexName = toIndexName(owner, repo);

    const lockToken = await acquireRepoLock(indexName);
    if (!lockToken) {
        console.log(`RAG lock held for "${indexName}" — skipping duplicate trigger`);
        return;
    }

    try {
        const existingHost = await getIndexHost(indexName);
        if (trigger === "pr_opened" && existingHost) {
            console.log(`Index "${indexName}" already exists — skipping PR open rebuild`);
            return;
        }

        const octokit = await getOctokit(installationId);
        const headSha = data.headSha ?? (await getDefaultBranchHead(octokit, owner, repo)).sha;
        const host = existingHost ?? (await ensureIndexHost(indexName));

        const repoRecord = await db.repository.findUnique({
            where: { owner_name: { owner, name: repo } },
            select: { lastIndexedSha: true },
        });

        if (!existingHost || !repoRecord?.lastIndexedSha) {
            await runFullIndex(octokit, owner, repo, host, headSha);
        } else if (repoRecord.lastIndexedSha === headSha) {
            console.log(`RAG index "${indexName}" already up to date at ${headSha.slice(0, 7)}`);
            return;
        } else {
            await runIncrementalIndex(octokit, owner, repo, host, repoRecord.lastIndexedSha, headSha);
        }

        await db.repository.updateMany({
            where: { owner, name: repo },
            data: { lastIndexedSha: headSha, lastIndexedAt: new Date() },
        });
    } finally {
        await releaseRepoLock(indexName, lockToken);
    }
}
