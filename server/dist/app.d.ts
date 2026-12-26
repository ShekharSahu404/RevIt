import { type Request } from "express";
export type RawBodyRequest = Request & {
    rawBody?: Buffer;
};
declare const app: import("express-serve-static-core").Express;
export default app;
//# sourceMappingURL=app.d.ts.map