"use strict";(()=>{function o(e){return String(e??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}function _(e){if(!e)return"";try{return new Date(e).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"}).toLowerCase()}catch{return""}}function A(e){if(!e)return"";try{return new Date(e).toLocaleDateString([],{month:"short",day:"numeric"})}catch{return""}}function P(e){if(!e)return"";let s=Math.max(0,Date.now()-e),a=Math.floor(s/6e4);if(a<1)return"just now";if(a<60)return`${a} min`;let n=Math.floor(a/60);if(n<24)return`${n} hr`;let l=Math.floor(n/24);return`${l} ${l===1?"day":"days"}`}function de(e){return!e||e<1024?`${e||0} B`:e<1024*1024?`${(e/1024).toFixed(1)} KB`:`${(e/(1024*1024)).toFixed(2)} MB`}function E(e){if(!e)return"AntigravityMem";let s=e.replace(/\\/g,"/").split("/").filter(Boolean);return s[s.length-1]||e}function h(e){let s=document.querySelector(".toast");s&&s.remove();let a=document.createElement("div");a.className="toast",a.textContent=e,document.body.appendChild(a),setTimeout(()=>a.remove(),2600)}async function z(e,s="Copied to clipboard"){try{await navigator.clipboard.writeText(e),h(s)}catch{let a=document.createElement("textarea");a.value=e,document.body.appendChild(a),a.select(),document.execCommand("copy"),a.remove(),h(s)}}var ce=`
<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-30 12 12)"/>
  <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(30 12 12)"/>
  <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/>
</svg>`,B=(e,s=14)=>`<svg width="${s}" height="${s}" style="width:${s/16}rem;height:${s/16}rem;flex-shrink:0;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${e}</svg>`,C={search:B('<circle cx="11" cy="11" r="7.5"/><path d="m20 20-3.8-3.8"/>',13),clock:B('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),settings:B('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>'),sun:B('<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>'),moon:B('<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>'),database:B('<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.66 3.58 3 8 3s8-1.34 8-3V5"/><path d="M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3"/>'),refresh:B('<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>'),eye:B('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>'),terminal:B('<path d="m4 17 6-6-6-6"/><path d="M12 19h8"/>',15)};var ue="antigravity-mem:theme";function U(){try{let e=localStorage.getItem(ue);if(e==="light"||e==="dark"||e==="system")return e}catch{}return"system"}function F(e){try{localStorage.setItem(ue,e)}catch{}let s=e==="system"?window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light":e;document.documentElement.setAttribute("data-theme",s)}function pe(){let e=U();return F(e),window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change",()=>{U()==="system"&&F("system")}),e}function me(e,s,a){let n=null,l=!1,d=null,r=()=>{l||(n=new EventSource(e),n.onopen=()=>a?.(!0),n.onmessage=p=>{if(p.data)try{s(JSON.parse(p.data))}catch{}},n.onerror=()=>{a?.(!1),n?.close(),l||(d=window.setTimeout(r,2500))})};return r(),()=>{l=!0,d!==null&&clearTimeout(d),n?.close()}}function ve(e){let s=!1,a=!0,n="ALL",l="",d=null,r=document.createElement("button");r.type="button",r.className="console-fab",r.title="Open memory logs",r.setAttribute("aria-label","Open memory logs"),r.innerHTML=C.terminal;let p=document.createElement("div");p.className="console-drawer",p.style.display="none";async function c(){try{l=(await(await fetch("/api/logs")).json()).logs||"",g()}catch{}}function g(){let y=l?l.split(`
`).filter(w=>n==="ALL"||w.includes(`[${n}]`)):[];p.innerHTML=`
      <div style="display:flex;align-items:center;justify-content:space-between;padding:0.5rem 0.875rem;border-bottom:1px solid var(--border-subtle);background:var(--bg-elevated);">
        <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
          <strong style="font-size:0.7812rem;">Daemon Console Logs</strong>
          ${["ALL","INFO","DEBUG","WARN","ERROR"].map(w=>`
            <button type="button" class="pill-btn btn sm ${n===w?"active":""}" data-log-lvl="${w}">${w}</button>
          `).join("")}
        </div>
        <div style="display:flex;align-items:center;gap:0.5rem;">
          <label style="display:inline-flex;align-items:center;gap:0.3125rem;font-size:0.75rem;color:var(--text-secondary);cursor:pointer;">
            <input type="checkbox" id="console-auto" ${a?"checked":""} /> Auto-refresh
          </label>
          <button type="button" class="btn sm" id="console-refresh">Refresh</button>
          <button type="button" class="btn sm" id="console-clear">Clear</button>
          <button type="button" class="btn sm ghost" id="console-close">\u2715</button>
        </div>
      </div>
      <pre class="console-pre">${y.length?o(y.join(`
`)):"No matching log lines yet."}</pre>
    `,p.querySelectorAll("[data-log-lvl]").forEach(w=>{w.onclick=()=>{n=w.dataset.logLvl||"ALL",g()}});let S=p.querySelector("#console-auto");S&&(S.onchange=()=>{a=S.checked});let T=p.querySelector("#console-refresh");T&&(T.onclick=()=>{c()});let R=p.querySelector("#console-clear");R&&(R.onclick=async()=>{await fetch("/api/logs/clear",{method:"POST"}),l="",g()});let M=p.querySelector("#console-close");M&&(M.onclick=()=>b(!1));let I=p.querySelector(".console-pre");I&&(I.scrollTop=I.scrollHeight)}function b(y){s=y??!s,p.style.display=s?"flex":"none",s&&(c(),d===null&&(d=window.setInterval(()=>{s&&a&&c()},2500)))}r.onclick=()=>b(),document.addEventListener("keydown",y=>{y.key==="Escape"&&s&&b(!1)}),e.appendChild(r),e.appendChild(p)}function ge(){return{mode:"work",focusFilter:"",browseIndex:0,loading:!1,saving:!1,snapshot:null,notice:"",lastUndo:null,showHistory:!1,followUpOpen:!1}}function W(e,s){let a=Array.from(new Set(e.cards.map(r=>r.focus))).sort(),n=new Set(e.pendingCardIds),l=s?e.cards.filter(r=>r.focus===s):e.cards,d=l.filter(r=>n.has(r.id));return{areas:a,cards:l,pending:d}}async function ye(e,s){e.loading=!0;try{let a=s!=="all"?`?project=${encodeURIComponent(s)}`:"";e.snapshot=await fetch(`/api/work-view/review-stack${a}`).then(n=>n.json())}catch{e.snapshot={cards:[],pendingCardIds:[],reviews:[],bookmarks:{},followUps:[]}}finally{e.loading=!1}}async function $(e,s,a){e.saving=!0;try{let l=await(await fetch("/api/work-view/review-stack/action",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...a,project:s})})).json();return l.snapshot&&(e.snapshot=l.snapshot),l}finally{e.saving=!1}}function fe(e){if(!e.snapshot)return`
      <div class="stack-toolbar">
        <div class="skeleton-line" style="width:12.5rem;height:1.75rem;"></div>
      </div>
      <div class="skeleton-card" style="height:16.25rem;"></div>
    `;let s=W(e.snapshot,e.focusFilter),a=s.cards.length?Math.max(0,Math.min(e.browseIndex,s.cards.length-1)):0,n=e.mode==="work"?s.pending[0]:s.cards[a],l=n?!!e.snapshot.bookmarks[n.id]:!1;return`
    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;margin-bottom:0.875rem;">
      <div>
        <h1 style="margin:0;font-size:1.375rem;">Review Stack</h1>
        <p class="muted" style="margin:0.25rem 0 0;">Review recent session summaries, notes, and work requests one card at a time. Shortcuts: <span class="mono">S</span> seen \xB7 <span class="mono">K</span> skip \xB7 <span class="mono">B</span> bookmark.</p>
      </div>
      <div style="display:flex;gap:0.5rem;align-items:center;">
        <span class="badge green">${e.snapshot.reviews.filter(r=>r.action==="seen").length} seen</span>
        <button type="button" class="btn sm" id="rs-toggle-history">${e.showHistory?"Hide history":`History (${e.snapshot.followUps.length} follow-ups)`}</button>
      </div>
    </div>

    <div class="stack-toolbar">
      <div style="display:flex;gap:0.5rem;align-items:center;flex-wrap:wrap;">
        <div class="segmented" role="group" aria-label="Review mode">
          <button type="button" class="${e.mode==="work"?"active":""}" data-rs-mode="work">Review queue (${s.pending.length})</button>
          <button type="button" class="${e.mode==="browse"?"active":""}" data-rs-mode="browse">Browse all (${s.cards.length})</button>
        </div>
        <select id="rs-focus-select" class="select" aria-label="Filter by focus">
          <option value="" ${e.focusFilter===""?"selected":""}>All focus areas</option>
          ${s.areas.map(r=>`<option value="${o(r)}" ${e.focusFilter===r?"selected":""}>${o(r)}</option>`).join("")}
        </select>
      </div>
      ${e.lastUndo?'<button type="button" class="btn sm" id="rs-undo-btn">\u21B6 Undo last</button>':""}
    </div>

    ${e.notice?`<div class="badge blue" style="margin-bottom:0.75rem;">${o(e.notice)}</div>`:""}

    ${n?`
      <article class="stack-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:0.375rem;flex-wrap:wrap;">
            <span class="badge ${n.kind==="summary"?"amber":n.kind==="note"?"purple":"blue"}">${o(n.kind[0].toUpperCase()+n.kind.slice(1))}</span>
            <span class="badge">${o(n.focus)}</span>
            <span class="muted mono" style="font-size:0.7188rem;">${o(n.projectName)}</span>
          </div>
          <span class="mono muted" style="font-size:0.7188rem;">
            ${e.mode==="work"?`${s.pending.length} left`:`${a+1} / ${s.cards.length}`} \xB7 ${o(A(n.createdAt))} ${o(_(n.createdAt))}
          </span>
        </div>

        <h2 style="margin:0.75rem 0 0.375rem;font-size:1.125rem;">${o(n.title)}</h2>
        ${n.excerpt?`<blockquote class="stack-excerpt">${o(n.excerpt)}</blockquote>`:""}

        ${n.bullets?.length?`
          <ul style="margin:0.75rem 0 0;padding-left:1.125rem;color:var(--text-secondary);font-size:0.8125rem;">
            ${n.bullets.map(r=>`<li>${o(r)}</li>`).join("")}
          </ul>
        `:""}

        ${n.files?.length?`
          <div style="display:flex;flex-wrap:wrap;gap:0.375rem;margin-top:0.75rem;">
            ${n.files.map(r=>`<span class="badge mono">${o(r)}</span>`).join("")}
          </div>
        `:""}

        ${e.followUpOpen?`
          <form id="rs-followup-form" style="margin-top:0.875rem;display:flex;gap:0.5rem;flex-wrap:wrap;">
            <input id="rs-followup-input" class="input" aria-label="Follow-up reminder" style="flex:1;min-width:13.75rem;" placeholder="Add follow-up reminder for this card..." required />
            <button type="submit" class="btn primary sm">Save follow-up</button>
            <button type="button" class="btn ghost sm" id="rs-followup-cancel">Cancel</button>
          </form>
        `:""}

        <div class="stack-actions">
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
            ${e.mode==="work"?`
              <button type="button" class="btn primary" id="rs-seen-btn" ${e.saving?"disabled":""}>\u2713 Mark seen</button>
              <button type="button" class="btn" id="rs-skip-btn" ${e.saving?"disabled":""}>Skip</button>
              <button type="button" class="btn ghost" id="rs-seen-group-btn" ${e.saving?"disabled":""}>Mark all in \u201C${o(n.focus)}\u201D seen</button>
            `:`
              <button type="button" class="btn" id="rs-prev-btn" ${a<=0?"disabled":""}>\u2039 Previous</button>
              <button type="button" class="btn" id="rs-next-btn" ${a>=s.cards.length-1?"disabled":""}>Next \u203A</button>
            `}
          </div>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
            <button type="button" class="btn sm ${l?"primary":""}" id="rs-bookmark-btn">${l?"\u2605 Bookmarked":"\u2606 Bookmark"}</button>
            <button type="button" class="btn sm" id="rs-followup-toggle">+ Follow-up</button>
            <a class="btn sm ghost" href="/viewer#/sessions/${encodeURIComponent(n.sessionId)}">Open session \u2192</a>
          </div>
        </div>
      </article>
    `:`
      <div class="empty-box">
        <div style="font-size:0.9375rem;font-weight:600;color:var(--text-primary);margin-bottom:0.25rem;">
          ${e.mode==="work"?"All caught up in this queue!":"No review cards yet."}
        </div>
        <div>${e.mode==="work"?"Switch to Browse all to revisit older cards, or run new sessions.":"Summaries, saved notes, and requests will appear here."}</div>
      </div>
    `}

    ${e.showHistory?`
      <section class="card" style="margin-top:1.125rem;">
        <h3 class="sec-head">Follow-ups (${e.snapshot.followUps.length}) &amp; Bookmarks</h3>
        ${e.snapshot.followUps.length===0?'<div class="muted" style="font-size:0.8125rem;">No follow-ups recorded yet.</div>':`
          <div style="display:flex;flex-direction:column;gap:0.5rem;">
            ${e.snapshot.followUps.map(r=>`
              <div style="display:flex;align-items:center;justify-content:space-between;gap:0.625rem;padding:0.5rem 0;border-bottom:1px solid var(--border-subtle);">
                <div>
                  <div style="font-weight:600;font-size:0.8125rem;${r.closed?"text-decoration:line-through;opacity:0.65;":""}">${o(r.note)}</div>
                  <div class="muted" style="font-size:0.7188rem;">${o(r.cardTitle)} \xB7 ${o(A(r.createdAt))}</div>
                </div>
                <button type="button" class="btn sm" data-rs-fu-id="${o(r.id)}" data-rs-fu-closed="${r.closed?"0":"1"}">${r.closed?"Reopen":"Done"}</button>
              </div>
            `).join("")}
          </div>
        `}
      </section>
    `:""}
  `}function he(e,s,a){document.querySelectorAll("[data-rs-mode]").forEach(m=>{m.onclick=()=>{e.mode=m.dataset.rsMode||"work",e.followUpOpen=!1,a()}});let n=document.getElementById("rs-focus-select");n&&(n.onchange=()=>{e.focusFilter=n.value,e.browseIndex=0,a()});let l=document.getElementById("rs-toggle-history");l&&(l.onclick=()=>{e.showHistory=!e.showHistory,a()});let d=e.snapshot?W(e.snapshot,e.focusFilter):null,r=d&&d.cards.length?Math.max(0,Math.min(e.browseIndex,d.cards.length-1)):0,p=d?e.mode==="work"?d.pending[0]:d.cards[r]:void 0,c=document.getElementById("rs-seen-btn");c&&p&&(c.onclick=async()=>{let m=await $(e,s,{action:"seen",cardId:p.id});e.lastUndo=m.eventId?{type:"single",eventId:m.eventId}:null,e.notice="Marked as seen.",e.followUpOpen=!1,a()});let g=document.getElementById("rs-skip-btn");g&&p&&(g.onclick=async()=>{let m=await $(e,s,{action:"skip",cardId:p.id});e.lastUndo=m.eventId?{type:"single",eventId:m.eventId}:null,e.notice="Skipped for now.",e.followUpOpen=!1,a()});let b=document.getElementById("rs-seen-group-btn");b&&p&&(b.onclick=async()=>{let m=await $(e,s,{action:"seen-group",focus:p.focus});e.lastUndo=m.eventId?{type:"group",groupId:m.eventId}:null,e.notice=`Marked all pending cards in ${p.focus} seen.`,a()});let y=document.getElementById("rs-undo-btn");y&&e.lastUndo&&(y.onclick=async()=>{let m=e.lastUndo;m.type==="single"?await $(e,s,{action:"undo",eventId:m.eventId}):await $(e,s,{action:"undo-group",groupId:m.groupId}),e.lastUndo=null,e.notice="Returned to queue.",a()});let S=document.getElementById("rs-bookmark-btn");S&&p&&e.snapshot&&(S.onclick=async()=>{let m=!e.snapshot.bookmarks[p.id];await $(e,s,{action:"bookmark",cardId:p.id,saved:m}),h(m?"Bookmarked card":"Bookmark removed"),a()});let T=document.getElementById("rs-followup-toggle");T&&(T.onclick=()=>{e.followUpOpen=!e.followUpOpen,a()});let R=document.getElementById("rs-followup-cancel");R&&(R.onclick=()=>{e.followUpOpen=!1,a()});let M=document.getElementById("rs-followup-form");M&&p&&(M.onsubmit=async m=>{m.preventDefault();let O=document.getElementById("rs-followup-input")?.value.trim()||"";O&&(await $(e,s,{action:"follow-up",cardId:p.id,note:O}),e.followUpOpen=!1,e.showHistory=!0,h("Follow-up saved"),a())}),document.querySelectorAll("[data-rs-fu-id]").forEach(m=>{m.onclick=async()=>{await $(e,s,{action:"set-follow-up",eventId:m.dataset.rsFuId,closed:m.dataset.rsFuClosed==="1"}),a()}});let I=document.getElementById("rs-prev-btn");I&&(I.onclick=()=>{e.browseIndex=Math.max(0,e.browseIndex-1),a()});let w=document.getElementById("rs-next-btn");w&&d&&(w.onclick=()=>{e.browseIndex=Math.min(d.cards.length-1,e.browseIndex+1),a()})}var t={view:"my-work",selectedFocusId:null,selectedRequestId:null,requestDetail:null,buildStoryDrawerOpen:!1,buildStoryGroupBy:"date",rulePreviewOpen:!1,addRuleOpen:!1,project:"all",projects:[],reqFilter:"all",reqLayout:"list",reqSort:"priority",focusSearch:"",idleExpanded:!1,shippedExpanded:!1,ruleStrengthFilter:"all",ruleCarouselIdx:0,editingRuleId:null,pastSort:"newest",showSpecIds:!1,livePopoverOpen:!1,statsPopoverOpen:!1,moreMenuOpen:!1,sseConnected:!1,isProcessing:!1,queueDepth:0,lastCheckedAt:Date.now(),liveStatus:{machinesCount:0,connectedAgents:0,activeAgents:0,agents:[]},overview:{needsYou:[],movingNow:[],allRequests:[],focusAreas:[],suggestedFocusCount:0,otherRequestsCount:0,buildStory:[],buildStoryOverview:null,pendingRulesCount:0,approvedRulesCount:0,monthlyActivity:[],stats:null},rules:[],syncInfo:null,detailOpenSections:new Set(["deliverables"]),initialLoading:!0,scrolled:!1,reviewStack:ge()},ke=document.getElementById("app");pe();ve(document.body);function xe(e){try{let s=JSON.parse(e||"[]");return Array.isArray(s)?s.map(String):[]}catch{return[]}}function Se(){let e=new URLSearchParams(location.search),s=e.get("view"),a=e.get("focus"),n=e.get("request");a==="other"?t.view="other":a?(t.view="focus-detail",t.selectedFocusId=a):s==="review-stack"?t.view="review-stack":s==="suggested"?t.view="suggested":s==="rules"?t.view="rules":s==="past-focus"?t.view="past-focus":s==="focus-overview"?t.view="focus-overview":t.view="my-work",n&&(t.selectedRequestId=n,Y(n))}function be(e,s={}){t.view=e;let a=new URLSearchParams;e==="review-stack"||e==="suggested"||e==="rules"||e==="past-focus"||Ie(e)?a.set("view",e):e==="other"?a.set("focus","other"):e==="focus-detail"&&t.selectedFocusId&&a.set("focus",t.selectedFocusId);for(let[l,d]of Object.entries(s))a.set(l,d);let n=a.toString();history.replaceState(null,"",n?`/?${n}`:"/")}function Ie(e){return e==="focus-overview"}async function x(){let e=t.project!=="all"?`?project=${encodeURIComponent(t.project)}`:"";try{let[s,a,n,l]=await Promise.all([fetch("/api/projects").then(d=>d.json()).catch(()=>({projects:[]})),fetch(`/api/work-view/overview${e}`).then(d=>d.json()).catch(()=>null),fetch("/api/work-view/rules").then(d=>d.json()).catch(()=>({rules:[],syncInfo:null})),fetch("/api/processing-status").then(d=>d.json()).catch(()=>null),ye(t.reviewStack,t.project)]);Array.isArray(s.projects)&&(t.projects=s.projects),a&&(t.overview=a),Array.isArray(n.rules)&&(t.rules=n.rules),n.syncInfo&&(t.syncInfo=n.syncInfo),l?.liveStatus&&(t.liveStatus=l.liveStatus),t.lastCheckedAt=Date.now()}finally{t.initialLoading=!1}u()}async function Y(e){t.selectedRequestId=e,t.requestDetail=null,u();let s=await fetch(`/api/work-view/requests/${encodeURIComponent(e)}`).then(a=>a.json()).catch(()=>null);t.requestDetail=s,u()}function qe(){switch(t.view){case"review-stack":return"Review Stack";case"suggested":return"Suggested focus areas";case"focus-overview":return"Focus overview";case"focus-detail":return"Focus area";case"other":return"Other requests";case"rules":return"My Rules";case"past-focus":return"Past focus";default:return"My Work"}}function Ee(){let e=U(),s=t.overview.stats,a=document.documentElement.getAttribute("data-theme")==="dark";return`
    <header class="topbar ${t.scrolled?"scrolled":""}">
      <div class="topbar-left">
        <div class="brand">
          <span class="${t.isProcessing?"spin":""}" style="display:inline-flex;">${ce}</span>
          <span>antigravity-mem</span>
          <span class="brand-sep">/</span>
          <span class="brand-page">${o(qe())}</span>
        </div>
      </div>
      <div class="topbar-right">
        <select id="wv-project" class="select" aria-label="Project">
          <option value="all" ${t.project==="all"?"selected":""}>All Projects</option>
          ${t.projects.map(n=>`<option value="${o(n)}" ${t.project===n?"selected":""}>${o(E(n))}</option>`).join("")}
        </select>
        <div class="popover-wrap">
          <button type="button" class="pill-btn" id="live-btn">
            <span class="dot ${t.sseConnected?"green":"amber"}"></span>
            ${t.sseConnected?t.liveStatus.connectedAgents>0?`Live \xB7 ${t.liveStatus.connectedAgents} ${t.liveStatus.connectedAgents===1?"agent":"agents"} (${t.liveStatus.activeAgents} active)`:"Live":"Reconnecting"}
          </button>
          ${t.livePopoverOpen?`
            <div class="popover">
              <div style="font-weight:600;margin-bottom:0.375rem;padding:0 0.25rem;">Connection & Live Agents</div>
              <div style="font-size:0.75rem;color:var(--text-secondary);padding:0 0.25rem;">Local daemon: <strong>${t.sseConnected?"Connected":"Offline"}</strong></div>
              <div style="font-size:0.75rem;color:var(--text-secondary);padding:0 0.25rem;">Machines: <strong>${t.liveStatus.machinesCount}</strong> \xB7 Connected: <strong>${t.liveStatus.connectedAgents}</strong> (${t.liveStatus.activeAgents} active)</div>
              <div style="font-size:0.75rem;color:var(--text-secondary);padding:0 0.25rem;">Compression queue: <span class="mono">${t.queueDepth}</span></div>
              ${t.liveStatus.agents.length>0?`
                <div class="popover-sep"></div>
                <div style="display:flex;flex-direction:column;gap:0.3125rem;max-height:11.25rem;overflow-y:auto;padding:0 0.25rem;">
                  ${t.liveStatus.agents.map(n=>`
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;font-size:0.75rem;">
                      <span style="display:flex;align-items:center;gap:0.3125rem;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                        <span class="dot ${n.status==="working"?"blue":"green"}"></span>
                        <strong>${o(n.project)}</strong>
                        <span class="muted">(${o(n.machineId)})</span>
                      </span>
                      <span class="mono muted" style="flex-shrink:0;">${n.status} \xB7 ${o(P(n.lastActiveAt))}</span>
                    </div>
                  `).join("")}
                </div>
              `:""}
              <div style="font-size:0.7188rem;color:var(--text-muted);margin-top:0.375rem;padding:0 0.25rem;">Checked ${o(_(t.lastCheckedAt))}</div>
            </div>
          `:""}
        </div>
        <div class="popover-wrap">
          <button type="button" class="pill-btn" id="stats-btn" title="Local database stats">
            ${C.database}
            <span>${s?`${s.sessions}`:"DB"}</span>
          </button>
          ${t.statsPopoverOpen&&s?`
            <div class="popover">
              <div style="font-weight:600;margin-bottom:0.375rem;padding:0 0.25rem;">Local Memory Database</div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.375rem;font-size:0.75rem;padding:0 0.25rem 0.25rem;">
                <div>Sessions: <strong>${s.sessions}</strong></div>
                <div>Observations: <strong>${s.observations}</strong></div>
                <div>Notes: <strong>${s.notes}</strong></div>
                <div>Saved: <strong>~${Number(s.tokensSaved||0).toLocaleString()}t</strong></div>
                <div>Compression: <strong>${s.averageCompressionPct||0}%</strong></div>
                <div>DB Size: <strong>${de(s.database?.size||0)}</strong></div>
              </div>
            </div>
          `:""}
        </div>
        <a class="pill-btn" href="/viewer">Timeline</a>
        <button type="button" class="pill-btn icon-only" id="quick-theme-btn" title="Toggle light/dark theme" aria-label="Toggle theme">
          ${a?C.sun:C.moon}
        </button>
        <div class="popover-wrap">
          <button type="button" class="pill-btn" id="more-btn" aria-label="More options">\u2022\u2022\u2022</button>
          ${t.moreMenuOpen?`
            <div class="popover">
              <button type="button" class="popover-item" id="refresh-insights-btn"><span>Refresh insights</span></button>
              <div class="popover-sep"></div>
              <div class="popover-label">Appearance</div>
              ${["system","light","dark"].map(n=>`
                <button type="button" class="popover-item" data-theme-choice="${n}">
                  <span>${n==="system"?"System":n==="light"?"Light":"Dark"}</span>
                  <span>${e===n?"\u2713":""}</span>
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
  `}function Re(){let e=t.overview,s=(a,n,l)=>`
    <button type="button" class="nav-btn ${t.view===a?"active":""}" data-nav-view="${a}">
      <span>${o(n)}</span>
      ${l?`<span class="mono muted" style="font-size:0.6875rem;">${o(l)}</span>`:""}
    </button>
  `;return`
    <aside class="wv-sidebar" aria-label="Pages">
      <div>
        <div class="nav-group-label">Work</div>
        ${s("my-work","My Work",e.movingNow.length?String(e.movingNow.length):void 0)}
        ${s("review-stack","Review Stack",t.reviewStack.snapshot?.pendingCardIds.length?String(t.reviewStack.snapshot.pendingCardIds.length):void 0)}
      </div>
      <div>
        <div class="nav-group-label">Focus</div>
        ${s("focus-overview","Focus areas")}
        ${s("suggested","Suggested",e.suggestedFocusCount?String(e.suggestedFocusCount):void 0)}
        ${s("other","Unassigned",e.otherRequestsCount?String(e.otherRequestsCount):void 0)}
      </div>
      <div>
        <div class="nav-group-label">Steer</div>
        ${s("rules","My Rules",e.pendingRulesCount?String(e.pendingRulesCount):void 0)}
        ${s("past-focus","Past focus")}
      </div>
    </aside>
  `}function Z(e){return e==="working"?'<span class="badge blue"><span class="dot blue"></span>Working</span>':e==="needs_you"?'<span class="badge red"><span class="dot red"></span>Needs you</span>':e==="shipped"?'<span class="badge green">Shipped</span>':'<span class="badge">Idle</span>'}function D(e){return`
    <div class="inset-row interactive" data-open-req="${o(e.id)}" role="button" tabindex="0">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;">
        <div style="min-width:0;flex:1;">
          <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
            <span style="font-weight:600;font-size:0.8438rem;">${o(e.title)}</span>
            ${Z(e.status)}
            ${e.focus_area_title?`<span class="muted" style="font-size:0.75rem;">\xB7 ${o(e.focus_area_title)}</span>`:""}
            ${t.showSpecIds?`<span class="mono muted" style="font-size:0.6875rem;">${o(e.id)}</span>`:""}
          </div>
          ${e.agent_move?`<div class="muted" style="font-size:0.7812rem;margin-top:0.1875rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">Next: ${o(e.agent_move)}</div>`:e.summary?`<div class="muted" style="font-size:0.7812rem;margin-top:0.1875rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${o(e.summary)}</div>`:""}
        </div>
        <div style="display:flex;align-items:center;gap:0.5rem;flex-shrink:0;">
          <span class="mono muted" style="font-size:0.7188rem;">${o(E(e.project_path))} \xB7 ${e.progress_pct}% \xB7 ${o(P(e.started_at))}</span>
          ${e.status==="working"?`<button type="button" class="btn sm" data-req-transition="needs_you" data-req-id="${o(e.id)}">Handoff</button>`:""}
          ${e.status==="needs_you"||e.status==="idle"?`<button type="button" class="btn sm" data-req-transition="working" data-req-id="${o(e.id)}">Resume</button>`:""}
          ${e.status!=="shipped"?`<button type="button" class="btn sm" data-req-transition="shipped" data-req-id="${o(e.id)}">Ship</button>`:""}
        </div>
      </div>
    </div>
  `}function Be(e,s=!1){return`
    <article class="card interactive" data-open-req="${o(e.id)}">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.3125rem;">
        <div style="display:flex;align-items:center;gap:0.375rem;flex-wrap:wrap;font-size:0.75rem;color:var(--text-muted);">
          <span class="mono">${o(E(e.project_path))}</span>
          ${e.focus_area_title?`<span>\xB7 ${o(e.focus_area_title)}</span>`:""}
          ${t.showSpecIds?`<span class="mono" style="font-size:0.6875rem;">\xB7 ${o(e.id)}</span>`:""}
        </div>
        ${Z(e.status)}
      </div>
      <div style="font-size:0.875rem;font-weight:600;line-height:1.35;">${o(e.title)}</div>
      ${!s&&e.summary?`<div style="font-size:0.7812rem;color:var(--text-secondary);margin-top:0.25rem;">${o(e.summary.length>160?e.summary.slice(0,160)+"\u2026":e.summary)}</div>`:""}
      ${!s&&e.agent_move?`
        <div class="agent-move-line">
          <span class="agent-move-label">Next:</span> ${o(e.agent_move)}
        </div>
      `:""}
      <div class="progress-track"><div class="progress-fill ${e.status==="shipped"?"shipped":""}" style="width:${e.progress_pct}%"></div></div>
      <div style="display:flex;align-items:center;justify-content:space-between;font-size:0.7188rem;color:var(--text-muted);gap:0.5rem;flex-wrap:wrap;">
        <span><strong style="color:var(--text-primary);">${e.progress_pct}%</strong> \xB7 ${o(e.stage)} \xB7 ${o(P(e.started_at))}</span>
        <div style="display:flex;align-items:center;gap:0.3125rem;">
          ${e.status==="working"?`<button type="button" class="btn sm" data-req-transition="needs_you" data-req-id="${o(e.id)}">Handoff</button>`:""}
          ${e.status==="needs_you"||e.status==="idle"?`<button type="button" class="btn sm" data-req-transition="working" data-req-id="${o(e.id)}">Resume</button>`:""}
          ${e.status!=="shipped"?`<button type="button" class="btn sm" data-req-transition="shipped" data-req-id="${o(e.id)}">Ship</button>`:""}
        </div>
      </div>
    </article>
  `}function K(e=!1){let s=t.focusSearch.trim().toLowerCase(),a=t.overview.focusAreas.filter(n=>e?n.status==="suggested":n.status==="done"||n.status==="dismissed"?!1:s?n.title.toLowerCase().includes(s)||n.description.toLowerCase().includes(s):!0);return e?`
      <div style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;margin-bottom:0.875rem;">
        <div>
          <h1 style="margin:0;font-size:1.25rem;">Suggested focus areas</h1>
          <p class="muted" style="margin:0.1875rem 0 0;font-size:0.7812rem;">Grouped from your session prompts. Keep the ones you want to track.</p>
        </div>
        <span class="mono muted" style="font-size:0.75rem;">${a.length} suggested</span>
      </div>
      ${a.length===0?'<div class="empty-box">No pending focus area suggestions. Use Refresh insights in the \u2022\u2022\u2022 menu after running sessions.</div>':`
        <div class="inset-group">
          ${a.map(n=>`
            <div class="inset-row">
              <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;">
                <div style="min-width:0;flex:1;">
                  <div style="font-size:0.875rem;font-weight:600;">${o(n.title)}</div>
                  <div style="font-size:0.7812rem;color:var(--text-secondary);margin-top:2px;">${o(n.description)}</div>
                  ${n.quotes.length?`<div class="muted" style="font-size:0.75rem;margin-top:0.375rem;">\u201C${o(n.quotes[0])}\u201D</div>`:""}
                </div>
                <div style="display:flex;flex-direction:column;align-items:flex-end;gap:0.375rem;flex-shrink:0;">
                  <span class="mono muted" style="font-size:0.7188rem;">${n.requestCount} requests \xB7 asked ${n.ask_count}\xD7</span>
                  <div style="display:flex;gap:0.375rem;flex-wrap:wrap;">
                    <button type="button" class="btn sm primary" data-fa-action="keep" data-fa-id="${o(n.id)}">Keep</button>
                    <button type="button" class="btn sm" data-fa-action="rename" data-fa-id="${o(n.id)}">Rename</button>
                    ${t.overview.focusAreas.length>1?`<button type="button" class="btn sm" data-fa-action="merge" data-fa-id="${o(n.id)}">Merge</button>`:""}
                    <button type="button" class="btn sm ghost" data-fa-action="dismiss" data-fa-id="${o(n.id)}">Dismiss</button>
                  </div>
                </div>
              </div>
            </div>
          `).join("")}
        </div>
      `}
    `:`
    <section style="margin-top:1.25rem;">
      <div class="focus-toolbar">
        <h2 class="sec-head" style="margin:0;">Focus areas \xB7 ${a.length}</h2>
        <div class="focus-search-wrap">
          ${C.search}
          <input id="focus-search" class="input" type="search" aria-label="Search focus areas" value="${o(t.focusSearch)}" placeholder="Filter focus areas\u2026" />
        </div>
      </div>
      ${a.length===0?'<div class="empty-box">No focus areas yet. Run sessions or refresh insights to cluster goals.</div>':`
        <div class="inset-group">
          ${a.map(n=>{let l=`${n.requestCount} ${n.requestCount===1?"request":"requests"}`;return`
            <button type="button" class="inset-row interactive focus-row" data-open-focus="${o(n.id)}">
              <div style="min-width:0;flex:1;">
                <div class="focus-title">${o(n.title)}</div>
                <div class="focus-desc">${o(n.description)}</div>
              </div>
              <div style="display:flex;align-items:center;gap:0.5rem;flex-shrink:0;">
                ${n.workingCount?`<span class="badge blue">${n.workingCount} working</span>`:""}
                <span class="mono muted" style="font-size:0.75rem;">${l}</span>
                <span class="muted" style="font-size:0.9375rem;line-height:1;">\u203A</span>
              </div>
            </button>`}).join("")}
        </div>
      `}
    </section>
  `}function Ce(){let e=t.overview,s=e.allRequests.filter(c=>t.reqFilter==="all"?!0:c.status===t.reqFilter);t.reqSort==="recent"&&(s=[...s].sort((c,g)=>g.reviewed_at-c.reviewed_at));let a=s.filter(c=>c.status==="working"),n=s.filter(c=>c.status==="idle"),l=s.filter(c=>c.status==="shipped"),d=e.buildStoryOverview?.velocity,r=(e.buildStoryOverview?.entries||e.buildStory).slice(0,4),p=c=>c.length===0?"":t.reqLayout==="list"?`<div class="inset-group">${c.map(g=>D(g)).join("")}</div>`:`<div class="grid-2">${c.map(g=>Be(g,!1)).join("")}</div>`;return`
    ${e.needsYou.length>0?`
      <section style="margin-bottom:1.25rem;">
        <h2 class="sec-head"><span class="dot red"></span> Needs you \xB7 ${e.needsYou.length}</h2>
        <div class="inset-group">${e.needsYou.map(c=>D(c)).join("")}</div>
      </section>
    `:""}

    <section style="margin-bottom:1.25rem;">
      <h2 class="sec-head"><span class="dot blue"></span> Moving now \xB7 ${e.movingNow.length}</h2>
      ${e.movingNow.length===0?'<div class="muted" style="font-size:0.8125rem;">No active sessions running right now.</div>':`
        <div class="inset-group">
          ${e.movingNow.map(c=>`
            <button type="button" class="inset-row interactive" data-open-req="${o(c.id)}" style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;">
              <span style="font-weight:500;font-size:0.8438rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${o(c.title)}</span>
              <span class="mono muted" style="font-size:0.75rem;flex-shrink:0;">${c.progress_pct}% \xB7 ${o(P(c.started_at))} \u203A</span>
            </button>
          `).join("")}
        </div>
      `}
    </section>

    ${K(!1)}

    <section style="margin-top:1.375rem;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:0.625rem;flex-wrap:wrap;margin-bottom:0.625rem;">
        <h2 class="sec-head" style="margin:0;">All requests \xB7 ${s.length}</h2>
        <div style="display:flex;align-items:center;gap:0.375rem;flex-wrap:wrap;">
          <div class="segmented" role="group" aria-label="Layout">
            ${["list","cards","by-project"].map(c=>`
              <button type="button" class="${t.reqLayout===c?"active":""}" data-req-layout="${c}">${c==="list"?"List":c==="cards"?"Cards":"Project"}</button>
            `).join("")}
          </div>
          <div class="segmented" role="group" aria-label="Filter status">
            <button type="button" class="${t.reqFilter==="all"?"active":""}" data-req-filter="all">All ${e.allRequests.length}</button>
            <button type="button" class="${t.reqFilter==="needs_you"?"active":""}" data-req-filter="needs_you">Needs you ${e.needsYou.length}</button>
            <button type="button" class="${t.reqFilter==="working"?"active":""}" data-req-filter="working">Working ${e.movingNow.length}</button>
            <button type="button" class="${t.reqFilter==="shipped"?"active":""}" data-req-filter="shipped">Shipped ${e.allRequests.filter(c=>c.status==="shipped").length}</button>
          </div>
          <button type="button" class="btn sm" id="manual-refresh-btn" title="Refresh insights">${C.refresh}</button>
        </div>
      </div>

      ${t.reqLayout==="by-project"?(()=>{let c=new Map;for(let g of s){let b=E(g.project_path),y=c.get(b)||[];y.push(g),c.set(b,y)}return Array.from(c.entries()).map(([g,b])=>`
          <div style="margin-bottom:0.75rem;">
            <div class="sec-head">${o(g)} \xB7 ${b.length}</div>
            <div class="inset-group">${b.map(y=>D(y)).join("")}</div>
          </div>
        `).join("")||'<div class="empty-box">No requests match this filter.</div>'})():`
        ${p(a)}

        <button type="button" class="bucket-toggle" id="toggle-idle">
          <span>${t.idleExpanded?"\u25BE":"\u25B8"} Idle</span>
          <span class="mono muted">${n.length}</span>
        </button>
        ${t.idleExpanded&&n.length?`<div style="margin-top:0.5rem;">${p(n)}</div>`:""}

        <button type="button" class="bucket-toggle" id="toggle-shipped">
          <span>${t.shippedExpanded?"\u25BE":"\u25B8"} Shipped</span>
          <span class="mono muted">${l.length}</span>
        </button>
        ${t.shippedExpanded&&l.length?`<div style="margin-top:0.5rem;">${p(l)}</div>`:""}
      `}
    </section>

    <section style="margin-top:1.375rem;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:0.625rem;margin-bottom:0.5rem;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:0.625rem;flex-wrap:wrap;">
          <h2 class="sec-head" style="margin:0;">Build story</h2>
          ${d?`<span class="mono muted" style="font-size:0.75rem;">${d.sessionsThisWeek} sessions \xB7 ${d.shippedThisWeek} shipped \xB7 ${d.filesTouchedThisWeek} files / wk</span>`:""}
        </div>
        <button type="button" class="btn sm ghost" id="open-story-btn">Open story \u2192</button>
      </div>
      ${r.length?`
        <div class="inset-group">
          ${r.map(c=>`
            <div class="inset-row" style="display:flex;align-items:center;gap:0.625rem;font-size:0.7812rem;flex-wrap:wrap;padding:0.5625rem 0.875rem;">
              <span class="mono muted" style="min-width:4.25rem;">${o(A(c.entry_date))}</span>
              <span style="font-weight:500;flex:1;min-width:10rem;">${o(c.title)}</span>
              ${c.milestone?`<span class="badge green">${o(c.milestone)}</span>`:""}
            </div>
          `).join("")}
        </div>
      `:'<div class="muted" style="font-size:0.7812rem;">No build story entries yet.</div>'}
    </section>
  `}function Te(){let e=t.overview.focusAreas.find(a=>a.id===t.selectedFocusId);if(!e)return'<div class="empty-box">Focus area not found. <button type="button" class="btn sm" data-nav-view="my-work">Back to My Work</button></div>';let s=t.overview.allRequests.filter(a=>a.focus_area_id===e.id);return`
    <div style="margin-bottom:0.875rem;">
      <button type="button" class="btn sm ghost" data-nav-view="focus-overview">\u2190 Focus overview</button>
    </div>
    <article class="card" style="margin-bottom:1.125rem;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:0.625rem;flex-wrap:wrap;">
        <span class="badge ${e.status==="kept"?"green":"orange"}">${o(e.status[0].toUpperCase()+e.status.slice(1))}</span>
        <div style="display:flex;gap:0.375rem;flex-wrap:wrap;">
          ${e.status==="suggested"?`<button type="button" class="btn sm primary" data-fa-action="keep" data-fa-id="${o(e.id)}">Keep</button>`:""}
          <button type="button" class="btn sm" data-fa-action="rename" data-fa-id="${o(e.id)}">Rename</button>
          <button type="button" class="btn sm" data-fa-action="done" data-fa-id="${o(e.id)}">Mark Done</button>
          <button type="button" class="btn sm ghost" data-fa-action="dismiss" data-fa-id="${o(e.id)}">Dismiss</button>
        </div>
      </div>
      <h1 style="margin:0.5rem 0 0.25rem;font-size:1.25rem;">${o(e.title)}</h1>
      <p style="margin:0;color:var(--text-secondary);font-size:0.8125rem;">${o(e.description)}</p>
      <div class="muted mono" style="font-size:0.75rem;margin-top:0.5rem;">${s.length} requests \xB7 ${e.shippedCount} shipped \xB7 asked ${e.ask_count}\xD7</div>
      ${e.quotes.length?`
        <div style="margin-top:0.625rem;display:flex;flex-direction:column;gap:0.375rem;">
          ${e.quotes.map(a=>`
            <div class="agent-move-line" style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;margin-top:0;">
              <span>\u201C${o(a)}\u201D</span>
              <button type="button" class="btn sm" data-copy-prompt="${o(a)}">Copy as prompt</button>
            </div>
          `).join("")}
        </div>
      `:""}
    </article>
    <h2 class="sec-head">Linked requests \xB7 ${s.length}</h2>
    ${s.length?`<div class="inset-group">${s.map(a=>D(a)).join("")}</div>`:'<div class="empty-box">No requests linked yet.</div>'}
  `}function Me(){let e=t.rules.filter(r=>r.status==="pending"),s=t.rules.filter(r=>r.status==="approved"),a=e.filter(r=>t.ruleStrengthFilter==="all"||r.strength===t.ruleStrengthFilter),n=a.length?Math.min(t.ruleCarouselIdx,a.length-1):0,l=a[n],d=l&&t.editingRuleId===l.id;return`
    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;margin-bottom:1rem;">
      <div>
        <h1 style="margin:0;font-size:1.25rem;">My Rules <span class="muted" style="font-weight:400;font-size:0.875rem;">\xB7 ${e.length} pending \xB7 ${s.length} active</span></h1>
        <p class="muted" style="margin:0.1875rem 0 0;font-size:0.7812rem;">If-then habits extracted from your prompts. Approved rules sync to MY-RULES.md.</p>
      </div>
      <button type="button" class="btn primary" id="add-rule-toggle">+ Add rule</button>
    </div>

    ${t.addRuleOpen?`
      <form class="card" id="add-rule-form" style="margin-bottom:1rem;display:grid;gap:0.625rem;">
        <strong>Add a behavioral rule</strong>
        <input id="new-rule-when" class="input" aria-label="When condition" placeholder="When (e.g. a task changes core DB or API behavior)" required />
        <input id="new-rule-then" class="input" aria-label="Then behavior" placeholder="Then (e.g. write a failing test first and run npm run test:unit)" required />
        <div style="display:flex;gap:0.5rem;align-items:center;">
          <select id="new-rule-scope" class="select" aria-label="Rule scope">
            <option value="everywhere">Everywhere</option>
            ${t.projects.map(r=>`<option value="${o(r)}">${o(E(r))}</option>`).join("")}
          </select>
          <button type="submit" class="btn primary sm">Save & Approve</button>
          <button type="button" class="btn sm ghost" id="cancel-add-rule">Cancel</button>
        </div>
      </form>
    `:""}

    <div class="rules-layout">
      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.625rem;">
          <strong style="font-size:0.8125rem;">Needs your decision</strong>
          <div class="segmented">
            ${["all","strong","steady","light"].map(r=>{let p=r==="all"?e.length:e.filter(c=>c.strength===r).length;return`<button type="button" class="${t.ruleStrengthFilter===r?"active":""}" data-rule-strength="${r}">${r==="all"?"All":r[0].toUpperCase()+r.slice(1)} ${p}</button>`}).join("")}
          </div>
        </div>

        ${l?`
          <article class="card" style="margin-bottom:1.125rem;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.625rem;">
              <div style="display:flex;align-items:center;gap:0.375rem;flex-wrap:wrap;">
                <span class="badge">${o(l.scope==="everywhere"?"Everywhere":E(l.scope))}</span>
                <span class="badge ${l.source==="manual"?"blue":"amber"}">${l.source==="manual"?"Manual":"Auto-learned"}</span>
              </div>
              <div style="display:flex;align-items:center;gap:0.375rem;">
                <span class="mono muted" style="font-size:0.75rem;">${n+1} of ${a.length}</span>
                <button type="button" class="btn sm" id="rule-prev" aria-label="Previous rule" ${n<=0?"disabled":""}>\u2039</button>
                <button type="button" class="btn sm" id="rule-next" aria-label="Next rule" ${n>=a.length-1?"disabled":""}>\u203A</button>
              </div>
            </div>
            ${d?`
              <div style="display:grid;gap:0.5rem;">
                <input id="edit-rule-when" class="input" aria-label="Edit when condition" value="${o(l.when_condition)}" />
                <input id="edit-rule-then" class="input" aria-label="Edit then behavior" value="${o(l.then_behavior)}" />
                <div style="display:flex;gap:0.5rem;">
                  <button type="button" class="btn sm primary" id="save-edit-rule" data-rule-id="${o(l.id)}">Save & Approve</button>
                  <button type="button" class="btn sm ghost" id="cancel-edit-rule">Cancel</button>
                </div>
              </div>
            `:`
              <div style="font-size:0.8125rem;color:var(--text-muted);">When <span style="color:var(--text-primary);font-weight:500;">${o(l.when_condition)}</span></div>
              <div style="font-size:0.9375rem;font-weight:600;margin-top:0.25rem;">Then ${o(l.then_behavior)}</div>
              <div class="muted" style="font-size:0.75rem;margin-top:0.375rem;">${o(l.strength)} \xB7 seen ${l.repeat_count}\xD7</div>
              ${xe(l.quotes_json).slice(0,2).map(r=>`<div class="agent-move-line">\u201C${o(r)}\u201D</div>`).join("")}
              <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;margin-top:0.875rem;">
                <div style="display:flex;gap:0.5rem;">
                  <button type="button" class="btn primary" data-rule-act="approve" data-rule-id="${o(l.id)}">Approve</button>
                  <button type="button" class="btn" id="start-edit-rule" data-rule-id="${o(l.id)}">Edit first</button>
                </div>
                <button type="button" class="btn ghost" data-rule-act="reject" data-rule-id="${o(l.id)}">Reject</button>
              </div>
            `}
          </article>
        `:'<div class="empty-box" style="margin-bottom:1.125rem;">All learned rules have been decided!</div>'}

        <h2 class="sec-head">Approved rules \xB7 ${s.length}</h2>
        ${s.length===0?'<div class="empty-box">No rules approved yet.</div>':`
          <div class="inset-group">
            ${s.map(r=>`
              <div class="inset-row" style="display:flex;align-items:center;justify-content:space-between;gap:0.625rem;">
                <div>
                  <div class="muted" style="font-size:0.75rem;">When ${o(r.when_condition)}</div>
                  <div style="font-weight:600;font-size:0.8125rem;">Then ${o(r.then_behavior)}</div>
                </div>
                <div style="display:flex;align-items:center;gap:0.375rem;flex-shrink:0;">
                  <span class="badge ${r.source==="manual"?"blue":"amber"}">${r.source==="manual"?"Manual":"Auto"}</span>
                  <span class="badge green">${o(r.scope==="everywhere"?"Everywhere":E(r.scope))}</span>
                </div>
              </div>
            `).join("")}
          </div>
        `}
      </div>

      <aside class="card">
        <div class="mono" style="font-weight:600;font-size:0.8125rem;">MY-RULES.md</div>
        <div class="muted" style="font-size:0.75rem;margin:0.25rem 0 0.625rem;">${s.length} approved rules synced to Antigravity rules.</div>
        <div style="display:flex;flex-direction:column;gap:0.4375rem;">
          <button type="button" class="btn" id="preview-rules-btn">${C.eye} <span>Preview MY-RULES.md</span></button>
          <button type="button" class="btn" id="copy-rules-snippet-btn">Copy @MY-RULES.md snippet</button>
          <button type="button" class="btn primary" id="sync-rules-btn">Sync to Antigravity Rules</button>
        </div>
        ${t.syncInfo?`
          <div class="muted mono" style="font-size:0.6875rem;margin-top:0.625rem;word-break:break-all;">
            ${o(t.syncInfo.myRulesPath)}<br/>
            ${o(t.syncInfo.antigravityRulesPath)}
          </div>
        `:""}
      </aside>
    </div>
  `}function je(){let e=t.overview.focusAreas.filter(n=>n.status==="done"),s=[...t.overview.monthlyActivity];t.pastSort==="busiest"&&s.sort((n,l)=>l.count-n.count);let a=Math.max(1,...s.map(n=>n.count));return`
    <section style="margin-bottom:1.5rem;">
      <h2 class="sec-head">Done Areas \xB7 ${e.length}</h2>
      ${e.length===0?'<div class="empty-box">No focus areas marked done yet. Open any focus area and click "Mark Done".</div>':`
        <div class="grid-2">${e.map(n=>`
          <article class="card interactive" data-open-focus="${o(n.id)}">
            <div style="font-weight:600;">${o(n.title)}</div>
            <div class="muted" style="font-size:0.75rem;">${o(n.description)}</div>
          </article>
        `).join("")}</div>
      `}
    </section>

    <section class="card">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.875rem;">
        <h2 class="sec-head" style="margin:0;">Month by Month \xB7 ${s.length} months</h2>
        <div class="segmented">
          <button type="button" class="${t.pastSort==="newest"?"active":""}" data-past-sort="newest">Newest first</button>
          <button type="button" class="${t.pastSort==="busiest"?"active":""}" data-past-sort="busiest">Busiest first</button>
        </div>
      </div>
      ${s.length===0?'<div class="empty-box">No session history yet.</div>':s.map(n=>`
        <div class="bar-row">
          <span class="mono muted">${o(n.month)}</span>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.round(n.count/a*100)}%"></div></div>
          <span class="mono" style="text-align:right;">${n.count}</span>
        </div>
      `).join("")}
    </section>
  `}function Ae(){if(!t.selectedRequestId)return"";let e=t.requestDetail,s=e?.request,a=t.overview.focusAreas.filter(n=>n.status!=="dismissed");return`
    <div class="drawer-backdrop" id="req-drawer-backdrop">
      <div class="drawer" role="dialog" aria-label="Request detail">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.875rem;">
          <div style="display:flex;gap:0.5rem;align-items:center;">
            ${s?Z(s.status):""}
            ${s?`<span class="mono muted" style="font-size:0.75rem;">${o(E(s.project_path))}</span>`:""}
          </div>
          <button type="button" class="btn sm ghost" id="close-req-drawer" aria-label="Close detail">\u2715</button>
        </div>
        ${e?`
          <h2 style="margin:0 0 0.5rem;font-size:1.1875rem;">${o(s.title)}</h2>
          ${s.summary?`<p style="color:var(--text-secondary);font-size:0.8125rem;">${o(s.summary)}</p>`:""}
          ${s.agent_move?`
            <div class="agent-move-line">
              <div class="agent-move-label">Agent\u2019s move</div>
              <div>${o(s.agent_move)}</div>
            </div>
          `:""}
          <div class="progress-track"><div class="progress-fill ${s.status==="shipped"?"shipped":""}" style="width:${s.progress_pct}%"></div></div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;margin:0.625rem 0 1rem;">
            <select id="move-focus-select" class="select" aria-label="Move to focus area">
              <option value="">Unassigned (Other)</option>
              ${a.map(n=>`<option value="${o(n.id)}" ${s.focus_area_id===n.id?"selected":""}>${o(n.title)}</option>`).join("")}
            </select>
            <div style="display:flex;gap:0.375rem;flex-wrap:wrap;" aria-label="State transitions">
              ${s.status!=="working"?`<button type="button" class="btn sm" data-req-transition="working" data-req-id="${o(s.id)}">Resume Active</button>`:""}
              ${s.status==="working"||s.status==="idle"?`<button type="button" class="btn sm" data-req-transition="needs_you" data-req-id="${o(s.id)}">Human Handoff</button>`:""}
              ${s.status!=="shipped"?`<button type="button" class="btn sm primary" data-req-transition="shipped" data-req-id="${o(s.id)}">Mark Shipped</button>`:""}
              ${s.status!=="idle"?`<button type="button" class="btn sm ghost" data-req-transition="idle" data-req-id="${o(s.id)}">Move to Idle</button>`:""}
            </div>
          </div>

          <div class="card" style="padding:0.75rem;margin-bottom:0.875rem;">
            <label for="reply-prompt-box" style="display:block;font-weight:600;font-size:0.7812rem;margin-bottom:0.375rem;">Your reply / Continue session</label>
            <textarea id="reply-prompt-box" class="textarea" rows="3" style="width:100%;" placeholder="Add follow-up instructions to copy with this session's context..."></textarea>
            <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-top:0.5rem;">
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
                ${e.deliverables?.length?e.deliverables.map(n=>`<div class="mono" style="font-size:0.7188rem;padding:2px 0;">\u2022 ${o(n)}</div>`).join(""):"No changed files recorded yet."}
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
                  <div style="padding:0.3125rem 0;border-bottom:1px solid var(--border-subtle);">
                    <span class="badge">${o(n.reason||"checkpoint")}</span> <span class="mono muted">${o(_(n.created_at))}</span>
                    <div style="margin-top:0.1875rem;">${o(n.summary||"")}</div>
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
                  <div style="padding:0.3125rem 0;border-bottom:1px solid var(--border-subtle);">
                    <strong>${o(n.title)}</strong> <span class="mono muted">${o(A(n.entry_date))}</span>
                    <div class="muted">${o(n.narrative||"")}</div>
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
                  <div style="padding:0.3125rem 0;border-bottom:1px solid var(--border-subtle);">
                    <strong>${o(n.function_name)}</strong> <span class="mono muted">${o(_(n.timestamp))}</span>
                    <div class="muted">${o(n.compressed_data||n.function_args||"")}</div>
                  </div>
                `).join(""):"No observations yet."}
              </div>
            `:""}
          </div>
        `:'<div class="muted">Loading request details...</div>'}
      </div>
    </div>
  `}function Le(){if(!t.buildStoryDrawerOpen)return"";let e=t.overview,s=e.buildStoryOverview?.velocity,a=e.buildStoryOverview?.entries||e.buildStory,n=e.buildStoryOverview?.groupedByFocus||[],l=d=>`
    <article class="card" style="padding:0.75rem;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;">
        <span class="mono muted" style="font-size:0.6875rem;">${o(A(d.entry_date))} \xB7 ${o(E(d.project_path))}${d.files_count?` \xB7 ${d.files_count} files`:""}</span>
        ${d.milestone?`<span class="badge green">${o(d.milestone)}</span>`:""}
      </div>
      <div style="font-weight:600;margin:0.25rem 0;">${o(d.title)}</div>
      <div style="font-size:0.7812rem;color:var(--text-secondary);white-space:pre-wrap;">${o(d.narrative)}</div>
    </article>
  `;return`
    <div class="drawer-backdrop" id="story-drawer-backdrop">
      <div class="drawer" role="dialog" aria-label="Build Story">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.875rem;">
          <strong style="font-size:1.0625rem;">Build Story</strong>
          <button type="button" class="btn sm ghost" id="close-story-drawer" aria-label="Close Build Story">\u2715</button>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(7.5rem,1fr));gap:0.625rem;margin-bottom:1rem;">
          <div class="card" style="padding:0.75rem;"><div style="font-size:1.25rem;font-weight:700;">${s?s.sessionsThisWeek:e.allRequests.length}</div><div class="muted" style="font-size:0.75rem;">sessions / wk</div></div>
          <div class="card" style="padding:0.75rem;"><div style="font-size:1.25rem;font-weight:700;">${s?s.shippedThisWeek:0}</div><div class="muted" style="font-size:0.75rem;">shipped / wk</div></div>
          <div class="card" style="padding:0.75rem;"><div style="font-size:1.25rem;font-weight:700;">${s?s.filesTouchedThisWeek:0}</div><div class="muted" style="font-size:0.75rem;">files touched / wk</div></div>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.75rem;">
          <div class="sec-head" style="margin:0;">${t.buildStoryGroupBy==="focus"?"By Focus Area":"By Date"}</div>
          <div class="segmented">
            <button type="button" class="${t.buildStoryGroupBy==="date"?"active":""}" data-story-group="date">By Date</button>
            <button type="button" class="${t.buildStoryGroupBy==="focus"?"active":""}" data-story-group="focus">By Focus</button>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:0.625rem;">
          ${t.buildStoryGroupBy==="focus"&&n.length>0?n.map(d=>`
              <div style="margin-bottom:0.625rem;">
                <div class="sec-head" style="margin-bottom:0.375rem;">${o(d.focusTitle)} \xB7 ${d.entries.length}</div>
                <div style="display:flex;flex-direction:column;gap:0.5rem;">${d.entries.map(l).join("")}</div>
              </div>
            `).join(""):a.map(l).join("")||'<div class="empty-box">No build story entries yet.</div>'}
        </div>
      </div>
    </div>
  `}function _e(){return!t.rulePreviewOpen||!t.syncInfo?"":`
    <div class="modal-backdrop" id="rules-preview-backdrop">
      <div class="modal" style="max-width:42.5rem;padding:1.25rem;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.625rem;">
          <strong class="mono">MY-RULES.md Preview</strong>
          <button type="button" class="btn sm ghost" id="close-rules-preview" aria-label="Close rules preview">\u2715</button>
        </div>
        <pre class="console-pre" style="max-height:60vh;border-radius:0.5rem;padding:0.875rem;">${o(t.syncInfo.markdown||"")}</pre>
      </div>
    </div>
  `}function Oe(){return`
    <div aria-busy="true" style="display:flex;flex-direction:column;gap:1rem;">
      <div class="skeleton-line" style="width:13.75rem;height:1.375rem;"></div>
      <div class="grid-2">
        <div class="skeleton-card"></div>
        <div class="skeleton-card"></div>
      </div>
      <div class="skeleton-line" style="width:10rem;height:1rem;margin-top:0.5rem;"></div>
      <div class="skeleton" style="height:3.375rem;"></div>
      <div class="skeleton" style="height:3.375rem;"></div>
    </div>
  `}function Pe(){if(t.initialLoading)return Oe();if(t.view==="review-stack")return fe(t.reviewStack);if(t.view==="suggested")return K(!0);if(t.view==="focus-overview")return K(!1);if(t.view==="focus-detail")return Te();if(t.view==="rules")return Me();if(t.view==="past-focus")return je();if(t.view==="other"){let e=t.overview.allRequests.filter(s=>!s.focus_area_id);return`
      <h1 style="margin:0 0 0.25rem;font-size:1.25rem;">Unassigned requests</h1>
      <p class="muted" style="margin:0 0 0.875rem;font-size:0.7812rem;">Requests not linked to a focus area yet.</p>
      ${e.length?`<div class="inset-group">${e.map(s=>D(s)).join("")}</div>`:'<div class="empty-box">All requests are linked to focus areas.</div>'}
    `}return Ce()}function u(){ke.innerHTML=`
    ${Ee()}
    <div class="wv-layout">
      ${Re()}
      <main class="wv-main">${Pe()}</main>
    </div>
    ${Ae()}
    ${Le()}
    ${_e()}
  `,ze()}function ze(){let e=document.getElementById("wv-project");e&&(e.onchange=()=>{t.project=e.value,x()}),document.querySelectorAll("[data-nav-view]").forEach(i=>{i.onclick=()=>{let v=i.dataset.navView;be(v),u()}}),document.querySelectorAll("[data-open-req]").forEach(i=>{i.onclick=()=>{Y(i.dataset.openReq||"")},i.tagName!=="BUTTON"&&i.tagName!=="A"&&(i.onkeydown=v=>{(v.key==="Enter"||v.key===" ")&&(v.preventDefault(),Y(i.dataset.openReq||""))})}),document.querySelectorAll("[data-open-focus]").forEach(i=>{i.onclick=()=>{t.selectedFocusId=i.dataset.openFocus||null,be("focus-detail"),u()}}),document.querySelectorAll("[data-fa-action]").forEach(i=>{i.onclick=async v=>{v.stopPropagation();let f=i.dataset.faId||"",q=i.dataset.faAction||"",L={action:q};if(q==="rename"){let k=window.prompt("New focus area title:");if(!k)return;L.title=k}else if(q==="merge"){let k=t.overview.focusAreas.filter(H=>H.id!==f&&H.status!=="dismissed");if(k.length===0)return;let j=k.map((H,$e)=>`${$e+1}. ${H.title}`).join(`
`),we=window.prompt(`Merge into which focus area? Enter number (1-${k.length}):
${j}`),N=Number(we)-1;if(!Number.isFinite(N)||N<0||N>=k.length)return;L.targetId=k[N].id}await fetch(`/api/work-view/focus/${encodeURIComponent(f)}/action`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(L)}),await x()}}),document.querySelectorAll("[data-copy-prompt]").forEach(i=>{i.onclick=()=>{z(i.dataset.copyPrompt||"","Copied prompt")}});let s=document.getElementById("focus-search");s&&(s.oninput=()=>{t.focusSearch=s.value,u();let i=document.getElementById("focus-search");i&&(i.focus(),i.setSelectionRange(i.value.length,i.value.length))}),document.querySelectorAll("[data-req-layout]").forEach(i=>{i.onclick=()=>{t.reqLayout=i.dataset.reqLayout||"list",u()}}),document.querySelectorAll("[data-req-filter]").forEach(i=>{i.onclick=()=>{t.reqFilter=i.dataset.reqFilter||"all",u()}});let a=document.getElementById("toggle-idle");a&&(a.onclick=()=>{t.idleExpanded=!t.idleExpanded,u()});let n=document.getElementById("toggle-shipped");n&&(n.onclick=()=>{t.shippedExpanded=!t.shippedExpanded,u()});let l=document.getElementById("open-story-btn");l&&(l.onclick=()=>{t.buildStoryDrawerOpen=!0,u()});let d=document.getElementById("close-story-drawer");d&&(d.onclick=()=>{t.buildStoryDrawerOpen=!1,u()});let r=document.getElementById("story-drawer-backdrop");r&&(r.onclick=i=>{i.target===r&&(t.buildStoryDrawerOpen=!1,u())}),document.querySelectorAll("[data-story-group]").forEach(i=>{i.onclick=()=>{t.buildStoryGroupBy=i.dataset.storyGroup||"date",u()}});let p=document.getElementById("close-req-drawer");p&&(p.onclick=()=>{t.selectedRequestId=null,u()});let c=document.getElementById("req-drawer-backdrop");c&&(c.onclick=i=>{i.target===c&&(t.selectedRequestId=null,u())});let g=document.getElementById("move-focus-select");g&&t.selectedRequestId&&(g.onchange=async()=>{await fetch(`/api/work-view/requests/${encodeURIComponent(t.selectedRequestId)}/move`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({focusAreaId:g.value||null})}),h("Updated focus area"),await x()}),document.querySelectorAll("[data-req-transition]").forEach(i=>{i.onclick=async v=>{v.stopPropagation();let f=i.dataset.reqId||"",q=i.dataset.reqTransition||"";if(!f||!q)return;let L={status:q};if(q==="needs_you"){let j=window.prompt("Handoff note for yourself (optional):");j&&j.trim()&&(L.agentMove=j.trim())}let k=await fetch(`/api/work-requests/${encodeURIComponent(f)}/transition`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(L)});if(!k.ok){let j=await k.json().catch(()=>({}));h(j.error||"Transition rejected");return}h(`Moved request to ${q.replace("_"," ")}`),await x(),t.selectedRequestId===f&&await Y(f)}}),document.querySelectorAll("[data-det-sec]").forEach(i=>{i.onclick=()=>{let v=i.dataset.detSec||"";t.detailOpenSections.has(v)?t.detailOpenSections.delete(v):t.detailOpenSections.add(v),u()}});let b=document.getElementById("copy-resume-prompt");b&&t.requestDetail?.request&&(b.onclick=()=>{let i=t.requestDetail.request,v=document.getElementById("reply-prompt-box")?.value.trim(),f=[`Continue previous work on "${i.title}" (session ${i.session_id} in ${i.project_path}):`,i.summary?`Context: ${i.summary}`:"",i.agent_move?`Next step: ${i.agent_move}`:"",v?`Follow-up: ${v}`:""].filter(Boolean).join(`

`);z(f,"Copied resume prompt + context")});let y=document.getElementById("copy-cli-cmd");y&&t.requestDetail?.request&&(y.onclick=()=>{let i=t.requestDetail.request,v=document.getElementById("reply-prompt-box")?.value.trim()||`Continue ${i.title}`;z(`cd "${i.project_path}" && agy "${v.replace(/"/g,'\\"')}"`,"Copied CLI resume command")}),document.querySelectorAll("[data-rule-strength]").forEach(i=>{i.onclick=()=>{t.ruleStrengthFilter=i.dataset.ruleStrength||"all",t.ruleCarouselIdx=0,u()}});let S=document.getElementById("rule-prev");S&&(S.onclick=()=>{t.ruleCarouselIdx=Math.max(0,t.ruleCarouselIdx-1),u()});let T=document.getElementById("rule-next");T&&(T.onclick=()=>{t.ruleCarouselIdx+=1,u()}),document.querySelectorAll("[data-rule-act]").forEach(i=>{i.onclick=async()=>{let v=i.dataset.ruleId||"",f=i.dataset.ruleAct||"";await fetch(`/api/work-view/rules/${encodeURIComponent(v)}/action`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:f})}),h(f==="approve"?"Rule approved & synced":"Rule rejected"),await x()}});let R=document.getElementById("start-edit-rule");R&&(R.onclick=()=>{t.editingRuleId=R.dataset.ruleId||null,u()});let M=document.getElementById("cancel-edit-rule");M&&(M.onclick=()=>{t.editingRuleId=null,u()});let I=document.getElementById("save-edit-rule");I&&(I.onclick=async()=>{let i=I.dataset.ruleId||"",v=document.getElementById("edit-rule-when").value,f=document.getElementById("edit-rule-then").value;await fetch(`/api/work-view/rules/${encodeURIComponent(i)}/action`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"edit",whenCondition:v,thenBehavior:f})}),t.editingRuleId=null,h("Rule updated & synced"),await x()});let w=document.getElementById("add-rule-toggle");w&&(w.onclick=()=>{t.addRuleOpen=!t.addRuleOpen,u()});let m=document.getElementById("cancel-add-rule");m&&(m.onclick=()=>{t.addRuleOpen=!1,u()});let G=document.getElementById("add-rule-form");G&&(G.onsubmit=async i=>{i.preventDefault();let v=document.getElementById("new-rule-when").value,f=document.getElementById("new-rule-then").value,q=document.getElementById("new-rule-scope").value;await fetch("/api/work-view/rules",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({whenCondition:v,thenBehavior:f,scope:q})}),t.addRuleOpen=!1,h("Rule added & synced"),await x()});let O=document.getElementById("sync-rules-btn");O&&(O.onclick=async()=>{await fetch("/api/work-view/rules/sync",{method:"POST"}),h("Synced MY-RULES.md and ~/.gemini/config/rules/my-rules.md"),await x()});let Q=document.getElementById("preview-rules-btn");Q&&(Q.onclick=()=>{t.rulePreviewOpen=!0,u()});let X=document.getElementById("close-rules-preview");X&&(X.onclick=()=>{t.rulePreviewOpen=!1,u()});let ee=document.getElementById("copy-rules-snippet-btn");ee&&t.syncInfo?.snippet&&(ee.onclick=()=>{z(t.syncInfo.snippet,"Copied @MY-RULES.md snippet")}),document.querySelectorAll("[data-past-sort]").forEach(i=>{i.onclick=()=>{t.pastSort=i.dataset.pastSort||"newest",u()}});let te=document.getElementById("live-btn");te&&(te.onclick=i=>{i.stopPropagation(),t.livePopoverOpen=!t.livePopoverOpen,t.statsPopoverOpen=!1,t.moreMenuOpen=!1,u()});let se=document.getElementById("stats-btn");se&&(se.onclick=i=>{i.stopPropagation(),t.statsPopoverOpen=!t.statsPopoverOpen,t.livePopoverOpen=!1,t.moreMenuOpen=!1,u()});let ne=document.getElementById("more-btn");ne&&(ne.onclick=i=>{i.stopPropagation(),t.moreMenuOpen=!t.moreMenuOpen,t.livePopoverOpen=!1,t.statsPopoverOpen=!1,u()}),document.querySelectorAll("[data-theme-choice]").forEach(i=>{i.onclick=()=>{F(i.dataset.themeChoice||"system"),t.moreMenuOpen=!1,u()}});let oe=document.getElementById("quick-theme-btn");oe&&(oe.onclick=()=>{let i=document.documentElement.getAttribute("data-theme")==="dark"?"dark":"light";F(i==="dark"?"light":"dark"),u()});let ae=document.getElementById("toggle-ids-btn");ae&&(ae.onclick=()=>{t.showSpecIds=!t.showSpecIds,t.moreMenuOpen=!1,u()});let ie=async()=>{t.moreMenuOpen=!1,h("Refreshing work insights..."),await fetch("/api/work-view/refresh",{method:"POST"}),await x(),h("Insights refreshed")},re=document.getElementById("refresh-insights-btn");re&&(re.onclick=()=>{ie()});let le=document.getElementById("manual-refresh-btn");le&&(le.onclick=()=>{ie()}),t.view==="review-stack"&&he(t.reviewStack,t.project,u)}document.addEventListener("click",e=>{let s=e.target;(t.livePopoverOpen||t.statsPopoverOpen||t.moreMenuOpen)&&!s?.closest(".popover-wrap")&&(t.livePopoverOpen=!1,t.statsPopoverOpen=!1,t.moreMenuOpen=!1,u())});var V=null;function Fe(){V!==null&&clearTimeout(V),V=window.setTimeout(()=>{V=null,x()},250)}function J(){if(t.livePopoverOpen){u();return}let e=document.getElementById("live-btn");if(!e)return;let s=t.sseConnected?t.liveStatus.connectedAgents>0?`Live \xB7 ${t.liveStatus.connectedAgents} ${t.liveStatus.connectedAgents===1?"agent":"agents"} (${t.liveStatus.activeAgents} active)`:"Live":"Reconnecting";e.innerHTML=`<span class="dot ${t.sseConnected?"green":"amber"}"></span> ${o(s)}`}me("/api/work-view/events",e=>{e.type==="processing_status"?(t.isProcessing=!!e.isProcessing,t.queueDepth=Number(e.queueDepth||0),e.liveStatus&&(t.liveStatus=e.liveStatus),J()):e.type==="initial_load"||e.type==="agent_status"?(e.liveStatus&&(t.liveStatus=e.liveStatus),J()):(e.type==="work_updated"||e.type==="focus_updated"||e.type==="rules_updated"||e.type==="new_summary"||e.type==="review_stack_updated")&&Fe()},e=>{t.sseConnected=e,J()});window.addEventListener("scroll",()=>{let e=window.scrollY>24;e!==t.scrolled&&(t.scrolled=e,document.querySelector(".topbar")?.classList.toggle("scrolled",e))},{passive:!0});document.addEventListener("keydown",e=>{if(t.view!=="review-stack"||!t.reviewStack.snapshot)return;let s=e.target?.tagName;if(s==="INPUT"||s==="TEXTAREA"||s==="SELECT")return;let a=W(t.reviewStack.snapshot,t.reviewStack.focusFilter),n=a.cards.length?Math.max(0,Math.min(t.reviewStack.browseIndex,a.cards.length-1)):0,l=t.reviewStack.mode==="work"?a.pending[0]:a.cards[n];if(!l||t.reviewStack.saving)return;let d=e.key.toLowerCase();if(d==="s"&&t.reviewStack.mode==="work")$(t.reviewStack,t.project,{action:"seen",cardId:l.id}).then(r=>{t.reviewStack.lastUndo=r.eventId?{type:"single",eventId:r.eventId}:null,t.reviewStack.notice="Marked as seen.",u()});else if(d==="k"&&t.reviewStack.mode==="work")$(t.reviewStack,t.project,{action:"skip",cardId:l.id}).then(r=>{t.reviewStack.lastUndo=r.eventId?{type:"single",eventId:r.eventId}:null,t.reviewStack.notice="Skipped for now.",u()});else if(d==="b"){let r=!t.reviewStack.snapshot.bookmarks[l.id];$(t.reviewStack,t.project,{action:"bookmark",cardId:l.id,saved:r}).then(()=>{h(r?"Bookmarked card":"Bookmark removed"),u()})}});Se();u();x();})();
