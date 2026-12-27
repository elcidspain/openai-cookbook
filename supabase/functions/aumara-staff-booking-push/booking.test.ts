import assert from "node:assert/strict";
import {test} from "node:test";
import {bookingCancellation,bookingEvent,deviceExpiry,deviceLease,pushEndpoint,pushPayload} from "./booking.ts";
const now=Date.parse("2026-11-27T15:00:00Z");
const start=Date.parse("2026-11-27T12:00:00Z");
const fixture={id:12345,propertyId:324882,roomId:674465,arrival:"2026-11-28",departure:"2026-11-29",status:"confirmed",bookingTime:"2026-11-27T14:00:00Z",numAdult:2,numChild:0,guestFirstName:"synthetic",guestEmail:"example@example.invalid",price:149};
test("new real booking maps only operational fields",()=>{
  const e=bookingEvent({booking:fixture},start,now);
  assert.ok(e);assert.equal(e.booking_id,12345);assert.equal(e.guests,2);
  assert.equal(e.room_id,674465);assert.equal(e.arrival,"2026-11-28");
  assert.ok(!JSON.stringify(e).includes("synthetic"));assert.ok(!JSON.stringify(e).includes("example.invalid"));
  const payload=pushPayload(e);
  assert.equal(payload.tag,"aumara-booking-12345");assert.ok(payload.body.includes("Chalet"));
});
test("old, cancelled, inquiry, wrong property and unrecognized room do not trigger",()=>{
  for(const patch of [{bookingTime:"2026-11-27T11:00:00Z"},{status:"cancelled"},{status:"inquiry"},{propertyId:324903},{roomId:999}]){
    assert.equal(bookingEvent({booking:{...fixture,...patch}},start,now),null);
  }
});
test("new status and numeric strings accepted",()=>{
  const e=bookingEvent({booking:{...fixture,status:"new",id:"12345",numAdult:"2",numChild:"1"}},start,now);
  assert.equal(e?.guests,3);
});
test("invalid booking fields fail closed",()=>{
  for(const patch of [{arrival:"2026-02-31"},{departure:"2026-11-27"},{numAdult:0},{numAdult:25},{id:0},{bookingTime:"2026-11-27T14:00:00"},{bookingTime:"2026-11-28T14:00:00Z"}]){
    assert.throws(()=>bookingEvent({booking:{...fixture,...patch}},start,now));
  }
  assert.throws(()=>bookingEvent({},start,now));
  assert.throws(()=>bookingEvent({booking:fixture},NaN,now));
});
test("official HTTPS push providers only",()=>{
  for(const endpoint of ["https://fcm.googleapis.com/fcm/send/abc","https://updates.push.services.mozilla.com/wpush/v2/abc","https://web.push.apple.com/abc"]){
    assert.equal(pushEndpoint(endpoint),endpoint);
  }
  for(const endpoint of ["http://fcm.googleapis.com/a","https://127.0.0.1/a","https://fcm.googleapis.com.evil.example/a","https://evil.example/a","https://user@web.push.apple.com/a","https://web.push.apple.com:444/a","https://web.push.apple.com/a#secret"]){
    assert.throws(()=>pushEndpoint(endpoint));
  }
});

