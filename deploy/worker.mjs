// All matching pages, fonts and images use Static Assets directly. Only four
// downloads and unmatched paths reach this module. Never fetch the origin.
function interval(value, size) {
  const match = /^bytes=([0-9]*)-([0-9]*)$/i.exec(value || "");
  if (!match || (!match[1] && !match[2])) return null;
  const left = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const right = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  return [left, right];
}

async function copySlice(body, writable, start, end) {
  const reader = body.getReader();
  const writer = writable.getWriter();
  let offset = 0;
  try {
    while (offset <= end) {
      const { done, value } = await reader.read();
      if (done) throw new Error("Truncated book");
      const next = offset + value.byteLength;
      if (next > start) {
        const chunk = value.subarray(Math.max(0, start - offset), Math.min(value.byteLength, end + 1 - offset));
        if (chunk.byteLength) await writer.write(chunk);
      }
      offset = next;
    }
    await writer.close();
  } catch (error) {
    await writer.abort(error).catch(() => {});
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
    writer.releaseLock();
  }
}

async function serveBook(request, env, ctx, path, file) {
  const { method, headers: input } = request;
  const headers = new Headers({ "Accept-Encoding": "identity" });
  for (const key of ["If-None-Match", "If-Modified-Since"]) {
    if (input.has(key)) headers.set(key, input.get(key));
  }
  const response = await env.ASSETS.fetch(new Request("https://" + env.POLICY.host + path,
    { method, headers, redirect: "manual" }));
  const out = new Headers(response.headers);
  for (const [name, value] of Object.entries(env.POLICY.headers)) out.set(name, value);
  out.set("Accept-Ranges", "bytes");
  out.set("Content-Type", file.mime);
  if (response.status === 304) return new Response(null, { status: 304, headers: out });
  const len = response.headers.get("Content-Length");
  if (response.status !== 200 || (len && Number(len) !== file.size) ||
      (out.has("Content-Encoding") && out.get("Content-Encoding") !== "identity")) {
    await response.body?.cancel();
    return failure(env, 502);
  }
  const range = method === "GET" && interval(input.get("Range"), file.size);
  const validator = input.get("If-Range");
  if (!range || (validator && (validator.startsWith("W/") ||
      (validator !== out.get("ETag") && validator !== out.get("Last-Modified"))))) {
    return new Response(method === "HEAD" ? null : response.body, { headers: out });
  }
  const [start, end] = range;
  out.delete("Content-Length");
  if (start > end || start >= file.size) {
    out.set("Content-Range", "bytes */" + file.size);
    await response.body?.cancel();
    return new Response(null, { status: 416, headers: out });
  }
  out.set("Content-Range", "bytes " + start + "-" + end + "/" + file.size);
  // The runtime derives Content-Length from this stream. Do not allocate a
  // 6.6 MB buffer per browser seek or hold on to unused bytes after 'end'.
  const { readable, writable } = new FixedLengthStream(end - start + 1);
  ctx.waitUntil(copySlice(response.body, writable, start, end));
  return new Response(readable, { status: 206, headers: out });
}

function failure(env, status, method) {
  const headers = new Headers(env.POLICY.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  if (status === 405) headers.set("Allow", "GET, HEAD");
  headers.set("Content-Type", "text/html; charset=utf-8");
  const body = status === 404
    ? '<!doctype html><html lang="zh-Hans"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>404 · 榆浦</title><p>找不到这一页。</p><a href="/#contents">回到目录</a></html>'
    : null;
  return new Response(method === "HEAD" ? null : body, { status, headers });
}

export default {
  async fetch(request, env, ctx) {
    const { method } = request;
    if (method !== "GET" && method !== "HEAD") return failure(env, 405, method);
    const url = new URL(request.url);
    if (url.host !== env.POLICY.host || url.protocol !== "https:") return failure(env, 404, method);
    let path;
    try {
      path = decodeURIComponent(url.pathname).replace(/\/{2,}/g, "/");
    } catch {
      return failure(env, 404, method);
    }
    if (Object.hasOwn(env.POLICY.books, path)) return serveBook(request, env, ctx, path, env.POLICY.books[path]);
    // Static rewrites match the raw URL. Also recognize a percent-encoded
    // extensionless title. Only resolve exact, predeclared aliases on a miss.
    if (Object.hasOwn(env.POLICY.aliases, path)) {
      const asset = "https://" + env.POLICY.host + env.POLICY.aliases[path];
      const headers = new Headers();
      if (request.headers.has("If-None-Match")) headers.set("If-None-Match", request.headers.get("If-None-Match"));
      return env.ASSETS.fetch(new Request(asset, { method, headers, redirect: "manual" }));
    }
    if (path === "/assets") {
      const headers = new Headers(env.POLICY.headers);
      headers.set("Location", "/assets/" + url.search);
      return new Response(null, { status: 301, headers });
    }
    return failure(env, 404, method);
  }
};
