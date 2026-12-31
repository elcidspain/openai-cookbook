const assert=require("node:assert/strict"),test=require("node:test");
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
vm.runInThisContext(fs.readFileSync(path.join(__dirname,"../houses.js"),"utf8"));
const {houseDay,offlineCopy}=globalThis.aumaraHouses;
const houses=[{id:"A",name:"Chalet 1"},{id:"C",name:"Chalet 2"},{id:"E",name:"Chalet 3"},{id:"F",name:"Chalet 4"},{id:"B",name:"Superior 1"}];
const stay=(id,house,arrival,departure)=>({id,house,arrival,departure,guests:2,guest:"Test",phone:"+34600000000"});
const board={houses,stays:[stay(1,"C","2027-01-01","2027-01-02"),stay(2,"C","2027-01-02","2027-01-03"),stay(3,"E","2026-12-31","2027-01-02"),stay(4,"F","2027-01-01","2027-01-04"),stay(5,"B","2027-01-02","2027-01-05"),stay(6,null,"2027-01-02","2027-01-03"),stay(7,"E","2027-01-08","2027-01-09")]};
test("each house gets one state for the day",()=>{
  const d=houseDay(board,"2027-01-02");
  assert.deepEqual(d.houses.map(h=>[h.name,h.state]),[["Chalet 1","free"],["Chalet 2","turnover"],["Chalet 3","clean"],["Chalet 4","occupied"],["Superior 1","arrival"]]);
  assert.deepEqual(d.clean.map(h=>h.name),["Chalet 2","Chalet 3"]);
  assert.deepEqual([d.departures,d.arrivals,d.unassigned.length],[2,3,1]);
  assert.equal(d.houses[2].next.arrival,"2027-01-08");
});
test("the day after a stay is free and needs no cleaning",()=>{
  const d=houseDay(board,"2027-01-06");
  assert.deepEqual(new Set(d.houses.map(h=>h.state)),new Set(["free"]));
  assert.equal(d.clean.length+d.unassigned.length,0);
});
test("the offline copy has no phone numbers",()=>{
  assert.equal(JSON.stringify(offlineCopy(board)).includes("600000000"),false);
  assert.equal(board.stays[0].phone,"+34600000000","the live board is untouched");
});
