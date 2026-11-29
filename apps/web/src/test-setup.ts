import { webcrypto } from "node:crypto";
// Node 18 has no global Web Crypto; browsers and Node 20+ do.
if (!globalThis.crypto) Object.defineProperty(globalThis, "crypto", { value: webcrypto });
