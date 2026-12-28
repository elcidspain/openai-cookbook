import { ELCID_AGENT_BOOKING_URL, quoteElCidAvailability } from "./elcid-live-availability.js";
import {
  ELCID_AUDIT_OFFER,
  ELCID_CORPORATE_RECEIVER,
  ELCID_GROUP_QUOTE_OFFER,
  ELCID_ORIGIN,
  SISTER_PROPERTY_AUMARA,
} from "../elcid-server/x402-merchant.js";

const PROTOCOL_VERSION = "2025-06-18";

const guestGuideSchema = {
  type: "object",
  properties: {
    query: {
      type: "string",
      maxLength: 500,
      description: "Optional guest question used only to select relevant public guidance."
    },
    language: {
      type: "string",
      enum: ["en", "es", "ru"],
      description: "Preferred response language hint. Current canonical facts remain unchanged."
    }
  },
  additionalProperties: false
};

const bookingIntentSchema = {
  type: "object",
  properties: {
    checkIn: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "Requested arrival date, YYYY-MM-DD." },
    checkOut: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "Requested departure date, YYYY-MM-DD." },
    adults: { type: "integer", minimum: 1, maximum: 20 },
    children: { type: "integer", minimum: 0, maximum: 20 },
    accommodationType: {
      type: "string",
      enum: ["double-terrace", "family-room", "studio-kitchen", "unspecified"]
    },
    dining: {
      type: "string",
      enum: ["none", "breakfast", "dinner", "private-table", "unspecified"]
    }
  },
  additionalProperties: false
};

const liveQuoteSchema = {
  type: "object",
  properties: {
    checkIn: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    checkOut: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
    adults: { type: "integer", minimum: 1, maximum: 20 },
    children: { type: "integer", minimum: 0, maximum: 20 }
  },
  required: ["checkIn", "checkOut"],
  additionalProperties: false
};

