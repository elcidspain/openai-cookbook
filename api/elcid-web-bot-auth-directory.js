import {
  WEB_BOT_AUTH_DIRECTORY_MEDIA_TYPE,
  getWebBotAuthDirectory,
  resolveRequestAuthority,
  signDirectoryHeaders,
} from "../elcid-server/web-bot-auth.js";

export default async function handler(req, res) {
  const method = String(req.method || "GET").toUpperCase();
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
    res.statusCode = 204;
    res.end();
    return;
  }
  if (method !== "GET" && method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD, OPTIONS");
    res.statusCode = 405;
    res.end();
    return;
  }

  const { body, privateJwk } = await getWebBotAuthDirectory();
  const payload = JSON.stringify(body);
  res.setHeader("Content-Type", WEB_BOT_AUTH_DIRECTORY_MEDIA_TYPE);
  res.setHeader("Cache-Control", "public, max-age=300, s-maxage=300");

  if (privateJwk) {
    const authority = resolveRequestAuthority(req.headers || {});
    const signed = signDirectoryHeaders(authority, privateJwk);
    res.setHeader("Signature", signed.signature);
    res.setHeader("Signature-Input", signed.signatureInput);
  }

  res.statusCode = 200;
  if (method === "HEAD") {
    res.end();
    return;
  }
  res.end(payload);
}
