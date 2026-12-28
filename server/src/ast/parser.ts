export type ASTNodeType =
    | "function"
    | "class"
    | "interface"
    | "type"
    | "import"
    | "export"
    | "variable"
    | "struct"
    | "enum"
    | "file";

export type ASTCodeChunk = {
    id: string;
    content: string;
    filePath: string;
    chunkIndex: number;
    nodeType: ASTNodeType;
    symbolName: string;
    startLine: number;
    endLine: number;
    imports: string[];
};

const SUPPORTED_EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".py", ".go", ".rs", ".java", ".rb"]);

export function isSupportedSourceFile(filePath: string): boolean {
    const dot = filePath.lastIndexOf(".");
    if (dot === -1) return false;
    return SUPPORTED_EXTS.has(filePath.slice(dot).toLowerCase());
}

const DECL_PATTERNS: { re: RegExp; nodeType: ASTNodeType }[] = [
    { re: /^(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/, nodeType: "function" },
    { re: /^(?:export\s+(?:default\s+)?)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/, nodeType: "class" },
    { re: /^(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)/, nodeType: "interface" },
    { re: /^(?:export\s+)?type\s+([A-Za-z_$][\w$]*)\s*=/, nodeType: "type" },
    { re: /^(?:export\s+)?enum\s+([A-Za-z_$][\w$]*)/, nodeType: "enum" },
    { re: /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/, nodeType: "variable" },
    { re: /^(?:async\s+)?def\s+([A-Za-z_][\w]*)\s*\(/, nodeType: "function" },
    { re: /^class\s+([A-Za-z_][\w]*)/, nodeType: "class" },
    { re: /^func\s+(?:\([^)]*\)\s*)?([A-Za-z_][\w]*)\s*\(/, nodeType: "function" },
    { re: /^type\s+([A-Za-z_][\w]*)\s+struct/, nodeType: "struct" },
    { re: /^(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_][\w]*)/, nodeType: "function" },
    { re: /^(?:pub\s+)?struct\s+([A-Za-z_][\w]*)/, nodeType: "struct" },
    { re: /^(?:pub\s+)?enum\s+([A-Za-z_][\w]*)/, nodeType: "enum" },
];

function extractImports(lines: string[]): string[] {
    const imports: string[] = [];
    for (const line of lines) {
        const trimmed = line.trim();
        if (
            trimmed.startsWith("import ") ||
            trimmed.startsWith("from ") ||
            trimmed.startsWith("use ") ||
            trimmed.startsWith("require(")
        ) {
            imports.push(trimmed.slice(0, 140));
        }
        if (imports.length >= 10) break;
    }
    return imports;
}

function formatChunkForEmbedding(chunk: Omit<ASTCodeChunk, "id" | "chunkIndex">): string {
    const header = [
        `// File: ${chunk.filePath}`,
        `// Symbol: ${chunk.symbolName} (${chunk.nodeType})`,
        `// Lines: ${chunk.startLine}-${chunk.endLine}`,
    ];
    if (chunk.imports.length > 0) {
        header.push(`// Imports: ${chunk.imports.slice(0, 8).join(", ")}`);
    }
    return `${header.join("\n")}\n${chunk.content}`;
}

const FALLBACK_CHUNK_SIZE = 800;
const FALLBACK_OVERLAP = 100;

function fallbackChunks(filePath: string, content: string, imports: string[]): ASTCodeChunk[] {
    const chunks: ASTCodeChunk[] = [];
    let i = 0;
    let chunkIndex = 0;

    while (i < content.length) {
        const slice = content.slice(i, i + FALLBACK_CHUNK_SIZE);
        const startLine = content.slice(0, i).split("\n").length;
        const endLine = startLine + slice.split("\n").length - 1;
        const base = {
            content: slice,
            filePath,
            nodeType: "file" as const,
            symbolName: `chunk-${chunkIndex}`,
            startLine,
            endLine,
            imports,
        };
        chunks.push({
            ...base,
            id: `${filePath}::file::chunk-${chunkIndex}::${chunkIndex}`,
            chunkIndex,
            content: formatChunkForEmbedding(base),
        });
        i += FALLBACK_CHUNK_SIZE - FALLBACK_OVERLAP;
        chunkIndex++;
    }

    return chunks;
}

export function parseFileToCodeChunks(filePath: string, content: string): ASTCodeChunk[] {
    const lines = content.split("\n");
    const imports = extractImports(lines);

    type Boundary = { lineIdx: number; symbolName: string; nodeType: ASTNodeType };
    const boundaries: Boundary[] = [];

    for (let i = 0; i < lines.length; i++) {
        const rawLine = lines[i] ?? "";
        // Only treat unindented/top-level lines as semantic chunk boundaries.
        if (rawLine.startsWith(" ") || rawLine.startsWith("\t")) continue;
        const trimmed = rawLine.trim();
        if (!trimmed) continue;

        for (const { re, nodeType } of DECL_PATTERNS) {
            const match = trimmed.match(re);
            if (match?.[1]) {
                boundaries.push({ lineIdx: i, symbolName: match[1], nodeType });
                break;
            }
        }
    }

    if (boundaries.length === 0) {
        return fallbackChunks(filePath, content, imports);
    }

    const chunks: ASTCodeChunk[] = [];
    for (let b = 0; b < boundaries.length; b++) {
        const current = boundaries[b]!;
        const nextLineIdx = boundaries[b + 1]?.lineIdx ?? lines.length;
        const slice = lines.slice(current.lineIdx, nextLineIdx).join("\n").trim();
        if (!slice) continue;

        const base = {
            content: slice.slice(0, 3000),
            filePath,
            nodeType: current.nodeType,
            symbolName: current.symbolName,
            startLine: current.lineIdx + 1,
            endLine: nextLineIdx,
            imports,
        };
        chunks.push({
            ...base,
            id: `${filePath}::${base.nodeType}::${base.symbolName}::${chunks.length}`,
            chunkIndex: chunks.length,
            content: formatChunkForEmbedding(base),
        });
    }

    return chunks.length > 0 ? chunks : fallbackChunks(filePath, content, imports);
}

export function parseChangedFilesFromDiff(diff: string): string[] {
    const files = new Set<string>();
    for (const line of diff.split("\n")) {
        if (line.startsWith("+++ b/")) {
            const p = line.slice(6).trim();
            if (p && p !== "/dev/null") files.add(p);
        } else if (line.startsWith("--- a/")) {
            const p = line.slice(6).trim();
            if (p && p !== "/dev/null") files.add(p);
        }
    }
    return [...files];
}

export function parseChangedSymbolsFromDiff(diff: string): string[] {
    const symbols = new Set<string>();
    const pattern =
        /(?:function|class|const|let|var|async\s+function|def|func|type|interface|struct|enum)\s+([A-Za-z_$][\w$]*)/g;

    for (const line of diff.split("\n")) {
        if (!line.startsWith("+") || line.startsWith("+++")) continue;
        const added = line.slice(1);
        let match: RegExpExecArray | null;
        while ((match = pattern.exec(added)) !== null) {
            if (match[1]) symbols.add(match[1]);
        }
    }
    return [...symbols];
}