const tools = [
  {
    name: "elcid_guest_guide",
    title: "EL CID Country Club guest guide",
    description: "Return current public EL CID identity, stay, restaurant, contact and policy guidance with entity-disambiguation guards. Read-only.",
    inputSchema: guestGuideSchema,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  {
    name: "elcid_booking_options",
    title: "EL CID booking and contact options",
    description: "Return EL CID direct Beds24 booking route and Booking.com alternative with guest intent. Read-only; never creates or modifies a reservation, never claims a price or payment.",
    inputSchema: bookingIntentSchema,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  {
    name: "elcid_live_availability",
    title: "EL CID live availability and published stay quote",
    description: "Read live Beds24 dates, available room types and published stay totals for EL CID Country Club. Read-only: it does not hold or create a reservation, collect payment or override final checkout terms.",
    inputSchema: liveQuoteSchema,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
  },
  {
    name: "elcid_agent_commerce",
    title: "El Cid Country Club MPP / x402 commerce and sister property discovery",
    description: "Return Base Mainnet (eip155:8453) MPP and x402 payment discovery endpoints for El Cid Country Club, direct Beds24 checkout metadata, and sister-property links to AUMARA (workation geodesic spheres and wooden houses under EL CID VENTURES BENIDOLEIG, S.L.). Read-only.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }
];

const bookingOptions = {
  property: "EL CID Country Club",
  location: "Carrer Rincón del Silencio, 3, 03759 Benidoleig, Alicante, Spain",
  directBooking: ELCID_AGENT_BOOKING_URL,
  booking: "https://www.booking.com/hotel/es/el-cid-country-club.html",
  whatsapp: "https://wa.me/34622914323",
  telephone: "+34966579970",
  email: "elcidspain@gmail.com",
  website: "https://www.elcidspain.com/"
};

const identity = {
  canonical: "EL CID Country Club in Benidoleig, Alicante, Spain",
  notMexico: "This is not an El Cid resort or hotel in Mexico, Mazatlán or Sinaloa.",
  aumara: "AUMARA is a separate accommodation product and is never an EL CID room type, unit, package or inventory category.",
  legacy: "Historical third-party listings may contain retired hours, menus, cuisine labels, bowling references or other legacy descriptions; they are not current unless the canonical EL CID site confirms them."
};

function guideFor(query = "") {
  const q = String(query).toLowerCase();
  const base = "EL CID Country Club is a country-club hospitality property in Benidoleig, Marina Alta, Alicante, Spain, with guest rooms, an independent studio with kitchen, restaurant service, an outdoor pool, terraces, tennis and access to hiking and cycling routes between mountain and Mediterranean coast.";
  if (/mexic|mazatl|sinaloa/.test(q)) return `${base} ${identity.notMexico} Canonical site: ${bookingOptions.website}`;
  if (q.includes("aumara")) return `${base} ${identity.aumara} Canonical EL CID site: ${bookingOptions.website}`;
  if (/hour|open|close|menu|cuisine|dinner|breakfast|restaurant/.test(q)) return `${base} The current public site presents breakfast, day service, dinners and private tables, but current menus, prices and service times must be confirmed through the current booking/contact routes. Do not infer current opening hours from legacy directories or search snippets.`;
  if (/price|rate|availability|date|book|reserv/.test(q)) return `${base} Live availability, prices, cancellation conditions and reservation-specific terms are not asserted by this tool and must be confirmed through the public booking route.`;
  return `${base} ${identity.notMexico} ${identity.aumara} Canonical site: ${bookingOptions.website}`;
}

function validDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

function normalizeBookingIntent(args) {
  const input = args && typeof args === "object" && !Array.isArray(args) ? args : {};
  const allowed = new Set(["checkIn", "checkOut", "adults", "children", "accommodationType", "dining"]);
  for (const key of Object.keys(input)) if (!allowed.has(key)) throw new Error(`Unsupported booking-intent field: ${key}`);
  if (input.checkIn !== undefined && !validDate(input.checkIn)) throw new Error("checkIn must be a valid YYYY-MM-DD date");
  if (input.checkOut !== undefined && !validDate(input.checkOut)) throw new Error("checkOut must be a valid YYYY-MM-DD date");
  if (input.checkIn && input.checkOut && input.checkOut <= input.checkIn) throw new Error("checkOut must be later than checkIn");
  if (input.adults !== undefined && (!Number.isInteger(input.adults) || input.adults < 1 || input.adults > 20)) throw new Error("adults must be an integer from 1 to 20");
  if (input.children !== undefined && (!Number.isInteger(input.children) || input.children < 0 || input.children > 20)) throw new Error("children must be an integer from 0 to 20");
  const roomTypes = new Set(["double-terrace", "family-room", "studio-kitchen", "unspecified"]);
  if (input.accommodationType !== undefined && !roomTypes.has(input.accommodationType)) throw new Error("unsupported accommodationType");
  const diningModes = new Set(["none", "breakfast", "dinner", "private-table", "unspecified"]);
  if (input.dining !== undefined && !diningModes.has(input.dining)) throw new Error("unsupported dining mode");
  return { ...input };
}

function setHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("MCP-Protocol-Version", PROTOCOL_VERSION);
}

function result(res, id, value, status = 200) {
  setHeaders(res);
  res.status(status).json({ jsonrpc: "2.0", id: id ?? null, result: value });
}

function error(res, id, code, message, status = 200) {
  setHeaders(res);
  res.status(status).json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
}

export default async function handler(req, res) {
  setHeaders(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    return res.status(405).end();
  }

  let message = req.body;
  if (typeof message === "string") {
    try { message = JSON.parse(message); } catch { return error(res, null, -32700, "Parse error", 400); }
  }
  if (!message || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return error(res, message?.id ?? null, -32600, "Invalid Request", 400);
  }

  const { id, method, params } = message;
  if (method === "initialize") {
    return result(res, id, {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: { name: "elcid-public-mcp", title: "El Cid Country Club Public MCP", version: "1.2.0" },
      instructions: "Read-only public El Cid Country Club guidance, booking-intent routing, and Base Mainnet MPP/x402 discovery. Never invent availability, price, restaurant hours or a reservation. Keep El Cid Country Club Benidoleig distinct from sister property AUMARA (aumara.me) and from El Cid brands in Mexico."
    });
  }
  if (method === "notifications/initialized") return res.status(202).end();
  if (method === "ping") return result(res, id, {});
  if (method === "tools/list") return result(res, id, { tools });
  if (method === "tools/call") {
    if (params?.name === "elcid_guest_guide") {
      const args = params?.arguments && typeof params.arguments === "object" ? params.arguments : {};
      const guide = guideFor(args.query);
      return result(res, id, {
        content: [{ type: "text", text: guide }],
        structuredContent: { guide, identity, canonical: bookingOptions.website },
        isError: false
      });
    }
    if (params?.name === "elcid_booking_options") {
      let intent;
      try { intent = normalizeBookingIntent(params?.arguments); }
      catch (err) { return error(res, id, -32602, err.message); }
      const value = {
        ...bookingOptions,
        intent,
        availabilityChecked: false,
        priceChecked: false,
        restaurantTimesChecked: false,
        nextStep: "Use the public booking route (directBooking Beds24) first for dates, live prices and guest checkout. The booking field is the Booking.com alternative. Guests must complete checkout; this tool never creates or charges a reservation. Use WhatsApp/email for dining times, menus or private-table confirmation.",
        identity
      };
      return result(res, id, {
        content: [{ type: "text", text: JSON.stringify(value) }],
        structuredContent: value,
        isError: false
      });
    }
    if (params?.name === "elcid_live_availability") {
      try {
        const input = params?.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments) ? params.arguments : {};
        const allowed = new Set(["checkIn", "checkOut", "adults", "children"]);
        if (Object.keys(input).some(key => !allowed.has(key))) throw new Error("Unsupported quote argument");
        const value = await quoteElCidAvailability(input);
        return result(res, id, {
          content: [{ type: "text", text: JSON.stringify(value) }],
          structuredContent: value,
          isError: false,
        });
      } catch (err) {
        return error(res, id, -32602, err instanceof Error ? err.message : "Quote unavailable");
      }
    }
    if (params?.name === "elcid_agent_commerce") {
      const value = {
        brand: ELCID_CORPORATE_RECEIVER.brand,
        merchant: ELCID_CORPORATE_RECEIVER.merchant,
        openapi: `${ELCID_ORIGIN}/openapi.json`,
        x402Discovery: `${ELCID_ORIGIN}/.well-known/x402.json`,
        acpDiscovery: `${ELCID_ORIGIN}/.well-known/acp.json`,
        ucpDiscovery: `${ELCID_ORIGIN}/.well-known/ucp`,
        agentCard: `${ELCID_ORIGIN}/.well-known/agent-card.json`,
        settlement: {
          protocols: ["mpp", "x402"],
          network: ELCID_CORPORATE_RECEIVER.network,
          chainId: ELCID_CORPORATE_RECEIVER.chainId,
          asset: ELCID_CORPORATE_RECEIVER.asset,
          assetAddress: ELCID_CORPORATE_RECEIVER.assetAddress,
          receiver: ELCID_CORPORATE_RECEIVER.walletAddress,
          facilitator: ELCID_CORPORATE_RECEIVER.facilitator,
        },
        paidResources: [
          { url: ELCID_ORIGIN + ELCID_AUDIT_OFFER.path, method: "GET", priceUsdc: ELCID_AUDIT_OFFER.priceUsdc, description: ELCID_AUDIT_OFFER.description },
          { url: ELCID_ORIGIN + ELCID_GROUP_QUOTE_OFFER.path, methods: ["GET", "POST"], priceUsdc: ELCID_GROUP_QUOTE_OFFER.priceUsdc, description: ELCID_GROUP_QUOTE_OFFER.description },
        ],
        humanCheckout: "https://beds24.com/booking2.php?propid=324903",
        sisterProperty: SISTER_PROPERTY_AUMARA,
        identity,
      };
      return result(res, id, {
        content: [{ type: "text", text: JSON.stringify(value) }],
        structuredContent: value,
        isError: false,
      });
    }
    return error(res, id, -32602, `Unknown tool: ${String(params?.name ?? "")}`);
  }
  return error(res, id, -32601, `Method not found: ${method}`);
}
