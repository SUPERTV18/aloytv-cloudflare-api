const BASES = ["https://aloytv.co", "https://aloytv.me"];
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

async function fetchText(url, referer = url) {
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
        const error = new Error(`HTTP ${response.status} at ${new URL(url).hostname}`);
        error.status = response.status;
        throw error;
      }

      return await response.text();
    } catch (error) {
      lastError = error;
      // A 404 is definitive; retrying the same missing URL cannot help.
      if (error?.status === 404) break;
    }
  }

  throw lastError || new Error("Upstream request failed");
}

function extractServerUrls(pageHtml) {
  const matches =
    pageHtml.match(
      /https?:\\/\\/(?!aloytv\\.(?:co|me)|fonts\\.|api\\.w\\.org|wp-statistics|bvtpk\\.com|tagivi\\.com|static\\.cloudflareinsights)[^\\s"'<>\\\\]+/gi
    ) || [];

  return [...new Set(matches)]
    .map((url) => decodeHtmlEntities(url).replace(/&amp;.*$/, (x) => x))
    .filter((url) =>
      !url.endsWith("aloytv.app/") &&
      !url.endsWith("aloytv.blog/") &&
      !url.endsWith("aloytv.tech/")
    )
    .sort();
}

async function loadServersPage(slug) {
  const paths = [
    `/watch/${encodeURIComponent(slug)}/servers/`,
    `/${encodeURIComponent(slug)}/servers/`,
    `/${encodeURIComponent(slug)}/`,
  ];
  const attempts = [];
  const collected = new Set();

  for (const base of BASES) {
    for (const path of paths) {
      const pageUrl = `${base}${path}`;
      try {
        const html = await fetchText(pageUrl, `${base}/`);
        const urls = extractServerUrls(html);
        for (const item of urls) collected.add(item);
        // Continue through fallbacks if this is a post page without embedded servers.
        if (urls.length) {
          return { servers: [...collected].sort(), source: pageUrl };
        }
        attempts.push(`${pageUrl}: no external server links`);
      } catch (error) {
        attempts.push(`${pageUrl}: ${error?.message || "request failed"}`);
      }
    }
  }

  if (collected.size) return { servers: [...collected].sort(), source: "" };
  const error = new Error("Could not locate a server page. " + attempts.join(" | "));
  error.stage = "servers_page";
  throw error;
}

async function resolveStream(slug) {
  const page = await loadServersPage(slug);
  const servers = page.servers;
  const okLinks = servers.filter((url) => url.includes("ok.ru/videoembed/"));

  for (const okUrl of okLinks) {
    try {
      const okHtml = await fetchText(okUrl, okUrl);
      const match = okHtml.match(/data-options="([^"]+)"/);
      if (!match) continue;

      const decoded = decodeHtmlEntities(match[1]);
      const options = JSON.parse(decoded);
      let metadata = options?.flashvars?.metadata;

      if (typeof metadata === "string") metadata = JSON.parse(metadata);
      if (!metadata || typeof metadata !== "object") continue;

      const mp4 = (Array.isArray(metadata.videos) ? metadata.videos : [])
        .filter((item) => item && item.url)
        .map((item) => ({
          quality: item.name || "mp4",
          url: item.url,
        }));

      const hls = metadata.hlsManifestUrl || "";
      if (mp4.length || hls) {
        return { mode: "direct", hls, mp4, servers, source: page.source };
      }
    } catch {
      // Try the next available OK.ru embed.
    }
  }

  return { mode: "no_direct", hls: "", mp4: [], servers, source: page.source };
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
        supportedDomains: BASES,
      });
    }

    if (url.pathname !== "/api/resolve") {
      return jsonResponse({ mode: "error", error: "Not found" }, 404);
    }

    const slug = (url.searchParams.get("slug") || "").trim();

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
          stage: error?.stage || "resolve",
          error: String(error?.message || "Resolver failed"),
        },
        502
      );
    }
  },
};
