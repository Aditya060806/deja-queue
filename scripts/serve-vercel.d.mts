// Types for the local Build Output server, so the TypeScript tests can import it.
import type { Server } from 'node:http';
export function createVercelServer(outDir: string): Server;
