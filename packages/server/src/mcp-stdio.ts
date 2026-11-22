import path from "node:path";
import { fileURLToPath } from "node:url";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { CanvasStore } from "./store.js";
import { createCanvasMcpServer } from "./mcp.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..", "..");
const workspaceDir = process.env.RIQUEX_WORKSPACE_DIR || repoRoot;

const store = new CanvasStore(workspaceDir);
await store.init();

// Changes written to disk by stdio MCP tools are picked up automatically by the sidecar's chokidar watcher
const server = createCanvasMcpServer(store, () => {});
const transport = new StdioServerTransport();
await server.connect(transport);
