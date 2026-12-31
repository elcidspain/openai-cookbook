/* Houses: who leaves, who arrives and what to clean, live from the Beds24 calendar. */
(()=>{
  "use strict";
  const ENDPOINT="https://www.aumara.me/api/staff/houses";
  const KEY="aumara.pwa.houses.v1";
  const FRESH_MS=60000;
  const DAY_MS=86400000;

  /* Pure: what happens in every house on one day. */
  function houseDay(board,iso){
    const next=(list)=>list.filter(s=>s.arrival>iso).sort((a,b)=>a.arrival<b.arrival?-1:1)[0]||null;
    const one=(list,name,id,type)=>{
      const leaves=list.find(s=>s.departure===iso)||null,arrives=list.find(s=>s.arrival===iso)||null;
      const stays=list.find(s=>s.arrival<iso&&s.departure>iso)||null;
      const state=leaves&&arrives?"turnover":leaves?"clean":arrives?"arrival":stays?"occupied":"free";
      return {id,name,type,state,leaves,arrives,stays,next:next(list)};
    };
    const houses=board.houses.map(h=>one(board.stays.filter(s=>s.house===h.id),h.name,h.id,h.type));
    const unassigned=board.stays.filter(s=>!s.house&&s.arrival<=iso&&s.departure>=iso);
    return {houses,unassigned,clean:houses.filter(h=>h.leaves),arrivals:board.stays.filter(s=>s.arrival===iso).length,departures:board.stays.filter(s=>s.departure===iso).length};
  }
  /* Guest phones never stay on the phone: the offline copy goes without them. */
  function offlineCopy(board){return {...board,stays:board.stays.map(({phone,...s})=>s)}}
  if(typeof document==="undefined"){globalThis.aumaraHouses={houseDay,offlineCopy};return} // unit tests

  let board=null,savedAt=0,day="",busy=false,problem="";
  const el=id=>document.getElementById(id);
  const signedIn=()=>!!state.user&&!el("app").classList.contains("hidden");
  const plus=(iso,n)=>new Date(Date.parse(iso+"T12:00:00Z")+n*DAY_MS).toISOString().slice(0,10);
  const label=(iso,opt)=>new Date(iso+"T12:00:00Z").toLocaleDateString("ru-RU",{timeZone:"Europe/Madrid",...opt});
  const short=iso=>label(iso,{day:"numeric",month:"short"});
  const dayName=iso=>iso===today()?"Сегодня":iso===plus(today(),1)?"Завтра":label(iso,{weekday:"short",day:"numeric",month:"short"});
  const people=n=>n?`${n} ${n%10===1&&n%100!==11?"гость":n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?"гостя":"гостей"}`:"";

  function styles(){
    if(el("housesStyles"))return;
    const st=document.createElement("style");st.id="housesStyles";
    st.textContent=`.hs-days{display:flex;gap:7px;overflow-x:auto;padding:2px 0 10px;scrollbar-width:none}.hs-days::-webkit-scrollbar{display:none}.hs-days .quick{white-space:nowrap;min-height:44px}
.hs-sum{background:#2c5b49;color:#fff;border-radius:18px;padding:14px 16px;margin-bottom:12px}.hs-sum strong{display:block;font-size:19px;line-height:1.25}.hs-sum span{display:block;margin-top:5px;font-size:13px;opacity:.85}
.hs-card{background:#fffdf8;border:1px solid #dfd4bf;border-left:6px solid #d8cdb7;border-radius:16px;padding:13px 15px;margin-bottom:10px}.hs-card.turnover{border-left-color:#9b3d35}.hs-card.clean{border-left-color:#c98a1b}.hs-card.arrival{border-left-color:#2f8b52}.hs-card.occupied{border-left-color:#315d83}
.hs-top{display:flex;justify-content:space-between;align-items:center;gap:10px}.hs-name{font-size:19px;font-weight:900}.hs-line{margin-top:9px;font-size:15px;line-height:1.4;overflow-wrap:anywhere}.hs-line b{font-weight:900}
.hs-call{display:flex;gap:8px;margin-top:8px;flex-wrap:wrap}.hs-call a{display:inline-flex;align-items:center;min-height:44px;padding:0 14px;border-radius:12px;background:#ece2d0;color:#2c5b49;font-weight:800;text-decoration:none}.hs-problem{background:#fff5dc;border:1px solid #efd99f;border-radius:13px;padding:11px;margin-bottom:10px;font-size:14px}`;
    document.head.appendChild(st);
  }
  function contact(s){
    if(!s.phone)return "";
    const wa=s.phone.startsWith("+")?`<a href="https://wa.me/${esc(s.phone.slice(1))}" target="_blank" rel="noopener noreferrer">WhatsApp</a>`:"";
    return `<div class="hs-call"><a href="tel:${esc(s.phone)}" aria-label="Позвонить ${esc(s.phone)}">${esc(s.phone)}</a>${wa}</div>`;
  }
  const who=s=>[s.guest||"Гость",people(s.guests)].filter(Boolean).map(esc).join(" · ");
  const BADGE={turnover:["bad",()=>`Убрать до ${board.checkIn}`],clean:["",()=>"Убрать"],arrival:["ok",()=>"Заезд"],occupied:["blue",()=>"Живут"],free:["",()=>"Свободен"]};
  function card(h){
    const [tone,name]=BADGE[h.state],lines=[];
    if(h.leaves)lines.push(`<div class="hs-line"><b>Выезд до ${esc(board.checkOut)}</b> · ${who(h.leaves)}</div>`);
    if(h.arrives)lines.push(`<div class="hs-line"><b>Заезд с ${esc(board.checkIn)}</b> · ${who(h.arrives)} · до ${esc(short(h.arrives.departure))}${h.arrives.arrivalTime?` · приедут: ${esc(h.arrives.arrivalTime)}`:""}</div>${contact(h.arrives)}`);
    if(h.stays)lines.push(`<div class="hs-line">${who(h.stays)} · выезд ${esc(short(h.stays.departure))}</div>${contact(h.stays)}`);
    if(!h.arrives&&!h.stays)lines.push(`<div class="hs-line muted">${h.next?`Следующий заезд ${esc(short(h.next.arrival))}`:`Заездов до ${esc(short(plus(board.today,board.days)))} нет`}</div>`);
    return `<article class="hs-card ${h.state}"><div class="hs-top"><span class="hs-name">${esc(h.name)}</span><span class="badge ${tone}">${esc(name())}</span></div>${lines.join("")}</article>`;
  }
  function cleanText(d,iso){
    const names=[...d.clean].sort((a,b)=>(b.arrives?1:0)-(a.arrives?1:0)).map(h=>h.name.replace(" ","\u00a0")+(h.arrives?` (до\u00a0${board.checkIn})`:""));
    return names.length?`Убрать: ${names.join(", ")}`:`Уборок ${iso===today()?"сегодня":"в этот день"} нет`;
  }
  function render(){
    styles();
    const root=el("housesBody"),home=el("housesToday");if(!root||!home)return;
    const note=el("housesNote");if(note)note.textContent=busy?"обновляю…":savedAt?`Beds24 · ${new Date(savedAt).toLocaleString("ru-RU",{timeZone:"Europe/Madrid",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})}`:"";
    const warn=problem?`<div class="hs-problem" role="status">${esc(problem)}</div>`:"";
    if(!board){root.innerHTML=warn||'<div class="empty">Загружаю дома…</div>';home.innerHTML="";return}
    const t=today(),days=Array.from({length:board.days+1},(_,i)=>plus(board.today,i)).filter(d=>d>=t);
    if(!days.length){root.innerHTML=warn||'<div class="empty">Данные устарели. Подключите интернет.</div>';home.innerHTML="";return}
    if(!days.includes(day))day=days[0];
    const scroll=root.querySelector(".hs-days")?.scrollLeft||0,d=houseDay(board,day);
    root.innerHTML=`${warn}<div class="hs-days">${days.map(x=>`<button type="button" class="quick${x===day?" active":""}" data-house-day="${x}" aria-pressed="${x===day}">${esc(dayName(x))}</button>`).join("")}</div>
      <div class="hs-sum"><strong>${esc(cleanText(d,day))}</strong><span>Выездов: ${d.departures} · заездов: ${d.arrivals}</span></div>
      ${d.unassigned.map(s=>`<article class="hs-card turnover"><div class="hs-top"><span class="hs-name">Дом не назначен</span><span class="badge bad">Проверить в Beds24</span></div><div class="hs-line">${who(s)} · ${esc(short(s.arrival))} — ${esc(short(s.departure))}</div>${contact(s)}</article>`).join("")}
      ${d.houses.map(card).join("")}`;
    const strip=root.querySelector(".hs-days");if(strip)strip.scrollLeft=scroll;
    if(days[0]===t){const n=houseDay(board,t);home.innerHTML=`<div class="hs-sum" style="margin-top:0"><strong>${esc(cleanText(n,t))}</strong><span>Выездов: ${n.departures} · заездов: ${n.arrivals}</span><button type="button" class="btn sm alt" style="margin-top:10px;min-height:44px" data-open-houses>Открыть дома</button></div>`}else home.innerHTML="";
  }
  async function load(force){
    if(!signedIn()||busy)return;
    if(!board){const c=get(KEY);if(c?.data?.stays&&c.user===state.user.staffId){board=c.data;savedAt=c.savedAt}}
    if(!navigator.onLine){problem="Нет сети. Показаны последние сохранённые данные.";render();return}
    if(!force&&!problem&&Date.now()-savedAt<FRESH_MS&&board){render();return}
    busy=true;render();const person=state.user.staffId;
    try{
      if(!(await ensureToken()))throw Error("Войдите в Staff ещё раз.");
      const r=await fetch(ENDPOINT,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:state.token}),signal:AbortSignal.timeout(40000)});
      const j=await r.json().catch(()=>({}));
      if(r.status===401)throw Error("Войдите в Staff ещё раз.");
      if(!r.ok||!j.ok||!Array.isArray(j.stays)||!Array.isArray(j.houses))throw Error("Шахматка Beds24 сейчас не отвечает.");
      if(!signedIn()||state.user.staffId!==person)return;
      board=j;savedAt=Date.now();problem="";put(KEY,{user:person,savedAt,data:offlineCopy(j)});
    }catch(e){problem=(/Staff|Beds24/.test(e.message)?e.message:"Не удалось обновить дома.")+(board?" Показаны последние сохранённые данные.":"")}
    finally{busy=false;if(signedIn())render()}
  }
  function forget(){board=null;savedAt=0;problem="";day="";del(KEY);if(el("housesBody"))el("housesBody").innerHTML="";if(el("housesToday"))el("housesToday").innerHTML=""}

  const baseShowTab=showTab;
  showTab=function(name){const r=baseShowTab(name);if(name==="houses"||name==="home")load(false);return r};
  const baseSyncAll=syncAll;
  syncAll=async function(force=false){const r=await baseSyncAll(force);if(signedIn())load(!!force);return r};

  addEventListener("DOMContentLoaded",()=>{
    document.addEventListener("click",e=>{
      const d=e.target.closest?.("[data-house-day]");if(d){day=d.dataset.houseDay;render();return}
      if(e.target.closest?.("[data-open-houses]"))showTab("houses");
    });
    el("housesRefresh")?.addEventListener("click",()=>load(true));
    new MutationObserver(()=>{if(signedIn())load(false);else if(!get(LS.user))forget()}).observe(el("app"),{attributes:true,attributeFilter:["class"]});
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)load(false)});
    addEventListener("online",()=>load(true));
    setInterval(()=>{if(!document.hidden)load(false)},300000);
    load(false);
  });
})();
