const BASE = "https://aloytv.co";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
    },
  });
}

function decodeHtmlEntities(value) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

async function fetchText(url, referer = `${BASE}/`) {
  let lastError;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, {
        method: "GET",
        headers: {
          "User-Agent": UA,
          "Referer": referer,
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        redirect: "follow",
        signal: AbortSignal.timeout(20000),
      });

      if (!response.ok) {
        throw new Error(`Upstream HTTP ${response.status}`);
      }

      return await response.text();
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || new Error("Upstream request failed");
}

function extractServerUrls(pageHtml) {
  const matches =
    pageHtml.match(
      /https?:\/\/(?!aloytv\.co|fonts\.|api\.w\.org|wp-statistics|bvtpk\.com|tagivi\.com|static\.cloudflareinsights)[^\s"'<>\\]+/gi
    ) || [];

  return [...new Set(matches)]
    .filter(
      (url) =>
        !url.endsWith("aloytv.app/") &&
        !url.endsWith("aloytv.blog/") &&
        !url.endsWith("aloytv.tech/")
    )
    .sort();
}

async function resolveStream(slug) {
  const serversUrl = `${BASE}/watch/${encodeURIComponent(slug)}/servers/`;
  const pageHtml = await fetchText(serversUrl, `${BASE}/${encodeURIComponent(slug)}/`);
  const servers = extractServerUrls(pageHtml);
  const okLinks = servers.filter((url) => url.includes("ok.ru/videoembed/"));

  for (const okUrl of okLinks) {
    try {
      const okHtml = await fetchText(okUrl, okUrl);
      const match = okHtml.match(/data-options="([^"]+)"/);

      if (!match) continue;

      const decoded = decodeHtmlEntities(match[1]);
      const options = JSON.parse(decoded);
      let metadata = options?.flashvars?.metadata;

      if (typeof metadata === "string") {
        metadata = JSON.parse(metadata);
      }

      if (!metadata || typeof metadata !== "object") continue;

      const mp4 = (Array.isArray(metadata.videos) ? metadata.videos : [])
        .filter((item) => item && item.url)
        .map((item) => ({
          quality: item.name || "mp4",
          url: item.url,
        }));

      const hls = metadata.hlsManifestUrl || "";

      if (mp4.length || hls) {
        return { mode: "direct", hls, mp4, servers };
      }
    } catch {
      // Continue to the next available OK.ru embed.
    }
  }

  return { mode: "no_direct", hls: "", mp4: [], servers };
}

export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (request.method !== "GET") {
      return jsonResponse({ mode: "error", error: "Method not allowed" }, 405);
    }

    if (url.pathname === "/") {
      return jsonResponse({
        service: "AloyTV Resolver API",
        status: "online",
        endpoint: "/api/resolve?slug=POST_SLUG",
      });
    }

    if (url.pathname !== "/api/resolve") {
      return jsonResponse({ mode: "error", error: "Not found" }, 404);
    }

    const slug = (url.searchParams.get("slug") || "").trim();

    // Accept WordPress-style post slugs only; reject URLs and path fragments.
    if (!slug || slug.length > 180 || !/^[a-zA-Z0-9_-]+$/.test(slug)) {
      return jsonResponse(
        { mode: "error", error: "Invalid or missing slug" },
        400
      );
    }

    try {
      const result = await resolveStream(slug);
      return jsonResponse(result);
    } catch (error) {
      return jsonResponse(
        {
          mode: "error",
          error: String(error?.message || "Resolver failed"),
        },
        502
      );
    }
  },
};
