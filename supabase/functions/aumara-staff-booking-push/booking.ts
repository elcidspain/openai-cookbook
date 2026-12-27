// Beds24 v2 booking webhook; deliberately retain no guest identity or payment data.
export const PROPERTY = 324882;
export const ROOMS: Record<number,string> = {674465:"Chalet",674466:"Superior Chalet"};
export type BookingEvent = {booking_id:number; property_id:number; room_id:number; arrival:string; departure:string; guests:number; booked_at:string; status:string; cancelled_at?:string|null};
const date = (x:unknown): x is string => typeof x==="string" && /^\d{4}-\d{2}-\d{2}$/.test(x) && Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0,10)===x;
function integer(x:unknown):number { return typeof x==="number"&&Number.isSafeInteger(x)?x:typeof x==="string"&&/^\d+$/.test(x)&&Number.isSafeInteger(Number(x))?Number(x):NaN; }
export function bookingEvent(payload:unknown, start:number, now=Date.now()):BookingEvent|null {
  if(!Number.isFinite(start)||start>now)throw new Error("Invalid activation time");
  const b=(payload as {booking?:Record<string,unknown>})?.booking;
  if(!b||typeof b!=="object"||Array.isArray(b))throw new Error("Invalid webhook");
  const property=integer(b.propertyId), room=integer(b.roomId), id=integer(b.id);
  if(property!==PROPERTY || !Object.hasOwn(ROOMS,room))return null;
  const status=String(b.status??"").toLowerCase();
  if(!["new","confirmed"].includes(status))return null;
  if(!(id>0)||!date(b.arrival)||!date(b.departure)||b.departure<=b.arrival)throw new Error("Invalid booking dates or id");
  if(typeof b.bookingTime!=="string"||!/(?:Z|[+-]\d\d:\d\d)$/.test(b.bookingTime))throw new Error("Missing booking time zone");
  const created=Date.parse(b.bookingTime);
  if(!Number.isFinite(created)||created>now+5*60_000)throw new Error("Invalid booking time");
  if(created<start)return null;
  if(Date.parse(b.departure+"T23:59:59Z")<now)return null;
  const adults=integer(b.numAdult), children=integer(b.numChild??0);
  if(!(adults>=0&&children>=0&&adults+children>=1&&adults+children<=24))throw new Error("Invalid guest count");
  return {booking_id:id,property_id:property,room_id:room,arrival:b.arrival,departure:b.departure,guests:adults+children,booked_at:new Date(created).toISOString(),status};
}
// A cancellation carries only the booking id: whether it matters is decided against the stored event.
export function bookingCancellation(payload:unknown):number|null {
  const b=(payload as {booking?:Record<string,unknown>})?.booking;
  if(!b||typeof b!=="object"||Array.isArray(b))throw new Error("Invalid webhook");
  if(integer(b.propertyId)!==PROPERTY || !Object.hasOwn(ROOMS,integer(b.roomId)))return null;
  if(!["cancelled","canceled"].includes(String(b.status??"").toLowerCase()))return null;
  const id=integer(b.id);
  if(!(id>0))throw new Error("Invalid booking id");
  return id;
}
// Offset of Europe/Madrid from UTC at a given instant, in minutes (60 in winter, 120 in summer).
function madridOffset(utc:number):number {
  const p=Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Madrid",hourCycle:"h23",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"}).formatToParts(utc).map(x=>[x.type,x.value]));
  return Math.round((Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second)-utc)/60000);
}
function madridTime(y:number,mo:number,d:number,h:number,mi:number,s:number):number {
  const wall=Date.UTC(y,mo-1,d,h,mi,s),check=new Date(wall);
  if(check.getUTCFullYear()!==y||check.getUTCMonth()!==mo-1||check.getUTCDate()!==d||h>23||mi>59||s>59)return NaN;
  const first=wall-madridOffset(wall)*60000;
  return wall-madridOffset(first)*60000;
}
// Expiry of a Staff device session as the Staff backend reports it. The backend sends the spreadsheet's
// display text, which in its es_ES locale is day-first ("26/12/2027 20:15:42", Madrid time). Date.parse
// reads that as month-first: day 13-31 gives NaN and day 1-12 a different date. Read it explicitly.
export function deviceExpiry(raw:unknown):number {
  if(typeof raw==="number")return Number.isFinite(raw)&&raw>0?(raw<1e11?raw*1000:raw):NaN;
  if(typeof raw!=="string")return NaN;
  const text=raw.trim();
  let m=/^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(text);
  if(m)return madridTime(+m[3],+m[2],+m[1],+(m[4]??23),+(m[5]??59),+(m[6]??(m[4]?0:59)));
  m=/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/.exec(text);
  if(m)return madridTime(+m[1],+m[2],+m[3],+(m[4]??23),+(m[5]??59),+(m[6]??(m[4]?0:59)));
  // Only a full ISO instant with its zone is left to the built-in parser.
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(text)?Date.parse(text):NaN;
}
export type DeviceRow={deviceId?:unknown;expiresAt?:unknown};
// Why a device may or may not hold a push subscription. Each refusal has its own message.
export function deviceLease(devices:DeviceRow[],deviceId:string,now=Date.now()):{ok:true;lease:string}|{ok:false;error:string} {
  const d=devices.find(x=>x?.deviceId===deviceId);
  if(!d)return {ok:false,error:"Staff device not registered"};
  const expiry=deviceExpiry(d.expiresAt);
  if(!Number.isFinite(expiry))return {ok:false,error:"Staff device expiry unreadable"};
  if(expiry<=now)return {ok:false,error:"Staff device expired"};
  return {ok:true,lease:new Date(Math.min(expiry,now+7*86400000)).toISOString()};
}
export function pushEndpoint(raw:unknown):string {
  if(typeof raw!=="string"||raw.length>2048)throw new Error("Invalid push endpoint");
  const u=new URL(raw),host=u.hostname.toLowerCase();
  const allowed=host==="fcm.googleapis.com"||host==="android.googleapis.com"||host==="updates.push.services.mozilla.com"||host==="web.push.apple.com"||host.endsWith(".push.apple.com")||host.endsWith(".notify.windows.com")||host.endsWith(".push.services.mozilla.com");
  if(u.protocol!=="https:"||u.port||u.username||u.password||u.hash||!allowed)throw new Error("Unsupported push endpoint");
  return u.href;
}
export function pushPayload(b:BookingEvent,kind:"booking"|"cancel"="booking") {
  // Same tag as the booking notice, so on the phone the cancellation replaces it.
  if(kind==="cancel")return {kind:"cancel",id:b.booking_id,title:"AUMARA · Бронь отменена",body:`${ROOMS[b.room_id]} · ${b.arrival} — ${b.departure} · отменена`,tag:`aumara-booking-${b.booking_id}`};
  return {kind:"booking",id:b.booking_id,title:"AUMARA · Новая бронь",body:`${ROOMS[b.room_id]} · ${b.arrival} — ${b.departure} · ${b.guests} гост.`,tag:`aumara-booking-${b.booking_id}`};
}
