import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";

const DIST_DIR = resolve(process.cwd(), "dist");
const PORT = Number(process.env.PORT || 3000);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};

function sendFile(res, filePath, isHead) {
  const ext = extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  const isImmutable = filePath.includes("/assets/");
  const isNoStore =
    filePath.endsWith("/config.js") ||
    filePath.endsWith("/index.html") ||
    filePath.endsWith("/sw.js");
  const cacheControl = isNoStore
    ? "no-store, no-cache, must-revalidate"
    : isImmutable
      ? "public, max-age=31536000, immutable"
      : "public, max-age=3600";

  const stat = statSync(filePath);
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    "Content-Type": contentType,
    "Content-Length": stat.size,
    "Cache-Control": cacheControl,
  });

  if (isHead) {
    res.end();
    return;
  }
  createReadStream(filePath).pipe(res);
}

const server = createServer((req, res) => {
  const method = req.method || "GET";
  if (method !== "GET" && method !== "HEAD") {
    res.writeHead(405, { ...SECURITY_HEADERS, "Content-Type": "text/plain" });
    res.end("Method Not Allowed");
    return;
  }

  const urlPath = new URL(req.url || "/", `http://localhost:${PORT}`).pathname;

  if (urlPath === "/health") {
    const body = JSON.stringify({ status: "ok", service: "atomic-crm" });
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(method === "HEAD" ? undefined : body);
    return;
  }

  const safeRelPath = normalize(
    urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, ""),
  );
  if (safeRelPath.startsWith("..")) {
    res.writeHead(400, { ...SECURITY_HEADERS, "Content-Type": "text/plain" });
    res.end("Bad Request");
    return;
  }

  const candidate = join(DIST_DIR, safeRelPath);
  if (
    candidate.startsWith(DIST_DIR) &&
    existsSync(candidate) &&
    statSync(candidate).isFile()
  ) {
    sendFile(res, candidate, method === "HEAD");
    return;
  }

  // Missing static assets return 404 instead of index.html
  if (extname(safeRelPath)) {
    res.writeHead(404, { ...SECURITY_HEADERS, "Content-Type": "text/plain" });
    res.end("Not Found");
    return;
  }

  const indexFile = join(DIST_DIR, "index.html");
  if (!existsSync(indexFile)) {
    res.writeHead(500, { ...SECURITY_HEADERS, "Content-Type": "text/plain" });
    res.end("dist/index.html missing");
    return;
  }
  sendFile(res, indexFile, method === "HEAD");
});

server.listen(PORT, "0.0.0.0", () => {
  // eslint-disable-next-line no-console
  console.log(`AtomicCRM server listening on http://0.0.0.0:${PORT}`);
});
