import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const engine = "https://www.aumara.me/direct-booking/el-cid";
const legacyCheckout = "https://beds24.com/booking2.php?propid=324903";
const bookingCopy = {
  es: ["mediante Beds24", "RESERVA DIRECTA", "es"],
  en: ["via Beds24", "DIRECT BOOKING", "en"],
  de: ["über Beds24", "DIREKTBUCHUNG", "en"],
  fr: ["via Beds24", "RÉSERVATION DIRECTE", "en"],
  nl: ["via Beds24", "RECHTSTREEKS BOEKEN", "en"],
  ru: ["через Beds24", "ПРЯМОЕ БРОНИРОВАНИЕ", "ru"],
  it: ["tramite Beds24", "PRENOTAZIONE DIRETTA", "en"],
};

export function configureElcidDirectBooking(source, language) {
  const [mention, label, locale] = bookingCopy[language];
  const direct = engine + "?lang=" + locale;
  const anchor = 'class="drawer-option direct-option" href="' + legacyCheckout + '"';
  const schema = '"urlTemplate":"' + legacyCheckout + '"';
  if (!source.includes(anchor) || !source.includes(schema) || !source.includes("EL CID · DIRECT / BEDS24")) {
    throw new Error("Missing EL CID direct-booking destinations for " + language);
  }
  return source.replace(anchor, 'class="drawer-option direct-option" href="' + direct + '"')
    .replace(schema, '"urlTemplate":"' + direct + '"')
    .replace(" " + mention, "")
    .replace("EL CID · DIRECT / BEDS24", label);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href &&
    process.env.ELCID_DIRECT_BOOKING_ENABLED === "1") {
  for (const language of Object.keys(bookingCopy)) {
    const file = language === "es" ? "elcid-site/index.html" : "elcid-site/" + language + "/index.html";
    writeFileSync(file, configureElcidDirectBooking(readFileSync(file, "utf8"), language));
  }
}
