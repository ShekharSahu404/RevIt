import crypto from "crypto";
export function verifySignature(req, secret) {
    const signature = req.headers["x-hub-signature-256"];
    if (!signature || typeof signature !== "string" || !secret || !req.rawBody) {
        return false;
    }
    const hmac = crypto.createHmac("sha256", secret);
    const digest = "sha256=" + hmac.update(req.rawBody).digest("hex");
    const sigBuffer = Buffer.from(signature);
    const digestBuffer = Buffer.from(digest);
    if (sigBuffer.length !== digestBuffer.length) {
        return false;
    }
    return crypto.timingSafeEqual(sigBuffer, digestBuffer);
}
//# sourceMappingURL=verifySignature.js.map