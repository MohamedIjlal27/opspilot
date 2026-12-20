import { resolve } from 'node:path';
import type { NextConfig } from 'next';

// Pin the tracing root to the monorepo so the standalone layout is apps/web/server.js wherever the repo is checked out.
const config: NextConfig = { output: 'standalone', outputFileTracingRoot: resolve(__dirname, '../..') };
export default config;
