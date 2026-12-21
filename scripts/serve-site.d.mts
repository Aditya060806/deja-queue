// Types for the preview server, so the TypeScript browser check can import it.
import type { Server } from 'node:http';

export function createSiteServer(dir: string): Server;
