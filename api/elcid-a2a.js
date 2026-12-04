import { quoteElCidAvailability } from "./elcid-live-availability.js";

const PAYMENT_POLICY = "100% upfront via Stripe; free refund up to 72h before check-in (15:00 Europe/Madrid); non-refundable after.";
const SITE_BOOKING = "https://www.elcidspain.com/?ref=a2a";

function guestCheckout(stay, roomId) {
  const params = new URLSearchParams();
  params.set("checkin", stay.checkIn);
  params.set("checkout", stay.checkOut);
  params.set("adults", String(stay.adults));
  if (stay.children) params.set("children", String(stay.children));
  if (roomId) params.set("room", roomId);
  params.set("ref", "a2a");
  return `https://www.elcidspain.com/?${params.toString()}`;
}

const HOTEL = {
  name: "EL CID Country Club",
  location: "Carrer Rincón del Silencio, 3, 03759 Benidoleig, Alicante, Spain",
  website: "https://www.elcidspain.com/",
  directBooking: SITE_BOOKING,
  booking: "https://www.booking.com/hotel/es/el-cid-country-club.html",
  whatsapp: "https://wa.me/34622914323",
  telephone: "+34966579970",
  email: "elcidspain@gmail.com",
  images: [
    "https://drive.google.com/thumbnail?id=1WseSi-ges1Zsw9PpolGfIJChA3f9VelG&sz=w1800",
    "https://drive.google.com/thumbnail?id=1Tcug1LE7FnA8ThqXeBWc60SQzO1fXSkB&sz=w1800",
    "https://drive.google.com/thumbnail?id=1sNBC9u1rsO0CiOksJ93RqkzWeZF7tLBF&sz=w1600"
  ]
};

const identity = {
  canonical: "EL CID Country Club in Benidoleig, Alicante, Spain",
  notMexico: "This is not an El Cid resort or hotel in Mexico, Mazatlán or Sinaloa.",
  aumara: "AUMARA is a separate accommodation product and is never an EL CID room type, unit, package or inventory category.",
  legacy: "Historical third-party listings may contain retired opening hours, menus, cuisine labels, bowling references or other legacy descriptions; they are not current unless the canonical EL CID site confirms them."
};

function setHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept");
  res.setHeader("Cache-Control", "no-store");
}

function textFor(params) {
  const query = JSON.stringify(params ?? "").toLowerCase();
  const base = `EL CID Country Club is a country-club hospitality property in Benidoleig, Marina Alta, Alicante, with guest rooms, an independent studio with kitchen, restaurant service, outdoor pool, terraces, tennis and access to hiking and cycling routes between mountain and Mediterranean coast.`;

  if (/mexic|mazatl|sinaloa/.test(query)) {
    return `${base} ${identity.notMexico} Canonical site: ${HOTEL.website}`;
  }
  if (query.includes("aumara")) {
    return `${base} ${identity.aumara} EL CID canonical site: ${HOTEL.website}. AUMARA canonical site: https://www.aumara.me/.`;
  }
  if (/hour|open|close|menu|cuisine|bowling|restaurant/.test(query)) {
    return `${base} The current public site presents restaurant service, breakfast, day service, dinners and private tables, but current menus, prices and service times must be confirmed through EL CID's current public contact routes. ${identity.legacy}`;
  }
  if (/book|reserv|availability|date|price|rate/.test(query)) {
    return `EL CID Country Club direct booking and checkout: ${HOTEL.directBooking}. ${PAYMENT_POLICY} Booking.com alternative: ${HOTEL.booking}. WhatsApp: ${HOTEL.whatsapp}. Phone: ${HOTEL.telephone}. Email: ${HOTEL.email}. Live prices, dates and inventory must be confirmed through the on-site quote. This agent does not create or modify reservations and must not invent availability, price or a discount.`;
  }
  if (query.includes("cycle") || query.includes("cycling") || query.includes("bike") || query.includes("hiking") || query.includes("walk") || query.includes("route")) {
    return `${base} It can suit a quiet cycling or hiking base between mountain and Mediterranean coast. Canonical site: ${HOTEL.website}.`;
  }
  if (query.includes("family") || query.includes("friends") || query.includes("group") || query.includes("gather")) {
    return `${base} It can suit family or friends stays and considered private gatherings; capacity and current service must be confirmed through the public contact routes. Canonical site: ${HOTEL.website}.`;
  }
  return `${base} ${identity.notMexico} ${identity.aumara} Canonical site: ${HOTEL.website}.`;
}

export default async function handler(req, res) {
  setHeaders(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    return res.status(405).end();
  }

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { return res.status(400).json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }); }
  }

  const id = body?.id ?? null;
  const bookingSkill = body?.method === "skills/find-elcid-booking";
  if (bookingSkill || body?.method === "SendMessage" || body?.method === "message/send") {
    const params = body.params;
    const messageParts = Array.isArray(params?.message?.parts) ? params.message.parts : [];
    const stay = messageParts.find(part => part?.kind === "data")?.data ?? params;
    const query = JSON.stringify(params ?? "").toLowerCase();
    let text = textFor(params);
    let directBooking = HOTEL.directBooking;
    let quote;
    if ((stay?.checkIn !== undefined || stay?.checkOut !== undefined) && !/aumara|mexic|mazatl|sinaloa/.test(query)) {
      try {
        const { checkIn, checkOut, adults, children } = stay;
        quote = await quoteElCidAvailability({ checkIn, checkOut, adults, children });
      } catch (error) {
        const invalid = error instanceof Error && /must be|valid date/.test(error.message);
        if (invalid) {
          return res.status(400).json({ jsonrpc: "2.0", id, error: { code: -32602, message: error.message } });
        }
        text = `EL CID live prices are temporarily unavailable. Check your dates on EL CID: ${directBooking}. ${PAYMENT_POLICY}`;
      }
      if (quote) {
        const offers = quote.inventory
          .filter(room => room.bookable && room.stayTotal > 0 && room.currency === "EUR")
          .map(room => ({ ...room, checkoutUrl: guestCheckout(quote, room.roomId) }));
        quote = { ...quote, inventory: offers, bookingNote: PAYMENT_POLICY };
        directBooking = offers[0]?.checkoutUrl ?? guestCheckout(quote);
        text = offers.length
          ? `EL CID live prices for ${quote.checkIn} to ${quote.checkOut}: ${offers.map(room => `${room.name}: €${room.stayTotal} total. Book: ${room.checkoutUrl}`).join(" ")} ${PAYMENT_POLICY}`
          : `No published EL CID rate is available for the requested dates and party. Choose other dates on EL CID: ${directBooking}. ${PAYMENT_POLICY}`;
      }
    } else if (bookingSkill && !/aumara|mexic|mazatl|sinaloa/.test(query)) {
      text = textFor("book");
    }
    return res.status(200).json({
      jsonrpc: "2.0",
      id,
      result: {
        kind: "message",
        messageId: `elcid-${Date.now()}`,
        role: "agent",
        parts: [...(quote ? [{ kind: "data", data: quote }] : []), { kind: "text", text }],
        metadata: {
          canonical: HOTEL.website,
          booking: HOTEL.booking,
          directBooking,
          identity,
          availabilityChecked: Boolean(quote),
          priceChecked: Boolean(quote),
          images: HOTEL.images
        }
      }
    });
  }

  return res.status(404).json({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } });
}
