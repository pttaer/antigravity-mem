"use strict";(()=>{function i(e){return String(e??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}function j(e){if(!e)return"";try{return new Date(e).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"}).toLowerCase()}catch{return""}}function M(e){if(!e)return"";try{return new Date(e).toLocaleDateString([],{month:"short",day:"numeric"})}catch{return""}}function D(e){if(!e)return"";let s=Math.max(0,Date.now()-e),o=Math.floor(s/6e4);if(o<1)return"just now";if(o<60)return`${o} min`;let n=Math.floor(o/60);if(n<24)return`${n} hr`;let d=Math.floor(n/24);return`${d} ${d===1?"day":"days"}`}function ae(e){return!e||e<1024?`${e||0} B`:e<1024*1024?`${(e/1024).toFixed(1)} KB`:`${(e/(1024*1024)).toFixed(2)} MB`}function R(e){if(!e)return"AntigravityMem";let s=e.replace(/\\/g,"/").split("/").filter(Boolean);return s[s.length-1]||e}function y(e){let s=document.querySelector(".toast");s&&s.remove();let o=document.createElement("div");o.className="toast",o.textContent=e,document.body.appendChild(o),setTimeout(()=>o.remove(),2600)}async function _(e,s="Copied to clipboard"){try{await navigator.clipboard.writeText(e),y(s)}catch{let o=document.createElement("textarea");o.value=e,document.body.appendChild(o),o.select(),document.execCommand("copy"),o.remove(),y(s)}}var le=`
<svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
  <defs>
    <linearGradient id="ag-brand-grad" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="100%" stop-color="#a855f7"/>
    </linearGradient>
  </defs>
  <circle cx="16" cy="16" r="13.5" stroke="url(#ag-brand-grad)" stroke-width="1.5" opacity="0.35"/>
  <ellipse cx="16" cy="16" rx="12.5" ry="4.8" stroke="url(#ag-brand-grad)" stroke-width="1.8" transform="rotate(-30 16 16)"/>
  <ellipse cx="16" cy="16" rx="12.5" ry="4.8" stroke="url(#ag-brand-grad)" stroke-width="1.8" transform="rotate(30 16 16)"/>
  <circle cx="16" cy="16" r="3.4" fill="url(#ag-brand-grad)"/>
</svg>`;var re="antigravity-mem:theme";function H(){try{let e=localStorage.getItem(re);if(e==="light"||e==="dark"||e==="system")return e}catch{}return"system"}function P(e){try{localStorage.setItem(re,e)}catch{}let s=e==="system"?window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light":e;document.documentElement.setAttribute("data-theme",s)}function de(){let e=H();return P(e),window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change",()=>{H()==="system"&&P("system")}),e}function ce(e,s,o){let n=null,d=!1,a=null,l=()=>{d||(n=new EventSource(e),n.onopen=()=>o?.(!0),n.onmessage=p=>{if(p.data)try{s(JSON.parse(p.data))}catch{}},n.onerror=()=>{o?.(!1),n?.close(),d||(a=window.setTimeout(l,2500))})};return l(),()=>{d=!0,a!==null&&clearTimeout(a),n?.close()}}function pe(e){let s=!1,o=!0,n="ALL",d="",a=null,l=document.createElement("button");l.type="button",l.className="console-fab",l.title="Open memory logs",l.textContent=">_";let p=document.createElement("div");p.className="console-drawer",p.style.display="none";async function v(){try{d=(await(await fetch("/api/logs")).json()).logs||"",k()}catch{}}function k(){let h=d?d.split(`
`).filter(f=>n==="ALL"||f.includes(`[${n}]`)):[];p.innerHTML=`
      <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 14px;border-bottom:1px solid var(--border-subtle);background:var(--bg-elevated);">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <strong style="font-size:12.5px;">Daemon Console Logs</strong>
          ${["ALL","INFO","DEBUG","WARN","ERROR"].map(f=>`
            <button type="button" class="pill-btn btn sm ${n===f?"active":""}" data-log-lvl="${f}">${f}</button>
          `).join("")}
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;color:var(--text-secondary);cursor:pointer;">
            <input type="checkbox" id="console-auto" ${o?"checked":""} /> Auto-refresh
          </label>
          <button type="button" class="btn sm" id="console-refresh">Refresh</button>
          <button type="button" class="btn sm" id="console-clear">Clear</button>
          <button type="button" class="btn sm ghost" id="console-close">\u2715</button>
        </div>
      </div>
      <pre class="console-pre">${h.length?i(h.join(`
`)):"No matching log lines yet."}</pre>
    `,p.querySelectorAll("[data-log-lvl]").forEach(f=>{f.onclick=()=>{n=f.dataset.logLvl||"ALL",k()}});let $=p.querySelector("#console-auto");$&&($.onchange=()=>{o=$.checked});let B=p.querySelector("#console-refresh");B&&(B.onclick=()=>{v()});let E=p.querySelector("#console-clear");E&&(E.onclick=async()=>{await fetch("/api/logs/clear",{method:"POST"}),d="",k()});let C=p.querySelector("#console-close");C&&(C.onclick=()=>q(!1));let S=p.querySelector(".console-pre");S&&(S.scrollTop=S.scrollHeight)}function q(h){s=h??!s,p.style.display=s?"flex":"none",s&&(v(),a===null&&(a=window.setInterval(()=>{s&&o&&v()},2500)))}l.onclick=()=>q(),document.addEventListener("keydown",h=>{h.key==="Escape"&&s&&q(!1)}),e.appendChild(l),e.appendChild(p)}function ue(){return{mode:"work",focusFilter:"",browseIndex:0,loading:!1,saving:!1,snapshot:null,notice:"",lastUndo:null,showHistory:!1,followUpOpen:!1}}function N(e,s){let o=Array.from(new Set(e.cards.map(l=>l.focus))).sort(),n=new Set(e.pendingCardIds),d=s?e.cards.filter(l=>l.focus===s):e.cards,a=d.filter(l=>n.has(l.id));return{areas:o,cards:d,pending:a}}async function me(e,s){e.loading=!0;try{let o=s!=="all"?`?project=${encodeURIComponent(s)}`:"";e.snapshot=await fetch(`/api/work-view/review-stack${o}`).then(n=>n.json())}catch{e.snapshot={cards:[],pendingCardIds:[],reviews:[],bookmarks:{},followUps:[]}}finally{e.loading=!1}}async function b(e,s,o){e.saving=!0;try{let d=await(await fetch("/api/work-view/review-stack/action",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...o,project:s})})).json();return d.snapshot&&(e.snapshot=d.snapshot),d}finally{e.saving=!1}}function ve(e){if(!e.snapshot)return`
      <div class="stack-toolbar">
        <div class="skeleton-line" style="width:200px;height:28px;"></div>
      </div>
      <div class="skeleton-card" style="height:260px;"></div>
    `;let s=N(e.snapshot,e.focusFilter),o=s.cards.length?Math.max(0,Math.min(e.browseIndex,s.cards.length-1)):0,n=e.mode==="work"?s.pending[0]:s.cards[o],d=n?!!e.snapshot.bookmarks[n.id]:!1;return`
    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
      <div>
        <h1 style="margin:0;font-size:22px;">Review Stack</h1>
        <p class="muted" style="margin:4px 0 0;">Review recent session summaries, notes, and work requests one card at a time. Shortcuts: <span class="mono">S</span> seen \xB7 <span class="mono">K</span> skip \xB7 <span class="mono">B</span> bookmark.</p>
      </div>
      <div style="display:flex;gap:8px;align-items:center;">
        <span class="badge green">${e.snapshot.reviews.filter(l=>l.action==="seen").length} seen</span>
        <button type="button" class="btn sm" id="rs-toggle-history">${e.showHistory?"Hide history":`History (${e.snapshot.followUps.length} follow-ups)`}</button>
      </div>
    </div>

    <div class="stack-toolbar">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <div class="segmented" role="group" aria-label="Review mode">
          <button type="button" class="${e.mode==="work"?"active":""}" data-rs-mode="work">Review queue (${s.pending.length})</button>
          <button type="button" class="${e.mode==="browse"?"active":""}" data-rs-mode="browse">Browse all (${s.cards.length})</button>
        </div>
        <select id="rs-focus-select" class="select" aria-label="Filter by focus">
          <option value="" ${e.focusFilter===""?"selected":""}>All focus areas</option>
          ${s.areas.map(l=>`<option value="${i(l)}" ${e.focusFilter===l?"selected":""}>${i(l)}</option>`).join("")}
        </select>
      </div>
      ${e.lastUndo?'<button type="button" class="btn sm" id="rs-undo-btn">\u21B6 Undo last</button>':""}
    </div>

    ${e.notice?`<div class="badge blue" style="margin-bottom:12px;">${i(e.notice)}</div>`:""}

    ${n?`
      <article class="stack-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span class="badge ${n.kind==="summary"?"amber":n.kind==="note"?"purple":"blue"}">${i(n.kind.toUpperCase())}</span>
            <span class="badge">${i(n.focus)}</span>
            <span class="muted mono" style="font-size:11.5px;">${i(n.projectName)}</span>
          </div>
          <span class="mono muted" style="font-size:11.5px;">
            ${e.mode==="work"?`${s.pending.length} left`:`${o+1} / ${s.cards.length}`} \xB7 ${i(M(n.createdAt))} ${i(j(n.createdAt))}
          </span>
        </div>

        <h2 style="margin:12px 0 6px;font-size:19px;">${i(n.title)}</h2>
        ${n.excerpt?`<blockquote class="stack-excerpt">${i(n.excerpt)}</blockquote>`:""}

        ${n.bullets?.length?`
          <ul style="margin:12px 0 0;padding-left:18px;color:var(--text-secondary);font-size:13px;">
            ${n.bullets.map(l=>`<li>${i(l)}</li>`).join("")}
          </ul>
        `:""}

        ${n.files?.length?`
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:12px;">
            ${n.files.map(l=>`<span class="badge mono">${i(l)}</span>`).join("")}
          </div>
        `:""}

        ${e.followUpOpen?`
          <form id="rs-followup-form" style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap;">
            <input id="rs-followup-input" class="input" style="flex:1;min-width:220px;" placeholder="Add follow-up reminder for this card..." required />
            <button type="submit" class="btn primary sm">Save follow-up</button>
            <button type="button" class="btn ghost sm" id="rs-followup-cancel">Cancel</button>
          </form>
        `:""}

        <div class="stack-actions">
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${e.mode==="work"?`
              <button type="button" class="btn primary" id="rs-seen-btn" ${e.saving?"disabled":""}>\u2713 Mark seen</button>
              <button type="button" class="btn" id="rs-skip-btn" ${e.saving?"disabled":""}>Skip</button>
              <button type="button" class="btn ghost" id="rs-seen-group-btn" ${e.saving?"disabled":""}>Mark all in \u201C${i(n.focus)}\u201D seen</button>
            `:`
              <button type="button" class="btn" id="rs-prev-btn" ${o<=0?"disabled":""}>\u2039 Previous</button>
              <button type="button" class="btn" id="rs-next-btn" ${o>=s.cards.length-1?"disabled":""}>Next \u203A</button>
            `}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn sm ${d?"primary":""}" id="rs-bookmark-btn">${d?"\u2605 Bookmarked":"\u2606 Bookmark"}</button>
            <button type="button" class="btn sm" id="rs-followup-toggle">+ Follow-up</button>
            <a class="btn sm ghost" href="/viewer#/sessions/${encodeURIComponent(n.sessionId)}">Open session \u2192</a>
          </div>
        </div>
      </article>
    `:`
      <div class="empty-box">
        <div style="font-size:15px;font-weight:600;color:var(--text-primary);margin-bottom:4px;">
          ${e.mode==="work"?"All caught up in this queue!":"No review cards yet."}
        </div>
        <div>${e.mode==="work"?"Switch to Browse all to revisit older cards, or run new sessions.":"Summaries, saved notes, and requests will appear here."}</div>
      </div>
    `}

    ${e.showHistory?`
      <section class="card" style="margin-top:18px;">
        <h3 class="sec-head">Follow-ups (${e.snapshot.followUps.length}) &amp; Bookmarks</h3>
        ${e.snapshot.followUps.length===0?'<div class="muted" style="font-size:13px;">No follow-ups recorded yet.</div>':`
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${e.snapshot.followUps.map(l=>`
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--border-subtle);">
                <div>
                  <div style="font-weight:600;font-size:13px;${l.closed?"text-decoration:line-through;opacity:0.65;":""}">${i(l.note)}</div>
                  <div class="muted" style="font-size:11.5px;">${i(l.cardTitle)} \xB7 ${i(M(l.createdAt))}</div>
                </div>
                <button type="button" class="btn sm" data-rs-fu-id="${i(l.id)}" data-rs-fu-closed="${l.closed?"0":"1"}">${l.closed?"Reopen":"Done"}</button>
              </div>
            `).join("")}
          </div>
        `}
      </section>
    `:""}
  `}function ge(e,s,o){document.querySelectorAll("[data-rs-mode]").forEach(u=>{u.onclick=()=>{e.mode=u.dataset.rsMode||"work",e.followUpOpen=!1,o()}});let n=document.getElementById("rs-focus-select");n&&(n.onchange=()=>{e.focusFilter=n.value,e.browseIndex=0,o()});let d=document.getElementById("rs-toggle-history");d&&(d.onclick=()=>{e.showHistory=!e.showHistory,o()});let a=e.snapshot?N(e.snapshot,e.focusFilter):null,l=a&&a.cards.length?Math.max(0,Math.min(e.browseIndex,a.cards.length-1)):0,p=a?e.mode==="work"?a.pending[0]:a.cards[l]:void 0,v=document.getElementById("rs-seen-btn");v&&p&&(v.onclick=async()=>{let u=await b(e,s,{action:"seen",cardId:p.id});e.lastUndo=u.eventId?{type:"single",eventId:u.eventId}:null,e.notice="Marked as seen.",e.followUpOpen=!1,o()});let k=document.getElementById("rs-skip-btn");k&&p&&(k.onclick=async()=>{let u=await b(e,s,{action:"skip",cardId:p.id});e.lastUndo=u.eventId?{type:"single",eventId:u.eventId}:null,e.notice="Skipped for now.",e.followUpOpen=!1,o()});let q=document.getElementById("rs-seen-group-btn");q&&p&&(q.onclick=async()=>{let u=await b(e,s,{action:"seen-group",focus:p.focus});e.lastUndo=u.eventId?{type:"group",groupId:u.eventId}:null,e.notice=`Marked all pending cards in ${p.focus} seen.`,o()});let h=document.getElementById("rs-undo-btn");h&&e.lastUndo&&(h.onclick=async()=>{let u=e.lastUndo;u.type==="single"?await b(e,s,{action:"undo",eventId:u.eventId}):await b(e,s,{action:"undo-group",groupId:u.groupId}),e.lastUndo=null,e.notice="Returned to queue.",o()});let $=document.getElementById("rs-bookmark-btn");$&&p&&e.snapshot&&($.onclick=async()=>{let u=!e.snapshot.bookmarks[p.id];await b(e,s,{action:"bookmark",cardId:p.id,saved:u}),y(u?"Bookmarked card":"Bookmark removed"),o()});let B=document.getElementById("rs-followup-toggle");B&&(B.onclick=()=>{e.followUpOpen=!e.followUpOpen,o()});let E=document.getElementById("rs-followup-cancel");E&&(E.onclick=()=>{e.followUpOpen=!1,o()});let C=document.getElementById("rs-followup-form");C&&p&&(C.onsubmit=async u=>{u.preventDefault();let O=document.getElementById("rs-followup-input")?.value.trim()||"";O&&(await b(e,s,{action:"follow-up",cardId:p.id,note:O}),e.followUpOpen=!1,e.showHistory=!0,y("Follow-up saved"),o())}),document.querySelectorAll("[data-rs-fu-id]").forEach(u=>{u.onclick=async()=>{await b(e,s,{action:"set-follow-up",eventId:u.dataset.rsFuId,closed:u.dataset.rsFuClosed==="1"}),o()}});let S=document.getElementById("rs-prev-btn");S&&(S.onclick=()=>{e.browseIndex=Math.max(0,e.browseIndex-1),o()});let f=document.getElementById("rs-next-btn");f&&a&&(f.onclick=()=>{e.browseIndex=Math.min(a.cards.length-1,e.browseIndex+1),o()})}function be(){try{let e=localStorage.getItem("antigravity-mem:artwork");if(e==="full"||e==="compact"||e==="off")return e}catch{}return"compact"}function we(e,s){if(s==="off")return"";let o=s==="full"?"focus-thumb-full":"focus-thumb-compact",n={workspace:'<rect width="120" height="80" fill="#e8effa"/><rect x="14" y="42" width="92" height="30" rx="3" fill="#cddbf3"/><rect x="26" y="18" width="46" height="28" rx="3" fill="#f8fafc" stroke="#94a3b8" stroke-width="2"/><rect x="32" y="24" width="34" height="14" rx="1.5" fill="#38bdf8" opacity="0.28"/><rect x="78" y="26" width="18" height="20" rx="2" fill="#b7c8eb"/><circle cx="87" cy="20" r="6" fill="#a855f7" opacity="0.75"/>',momentum:'<rect width="120" height="80" fill="#e9f0fb"/><path d="M12 66 L36 46 L56 54 L84 26 L108 16 L108 72 L12 72 Z" fill="#cfe0f7"/><path d="M14 62 L36 44 L56 52 L84 24 L104 16" fill="none" stroke="#3b66e0" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="84" cy="24" r="4.5" fill="#a855f7"/><rect x="22" y="18" width="28" height="16" rx="3" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.5"/>',storytelling:'<rect width="120" height="80" fill="#eaeffc"/><rect x="16" y="14" width="52" height="54" rx="4" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.8"/><rect x="24" y="24" width="34" height="4" rx="2" fill="#3b66e0" opacity="0.8"/><rect x="24" y="33" width="28" height="3.5" rx="1.5" fill="#94a3b8"/><rect x="24" y="41" width="32" height="3.5" rx="1.5" fill="#94a3b8"/><rect x="24" y="49" width="20" height="3.5" rx="1.5" fill="#94a3b8"/><rect x="74" y="24" width="30" height="42" rx="4" fill="#c7d6f2"/><circle cx="89" cy="38" r="7" fill="#38bdf8" opacity="0.45"/>',knowledge:'<rect width="120" height="80" fill="#e8effa"/><rect x="16" y="50" width="88" height="16" rx="2" fill="#c4d3ee"/><rect x="22" y="20" width="22" height="30" rx="2" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.5"/><rect x="48" y="16" width="24" height="34" rx="2" fill="#dbe6f9" stroke="#94a3b8" stroke-width="1.5"/><rect x="76" y="24" width="22" height="26" rx="2" fill="#a855f7" opacity="0.28"/><circle cx="60" cy="30" r="5" fill="#38bdf8" opacity="0.85"/>',sync:'<rect width="120" height="80" fill="#eaf0fb"/><rect x="14" y="18" width="38" height="44" rx="5" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.8"/><rect x="68" y="18" width="38" height="44" rx="5" fill="#dbe6f9" stroke="#94a3b8" stroke-width="1.8"/><path d="M48 34 L72 34 M66 29 L72 34 L66 39" fill="none" stroke="#3b66e0" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M72 47 L48 47 M54 42 L48 47 L54 52" fill="none" stroke="#a855f7" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>',wellbeing:'<rect width="120" height="80" fill="#e8effa"/><circle cx="60" cy="40" r="24" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.8"/><circle cx="60" cy="40" r="14" fill="#38bdf8" opacity="0.26"/><circle cx="60" cy="40" r="6" fill="#a855f7" opacity="0.85"/><rect x="16" y="58" width="20" height="8" rx="4" fill="#c4d3ee"/><rect x="84" y="16" width="20" height="8" rx="4" fill="#c4d3ee"/>'},d=n[e]||n.workspace;return`<div class="${o}" aria-hidden="true"><svg viewBox="0 0 120 80" preserveAspectRatio="xMidYMid slice">${d}</svg></div>`}var t={view:"my-work",selectedFocusId:null,selectedRequestId:null,requestDetail:null,buildStoryDrawerOpen:!1,buildStoryGroupBy:"date",rulePreviewOpen:!1,addRuleOpen:!1,project:"all",projects:[],reqFilter:"all",reqLayout:"cards",reqSort:"priority",focusSearch:"",artworkMode:be(),idleExpanded:!1,shippedExpanded:!1,ruleStrengthFilter:"all",ruleCarouselIdx:0,editingRuleId:null,pastSort:"newest",showSpecIds:!1,livePopoverOpen:!1,statsPopoverOpen:!1,moreMenuOpen:!1,sseConnected:!1,isProcessing:!1,queueDepth:0,lastCheckedAt:Date.now(),liveStatus:{machinesCount:0,connectedAgents:0,activeAgents:0,agents:[]},overview:{needsYou:[],movingNow:[],allRequests:[],focusAreas:[],suggestedFocusCount:0,otherRequestsCount:0,buildStory:[],buildStoryOverview:null,pendingRulesCount:0,approvedRulesCount:0,monthlyActivity:[],stats:null},rules:[],syncInfo:null,detailOpenSections:new Set(["deliverables"]),initialLoading:!0,scrolled:!1,reviewStack:ue()},xe=document.getElementById("app");de();pe(document.body);function ke(e){try{let s=JSON.parse(e||"[]");return Array.isArray(s)?s.map(String):[]}catch{return[]}}function $e(){let e=new URLSearchParams(location.search),s=e.get("view"),o=e.get("focus"),n=e.get("request");o==="other"?t.view="other":o?(t.view="focus-detail",t.selectedFocusId=o):s==="review-stack"?t.view="review-stack":s==="suggested"?t.view="suggested":s==="rules"?t.view="rules":s==="past-focus"?t.view="past-focus":s==="focus-overview"?t.view="focus-overview":t.view="my-work",n&&(t.selectedRequestId=n,V(n))}function ye(e,s={}){t.view=e;let o=new URLSearchParams;e==="review-stack"||e==="suggested"||e==="rules"||e==="past-focus"||Se(e)?o.set("view",e):e==="other"?o.set("focus","other"):e==="focus-detail"&&t.selectedFocusId&&o.set("focus",t.selectedFocusId);for(let[d,a]of Object.entries(s))o.set(d,a);let n=o.toString();history.replaceState(null,"",n?`/?${n}`:"/")}function Se(e){return e==="focus-overview"}async function x(){let e=t.project!=="all"?`?project=${encodeURIComponent(t.project)}`:"";try{let[s,o,n,d]=await Promise.all([fetch("/api/projects").then(a=>a.json()).catch(()=>({projects:[]})),fetch(`/api/work-view/overview${e}`).then(a=>a.json()).catch(()=>null),fetch("/api/work-view/rules").then(a=>a.json()).catch(()=>({rules:[],syncInfo:null})),fetch("/api/processing-status").then(a=>a.json()).catch(()=>null),me(t.reviewStack,t.project)]);Array.isArray(s.projects)&&(t.projects=s.projects),o&&(t.overview=o),Array.isArray(n.rules)&&(t.rules=n.rules),n.syncInfo&&(t.syncInfo=n.syncInfo),d?.liveStatus&&(t.liveStatus=d.liveStatus),t.lastCheckedAt=Date.now()}finally{t.initialLoading=!1}c()}async function V(e){t.selectedRequestId=e,t.requestDetail=null,c();let s=await fetch(`/api/work-view/requests/${encodeURIComponent(e)}`).then(o=>o.json()).catch(()=>null);t.requestDetail=s,c()}function Ie(){switch(t.view){case"review-stack":return"Review Stack";case"suggested":return"Suggested focus areas";case"focus-overview":return"Focus overview";case"focus-detail":return"Focus area";case"other":return"Other requests";case"rules":return"My Rules";case"past-focus":return"Past focus";default:return"My Work"}}function qe(){let e=H(),s=t.overview.stats;return`
    <header class="topbar ${t.scrolled?"scrolled":""}">
      <div class="topbar-left">
        <div class="brand">
          <span class="${t.isProcessing?"spin":""}" style="display:inline-flex;">${le}</span>
          <span>antigravity-mem</span>
          <span class="brand-sep">\xB7</span>
          <span class="brand-page">${i(Ie())}</span>
        </div>
      </div>
      <div class="topbar-right">
        <select id="wv-project" class="select" aria-label="Project">
          <option value="all" ${t.project==="all"?"selected":""}>All Projects</option>
          ${t.projects.map(o=>`<option value="${i(o)}" ${t.project===o?"selected":""}>${i(R(o))}</option>`).join("")}
        </select>
        <div class="popover-wrap">
          <button type="button" class="pill-btn" id="live-btn">
            <span class="dot ${t.sseConnected?"green":"amber"}"></span>
            ${t.sseConnected?t.liveStatus.connectedAgents>0?`Live \xB7 ${t.liveStatus.connectedAgents} ${t.liveStatus.connectedAgents===1?"agent":"agents"} (${t.liveStatus.activeAgents} active)`:"Live":"Reconnecting"}
          </button>
          ${t.livePopoverOpen?`
            <div class="popover">
              <div style="font-weight:600;margin-bottom:6px;">Connection & Live Agents</div>
              <div style="font-size:12.5px;color:var(--text-secondary);">Local daemon: <strong>${t.sseConnected?"Connected":"Offline"}</strong></div>
              <div style="font-size:12.5px;color:var(--text-secondary);">Machines: <strong>${t.liveStatus.machinesCount}</strong> \xB7 Connected: <strong>${t.liveStatus.connectedAgents}</strong> (${t.liveStatus.activeAgents} active)</div>
              <div style="font-size:12.5px;color:var(--text-secondary);">Compression queue: <span class="mono">${t.queueDepth}</span></div>
              ${t.liveStatus.agents.length>0?`
                <div class="popover-sep"></div>
                <div style="display:flex;flex-direction:column;gap:5px;max-height:180px;overflow-y:auto;">
                  ${t.liveStatus.agents.map(o=>`
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;">
                      <span style="display:flex;align-items:center;gap:5px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                        <span class="dot ${o.status==="working"?"blue":"green"}"></span>
                        <strong>${i(o.project)}</strong>
                        <span class="muted">(${i(o.machineId)})</span>
                      </span>
                      <span class="mono muted" style="flex-shrink:0;">${o.status} \xB7 ${i(D(o.lastActiveAt))}</span>
                    </div>
                  `).join("")}
                </div>
              `:""}
              <div style="font-size:12px;color:var(--text-muted);margin-top:6px;">Checked ${i(j(t.lastCheckedAt))}</div>
            </div>
          `:""}
        </div>
        <div class="popover-wrap">
          <button type="button" class="pill-btn" id="stats-btn">
            \u{1F5C4} ${s?`${s.sessions} sessions`:"Local DB"}
          </button>
          ${t.statsPopoverOpen&&s?`
            <div class="popover">
              <div style="font-weight:600;margin-bottom:8px;">Local Memory Database</div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12px;">
                <div>Sessions: <strong>${s.sessions}</strong></div>
                <div>Observations: <strong>${s.observations}</strong></div>
                <div>Notes: <strong>${s.notes}</strong></div>
                <div>Saved: <strong>~${Number(s.tokensSaved||0).toLocaleString()}t</strong></div>
                <div>Compression: <strong>${s.averageCompressionPct||0}%</strong></div>
                <div>DB Size: <strong>${ae(s.database?.size||0)}</strong></div>
              </div>
            </div>
          `:""}
        </div>
        <a class="pill-btn" href="/viewer">Classic viewer</a>
        <button type="button" class="pill-btn" id="quick-theme-btn" title="Toggle light/dark theme" aria-label="Toggle theme">
          ${document.documentElement.getAttribute("data-theme")==="dark"?"\u2600\uFE0F":"\u{1F319}"}
        </button>
        <div class="popover-wrap">
          <button type="button" class="pill-btn" id="more-btn">\u2022\u2022\u2022</button>
          ${t.moreMenuOpen?`
            <div class="popover">
              <button type="button" class="popover-item" id="refresh-insights-btn">\u21BB Refresh insights now</button>
              <div class="popover-sep"></div>
              <div class="popover-label">Theme</div>
              ${["system","light","dark"].map(o=>`
                <button type="button" class="popover-item" data-theme-choice="${o}">
                  <span>${o==="system"?"System":o==="light"?"Light mode":"Dark mode"}</span>
                  <span>${e===o?"\u2713":""}</span>
                </button>
              `).join("")}
              <div class="popover-sep"></div>
              <button type="button" class="popover-item" id="toggle-ids-btn">
                <span>Show IDs</span>
                <span>${t.showSpecIds?"\u2713":""}</span>
              </button>
            </div>
          `:""}
        </div>
      </div>
    </header>
  `}function Ee(){let e=t.overview,s=(o,n,d)=>`
    <button type="button" class="nav-btn ${t.view===o?"active":""}" data-nav-view="${o}">
      <span>${i(n)}</span>
      ${d?`<span class="mono muted" style="font-size:11px;">${i(d)}</span>`:""}
    </button>
  `;return`
    <aside class="wv-sidebar" aria-label="Pages">
      <div>
        <div class="nav-group-label">My Focus</div>
        ${s("other","Other",e.otherRequestsCount?String(e.otherRequestsCount):void 0)}
        ${s("suggested",`${e.suggestedFocusCount} suggested`)}
        ${s("focus-overview","Focus overview")}
      </div>
      <div>
        <div class="nav-group-label">Monitor</div>
        ${s("my-work","My Work",e.movingNow.length?String(e.movingNow.length):void 0)}
        ${s("review-stack","Review Stack",t.reviewStack.snapshot?.pendingCardIds.length?String(t.reviewStack.snapshot.pendingCardIds.length):void 0)}
      </div>
      <div>
        <div class="nav-group-label">Steer</div>
        ${s("rules","My Rules",e.pendingRulesCount?String(e.pendingRulesCount):void 0)}
        ${s("past-focus","Past focus")}
      </div>
    </aside>
  `}function L(e,s=!1){let o=e.status==="working"?'<span class="badge blue">Working</span>':e.status==="needs_you"?'<span class="badge red">Needs you</span>':e.status==="shipped"?'<span class="badge green">Shipped</span>':'<span class="badge">Idle</span>';return`
    <article class="card interactive" data-open-req="${i(e.id)}">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <span class="badge purple">${i(R(e.project_path))}</span>
          ${e.focus_area_title?`<span class="badge">${i(e.focus_area_title)}</span>`:""}
          ${t.showSpecIds?`<span class="mono muted" style="font-size:11px;">${i(e.id)}</span>`:""}
        </div>
        ${o}
      </div>
      <div style="font-size:15px;font-weight:600;line-height:1.35;">${i(e.title)}</div>
      ${!s&&e.summary?`<div style="font-size:12.5px;color:var(--text-secondary);margin-top:5px;">${i(e.summary.length>180?e.summary.slice(0,180)+"\u2026":e.summary)}</div>`:""}
      ${!s&&e.agent_move?`
        <div class="agent-move-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:2px;">
            <span class="agent-move-label" style="margin:0;">Next step</span>
            <span class="badge ${e.status==="needs_you"?"red":"blue"}" style="font-size:10px;padding:1px 6px;">${i(e.stage)}</span>
          </div>
          <div>${i(e.agent_move)}</div>
        </div>
      `:""}
      <div class="progress-track"><div class="progress-fill ${e.status==="shipped"?"shipped":""}" style="width:${e.progress_pct}%"></div></div>
      <div style="display:flex;align-items:center;justify-content:space-between;font-size:11.5px;color:var(--text-muted);gap:8px;flex-wrap:wrap;">
        <span><strong style="color:var(--text-primary);">${e.progress_pct}%</strong> \xB7 ${i(e.stage)}</span>
        <div style="display:flex;align-items:center;gap:6px;">
          ${e.status==="working"?`<button type="button" class="btn sm" data-req-transition="needs_you" data-req-id="${i(e.id)}">Handoff</button>`:""}
          ${e.status==="needs_you"||e.status==="idle"?`<button type="button" class="btn sm" data-req-transition="working" data-req-id="${i(e.id)}">Resume</button>`:""}
          ${e.status!=="shipped"?`<button type="button" class="btn sm" data-req-transition="shipped" data-req-id="${i(e.id)}">Ship</button>`:""}
          <span>${i(D(e.started_at))}</span>
        </div>
      </div>
    </article>
  `}function G(e=!1){let s=t.focusSearch.trim().toLowerCase(),o=t.overview.focusAreas.filter(n=>e?n.status==="suggested":n.status==="done"||n.status==="dismissed"?!1:s?n.title.toLowerCase().includes(s)||n.description.toLowerCase().includes(s):!0);return e?`
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:16px;">
        <div>
          <h1 style="margin:0;font-size:24px;">Suggested focus areas <span class="badge orange" style="vertical-align:middle;">Your move</span></h1>
          <p class="muted" style="margin:4px 0 0;">Automatically grouped from your session prompts. Keep the ones you want to track.</p>
        </div>
        <span class="mono muted">${o.length} suggested</span>
      </div>
      ${o.length===0?'<div class="empty-box">No pending focus area suggestions. Click "Refresh insights" in the \u2022\u2022\u2022 menu after running sessions.</div>':`
        <div class="grid-2">
          ${o.map(n=>`
            <article class="card">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
                <span class="badge orange">Suggested</span>
                <span class="mono muted" style="font-size:11.5px;">${n.requestCount} requests \xB7 asked ${n.ask_count}\xD7</span>
              </div>
              <div style="font-size:16px;font-weight:600;">${i(n.title)}</div>
              <div style="font-size:13px;color:var(--text-secondary);margin-top:5px;">${i(n.description)}</div>
              ${n.quotes.length?`
                <div class="agent-move-box" style="margin-top:10px;">
                  <div class="agent-move-label">Why it\u2019s suggested</div>
                  <div>\u201C${i(n.quotes[0])}\u201D</div>
                </div>
              `:""}
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">
                <button type="button" class="btn sm primary" data-fa-action="keep" data-fa-id="${i(n.id)}">\u2713 Keep</button>
                <button type="button" class="btn sm" data-fa-action="rename" data-fa-id="${i(n.id)}">Rename</button>
                ${t.overview.focusAreas.length>1?`<button type="button" class="btn sm" data-fa-action="merge" data-fa-id="${i(n.id)}">Merge</button>`:""}
                <button type="button" class="btn sm ghost" data-fa-action="dismiss" data-fa-id="${i(n.id)}">Dismiss</button>
              </div>
            </article>
          `).join("")}
        </div>
      `}
    `:`
    <section style="margin-top:24px;">
      <div>
        <div class="sec-head">The Bigger Picture</div>
        <h2 style="margin:0;font-size:21px;">Your focus areas</h2>
        <div class="muted" style="font-size:13px;margin-top:2px;">What you\u2019re working toward, across your agents and conversations.</div>
      </div>
      <div class="focus-toolbar">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <span class="muted" style="font-size:12.5px;">Artwork</span>
          <div class="segmented" role="group" aria-label="Artwork mode">
            ${["full","compact","off"].map(n=>{let d=n==="full"?"Full":n==="compact"?"Compact":"Off",a=t.artworkMode===n;return`<button type="button" class="${a?"active":""}" data-art-mode="${n}">${a?"\u2713 ":""}${d}</button>`}).join("")}
          </div>
        </div>
        <div>
          <label for="focus-search" class="muted" style="display:block;font-size:12px;margin-bottom:5px;">Find a focus area</label>
          <div class="focus-search-wrap">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
            <input id="focus-search" class="input" type="search" value="${i(t.focusSearch)}" placeholder="Search focus areas\u2026" />
          </div>
        </div>
      </div>
      ${o.length===0?'<div class="empty-box">No focus areas yet. Run sessions or refresh insights to cluster goals.</div>':`
        <div class="grid-2">
          ${o.map(n=>{let d=`${n.requestCount} ${n.requestCount===1?"request":"requests"}`,a=we(n.artwork_key,t.artworkMode),l=t.artworkMode==="full";return`
            <article class="card interactive focus-card ${l?"full-art":""}" data-open-focus="${i(n.id)}">
              ${l?a:""}
              <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;min-width:0;">
                <div style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;">
                  ${l?"":a}
                  <div style="min-width:0;flex:1;">
                    <div class="focus-title">${i(n.title)}</div>
                    <div class="focus-desc">${i(n.description)}</div>
                  </div>
                </div>
                <div style="display:flex;align-items:center;gap:7px;flex-shrink:0;">
                  ${n.workingCount?`<span class="badge blue">${n.workingCount} working</span>`:""}
                  <span class="badge">${d}</span>
                  <span class="muted" style="font-size:16px;line-height:1;">\u203A</span>
                </div>
              </div>
            </article>`}).join("")}
        </div>
      `}
    </section>
  `}function Re(){let e=t.overview,s=e.allRequests.filter(a=>t.reqFilter==="all"?!0:a.status===t.reqFilter);t.reqSort==="recent"&&(s=[...s].sort((a,l)=>l.reviewed_at-a.reviewed_at));let o=s.filter(a=>a.status==="working"),n=s.filter(a=>a.status==="idle"),d=s.filter(a=>a.status==="shipped");return`
    <section style="margin-bottom:20px;">
      <h2 class="sec-head"><span class="dot red"></span> Needs You \xB7 ${e.needsYou.length}</h2>
      ${e.needsYou.length===0?'<div class="muted" style="font-size:13.5px;">Nothing needs you right now.</div>':`
        <div class="grid-2">${e.needsYou.map(a=>L(a)).join("")}</div>
      `}
    </section>

    <section style="margin-bottom:22px;">
      <h2 class="sec-head"><span class="dot blue"></span> Moving Now \xB7 ${e.movingNow.length}</h2>
      ${e.movingNow.length===0?'<div class="muted" style="font-size:13.5px;">No active sessions running at this moment.</div>':`
        <div class="card" style="padding:4px 0;display:flex;flex-direction:column;">
          ${e.movingNow.map((a,l)=>`
            <button type="button" data-open-req="${i(a.id)}" style="display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;padding:10px 16px;background:transparent;border:none;${l>0?"border-top:1px solid var(--border-subtle);":""}cursor:pointer;text-align:left;">
              <span style="font-weight:500;font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${i(a.title)}</span>
              <span class="mono muted" style="font-size:12px;flex-shrink:0;">${a.progress_pct}% \xB7 <span class="dot blue"></span> ${i(D(a.started_at))} \u203A</span>
            </button>
          `).join("")}
        </div>
      `}
    </section>

    ${G(!1)}

    <section style="margin-top:26px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px;">
        <h2 class="sec-head" style="margin:0;">All Requests</h2>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <div class="segmented">
            ${["cards","list","by-project"].map(a=>`
              <button type="button" class="${t.reqLayout===a?"active":""}" data-req-layout="${a}">${a==="cards"?"Cards":a==="list"?"List":"By project"}</button>
            `).join("")}
          </div>
          <div class="segmented">
            <button type="button" class="${t.reqFilter==="all"?"active":""}" data-req-filter="all">All ${e.allRequests.length}</button>
            <button type="button" class="${t.reqFilter==="needs_you"?"active":""}" data-req-filter="needs_you">Needs you ${e.needsYou.length}</button>
            <button type="button" class="${t.reqFilter==="working"?"active":""}" data-req-filter="working">Working ${e.movingNow.length}</button>
            <button type="button" class="${t.reqFilter==="shipped"?"active":""}" data-req-filter="shipped">Shipped ${e.allRequests.filter(a=>a.status==="shipped").length}</button>
          </div>
          <button type="button" class="btn sm" id="manual-refresh-btn">\u21BB Refresh now</button>
        </div>
      </div>

      ${t.reqLayout==="by-project"?(()=>{let a=new Map;for(let l of s){let p=R(l.project_path),v=a.get(p)||[];v.push(l),a.set(p,v)}return Array.from(a.entries()).map(([l,p])=>`
          <div style="margin-bottom:14px;">
            <div class="sec-head">${i(l)} \xB7 ${p.length}</div>
            <div class="grid-2">${p.map(v=>L(v,!1)).join("")}</div>
          </div>
        `).join("")||'<div class="empty-box">No requests match this filter.</div>'})():`
        ${o.length?`
          <div class="${t.reqLayout==="cards"?"grid-2":"timeline-list"}" style="display:grid;gap:10px;${t.reqLayout==="cards"?"grid-template-columns:repeat(2,minmax(0,1fr));":"grid-template-columns:1fr;"}">
            ${o.map(a=>L(a,t.reqLayout==="list")).join("")}
          </div>
        `:""}

        <button type="button" class="bucket-toggle" id="toggle-idle">
          <span>${t.idleExpanded?"\u25BE":"\u25B8"} <span class="dot" style="margin:0 4px;"></span> Idle</span>
          <span class="mono muted">${n.length}</span>
        </button>
        ${t.idleExpanded&&n.length?`
          <div style="display:grid;gap:10px;margin-top:8px;grid-template-columns:${t.reqLayout==="cards"?"repeat(2,minmax(0,1fr))":"1fr"};">
            ${n.map(a=>L(a,t.reqLayout==="list")).join("")}
          </div>
        `:""}

        <button type="button" class="bucket-toggle" id="toggle-shipped">
          <span>${t.shippedExpanded?"\u25BE":"\u25B8"} <span class="dot green" style="margin:0 4px;"></span> Shipped</span>
          <span class="mono muted">${d.length}</span>
        </button>
        ${t.shippedExpanded&&d.length?`
          <div style="display:grid;gap:10px;margin-top:8px;grid-template-columns:${t.reqLayout==="cards"?"repeat(2,minmax(0,1fr))":"1fr"};">
            ${d.map(a=>L(a,t.reqLayout==="list")).join("")}
          </div>
        `:""}
      `}
    </section>

    <section class="card" style="margin-top:24px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px;">
        <div class="sec-head" style="margin:0;">Build Story</div>
        <button type="button" class="btn sm" id="open-story-btn">Read the build story \u2192</button>
      </div>
      ${(()=>{let a=e.buildStoryOverview?.velocity;return`
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-bottom:12px;">
            <div class="card" style="padding:12px;"><div style="font-size:22px;font-weight:700;">${e.needsYou.length}</div><div class="muted" style="font-size:12px;"><span class="dot red"></span> waiting on you</div></div>
            <div class="card" style="padding:12px;"><div style="font-size:22px;font-weight:700;">${a?a.sessionsThisWeek:e.allRequests.filter(l=>l.status!=="shipped").length}</div><div class="muted" style="font-size:12px;"><span class="dot blue"></span> ${a?`sessions / wk (${a.weeklyTrendPct>=0?"+":""}${a.weeklyTrendPct}%)`:"still open"}</div></div>
            ${a?`<div class="card" style="padding:12px;"><div style="font-size:22px;font-weight:700;">${a.shippedThisWeek}</div><div class="muted" style="font-size:12px;"><span class="dot green"></span> shipped / wk</div></div>`:""}
            ${a?`<div class="card" style="padding:12px;"><div style="font-size:22px;font-weight:700;">${a.filesTouchedThisWeek}</div><div class="muted" style="font-size:12px;">files touched / wk</div></div>`:""}
          </div>
        `})()}
      ${(e.buildStoryOverview?.entries||e.buildStory).slice(0,4).map(a=>`
        <div style="display:flex;align-items:center;gap:10px;padding:4px 0;font-size:12.5px;flex-wrap:wrap;">
          <span class="mono muted" style="min-width:92px;">${i(M(a.entry_date))}</span>
          <span style="font-weight:500;">${i(a.title)}</span>
          ${a.milestone?`<span class="badge green">${i(a.milestone)}</span>`:""}
        </div>
      `).join("")||'<div class="muted" style="font-size:12.5px;">No build story entries yet.</div>'}
    </section>
  `}function Be(){let e=t.overview.focusAreas.find(o=>o.id===t.selectedFocusId);if(!e)return'<div class="empty-box">Focus area not found. <button type="button" class="btn sm" data-nav-view="my-work">Back to My Work</button></div>';let s=t.overview.allRequests.filter(o=>o.focus_area_id===e.id);return`
    <div style="margin-bottom:14px;">
      <button type="button" class="btn sm ghost" data-nav-view="focus-overview">\u2190 Focus overview</button>
    </div>
    <article class="card" style="margin-bottom:18px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <span class="badge ${e.status==="kept"?"green":"orange"}">${i(e.status.toUpperCase())}</span>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${e.status==="suggested"?`<button type="button" class="btn sm primary" data-fa-action="keep" data-fa-id="${i(e.id)}">Keep</button>`:""}
          <button type="button" class="btn sm" data-fa-action="rename" data-fa-id="${i(e.id)}">Rename</button>
          <button type="button" class="btn sm" data-fa-action="done" data-fa-id="${i(e.id)}">Mark Done</button>
          <button type="button" class="btn sm ghost" data-fa-action="dismiss" data-fa-id="${i(e.id)}">Dismiss</button>
        </div>
      </div>
      <h1 style="margin:8px 0 4px;font-size:22px;">${i(e.title)}</h1>
      <p style="margin:0;color:var(--text-secondary);">${i(e.description)}</p>
      <div class="muted mono" style="font-size:12px;margin-top:10px;">${s.length} requests \xB7 ${e.shippedCount} shipped \xB7 asked ${e.ask_count}\xD7</div>
      ${e.quotes.length?`
        <div style="margin-top:12px;display:flex;flex-direction:column;gap:6px;">
          ${e.quotes.map(o=>`
            <div class="agent-move-box" style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:0;">
              <span>\u201C${i(o)}\u201D</span>
              <button type="button" class="btn sm" data-copy-prompt="${i(o)}">Copy as prompt</button>
            </div>
          `).join("")}
        </div>
      `:""}
    </article>
    <h2 class="sec-head">Linked Requests \xB7 ${s.length}</h2>
    ${s.length?`<div class="grid-2">${s.map(o=>L(o)).join("")}</div>`:'<div class="empty-box">No requests linked yet.</div>'}
  `}function Ce(){let e=t.rules.filter(l=>l.status==="pending"),s=t.rules.filter(l=>l.status==="approved"),o=e.filter(l=>t.ruleStrengthFilter==="all"||l.strength===t.ruleStrengthFilter),n=o.length?Math.min(t.ruleCarouselIdx,o.length-1):0,d=o[n],a=d&&t.editingRuleId===d.id;return`
    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:18px;">
      <div>
        <h1 style="margin:0;font-size:22px;">${e.length} learned rules waiting for you. ${s.length} rules are on.</h1>
        <p class="muted" style="margin:4px 0 0;">If-then habits extracted from your prompts. Approved rules sync to MY-RULES.md and ~/.gemini/config/rules/my-rules.md.</p>
      </div>
      <button type="button" class="btn primary" id="add-rule-toggle">+ Add rule</button>
    </div>

    ${t.addRuleOpen?`
      <form class="card" id="add-rule-form" style="margin-bottom:16px;display:grid;gap:10px;">
        <strong>Add a behavioral rule</strong>
        <input id="new-rule-when" class="input" placeholder="When (e.g. a task changes core DB or API behavior)" required />
        <input id="new-rule-then" class="input" placeholder="Then (e.g. write a failing test first and run npm run test:unit)" required />
        <div style="display:flex;gap:8px;align-items:center;">
          <select id="new-rule-scope" class="select">
            <option value="everywhere">Everywhere</option>
            ${t.projects.map(l=>`<option value="${i(l)}">${i(R(l))}</option>`).join("")}
          </select>
          <button type="submit" class="btn primary sm">Save & Approve</button>
          <button type="button" class="btn sm ghost" id="cancel-add-rule">Cancel</button>
        </div>
      </form>
    `:""}

    <div class="rules-layout">
      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <div style="display:flex;align-items:center;gap:8px;">
            <strong>Needs your decision</strong>
            <span class="badge red">Your move</span>
          </div>
          <div class="segmented">
            ${["all","strong","steady","light"].map(l=>{let p=l==="all"?e.length:e.filter(v=>v.strength===l).length;return`<button type="button" class="${t.ruleStrengthFilter===l?"active":""}" data-rule-strength="${l}">${l==="all"?"All":l[0].toUpperCase()+l.slice(1)} ${p}</button>`}).join("")}
          </div>
        </div>

        ${d?`
          <article class="card" style="margin-bottom:18px;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="badge">${i(d.scope==="everywhere"?"Everywhere":R(d.scope))}</span>
                <span class="badge ${d.source==="manual"?"blue":"amber"}">${d.source==="manual"?"Manual":"Auto-learned"}</span>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="mono muted" style="font-size:12px;">${n+1} of ${o.length}</span>
                <button type="button" class="btn sm" id="rule-prev" ${n<=0?"disabled":""}>\u2039</button>
                <button type="button" class="btn sm" id="rule-next" ${n>=o.length-1?"disabled":""}>\u203A</button>
              </div>
            </div>
            ${a?`
              <div style="display:grid;gap:8px;">
                <input id="edit-rule-when" class="input" value="${i(d.when_condition)}" />
                <input id="edit-rule-then" class="input" value="${i(d.then_behavior)}" />
                <div style="display:flex;gap:8px;">
                  <button type="button" class="btn sm primary" id="save-edit-rule" data-rule-id="${i(d.id)}">Save & Approve</button>
                  <button type="button" class="btn sm ghost" id="cancel-edit-rule">Cancel</button>
                </div>
              </div>
            `:`
              <div style="font-size:13px;color:var(--text-muted);">When <span style="color:var(--text-primary);font-weight:500;">${i(d.when_condition)}</span></div>
              <div style="font-size:15.5px;font-weight:600;margin-top:4px;">Then ${i(d.then_behavior)}</div>
              <div class="muted" style="font-size:12px;margin-top:8px;">${i(d.strength)} \xB7 seen ${d.repeat_count}\xD7</div>
              ${ke(d.quotes_json).slice(0,2).map(l=>`<div class="agent-move-box">\u201C${i(l)}\u201D</div>`).join("")}
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:14px;">
                <div style="display:flex;gap:8px;">
                  <button type="button" class="btn primary" data-rule-act="approve" data-rule-id="${i(d.id)}">\u2713 Approve</button>
                  <button type="button" class="btn" id="start-edit-rule" data-rule-id="${i(d.id)}">\u270E Edit first</button>
                </div>
                <button type="button" class="btn ghost" data-rule-act="reject" data-rule-id="${i(d.id)}">\u2715 Reject</button>
              </div>
            `}
          </article>
        `:'<div class="empty-box" style="margin-bottom:18px;">All learned rules have been decided!</div>'}

        <h2 class="sec-head">Approved Rules \xB7 ${s.length}</h2>
        ${s.length===0?'<div class="empty-box">No rules approved yet.</div>':`
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${s.map(l=>`
              <div class="card" style="padding:12px;display:flex;align-items:center;justify-content:space-between;gap:10px;">
                <div>
                  <div class="muted" style="font-size:12px;">When ${i(l.when_condition)}</div>
                  <div style="font-weight:600;font-size:13.5px;">Then ${i(l.then_behavior)}</div>
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                  <span class="badge ${l.source==="manual"?"blue":"amber"}">${l.source==="manual"?"Manual":"Auto"}</span>
                  <span class="badge green">${i(l.scope==="everywhere"?"Everywhere":R(l.scope))}</span>
                </div>
              </div>
            `).join("")}
          </div>
        `}
      </div>

      <aside class="card">
        <div class="mono" style="font-weight:700;font-size:13px;">MY-RULES.md</div>
        <div class="muted" style="font-size:12px;margin:4px 0 10px;">${s.length} approved rules synced to Antigravity rules.</div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          <button type="button" class="btn" id="preview-rules-btn">\u{1F441} Preview MY-RULES.md</button>
          <button type="button" class="btn" id="copy-rules-snippet-btn">Copy @MY-RULES.md snippet</button>
          <button type="button" class="btn primary" id="sync-rules-btn">Sync to Antigravity Rules</button>
        </div>
        ${t.syncInfo?`
          <div class="muted mono" style="font-size:11px;margin-top:10px;word-break:break-all;">
            ${i(t.syncInfo.myRulesPath)}<br/>
            ${i(t.syncInfo.antigravityRulesPath)}
          </div>
        `:""}
      </aside>
    </div>
  `}function Te(){let e=t.overview.focusAreas.filter(n=>n.status==="done"),s=[...t.overview.monthlyActivity];t.pastSort==="busiest"&&s.sort((n,d)=>d.count-n.count);let o=Math.max(1,...s.map(n=>n.count));return`
    <section style="margin-bottom:24px;">
      <h2 class="sec-head">Done Areas \xB7 ${e.length}</h2>
      ${e.length===0?'<div class="empty-box">No focus areas marked done yet. Open any focus area and click "Mark Done".</div>':`
        <div class="grid-2">${e.map(n=>`
          <article class="card interactive" data-open-focus="${i(n.id)}">
            <div style="font-weight:600;">${i(n.title)}</div>
            <div class="muted" style="font-size:12px;">${i(n.description)}</div>
          </article>
        `).join("")}</div>
      `}
    </section>

    <section class="card">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
        <h2 class="sec-head" style="margin:0;">Month by Month \xB7 ${s.length} months</h2>
        <div class="segmented">
          <button type="button" class="${t.pastSort==="newest"?"active":""}" data-past-sort="newest">Newest first</button>
          <button type="button" class="${t.pastSort==="busiest"?"active":""}" data-past-sort="busiest">Busiest first</button>
        </div>
      </div>
      ${s.length===0?'<div class="empty-box">No session history yet.</div>':s.map(n=>`
        <div class="bar-row">
          <span class="mono muted">${i(n.month)}</span>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.round(n.count/o*100)}%"></div></div>
          <span class="mono" style="text-align:right;">${n.count}</span>
        </div>
      `).join("")}
    </section>
  `}function Me(){if(!t.selectedRequestId)return"";let e=t.requestDetail,s=e?.request,o=t.overview.focusAreas.filter(n=>n.status!=="dismissed");return`
    <div class="drawer-backdrop" id="req-drawer-backdrop">
      <div class="drawer" role="dialog" aria-label="Request detail">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
          <div style="display:flex;gap:6px;align-items:center;">
            ${s?`<span class="badge ${s.status==="shipped"?"green":s.status==="needs_you"?"red":"blue"}">${i(s.status.toUpperCase())}</span>`:""}
            ${s?`<span class="badge purple">${i(R(s.project_path))}</span>`:""}
          </div>
          <button type="button" class="btn sm ghost" id="close-req-drawer">\u2715</button>
        </div>
        ${e?`
          <h2 style="margin:0 0 8px;font-size:20px;">${i(s.title)}</h2>
          ${s.summary?`<p style="color:var(--text-secondary);font-size:13.5px;">${i(s.summary)}</p>`:""}
          ${s.agent_move?`
            <div class="agent-move-box">
              <div class="agent-move-label">Agent\u2019s move</div>
              <div>${i(s.agent_move)}</div>
            </div>
          `:""}
          <div class="progress-track"><div class="progress-fill ${s.status==="shipped"?"shipped":""}" style="width:${s.progress_pct}%"></div></div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin:10px 0 16px;">
            <select id="move-focus-select" class="select" aria-label="Move to focus area">
              <option value="">Unassigned (Other)</option>
              ${o.map(n=>`<option value="${i(n.id)}" ${s.focus_area_id===n.id?"selected":""}>${i(n.title)}</option>`).join("")}
            </select>
            <div style="display:flex;gap:6px;flex-wrap:wrap;" aria-label="State transitions">
              ${s.status!=="working"?`<button type="button" class="btn sm" data-req-transition="working" data-req-id="${i(s.id)}">Resume Active</button>`:""}
              ${s.status==="working"||s.status==="idle"?`<button type="button" class="btn sm" data-req-transition="needs_you" data-req-id="${i(s.id)}">Human Handoff</button>`:""}
              ${s.status!=="shipped"?`<button type="button" class="btn sm primary" data-req-transition="shipped" data-req-id="${i(s.id)}">Mark Shipped</button>`:""}
              ${s.status!=="idle"?`<button type="button" class="btn sm ghost" data-req-transition="idle" data-req-id="${i(s.id)}">Move to Idle</button>`:""}
            </div>
          </div>

          <div class="card" style="padding:12px;margin-bottom:14px;">
            <div style="font-weight:600;font-size:13px;margin-bottom:6px;">Your reply / Continue session</div>
            <textarea id="reply-prompt-box" class="textarea" rows="3" style="width:100%;" placeholder="Add follow-up instructions to copy with this session's context..."></textarea>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
              <button type="button" class="btn sm primary" id="copy-resume-prompt">Copy context-rich resume prompt</button>
              <button type="button" class="btn sm" id="copy-cli-cmd">Copy CLI command</button>
            </div>
          </div>

          <div class="collapsible-sec">
            <button type="button" class="collapsible-head" data-det-sec="deliverables">
              <span>Deliverables (${e.deliverables?.length||0})</span>
              <span>${t.detailOpenSections.has("deliverables")?"\u25BE":"\u25B8"}</span>
            </button>
            ${t.detailOpenSections.has("deliverables")?`
              <div class="collapsible-body">
                ${e.deliverables?.length?e.deliverables.map(n=>`<div class="mono" style="font-size:11.5px;padding:2px 0;">\u2022 ${i(n)}</div>`).join(""):"No changed files recorded yet."}
              </div>
            `:""}
          </div>

          <div class="collapsible-sec">
            <button type="button" class="collapsible-head" data-det-sec="checkpoints">
              <span>Checkpoints / Workstreams (${e.checkpoints?.length||0})</span>
              <span>${t.detailOpenSections.has("checkpoints")?"\u25BE":"\u25B8"}</span>
            </button>
            ${t.detailOpenSections.has("checkpoints")?`
              <div class="collapsible-body">
                ${e.checkpoints?.length?e.checkpoints.map(n=>`
                  <div style="padding:5px 0;border-bottom:1px solid var(--border-subtle);">
                    <span class="badge">${i(n.reason||"checkpoint")}</span> <span class="mono muted">${i(j(n.created_at))}</span>
                    <div style="margin-top:3px;">${i(n.summary||"")}</div>
                  </div>
                `).join(""):"No mid-session checkpoints recorded."}
              </div>
            `:""}
          </div>

          <div class="collapsible-sec">
            <button type="button" class="collapsible-head" data-det-sec="story">
              <span>Build story (${e.story?.length||0})</span>
              <span>${t.detailOpenSections.has("story")?"\u25BE":"\u25B8"}</span>
            </button>
            ${t.detailOpenSections.has("story")?`
              <div class="collapsible-body">
                ${e.story?.length?e.story.map(n=>`
                  <div style="padding:5px 0;border-bottom:1px solid var(--border-subtle);">
                    <strong>${i(n.title)}</strong> <span class="mono muted">${i(M(n.entry_date))}</span>
                    <div class="muted">${i(n.narrative||"")}</div>
                  </div>
                `).join(""):"No build story steps yet."}
              </div>
            `:""}
          </div>

          <div class="collapsible-sec">
            <button type="button" class="collapsible-head" data-det-sec="records">
              <span>Latest records (${e.observations?.length||0})</span>
              <span>${t.detailOpenSections.has("records")?"\u25BE":"\u25B8"}</span>
            </button>
            ${t.detailOpenSections.has("records")?`
              <div class="collapsible-body">
                ${e.observations?.length?e.observations.map(n=>`
                  <div style="padding:5px 0;border-bottom:1px solid var(--border-subtle);">
                    <strong>${i(n.function_name)}</strong> <span class="mono muted">${i(j(n.timestamp))}</span>
                    <div class="muted">${i(n.compressed_data||n.function_args||"")}</div>
                  </div>
                `).join(""):"No observations yet."}
              </div>
            `:""}
          </div>
        `:'<div class="muted">Loading request details...</div>'}
      </div>
    </div>
  `}function Le(){if(!t.buildStoryDrawerOpen)return"";let e=t.overview,s=e.buildStoryOverview?.velocity,o=e.buildStoryOverview?.entries||e.buildStory,n=e.buildStoryOverview?.groupedByFocus||[],d=a=>`
    <article class="card" style="padding:12px;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <span class="mono muted" style="font-size:11px;">${i(M(a.entry_date))} \xB7 ${i(R(a.project_path))}${a.files_count?` \xB7 ${a.files_count} files`:""}</span>
        ${a.milestone?`<span class="badge green">${i(a.milestone)}</span>`:""}
      </div>
      <div style="font-weight:600;margin:4px 0;">${i(a.title)}</div>
      <div style="font-size:12.5px;color:var(--text-secondary);white-space:pre-wrap;">${i(a.narrative)}</div>
    </article>
  `;return`
    <div class="drawer-backdrop" id="story-drawer-backdrop">
      <div class="drawer" role="dialog" aria-label="Build Story">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
          <strong style="font-size:18px;">Build Story</strong>
          <button type="button" class="btn sm ghost" id="close-story-drawer">\u2715</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;margin-bottom:16px;">
          <div class="card" style="padding:12px;"><div style="font-size:20px;font-weight:700;">${s?s.sessionsThisWeek:e.allRequests.length}</div><div class="muted" style="font-size:12px;">sessions / wk</div></div>
          <div class="card" style="padding:12px;"><div style="font-size:20px;font-weight:700;">${s?s.shippedThisWeek:0}</div><div class="muted" style="font-size:12px;">shipped / wk</div></div>
          <div class="card" style="padding:12px;"><div style="font-size:20px;font-weight:700;">${s?s.filesTouchedThisWeek:0}</div><div class="muted" style="font-size:12px;">files touched / wk</div></div>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
          <div class="sec-head" style="margin:0;">${t.buildStoryGroupBy==="focus"?"By Focus Area":"By Date"}</div>
          <div class="segmented">
            <button type="button" class="${t.buildStoryGroupBy==="date"?"active":""}" data-story-group="date">By Date</button>
            <button type="button" class="${t.buildStoryGroupBy==="focus"?"active":""}" data-story-group="focus">By Focus</button>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:10px;">
          ${t.buildStoryGroupBy==="focus"&&n.length>0?n.map(a=>`
              <div style="margin-bottom:10px;">
                <div class="sec-head" style="margin-bottom:6px;">${i(a.focusTitle)} \xB7 ${a.entries.length}</div>
                <div style="display:flex;flex-direction:column;gap:8px;">${a.entries.map(d).join("")}</div>
              </div>
            `).join(""):o.map(d).join("")||'<div class="empty-box">No build story entries yet.</div>'}
        </div>
      </div>
    </div>
  `}function Ae(){return!t.rulePreviewOpen||!t.syncInfo?"":`
    <div class="modal-backdrop" id="rules-preview-backdrop">
      <div class="modal" style="max-width:680px;padding:20px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <strong class="mono">MY-RULES.md Preview</strong>
          <button type="button" class="btn sm ghost" id="close-rules-preview">\u2715</button>
        </div>
        <pre class="console-pre" style="max-height:60vh;border-radius:8px;padding:14px;">${i(t.syncInfo.markdown||"")}</pre>
      </div>
    </div>
  `}function je(){return`
    <div aria-busy="true" style="display:flex;flex-direction:column;gap:16px;">
      <div class="skeleton-line" style="width:220px;height:22px;"></div>
      <div class="grid-2">
        <div class="skeleton-card"></div>
        <div class="skeleton-card"></div>
      </div>
      <div class="skeleton-line" style="width:160px;height:16px;margin-top:8px;"></div>
      <div class="skeleton" style="height:54px;"></div>
      <div class="skeleton" style="height:54px;"></div>
    </div>
  `}function Oe(){if(t.initialLoading)return je();if(t.view==="review-stack")return ve(t.reviewStack);if(t.view==="suggested")return G(!0);if(t.view==="focus-overview")return G(!1);if(t.view==="focus-detail")return Be();if(t.view==="rules")return Ce();if(t.view==="past-focus")return Te();if(t.view==="other"){let e=t.overview.allRequests.filter(s=>!s.focus_area_id);return`
      <h1 style="margin:0 0 6px;font-size:22px;">Other Requests</h1>
      <p class="muted" style="margin:0 0 16px;">Requests not assigned to a focus area yet.</p>
      ${e.length?`<div class="grid-2">${e.map(s=>L(s)).join("")}</div>`:'<div class="empty-box">All requests are linked to focus areas.</div>'}
    `}return Re()}function c(){xe.innerHTML=`
    ${qe()}
    <div class="wv-layout">
      ${Ee()}
      <main class="wv-main">${Oe()}</main>
    </div>
    ${Me()}
    ${Le()}
    ${Ae()}
  `,_e()}function _e(){let e=document.getElementById("wv-project");e&&(e.onchange=()=>{t.project=e.value,x()}),document.querySelectorAll("[data-nav-view]").forEach(r=>{r.onclick=()=>{let m=r.dataset.navView;ye(m),c()}}),document.querySelectorAll("[data-open-req]").forEach(r=>{r.onclick=()=>{V(r.dataset.openReq||"")}}),document.querySelectorAll("[data-open-focus]").forEach(r=>{r.onclick=()=>{t.selectedFocusId=r.dataset.openFocus||null,ye("focus-detail"),c()}}),document.querySelectorAll("[data-fa-action]").forEach(r=>{r.onclick=async m=>{m.stopPropagation();let g=r.dataset.faId||"",I=r.dataset.faAction||"",A={action:I};if(I==="rename"){let w=window.prompt("New focus area title:");if(!w)return;A.title=w}else if(I==="merge"){let w=t.overview.focusAreas.filter(F=>F.id!==g&&F.status!=="dismissed");if(w.length===0)return;let T=w.map((F,he)=>`${he+1}. ${F.title}`).join(`
`),fe=window.prompt(`Merge into which focus area? Enter number (1-${w.length}):
${T}`),z=Number(fe)-1;if(!Number.isFinite(z)||z<0||z>=w.length)return;A.targetId=w[z].id}await fetch(`/api/work-view/focus/${encodeURIComponent(g)}/action`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(A)}),await x()}}),document.querySelectorAll("[data-copy-prompt]").forEach(r=>{r.onclick=()=>{_(r.dataset.copyPrompt||"","Copied prompt")}});let s=document.getElementById("focus-search");s&&(s.oninput=()=>{t.focusSearch=s.value,c();let r=document.getElementById("focus-search");r&&(r.focus(),r.setSelectionRange(r.value.length,r.value.length))}),document.querySelectorAll("[data-art-mode]").forEach(r=>{r.onclick=()=>{let m=r.dataset.artMode||"compact";t.artworkMode=m;try{localStorage.setItem("antigravity-mem:artwork",m)}catch{}c()}}),document.querySelectorAll("[data-req-layout]").forEach(r=>{r.onclick=()=>{t.reqLayout=r.dataset.reqLayout||"cards",c()}}),document.querySelectorAll("[data-req-filter]").forEach(r=>{r.onclick=()=>{t.reqFilter=r.dataset.reqFilter||"all",c()}});let o=document.getElementById("toggle-idle");o&&(o.onclick=()=>{t.idleExpanded=!t.idleExpanded,c()});let n=document.getElementById("toggle-shipped");n&&(n.onclick=()=>{t.shippedExpanded=!t.shippedExpanded,c()});let d=document.getElementById("open-story-btn");d&&(d.onclick=()=>{t.buildStoryDrawerOpen=!0,c()});let a=document.getElementById("close-story-drawer");a&&(a.onclick=()=>{t.buildStoryDrawerOpen=!1,c()});let l=document.getElementById("story-drawer-backdrop");l&&(l.onclick=r=>{r.target===l&&(t.buildStoryDrawerOpen=!1,c())}),document.querySelectorAll("[data-story-group]").forEach(r=>{r.onclick=()=>{t.buildStoryGroupBy=r.dataset.storyGroup||"date",c()}});let p=document.getElementById("close-req-drawer");p&&(p.onclick=()=>{t.selectedRequestId=null,c()});let v=document.getElementById("req-drawer-backdrop");v&&(v.onclick=r=>{r.target===v&&(t.selectedRequestId=null,c())});let k=document.getElementById("move-focus-select");k&&t.selectedRequestId&&(k.onchange=async()=>{await fetch(`/api/work-view/requests/${encodeURIComponent(t.selectedRequestId)}/move`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({focusAreaId:k.value||null})}),y("Updated focus area"),await x()}),document.querySelectorAll("[data-req-transition]").forEach(r=>{r.onclick=async m=>{m.stopPropagation();let g=r.dataset.reqId||"",I=r.dataset.reqTransition||"";if(!g||!I)return;let A={status:I};if(I==="needs_you"){let T=window.prompt("Handoff note for yourself (optional):");T&&T.trim()&&(A.agentMove=T.trim())}let w=await fetch(`/api/work-requests/${encodeURIComponent(g)}/transition`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(A)});if(!w.ok){let T=await w.json().catch(()=>({}));y(T.error||"Transition rejected");return}y(`Moved request to ${I.replace("_"," ")}`),await x(),t.selectedRequestId===g&&await V(g)}}),document.querySelectorAll("[data-det-sec]").forEach(r=>{r.onclick=()=>{let m=r.dataset.detSec||"";t.detailOpenSections.has(m)?t.detailOpenSections.delete(m):t.detailOpenSections.add(m),c()}});let q=document.getElementById("copy-resume-prompt");q&&t.requestDetail?.request&&(q.onclick=()=>{let r=t.requestDetail.request,m=document.getElementById("reply-prompt-box")?.value.trim(),g=[`Continue previous work on "${r.title}" (session ${r.session_id} in ${r.project_path}):`,r.summary?`Context: ${r.summary}`:"",r.agent_move?`Next step: ${r.agent_move}`:"",m?`Follow-up: ${m}`:""].filter(Boolean).join(`

`);_(g,"Copied resume prompt + context")});let h=document.getElementById("copy-cli-cmd");h&&t.requestDetail?.request&&(h.onclick=()=>{let r=t.requestDetail.request,m=document.getElementById("reply-prompt-box")?.value.trim()||`Continue ${r.title}`;_(`cd "${r.project_path}" && agy "${m.replace(/"/g,'\\"')}"`,"Copied CLI resume command")}),document.querySelectorAll("[data-rule-strength]").forEach(r=>{r.onclick=()=>{t.ruleStrengthFilter=r.dataset.ruleStrength||"all",t.ruleCarouselIdx=0,c()}});let $=document.getElementById("rule-prev");$&&($.onclick=()=>{t.ruleCarouselIdx=Math.max(0,t.ruleCarouselIdx-1),c()});let B=document.getElementById("rule-next");B&&(B.onclick=()=>{t.ruleCarouselIdx+=1,c()}),document.querySelectorAll("[data-rule-act]").forEach(r=>{r.onclick=async()=>{let m=r.dataset.ruleId||"",g=r.dataset.ruleAct||"";await fetch(`/api/work-view/rules/${encodeURIComponent(m)}/action`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:g})}),y(g==="approve"?"Rule approved & synced":"Rule rejected"),await x()}});let E=document.getElementById("start-edit-rule");E&&(E.onclick=()=>{t.editingRuleId=E.dataset.ruleId||null,c()});let C=document.getElementById("cancel-edit-rule");C&&(C.onclick=()=>{t.editingRuleId=null,c()});let S=document.getElementById("save-edit-rule");S&&(S.onclick=async()=>{let r=S.dataset.ruleId||"",m=document.getElementById("edit-rule-when").value,g=document.getElementById("edit-rule-then").value;await fetch(`/api/work-view/rules/${encodeURIComponent(r)}/action`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"edit",whenCondition:m,thenBehavior:g})}),t.editingRuleId=null,y("Rule updated & synced"),await x()});let f=document.getElementById("add-rule-toggle");f&&(f.onclick=()=>{t.addRuleOpen=!t.addRuleOpen,c()});let u=document.getElementById("cancel-add-rule");u&&(u.onclick=()=>{t.addRuleOpen=!1,c()});let W=document.getElementById("add-rule-form");W&&(W.onsubmit=async r=>{r.preventDefault();let m=document.getElementById("new-rule-when").value,g=document.getElementById("new-rule-then").value,I=document.getElementById("new-rule-scope").value;await fetch("/api/work-view/rules",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({whenCondition:m,thenBehavior:g,scope:I})}),t.addRuleOpen=!1,y("Rule added & synced"),await x()});let O=document.getElementById("sync-rules-btn");O&&(O.onclick=async()=>{await fetch("/api/work-view/rules/sync",{method:"POST"}),y("Synced MY-RULES.md and ~/.gemini/config/rules/my-rules.md"),await x()});let J=document.getElementById("preview-rules-btn");J&&(J.onclick=()=>{t.rulePreviewOpen=!0,c()});let K=document.getElementById("close-rules-preview");K&&(K.onclick=()=>{t.rulePreviewOpen=!1,c()});let Q=document.getElementById("copy-rules-snippet-btn");Q&&t.syncInfo?.snippet&&(Q.onclick=()=>{_(t.syncInfo.snippet,"Copied @MY-RULES.md snippet")}),document.querySelectorAll("[data-past-sort]").forEach(r=>{r.onclick=()=>{t.pastSort=r.dataset.pastSort||"newest",c()}});let X=document.getElementById("live-btn");X&&(X.onclick=r=>{r.stopPropagation(),t.livePopoverOpen=!t.livePopoverOpen,t.statsPopoverOpen=!1,t.moreMenuOpen=!1,c()});let Z=document.getElementById("stats-btn");Z&&(Z.onclick=r=>{r.stopPropagation(),t.statsPopoverOpen=!t.statsPopoverOpen,t.livePopoverOpen=!1,t.moreMenuOpen=!1,c()});let ee=document.getElementById("more-btn");ee&&(ee.onclick=r=>{r.stopPropagation(),t.moreMenuOpen=!t.moreMenuOpen,t.livePopoverOpen=!1,t.statsPopoverOpen=!1,c()}),document.querySelectorAll("[data-theme-choice]").forEach(r=>{r.onclick=()=>{P(r.dataset.themeChoice||"system"),t.moreMenuOpen=!1,c()}});let te=document.getElementById("quick-theme-btn");te&&(te.onclick=()=>{let r=document.documentElement.getAttribute("data-theme")==="dark"?"dark":"light";P(r==="dark"?"light":"dark"),c()});let se=document.getElementById("toggle-ids-btn");se&&(se.onclick=()=>{t.showSpecIds=!t.showSpecIds,t.moreMenuOpen=!1,c()});let ne=async()=>{t.moreMenuOpen=!1,y("Refreshing work insights..."),await fetch("/api/work-view/refresh",{method:"POST"}),await x(),y("Insights refreshed")},oe=document.getElementById("refresh-insights-btn");oe&&(oe.onclick=()=>{ne()});let ie=document.getElementById("manual-refresh-btn");ie&&(ie.onclick=()=>{ne()}),t.view==="review-stack"&&ge(t.reviewStack,t.project,c)}document.addEventListener("click",e=>{let s=e.target;(t.livePopoverOpen||t.statsPopoverOpen||t.moreMenuOpen)&&!s?.closest(".popover-wrap")&&(t.livePopoverOpen=!1,t.statsPopoverOpen=!1,t.moreMenuOpen=!1,c())});var U=null;function Pe(){U!==null&&clearTimeout(U),U=window.setTimeout(()=>{U=null,x()},250)}function Y(){if(t.livePopoverOpen){c();return}let e=document.getElementById("live-btn");if(!e)return;let s=t.sseConnected?t.liveStatus.connectedAgents>0?`Live \xB7 ${t.liveStatus.connectedAgents} ${t.liveStatus.connectedAgents===1?"agent":"agents"} (${t.liveStatus.activeAgents} active)`:"Live":"Reconnecting";e.innerHTML=`<span class="dot ${t.sseConnected?"green":"amber"}"></span> ${i(s)}`}ce("/api/work-view/events",e=>{e.type==="processing_status"?(t.isProcessing=!!e.isProcessing,t.queueDepth=Number(e.queueDepth||0),e.liveStatus&&(t.liveStatus=e.liveStatus),Y()):e.type==="initial_load"||e.type==="agent_status"?(e.liveStatus&&(t.liveStatus=e.liveStatus),Y()):(e.type==="work_updated"||e.type==="focus_updated"||e.type==="rules_updated"||e.type==="new_summary"||e.type==="review_stack_updated")&&Pe()},e=>{t.sseConnected=e,Y()});window.addEventListener("scroll",()=>{let e=window.scrollY>24;e!==t.scrolled&&(t.scrolled=e,document.querySelector(".topbar")?.classList.toggle("scrolled",e))},{passive:!0});document.addEventListener("keydown",e=>{if(t.view!=="review-stack"||!t.reviewStack.snapshot)return;let s=e.target?.tagName;if(s==="INPUT"||s==="TEXTAREA"||s==="SELECT")return;let o=N(t.reviewStack.snapshot,t.reviewStack.focusFilter),n=o.cards.length?Math.max(0,Math.min(t.reviewStack.browseIndex,o.cards.length-1)):0,d=t.reviewStack.mode==="work"?o.pending[0]:o.cards[n];if(!d||t.reviewStack.saving)return;let a=e.key.toLowerCase();if(a==="s"&&t.reviewStack.mode==="work")b(t.reviewStack,t.project,{action:"seen",cardId:d.id}).then(l=>{t.reviewStack.lastUndo=l.eventId?{type:"single",eventId:l.eventId}:null,t.reviewStack.notice="Marked as seen.",c()});else if(a==="k"&&t.reviewStack.mode==="work")b(t.reviewStack,t.project,{action:"skip",cardId:d.id}).then(l=>{t.reviewStack.lastUndo=l.eventId?{type:"single",eventId:l.eventId}:null,t.reviewStack.notice="Skipped for now.",c()});else if(a==="b"){let l=!t.reviewStack.snapshot.bookmarks[d.id];b(t.reviewStack,t.project,{action:"bookmark",cardId:d.id,saved:l}).then(()=>{y(l?"Bookmarked card":"Bookmark removed"),c()})}});$e();c();x();})();
