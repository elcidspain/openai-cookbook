// On-site check-in form. The server quotes EUR and opens Stripe Checkout. No Beds24 page is shown.
(() => {
  const drawer = document.getElementById("bookingDrawer");
  const direct = drawer?.querySelector(".direct-option");
  if (!drawer || !direct || drawer.querySelector(".elcid-live-search")) return;
  const locale = (document.documentElement.lang || "es").split("-")[0];
  const phrases = {
    es: ["Reservar en EL CID", "Entrada", "Salida", "Adultos", "Niños", "Ver precios", "Consultando disponibilidad…", "No hay oferta para estas fechas.", "La consulta no está disponible ahora.", "Nombre", "Apellidos", "Correo", "Teléfono", "Acepto el pago del 100% ahora. Reembolso íntegro hasta la fecha indicada; después no hay reembolso.", "Pagar con Stripe", "La salida debe ser posterior a la entrada.", "Elige una habitación.", "Elige la política para continuar."],
    en: ["Book at EL CID", "Check-in", "Check-out", "Adults", "Children", "See prices", "Checking availability…", "No offer for these dates.", "Live quotes are unavailable right now.", "First name", "Last name", "Email", "Phone", "I agree to pay 100% now. Full refund until the time shown; non-refundable after that.", "Pay with Stripe", "Check-out must be after check-in.", "Choose a room.", "Accept the payment policy to continue."],
    de: ["Bei EL CID buchen", "Anreise", "Abreise", "Erwachsene", "Kinder", "Preise anzeigen", "Verfügbarkeit wird geprüft…", "Kein Angebot für diese Daten.", "Live-Preise sind derzeit nicht verfügbar.", "Vorname", "Nachname", "E-Mail", "Telefon", "Ich zahle 100% jetzt. Volle Erstattung bis zum genannten Zeitpunkt; danach keine Erstattung.", "Mit Stripe zahlen", "Die Abreise muss nach der Anreise liegen.", "Bitte ein Zimmer wählen.", "Bitte die Zahlungsregel akzeptieren."],
    fr: ["Réserver à EL CID", "Arrivée", "Départ", "Adultes", "Enfants", "Voir les prix", "Vérification des disponibilités…", "Aucune offre pour ces dates.", "Les tarifs en direct sont indisponibles.", "Prénom", "Nom", "E-mail", "Téléphone", "J’accepte le paiement de 100% maintenant. Remboursement intégral jusqu’à la date indiquée, puis non remboursable.", "Payer avec Stripe", "Le départ doit être après l’arrivée.", "Choisissez une chambre.", "Acceptez la règle de paiement pour continuer."],
    nl: ["Boek bij EL CID", "Aankomst", "Vertrek", "Volwassenen", "Kinderen", "Prijzen bekijken", "Beschikbaarheid controleren…", "Geen aanbod voor deze data.", "Live prijzen zijn tijdelijk niet beschikbaar.", "Voornaam", "Achternaam", "E-mail", "Telefoon", "Ik betaal 100% nu. Volledige terugbetaling tot het genoemde tijdstip; daarna niet restitueerbaar.", "Betalen met Stripe", "Vertrek moet na aankomst liggen.", "Kies een kamer.", "Accepteer de betaalregel om verder te gaan."],
    ru: ["Забронировать в EL CID", "Заезд", "Выезд", "Взрослые", "Дети", "Показать цены", "Проверяем наличие…", "Для этих дат предложения нет.", "Цены временно недоступны.", "Имя", "Фамилия", "Почта", "Телефон", "Соглашаюсь оплатить 100% сейчас. Полный возврат до указанного времени, дальше без возврата.", "Оплатить через Stripe", "Дата выезда должна быть позже заезда.", "Выберите номер.", "Примите правило оплаты, чтобы продолжить."],
    it: ["Prenota a EL CID", "Arrivo", "Partenza", "Adulti", "Bambini", "Vedi i prezzi", "Verifica disponibilità…", "Nessuna offerta per queste date.", "I prezzi in diretta non sono disponibili.", "Nome", "Cognome", "Email", "Telefono", "Accetto il pagamento del 100% ora. Rimborso completo fino all’orario indicato; poi non rimborsabile.", "Paga con Stripe", "La partenza deve essere dopo l’arrivo.", "Scegli una camera.", "Accetta la regola di pagamento per continuare."],
  };
  const t = phrases[locale] || phrases.en;
  const form = document.createElement("form");
  form.id = "elcid-pay";
  form.className = "elcid-live-search";
  form.method = "post";
  form.action = "/api/booking/checkout";
  form.noValidate = false;
  form.setAttribute("aria-labelledby", "elcid-book-title");
  const heading = document.createElement("h3");
  heading.id = "elcid-book-title";
  heading.textContent = t[0];
  form.appendChild(heading);

  function field(id, text, type, extra) {
    const label = document.createElement("label");
    label.className = "elcid-live-field";
    label.htmlFor = id;
    const caption = document.createElement("span");
    caption.textContent = text;
    const input = document.createElement("input");
    input.id = id;
    input.name = id;
    input.type = type;
    input.required = true;
    input.setAttribute("aria-invalid", "false");
    Object.assign(input, extra || {});
    label.append(caption, input);
    form.appendChild(label);
    input.addEventListener("invalid", () => input.setAttribute("aria-invalid", "true"));
    input.addEventListener("input", () => input.setAttribute("aria-invalid", "false"));
    return input;
  }

  const isoToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const addDay = (value) => {
    const date = new Date(value + "T00:00:00Z");
    date.setUTCDate(date.getUTCDate() + 1);
    return date.toISOString().slice(0, 10);
  };
  const arrival = field("checkin", t[1], "date", { min: isoToday, autocomplete: "off" });
  const departure = field("checkout", t[2], "date", { min: addDay(isoToday), autocomplete: "off" });
  arrival.addEventListener("change", () => {
    if (!arrival.value) return;
    departure.min = addDay(arrival.value);
    if (departure.value && departure.value < departure.min) departure.value = "";
  });
  const adults = field("adults", t[3], "number", { min: "1", max: "20", inputMode: "numeric", value: "2" });
  const children = field("children", t[4], "number", { min: "0", max: "20", inputMode: "numeric", value: "0", required: false });
  children.required = false;
  const quoteButton = document.createElement("button");
  quoteButton.type = "button";
  quoteButton.className = "button green elcid-live-submit";
  quoteButton.textContent = t[5];
  const result = document.createElement("div");
  result.className = "elcid-live-result";
  result.setAttribute("role", "status");
  result.setAttribute("aria-live", "polite");
  const rooms = document.createElement("fieldset");
  rooms.className = "elcid-room-choices";
  rooms.hidden = true;
  const legend = document.createElement("legend");
  legend.textContent = t[0];
  rooms.appendChild(legend);
  const guestBox = document.createElement("div");
  guestBox.className = "elcid-guest-box";
  guestBox.hidden = true;
  const firstName = field("firstName", t[9], "text", { autocomplete: "given-name", maxLength: 80 });
  const lastName = field("lastName", t[10], "text", { autocomplete: "family-name", maxLength: 80 });
  const email = field("email", t[11], "email", { autocomplete: "email", maxLength: 120, autocorrect: "off", autocapitalize: "none", spellcheck: false });
  const phone = field("phone", t[12], "tel", { autocomplete: "tel", maxLength: 40, minLength: 6 });
  guestBox.append(firstName.parentElement, lastName.parentElement, email.parentElement, phone.parentElement);
  const policy = document.createElement("p");
  policy.className = "elcid-policy";
  policy.hidden = true;
  const consentLabel = document.createElement("label");
  consentLabel.className = "elcid-consent-line";
  consentLabel.hidden = true;
  const consent = document.createElement("input");
  consent.type = "checkbox";
  consent.name = "policyAccepted";
  consent.id = "policyAccepted";
  consent.required = true;
  consent.value = "true";
  consent.setAttribute("aria-invalid", "false");
  const consentText = document.createElement("span");
  consentText.textContent = t[13];
  consentLabel.append(consent, consentText);
  const pay = document.createElement("button");
  pay.type = "submit";
  pay.className = "button green elcid-live-submit";
  pay.textContent = t[14];
  pay.disabled = true;
  consent.addEventListener("change", () => {
    pay.disabled = !consent.checked;
    consent.setAttribute("aria-invalid", "false");
  });
  consent.addEventListener("invalid", () => consent.setAttribute("aria-invalid", "true"));
  form.append(quoteButton, result, rooms, guestBox, policy, consentLabel, pay);
  drawer.insertBefore(form, direct);
  direct.href = "#elcid-book";
  direct.removeAttribute("target");
  direct.removeAttribute("rel");

  let quoted = null;
  function showError(text) {
    result.replaceChildren(document.createTextNode(text));
  }
  quoteButton.addEventListener("click", async () => {
    arrival.checkValidity();
    departure.checkValidity();
    if (!arrival.value || !departure.value || !adults.value) {
      form.reportValidity();
      return;
    }
    if (departure.value <= arrival.value) {
      showError(t[15]);
      return;
    }
    quoteButton.disabled = true;
    showError(t[6]);
    rooms.hidden = true;
    rooms.replaceChildren(legend);
    guestBox.hidden = true;
    policy.hidden = true;
    consentLabel.hidden = true;
    quoted = null;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch("/api/booking/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          checkIn: arrival.value,
          checkOut: departure.value,
          adults: Number(adults.value),
          children: Number(children.value || 0),
        }),
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("quote");
      const body = await response.json();
      if (body.checkIn !== arrival.value || body.checkOut !== departure.value || !Array.isArray(body.rooms)) throw new Error("quote");
      const choices = body.rooms.filter((room) => room.bookable === true && Number.isFinite(room.totalEur));
      result.replaceChildren();
      if (!choices.length) {
        showError(t[7]);
        return;
      }
      quoted = body;
      const wanted = new URLSearchParams(location.search).get("room");
      for (const room of choices) {
        const label = document.createElement("label");
        label.className = "elcid-room-choice";
        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = "room";
        radio.value = room.roomId;
        radio.required = true;
        if (room.roomId === wanted) radio.checked = true;
        const name = document.createElement("span");
        name.textContent = room.name + " · " + new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" }).format(room.totalEur);
        label.append(radio, name);
        rooms.appendChild(label);
      }
      const when = body.policy?.nonRefundableAtBooking
        ? body.policy.message
        : body.policy?.freeCancelUntilHumanMadrid;
      policy.textContent = when || "";
      rooms.hidden = false;
      guestBox.hidden = false;
      policy.hidden = false;
      consentLabel.hidden = false;
    } catch {
      showError(t[8]);
    } finally {
      clearTimeout(timeout);
      quoteButton.disabled = false;
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    if (!quoted) {
      showError(t[16]);
      return;
    }
    if (!consent.checked) {
      consent.setAttribute("aria-invalid", "true");
      showError(t[17]);
      return;
    }
    const room = form.querySelector('input[name="room"]:checked');
    if (!room) {
      showError(t[16]);
      return;
    }
    pay.disabled = true;
    try {
      const response = await fetch("/api/booking/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          policyAccepted: true,
          checkIn: arrival.value,
          checkOut: departure.value,
          adults: Number(adults.value),
          children: Number(children.value || 0),
          roomId: room.value,
          firstName: firstName.value,
          lastName: lastName.value,
          email: email.value,
          phone: phone.value,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || typeof body.checkoutUrl !== "string") throw new Error(body.error || "checkout");
      const checkout = new URL(body.checkoutUrl);
      if (checkout.protocol !== "https:" || checkout.hostname !== "checkout.stripe.com") throw new Error("checkout");
      location.assign(checkout.href);
    } catch {
      showError(t[8]);
      pay.disabled = !consent.checked;
    }
  });

  const query = new URLSearchParams(location.search);
  if (query.get("checkin")) arrival.value = query.get("checkin");
  if (query.get("checkout")) departure.value = query.get("checkout");
  if (query.get("adults")) adults.value = query.get("adults");
  if (query.get("children")) children.value = query.get("children");
  if (query.get("checkin") && query.get("checkout")) {
    drawer.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");
    const backdrop = document.getElementById("bookingBackdrop");
    if (backdrop) backdrop.hidden = false;
    document.body.classList.add("drawer-open");
    quoteButton.click();
  }
})();
