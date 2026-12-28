import { createClient, type RedisClientType } from "redis";

function getQueueRedisUrl(): string {
    return process.env.REDIS_QUEUE_URL ?? process.env.REDIS_URL ?? "redis://localhost:6379";
}

function getCacheRedisUrl(): string {
    return process.env.REDIS_CACHE_URL ?? process.env.REDIS_URL ?? "redis://localhost:6379";
}

let queueClient: RedisClientType | null = null;
let cacheClient: RedisClientType | null = null;

export async function getQueueRedisConnection(): Promise<RedisClientType> {
    if (!queueClient) {
        queueClient = createClient({ url: getQueueRedisUrl() }) as RedisClientType;

        queueClient.on("error", (err: Error) => {
            console.error("Redis queue error:", err);
        });

        await queueClient.connect();
        console.log("Redis queue connected");
    }

    return queueClient;
}

export async function getCacheRedisConnection(): Promise<RedisClientType> {
    if (!cacheClient) {
        cacheClient = createClient({ url: getCacheRedisUrl() }) as RedisClientType;

        cacheClient.on("error", (err: Error) => {
            console.error("Redis cache error:", err);
        });

        await cacheClient.connect();
        console.log("Redis cache connected");
    }

    return cacheClient;
}

export async function createQueueWorkerClient(): Promise<RedisClientType> {
    const client = createClient({ url: getQueueRedisUrl() }) as RedisClientType;
    client.on("error", (err: Error) => {
        console.error("Redis queue worker error:", err);
    });
    await client.connect();
    return client;
}