test("device expiry is read the way the Staff sheet shows it: day first, Madrid time",()=>{
  // Winter: Madrid is UTC+1. Summer: UTC+2.
  assert.equal(new Date(deviceExpiry("26/12/2027 20:15:42")).toISOString(),"2027-12-26T19:15:42.000Z");
  assert.equal(new Date(deviceExpiry("6/08/2027 2:40:21")).toISOString(),"2027-08-06T00:40:21.000Z");
  // Day 1-12 must not be swapped with the month, which is what the built-in parser does.
  assert.equal(new Date(deviceExpiry("5/12/2027 9:00:00")).toISOString(),"2027-12-05T08:00:00.000Z");
  assert.notEqual(Date.parse("5/12/2027 9:00:00"),deviceExpiry("5/12/2027 9:00:00"));
  assert.ok(Number.isNaN(Date.parse("26/12/2027 20:15:42")),"the built-in parser cannot read the live format");
  assert.equal(new Date(deviceExpiry("2027-12-26 20:15:42")).toISOString(),"2027-12-26T19:15:42.000Z");
  assert.equal(new Date(deviceExpiry("2027-12-26T19:15:42Z")).toISOString(),"2027-12-26T19:15:42.000Z");
  assert.equal(new Date(deviceExpiry("2027-12-26T20:15:42+01:00")).toISOString(),"2027-12-26T19:15:42.000Z");
  assert.equal(new Date(deviceExpiry("26.12.2027")).toISOString(),"2027-12-26T22:59:59.000Z");
  assert.equal(deviceExpiry(1829848542000),1829848542000);assert.equal(deviceExpiry(1829848542),1829848542000);
  for(const bad of ["","31/02/2027 10:00:00","13/13/2027 10:00:00","26/12/2027 25:00:00","next week","12/26/27",null,undefined,{},-1,NaN])
    assert.ok(Number.isNaN(deviceExpiry(bad)),"must be unreadable: "+String(bad));
});
test("a device gets a lease, or one exact reason why not",()=>{
  const now=Date.parse("2026-12-26T19:30:00Z");
  const devices=[{deviceId:"phone-a",expiresAt:"26/12/2027 20:15:42"},{deviceId:"phone-b",expiresAt:"20/01/2027 1:47:57"},
    {deviceId:"old",expiresAt:"25/12/2026 9:00:00"},{deviceId:"odd",expiresAt:"soon"},{deviceId:"blank"}];
  // The session that failed live on 26 December: valid for a year, refused as expired.
  const a=deviceLease(devices,"phone-a",now);
  assert.deepEqual(a,{ok:true,lease:"2027-01-02T19:30:00.000Z"});
  // Several devices of one person each get their own lease, never longer than the session.
  const b=deviceLease(devices,"phone-b",now+20*86400000);
  assert.deepEqual(b,{ok:true,lease:"2027-01-20T00:47:57.000Z"});
  assert.deepEqual(deviceLease(devices,"old",now),{ok:false,error:"Staff device expired"});
  assert.deepEqual(deviceLease(devices,"odd",now),{ok:false,error:"Staff device expiry unreadable"});
  assert.deepEqual(deviceLease(devices,"blank",now),{ok:false,error:"Staff device expiry unreadable"});
  assert.deepEqual(deviceLease(devices,"unknown",now),{ok:false,error:"Staff device not registered"});
  assert.deepEqual(deviceLease([],"phone-a",now),{ok:false,error:"Staff device not registered"});
});
test("a cancellation is recognised for AUMARA rooms only and carries nothing but the id",()=>{
  assert.equal(bookingCancellation({booking:{...fixture,status:"cancelled"}}),12345);
  assert.equal(bookingCancellation({booking:{...fixture,status:"Cancelled",id:"12345"}}),12345);
  for(const patch of [{status:"confirmed"},{status:"new"},{status:"inquiry"},{status:"cancelled",propertyId:324903},{status:"cancelled",roomId:999}])
    assert.equal(bookingCancellation({booking:{...fixture,...patch}}),null);
  // An old booking's cancellation still parses: whether Staff knew the booking is the database's call.
  assert.equal(bookingCancellation({booking:{...fixture,status:"cancelled",bookingTime:"2020-01-01T00:00:00Z",arrival:"2020-01-02",departure:"2020-01-03"}}),12345);
  assert.throws(()=>bookingCancellation({booking:{...fixture,status:"cancelled",id:0}}));
  assert.throws(()=>bookingCancellation({}));
  const e=bookingEvent({booking:fixture},start,now)!;
  const cancel=pushPayload(e,"cancel");
  assert.equal(cancel.kind,"cancel");assert.equal(cancel.tag,pushPayload(e).tag);
  assert.match(cancel.title,/отменена/);assert.ok(!JSON.stringify(cancel).includes("synthetic"));
});
