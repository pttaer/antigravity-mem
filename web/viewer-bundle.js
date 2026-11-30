"use strict";(()=>{function o(e){return String(e??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}function ae(e){if(!e)return"";try{return new Date(e).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"}).toLowerCase()}catch{return""}}function M(e){if(!e)return"";try{return new Date(e).toLocaleDateString([],{month:"short",day:"numeric"})}catch{return""}}function T(e){let s=new Date(e),n=s.getFullYear(),i=String(s.getMonth()+1).padStart(2,"0"),l=String(s.getDate()).padStart(2,"0");return`${n}-${i}-${l}`}function H(e){let s=new Date,n=new Date(e),i=T(s.getTime()),l=T(s.getTime()-864e5),y=T(e),p=n.toLocaleDateString([],{month:"short",day:"numeric"}).toUpperCase();return y===i?`TODAY \xB7 ${p}`:y===l?`YESTERDAY \xB7 ${p}`:p}function O(e){if(!e)return"";let s=Math.max(0,Date.now()-e),n=Math.floor(s/6e4);if(n<1)return"just now";if(n<60)return`${n} min`;let i=Math.floor(n/60);if(i<24)return`${i} hr`;let l=Math.floor(i/24);return`${l} ${l===1?"day":"days"}`}function S(e,s="clock"){return e?s==="relative"?`${O(e)} ago`:ae(e):""}function P(e){if(!e)return"AntigravityMem";let s=e.replace(/\\/g,"/").split("/").filter(Boolean);return s[s.length-1]||e}function w(e){let s=document.querySelector(".toast");s&&s.remove();let n=document.createElement("div");n.className="toast",n.textContent=e,document.body.appendChild(n),setTimeout(()=>n.remove(),2600)}async function q(e,s="Copied to clipboard"){try{await navigator.clipboard.writeText(e),w(s)}catch{let n=document.createElement("textarea");n.value=e,document.body.appendChild(n),n.select(),document.execCommand("copy"),n.remove(),w(s)}}var N=`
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
</svg>`;var U="antigravity-mem:theme";function D(){try{let e=localStorage.getItem(U);if(e==="light"||e==="dark"||e==="system")return e}catch{}return"system"}function C(e){try{localStorage.setItem(U,e)}catch{}let s=e==="system"?window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light":e;document.documentElement.setAttribute("data-theme",s)}function z(){let e=D();return C(e),window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change",()=>{D()==="system"&&C("system")}),e}function G(e,s,n){let i=null,l=!1,y=null,p=()=>{l||(i=new EventSource(e),i.onopen=()=>n?.(!0),i.onmessage=a=>{if(a.data)try{s(JSON.parse(a.data))}catch{}},i.onerror=()=>{n?.(!1),i?.close(),l||(y=window.setTimeout(p,2500))})};return p(),()=>{l=!0,y!==null&&clearTimeout(y),i?.close()}}function Q(e){let s=!1,n=!0,i="ALL",l="",y=null,p=document.createElement("button");p.type="button",p.className="console-fab",p.title="Open memory logs",p.textContent=">_";let a=document.createElement("div");a.className="console-drawer",a.style.display="none";async function m(){try{l=(await(await fetch("/api/logs")).json()).logs||"",f()}catch{}}function f(){let g=l?l.split(`
`).filter(r=>i==="ALL"||r.includes(`[${i}]`)):[];a.innerHTML=`
      <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 14px;border-bottom:1px solid var(--border-subtle);background:var(--bg-elevated);">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <strong style="font-size:12.5px;">Daemon Console Logs</strong>
          ${["ALL","INFO","DEBUG","WARN","ERROR"].map(r=>`
            <button type="button" class="pill-btn btn sm ${i===r?"active":""}" data-log-lvl="${r}">${r}</button>
          `).join("")}
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;color:var(--text-secondary);cursor:pointer;">
            <input type="checkbox" id="console-auto" ${n?"checked":""} /> Auto-refresh
          </label>
          <button type="button" class="btn sm" id="console-refresh">Refresh</button>
          <button type="button" class="btn sm" id="console-clear">Clear</button>
          <button type="button" class="btn sm ghost" id="console-close">\u2715</button>
        </div>
      </div>
      <pre class="console-pre">${g.length?o(g.join(`
`)):"No matching log lines yet."}</pre>
    `,a.querySelectorAll("[data-log-lvl]").forEach(r=>{r.onclick=()=>{i=r.dataset.logLvl||"ALL",f()}});let b=a.querySelector("#console-auto");b&&(b.onchange=()=>{n=b.checked});let $=a.querySelector("#console-refresh");$&&($.onclick=()=>{m()});let I=a.querySelector("#console-clear");I&&(I.onclick=async()=>{await fetch("/api/logs/clear",{method:"POST"}),l="",f()});let j=a.querySelector("#console-close");j&&(j.onclick=()=>c(!1));let E=a.querySelector(".console-pre");E&&(E.scrollTop=E.scrollHeight)}function c(g){s=g??!s,a.style.display=s?"flex":"none",s&&(m(),y===null&&(y=window.setInterval(()=>{s&&n&&m()},2500)))}p.onclick=()=>c(),document.addEventListener("keydown",g=>{g.key==="Escape"&&s&&c(!1)}),e.appendChild(p),e.appendChild(a)}function K(e){if(e.entryKind!=="observation")return!1;let s=(e.subtitle||"").trim();if(!s.startsWith("Action: ")||s==="Action: turn_synthesis"||s==="Action: memory_observe")return!1;let n=e.facts||[],i=(e.title||"").trim(),l=(e.narrative||"").trim(),y=/^(Read|Searched|Ran|Edited)\s+/i.test(i)||l===i||l.startsWith("Captured call to ");return n.length<=1&&y}function L(e){let s=[],n=0;for(;n<e.length;){let i=e[n];if(i.entryKind!=="prompt"){s.push(i),n++;continue}let l=(i.promptText||"").trim(),y=[i],p=n+1;for(;p<e.length&&e[p].entryKind==="prompt"&&(e[p].promptText||"").trim()===l;)y.push(e[p]),p++;y.length>=2?s.push({entryKind:"folded-prompt",uid:`fold-${i.uid}`,promptText:i.promptText||"(empty prompt)",items:y}):s.push(i),n=p}return s}function _(e,s,n,i){let l=`${s}:${e}`;return i===l?'<span class="muted mono" style="font-size:11px;">Deleting\u2026</span>':n===l?`
      <span class="inline-confirm" role="group" aria-label="Confirm delete">
        <span class="inline-confirm-label">Delete?</span>
        <button type="button" class="btn sm danger" data-del-confirm="${o(e)}" data-del-kind="${s}">Confirm</button>
        <button type="button" class="btn sm ghost" data-del-cancel>Cancel</button>
      </span>
    `:`<button type="button" class="btn sm ghost" data-del-arm="${o(e)}" data-del-kind="${s}" title="Delete ${s}">\u{1F5D1} Delete</button>`}function W(){return{sessionId:null,loading:!1,error:null,data:null,checkpoints:[],checkpointIndex:null,kindFilter:"all",query:""}}async function Y(e,s){e.sessionId=s,e.loading=!0,e.error=null;try{let[n,i]=await Promise.all([fetch(`/api/sessions/${encodeURIComponent(s)}`),fetch(`/api/sessions/${encodeURIComponent(s)}/checkpoints`).catch(()=>null)]);if(!n.ok)throw new Error(n.status===404?"Session not found":`HTTP ${n.status}`);e.data=await n.json();let l=i&&i.ok?await i.json().catch(()=>null):null;e.checkpoints=Array.isArray(l?.checkpoints)?l.checkpoints:e.data?.checkpoints||[],e.checkpointIndex=e.checkpoints.length>0?e.checkpoints.length-1:null}catch(n){e.data=null,e.checkpoints=[],e.checkpointIndex=null,e.error=n?.message||"Failed to load session"}finally{e.loading=!1}}function J(e,s){if(e.loading)return`
      <div style="margin-bottom:14px;"><button type="button" class="btn sm ghost" id="sd-back-btn">\u2190 Sessions</button></div>
      <div class="skeleton-card" style="height:180px;margin-bottom:14px;"></div>
      <div class="skeleton-card" style="height:120px;"></div>
    `;if(e.error||!e.data)return`
      <div style="margin-bottom:14px;"><button type="button" class="btn sm ghost" id="sd-back-btn">\u2190 Sessions</button></div>
      <div class="empty-box">${o(e.error||"Session not found.")}</div>
    `;let n=e.data.session,i=e.data.summary,l=e.data.observations||[],y=e.query.trim().toLowerCase(),p=l.filter(c=>e.kindFilter!=="all"&&String(c.type||"other").toLowerCase()!==e.kindFilter?!1:y?`${c.title||""} ${c.narrative||""} ${c.subtitle||""}`.toLowerCase().includes(y):!0),a=p.map(c=>({...c,entryKind:"observation",uid:`sd-obs-${c.raw_id||c.id}`,filterKind:String(c.type||"other").toLowerCase(),createdAt:Number(c.created_at_epoch||Date.now()),numericId:c.id,rawId:c.raw_id,filesRead:A(c.files_read),filesModified:A(c.files_modified),facts:A(c.facts),concepts:A(c.concepts)})),m=L(a),f=["all","discovery","change","feature","decision","bugfix"];return`
    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
      <button type="button" class="btn sm ghost" id="sd-back-btn">\u2190 All Sessions</button>
      <div style="display:flex;align-items:center;gap:8px;">
        <span class="badge ${n.status==="active"?"blue":"green"}">${o(String(n.status||"").toUpperCase())}</span>
        ${_(n.id,"session",s.armedDeleteKey,s.busyDeleteKey)}
      </div>
    </div>

    <div style="margin-bottom:16px;">
      <h1 style="margin:0;font-size:22px;">${o(n.title||"Session Detail")}</h1>
      <div class="muted mono" style="font-size:12px;margin-top:4px;">
        ${o(n.project||"")} \xB7 Started ${o(M(n.created_at))} ${o(S(n.created_at,s.timeMode))} (${o(O(n.created_at))} ago) \xB7 ${l.length} observations
      </div>
    </div>

    ${n.summary||i?.completed?`<div style="margin-bottom:18px;">${s.renderSummary({uid:`sum-${n.id}`,entryKind:"summary",filterKind:"summary",title:i?.request||n.title||"Session Summary",project:n.project||"AntigravityMem",createdAt:Number(i?.created_at_epoch||n.created_at),numericId:i?.id,sessionId:n.id,investigated:i?.investigated||"",learned:i?.learned||"",completed:i?.completed||"",nextSteps:i?.next_steps||"",notes:i?.notes||""})}</div>`:""}

    ${e.checkpoints.length>0?(()=>{let c=Math.max(0,Math.min(e.checkpointIndex??e.checkpoints.length-1,e.checkpoints.length-1)),g=e.checkpoints[c],b=null;if(g?.summary_json)try{b=JSON.parse(g.summary_json)}catch{}return`
        <section class="card" style="margin-bottom:18px;" aria-label="Turn progression">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
            <div style="display:flex;align-items:center;gap:8px;">
              <strong style="font-size:13.5px;">Turn Progression</strong>
              <span class="badge blue">Turn ${Number(g.prompt_number||c+1)} / ${e.checkpoints.length}</span>
              <span class="badge">${o(g.reason||"turn")}</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              <button type="button" class="btn sm" id="sd-chk-prev" ${c<=0?"disabled":""}>\u2039 Prev</button>
              <button type="button" class="btn sm" id="sd-chk-next" ${c>=e.checkpoints.length-1?"disabled":""}>Next \u203A</button>
            </div>
          </div>
          ${e.checkpoints.length>1?`
            <input id="sd-chk-range" type="range" min="0" max="${e.checkpoints.length-1}" value="${c}" style="width:100%;margin-bottom:10px;accent-color:var(--accent-primary);" aria-label="Scrub summary checkpoints" />
          `:""}
          <div class="mono muted" style="font-size:11.5px;margin-bottom:6px;">
            ${o(M(g.created_at))} ${o(S(g.created_at,s.timeMode))}
            ${g.prompt_chars?` \xB7 ${Number(g.prompt_chars).toLocaleString()} chars`:""}
          </div>
          <div class="mem-body">${o(g.summary||"")}</div>
          ${b?.filesChanged?.length?`
            <div class="file-chips" style="margin-top:8px;">
              ${b.filesChanged.slice(0,8).map($=>`<span class="file-chip">${o($)}</span>`).join("")}
            </div>
          `:""}
        </section>
      `})():""}

    <div class="chip-row">
      ${f.map(c=>`
        <button type="button" class="pill-btn ${e.kindFilter===c?"active":""}" data-sd-kind="${c}">
          ${e.kindFilter===c?"\u2713 ":""}${c==="all"?"All":c[0].toUpperCase()+c.slice(1)}
        </button>
      `).join("")}
    </div>

    <div class="search-row">
      <div class="search-wrap">
        <span class="search-icon">\u{1F50D}</span>
        <input id="sd-search-input" class="input" type="search" value="${o(e.query)}" placeholder="Filter observations in this session..." />
      </div>
      <span class="mono muted" style="font-size:12px;margin-left:auto;">${p.length} of ${l.length}</span>
    </div>

    ${m.length===0?'<div class="empty-box">No observations match this filter in this session.</div>':`
      <div class="timeline-list">
        ${m.map(c=>c.entryKind==="folded-prompt"?"":s.renderObservation(c)).join("")}
      </div>
    `}
  `}function A(e){if(Array.isArray(e))return e.map(String);if(typeof e=="string"&&e.trim())try{let s=JSON.parse(e);return Array.isArray(s)?s.map(String):[]}catch{}return[]}function V(e,s,n){let i=document.getElementById("sd-back-btn");i&&(i.onclick=n);let l=document.getElementById("sd-chk-prev");l&&(l.onclick=()=>{e.checkpointIndex=Math.max(0,(e.checkpointIndex??0)-1),s()});let y=document.getElementById("sd-chk-next");y&&(y.onclick=()=>{e.checkpointIndex=Math.min(e.checkpoints.length-1,(e.checkpointIndex??0)+1),s()});let p=document.getElementById("sd-chk-range");p&&(p.oninput=()=>{e.checkpointIndex=Number(p.value),s()}),document.querySelectorAll("[data-sd-kind]").forEach(m=>{m.onclick=()=>{e.kindFilter=m.dataset.sdKind||"all",s()}});let a=document.getElementById("sd-search-input");a&&(a.oninput=()=>{e.query=a.value,s();let m=document.getElementById("sd-search-input");m&&(m.focus(),m.setSelectionRange(m.value.length,m.value.length))})}var re=[{key:"all",label:"All"},{key:"prompt",label:"Prompt"},{key:"summary",label:"Summary"},{key:"discovery",label:"Discovery"},{key:"change",label:"Change"},{key:"feature",label:"Feature"},{key:"decision",label:"Decision"},{key:"bugfix",label:"Bugfix"},{key:"security_note",label:"Security Note"},{key:"other",label:"Other"}],t={mode:"timeline",project:"all",projects:[],kindFilter:"all",showRawSteps:!1,searchQuery:"",hybridResults:null,hybridMode:"",entries:[],counts:{},sessions:[],sessionsHasMore:!1,timelineOffset:0,timelineHasMore:!1,isProcessing:!1,queueDepth:0,sseConnected:!1,expandedNarratives:new Set,obsViewMode:new Map,expandedSummarySections:new Map,expandedSessions:new Set,expandedFolds:new Set,timeMode:"clock",armedDeleteKey:null,busyDeleteKey:null,scrolled:!1,initialLoading:!0,sessionDetail:W(),openMenuUid:null,moreMenuOpen:!1,settingsOpen:!1,welcomeOpen:!1,settings:{recentLimit:5,summaryBudgetChars:2e4,injectApprovedRules:!0,autoFilterNoise:!0,model:"",port:37788,stopDebounceMs:3e5},contextPreview:"Loading context preview...",stats:null},le=document.getElementById("app");z();Q(document.body);function B(e){if(Array.isArray(e))return e.map(String);if(typeof e=="string"&&e.trim())try{let s=JSON.parse(e);return Array.isArray(s)?s.map(String):[]}catch{}return[]}function ee(e){let s=String(e.type||"other").toLowerCase(),n=new Set(["discovery","change","feature","decision","bugfix"]);return{uid:`obs-${e.raw_id||e.id}-${e.created_at_epoch}`,entryKind:"observation",filterKind:n.has(s)?s:"other",title:e.title||e.subtitle||"Observation",project:e.project||"AntigravityMem",createdAt:Number(e.created_at_epoch||Date.now()),numericId:e.id,rawId:e.raw_id,subtitle:e.subtitle,narrative:e.narrative||"",facts:B(e.facts),filesRead:B(e.files_read),filesModified:B(e.files_modified),concepts:B(e.concepts)}}function te(e){return{uid:`sum-${e.session_id||e.id}`,entryKind:"summary",filterKind:"summary",title:e.request||"Session Summary",project:e.project||"AntigravityMem",createdAt:Number(e.created_at_epoch||Date.now()),numericId:e.id,sessionId:e.session_id,investigated:e.investigated||"",learned:e.learned||"",completed:e.completed||"",nextSteps:e.next_steps||"",notes:e.notes||""}}function se(e){return{uid:`prm-${e.content_session_id||e.id}`,entryKind:"prompt",filterKind:"prompt",title:"User Prompt",project:e.project||"AntigravityMem",createdAt:Number(e.created_at_epoch||Date.now()),numericId:e.id,sessionId:e.content_session_id,promptText:e.prompt_text||""}}async function F(){let e=t.project!=="all"?`&project=${encodeURIComponent(t.project)}`:"";try{let[s,n,i,l,y,p]=await Promise.all([fetch("/api/projects").then(m=>m.json()).catch(()=>({projects:[]})),fetch(`/api/timeline/counts?${e.replace(/^&/,"")}`).then(m=>m.json()).catch(()=>({counts:{}})),fetch(`/api/observations?offset=${t.timelineOffset}&limit=50${e}`).then(m=>m.json()).catch(()=>({items:[]})),fetch(`/api/summaries?offset=${t.timelineOffset}&limit=50${e}`).then(m=>m.json()).catch(()=>({items:[]})),fetch(`/api/prompts?offset=${t.timelineOffset}&limit=50${e}`).then(m=>m.json()).catch(()=>({items:[]})),fetch("/api/stats").then(m=>m.json()).catch(()=>null)]);Array.isArray(s.projects)&&(t.projects=s.projects),n.counts&&(t.counts=n.counts),p&&(t.stats=p);let a=[...(i.items||[]).map(ee),...(l.items||[]).map(te),...(y.items||[]).map(se)];if(t.timelineOffset===0)t.entries=a;else{let m=new Set(t.entries.map(f=>f.uid));for(let f of a)m.has(f.uid)||t.entries.push(f)}t.entries.sort((m,f)=>f.createdAt-m.createdAt),t.timelineHasMore=!!(i.hasMore||l.hasMore||y.hasMore)}finally{t.initialLoading=!1}u()}async function R(){let e=t.project!=="all"?`&project=${encodeURIComponent(t.project)}`:"",s=t.searchQuery?`&q=${encodeURIComponent(t.searchQuery)}`:"",n=await fetch(`/api/sessions?offset=0&limit=100${e}${s}`).then(i=>i.json()).catch(()=>({items:[]}));t.sessions=n.items||[],t.sessionsHasMore=!!n.hasMore,u()}async function ce(){let e=t.searchQuery.trim();if(!e){t.hybridResults=null,u();return}let s=t.project!=="all"?`&project=${encodeURIComponent(t.project)}`:"",n=await fetch(`/api/search/hybrid?q=${encodeURIComponent(e)}&limit=30${s}`).then(i=>i.json()).catch(()=>({items:[],mode:"error"}));t.hybridResults=n.items||[],t.hybridMode=n.mode||"fts5",u()}async function de(){t.settingsOpen=!0,u();let e=t.project!=="all"?t.project:t.projects[0]||"",[s,n]=await Promise.all([fetch("/api/settings").then(i=>i.json()).catch(()=>t.settings),fetch(`/api/context/preview?project=${encodeURIComponent(e)}`).then(i=>i.text()).catch(()=>"Unavailable")]);t.settings={...t.settings,...s},t.contextPreview=n,u()}function me(){let e=t.searchQuery.trim().toLowerCase();return t.entries.filter(s=>t.kindFilter!=="all"&&s.filterKind!==t.kindFilter||!t.showRawSteps&&!e&&t.kindFilter==="all"&&K(s)?!1:e?`${s.title} ${s.narrative||""} ${s.completed||""} ${s.investigated||""} ${s.learned||""} ${s.nextSteps||""} ${s.notes||""} ${s.promptText||""} ${s.project} ${(s.filesModified||[]).join(" ")} ${(s.filesRead||[]).join(" ")}`.toLowerCase().includes(e):!0)}function pe(e){return e==="summary"?"amber":e==="prompt"?"purple":e==="bugfix"?"red":e==="feature"?"green":e==="decision"?"orange":"blue"}function ue(){let e=D(),s=`<span id="viewer-proc-pill" class="badge blue" style="${t.queueDepth>0||t.isProcessing?"":"display:none;"}">${t.queueDepth} queued</span>`;return`
    <header class="topbar ${t.scrolled?"scrolled":""}">
      <div class="topbar-left">
        <a class="pill-btn" href="/">\u2190 My Work</a>
        <div class="brand">
          <span id="viewer-brand-logo" class="${t.isProcessing?"spin":""}" style="display:inline-flex;">${N}</span>
          <span>antigravity-mem</span>
          ${s}
        </div>
      </div>
      <div class="topbar-right">
        <span id="viewer-sse-pill" class="badge ${t.sseConnected?"green":""}">
          <span class="dot ${t.sseConnected?"green":"amber"}"></span>
          ${t.sseConnected?"Live":"Connecting"}
        </span>
        <button type="button" class="pill-btn" id="time-mode-btn" title="Toggle clock vs relative timestamps">\u{1F552} ${t.timeMode==="clock"?"Clock":"Relative"}</button>
        <select id="project-select" class="select" aria-label="Project">
          <option value="all" ${t.project==="all"?"selected":""}>All Projects</option>
          ${t.projects.map(n=>`<option value="${o(n)}" ${t.project===n?"selected":""}>${o(P(n))}</option>`).join("")}
        </select>
        <button type="button" class="pill-btn" id="settings-btn" title="Settings & Context Preview">\u2699 Settings</button>
        <button type="button" class="pill-btn" id="quick-theme-btn" title="Toggle light/dark theme" aria-label="Toggle theme">
          ${document.documentElement.getAttribute("data-theme")==="dark"?"\u2600\uFE0F":"\u{1F319}"}
        </button>
        <button type="button" class="pill-btn" id="welcome-btn" title="How it works">?</button>
        <div class="popover-wrap">
          <button type="button" class="pill-btn" id="more-btn">\u2022\u2022\u2022</button>
          ${t.moreMenuOpen?`
            <div class="popover" id="more-menu">
              <div class="popover-label">Theme</div>
              ${["system","light","dark"].map(n=>`
                <button type="button" class="popover-item" data-theme-choice="${n}">
                  <span>${n==="system"?"System":n==="light"?"Light mode":"Dark mode"}</span>
                  <span>${e===n?"\u2713":""}</span>
                </button>
              `).join("")}
              <div class="popover-sep"></div>
              <a class="popover-item" href="/">Open My Work dashboard \u2192</a>
            </div>
          `:""}
        </div>
      </div>
    </header>
  `}function ne(e){let s=t.expandedSummarySections.get(e.uid)||new Set,n=s.has("__all__"),i=[{key:"investigated",label:"Investigated",value:e.investigated},{key:"learned",label:"Learned",value:e.learned},{key:"completed",label:"Completed",value:e.completed}].filter(a=>!!a.value),l=[{key:"notes",label:"Notes",value:e.notes}].filter(a=>!!a.value),y=[...i,...l],p=y.length+(e.nextSteps?1:0);return`
    <article class="card mem-card">
      <div class="mem-top">
        <div class="mem-meta">
          <span class="badge amber">SESSION SUMMARY</span>
          <span class="badge purple">Antigravity</span>
          <span>${o(e.project)}</span>
        </div>
        <span class="mono muted" style="font-size:11.5px;">${o(S(e.createdAt,t.timeMode))}</span>
      </div>
      <div class="mem-title">${o(e.title)}</div>
      ${i.filter(a=>n||s.has(a.key)).map(a=>`
        <div class="section-box"><strong>${o(a.label)}:</strong> ${o(a.value)}</div>
      `).join("")}
      ${e.nextSteps?`
        <div class="next-steps-box">
          <div class="next-steps-label">\u21AA Next Steps</div>
          <div>${o(e.nextSteps)}</div>
        </div>
      `:""}
      ${l.filter(a=>n||s.has(a.key)).map(a=>`
        <div class="section-box"><strong>${o(a.label)}:</strong> ${o(a.value)}</div>
      `).join("")}
      ${y.length>0?`
        <div class="section-pills">
          ${y.map(a=>`
            <button type="button" class="pill-btn btn sm ${n||s.has(a.key)?"active":""}" data-sum-uid="${o(e.uid)}" data-sum-sec="${a.key}">
              ${o(a.label)}
            </button>
          `).join("")}
          <button type="button" class="pill-btn btn sm ${n?"active":""}" data-sum-uid="${o(e.uid)}" data-sum-sec="__all__">
            ${n?"Hide sections":`Show all sections (${p})`}
          </button>
        </div>
      `:""}
      <div class="mem-foot">
        ${e.sessionId?`<a class="mono session-link" style="font-size:11.5px;" href="#/sessions/${encodeURIComponent(e.sessionId)}">Session ${o(e.sessionId.replace(/^sess_/,"#").slice(0,10))} \u2192</a>`:'<span class="mono muted" style="font-size:11.5px;">Session</span>'}
        <button type="button" class="btn sm ghost" data-copy-uid="${o(e.uid)}">Copy summary</button>
      </div>
    </article>
  `}function ie(e){let s=t.obsViewMode.get(e.uid)||"narrative",n=s==="facts"&&e.facts?.length?e.facts.map(m=>`\u2022 ${m}`).join(`
`):e.narrative||"",i=n.length>220,l=t.expandedNarratives.has(e.uid),y=i&&!l?`${n.slice(0,220)}\u2026`:n,p=[...new Set([...e.filesModified||[],...e.filesRead||[]])].slice(0,6),a=e.rawId||String(e.numericId||"");return`
    <article class="card mem-card">
      <div class="mem-top">
        <div class="mem-meta">
          <span class="badge ${pe(e.filterKind)}">${o(e.filterKind.toUpperCase())}</span>
          <span class="badge purple">Antigravity</span>
          <span>${o(e.project)}</span>
        </div>
        <span class="mono muted" style="font-size:11.5px;">${o(S(e.createdAt,t.timeMode))}</span>
      </div>
      <div class="mem-title">${o(e.title)}</div>
      ${y&&n!==e.title?`<div class="mem-body">${o(y)} ${i?`<button type="button" class="btn sm ghost" style="padding:0 4px;color:var(--accent-primary);" data-expand-uid="${o(e.uid)}">${l?"Show less":"Show more"}</button>`:""}</div>`:""}
      ${p.length?`<div class="file-chips">${p.map(m=>`<span class="file-chip">${o(m)}</span>`).join("")}</div>`:""}
      <div class="mem-foot">
        <span class="mono muted" style="font-size:11.5px;">#${o(e.numericId??"")}${e.concepts?.length?` \xB7 ${o(e.concepts.join(", "))}`:""}</span>
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
          ${e.facts?.length?`
            <div class="segmented">
              <button type="button" class="${s==="facts"?"active":""}" data-obs-mode="facts" data-obs-uid="${o(e.uid)}">Facts ${e.facts.length}</button>
              <button type="button" class="${s==="narrative"?"active":""}" data-obs-mode="narrative" data-obs-uid="${o(e.uid)}">Narrative</button>
            </div>
          `:""}
          <button type="button" class="btn sm ghost" data-copy-uid="${o(e.uid)}">Copy</button>
          ${a?_(a,"observation",t.armedDeleteKey,t.busyDeleteKey):""}
        </div>
      </div>
    </article>
  `}function X(e){return`
    <article class="card mem-card">
      <div class="mem-top">
        <div class="mem-meta">
          <span class="badge purple">PROMPT</span>
          <span class="badge">Antigravity</span>
          <span>${o(e.project)}</span>
        </div>
        <span class="mono muted" style="font-size:11.5px;">${o(S(e.createdAt,t.timeMode))} \xB7 #${o(e.numericId??"")}</span>
      </div>
      <div class="mem-body" style="color:var(--text-primary);">${o(e.promptText||"(empty prompt)")}</div>
    </article>
  `}function ye(){let e=me(),s=new Map;for(let a of e){let m=T(a.createdAt),f=s.get(m)||{label:H(a.createdAt),short:M(a.createdAt),items:[]};f.items.push(a),s.set(m,f)}let n=re.map(a=>{let m=t.counts[a.key]??(a.key==="all"?t.entries.length:0);return`
      <button type="button" class="pill-btn ${t.kindFilter===a.key?"active":""}" data-kind="${a.key}">
        ${t.kindFilter===a.key?"\u2713 ":""}${o(a.label)}
        <span class="chip-count">${m}</span>
      </button>
    `}).join(""),i=t.hybridResults!==null?`
    <div style="margin-bottom:22px;">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
        <div class="day-header" style="margin:0;">HYBRID SEARCH RESULTS (${o(t.hybridMode.toUpperCase())}) \xB7 ${t.hybridResults.length}</div>
        <button type="button" class="btn sm" id="clear-hybrid-btn">Clear hybrid results</button>
      </div>
      ${t.hybridResults.length===0?`<div class="empty-box">No deep hybrid matches found for "${o(t.searchQuery)}".</div>`:`
        <div class="timeline-list">
          ${t.hybridResults.map(a=>`
            <article class="card mem-card">
              <div class="mem-top">
                <div class="mem-meta">
                  <span class="badge orange">${o(a.type.toUpperCase())}</span>
                  <span class="mono muted">score ${a.score.toFixed(2)}</span>
                </div>
                <span class="mono muted" style="font-size:11.5px;">${o(M(a.date))}</span>
              </div>
              <div class="mem-title">${o(a.title)}</div>
              <div class="mem-body">${o(a.snippet)}</div>
            </article>
          `).join("")}
        </div>
      `}
    </div>
  `:"",l=s.size===0?'<div class="empty-box">No memory items match this filter.</div>':Array.from(s.entries()).map(([a,m])=>{let f=L(m.items);return`
        <section class="day-group" id="day-${a}">
          <h2 class="day-header">${o(m.label)}</h2>
          <div class="timeline-list">
            ${f.map(c=>{if(c.entryKind==="folded-prompt"){let g=t.expandedFolds.has(c.uid),b=c.promptText.length>72?`${c.promptText.slice(0,72)}\u2026`:c.promptText;return`
                  <div class="fold-row">
                    <span><strong class="mono">${c.items.length}\xD7</strong> repeated prompt: ${o(b)}</span>
                    <button type="button" class="btn sm" data-fold-toggle="${o(c.uid)}">${g?"Collapse":"Show all"}</button>
                  </div>
                  ${g?c.items.map($=>X($)).join(""):""}
                `}return c.entryKind==="summary"?ne(c):c.entryKind==="prompt"?X(c):ie(c)}).join("")}
          </div>
        </section>
      `}).join(""),y=s.size>0?`
    <aside class="date-rail" aria-label="Jump to date">
      ${Array.from(s.entries()).slice(0,12).map(([a,m])=>`
        <button type="button" data-jump-day="day-${a}">${o(m.short)}</button>
      `).join("")}
    </aside>
  `:"",p=t.entries.filter(a=>K(a)).length;return`
    <div class="chip-row">${n}</div>
    <form class="search-row" id="search-form">
      <div class="search-wrap">
        <span class="search-icon">\u{1F50D}</span>
        <input id="search-input" class="input" type="search" value="${o(t.searchQuery)}" placeholder="Find in loaded memories, or press Enter for hybrid FTS5 + semantic search" />
      </div>
      <button type="submit" class="btn">Hybrid Search</button>
      ${p>0?`<button type="button" class="pill-btn btn sm ${t.showRawSteps?"active":""}" id="toggle-raw-steps-btn" title="Show or hide legacy per-tool raw steps">${t.showRawSteps?"\u2713 ":""}Raw steps <span class="chip-count">${p}</span></button>`:""}
      <span class="mono muted" style="font-size:12px;margin-left:auto;">${e.length} of ${t.counts.all||t.entries.length}</span>
    </form>
    ${i}
    ${l}
    ${t.timelineHasMore?'<div style="text-align:center;margin-top:16px;"><button type="button" class="btn" id="load-more-btn">Load older memories</button></div>':""}
    ${y}
  `}function ge(){let e=new Map;for(let s of t.sessions){let n=T(s.created_at_epoch),i=e.get(n)||{label:H(s.created_at_epoch),items:[]};i.items.push(s),e.set(n,i)}return`
    <form class="search-row" id="session-search-form">
      <div class="search-wrap">
        <span class="search-icon">\u{1F50D}</span>
        <input id="session-search-input" class="input" type="search" value="${o(t.searchQuery)}" placeholder="Find a session by prompt, title, or summary" />
      </div>
      <button type="submit" class="btn">Filter</button>
      <span class="mono muted" style="font-size:12px;margin-left:auto;">${t.sessions.length} sessions</span>
    </form>
    ${e.size===0?'<div class="empty-box">No sessions found.</div>':Array.from(e.entries()).map(([s,n])=>`
      <section class="day-group">
        <h2 class="day-header">${o(n.label)}</h2>
        <div class="timeline-list">
          ${n.items.map(i=>{let l=t.expandedSessions.has(i.id);return`
              <article class="card mem-card">
                <div class="mem-top">
                  <div class="mem-meta">
                    <span class="badge ${i.status==="active"?"blue":"green"}">${o(i.status.toUpperCase())}</span>
                    <span>${o(i.project)}</span>
                    <span class="mono muted">${o(i.short_id)}</span>
                    <span class="mono muted">\xB7 ${i.memory_count} memories</span>
                  </div>
                  <span class="mono muted" style="font-size:11.5px;">${o(S(i.created_at_epoch,t.timeMode))}</span>
                </div>
                <div class="mem-title">
                  <a class="session-link" href="#/sessions/${encodeURIComponent(i.id)}">${o(i.title)}</a>
                </div>
                ${i.summary?`<div class="mem-body">${o(l||i.summary.length<=220?i.summary:`${i.summary.slice(0,220)}\u2026`)}</div>`:'<div class="muted" style="font-size:12.5px;">No summary yet</div>'}
                <div class="mem-foot">
                  <div style="display:flex;gap:8px;align-items:center;">
                    ${i.summary&&i.summary.length>220?`<button type="button" class="btn sm ghost" data-sess-expand="${o(i.id)}">${l?"Show less":"Show full summary"}</button>`:""}
                    <a class="btn sm" href="#/sessions/${encodeURIComponent(i.id)}">Open detail \u2192</a>
                  </div>
                  ${_(i.id,"session",t.armedDeleteKey,t.busyDeleteKey)}
                </div>
              </article>
            `}).join("")}
        </div>
      </section>
    `).join("")}
  `}function fe(){return t.settingsOpen?`
    <div class="modal-backdrop" id="settings-backdrop">
      <div class="modal" role="dialog" aria-label="Settings">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid var(--border-subtle);">
          <strong>Memory Settings & Live Context Preview</strong>
          <button type="button" class="btn sm ghost" id="close-settings">\u2715</button>
        </div>
        <div class="settings-grid">
          <div class="preview-pane">
            <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.08em;opacity:0.7;margin-bottom:10px;">Live Context Injection Preview (/api/context/preview)</div>
            <pre style="margin:0;white-space:pre-wrap;word-break:break-word;">${o(t.contextPreview)}</pre>
          </div>
          <div class="settings-pane">
            <div class="field-row">
              <label for="cfg-recent">Recent Sessions in Startup Context</label>
              <input id="cfg-recent" class="input" type="number" min="1" max="50" value="${t.settings.recentLimit}" />
            </div>
            <div class="field-row">
              <label for="cfg-budget">Mid-Session Checkpoint Budget (chars)</label>
              <input id="cfg-budget" class="input" type="number" min="1000" step="1000" value="${t.settings.summaryBudgetChars}" />
            </div>
            <div class="toggle-line">
              <div>
                <div style="font-weight:600;font-size:12.5px;">Auto-filter noise & fast-path tiny tools</div>
                <div class="muted" style="font-size:11.5px;">Skip LLM calls for bookkeeping and &lt;600-char payloads</div>
              </div>
              <input type="checkbox" id="cfg-filter" ${t.settings.autoFilterNoise?"checked":""} />
            </div>
            <div class="toggle-line">
              <div>
                <div style="font-weight:600;font-size:12.5px;">Inject approved My Rules into context</div>
                <div class="muted" style="font-size:11.5px;">Include active rules alongside MY-RULES.md</div>
              </div>
              <input type="checkbox" id="cfg-rules" ${t.settings.injectApprovedRules?"checked":""} />
            </div>
            <div class="card" style="padding:12px;font-size:12px;">
              <div><strong>Model:</strong> <span class="mono">${o(t.settings.model||"auto")}</span></div>
              <div><strong>Port:</strong> <span class="mono">${t.settings.port}</span> \xB7 <strong>Stop Debounce:</strong> <span class="mono">${Math.round(t.settings.stopDebounceMs/1e3)}s</span></div>
              ${t.stats?`<div><strong>Token Economics:</strong> ${Number(t.stats.tokensSaved||0).toLocaleString()} saved (${t.stats.averageCompressionPct||0}% avg)</div>`:""}
            </div>
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:auto;">
              <button type="button" class="btn" id="cancel-settings">Cancel</button>
              <button type="button" class="btn primary" id="save-settings">Save Settings</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `:""}function he(){return t.welcomeOpen?`
    <div class="modal-backdrop" id="welcome-backdrop">
      <div class="modal" style="max-width:560px;padding:22px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <strong style="font-size:16px;">Antigravity Memory \u2014 Classic Viewer</strong>
          <button type="button" class="btn sm ghost" id="close-welcome">\u2715</button>
        </div>
        <p style="color:var(--text-secondary);margin-top:0;">
          Browse every captured observation, user prompt, and session summary across your projects with zero-subprocess FTS5 + Gemini semantic hybrid search.
        </p>
        <ul style="color:var(--text-secondary);padding-left:18px;font-size:13px;">
          <li><strong>Timeline | Sessions:</strong> Switch between chronological events and per-session summaries.</li>
          <li><strong>Hybrid Search:</strong> Type to filter instantly, or press <strong>Enter</strong> to run FTS5 + embedding cosine search.</li>
          <li><strong>My Work:</strong> Use the top-left <strong>\u2190 My Work</strong> button to manage active Focus Areas, Work Requests, Build Story, and My Rules.</li>
        </ul>
      </div>
    </div>
  `:""}function be(){return`
    <div aria-busy="true" style="display:flex;flex-direction:column;gap:12px;">
      <div class="skeleton-line" style="width:260px;height:20px;"></div>
      <div class="skeleton-card"></div>
      <div class="skeleton-card"></div>
      <div class="skeleton-card"></div>
    </div>
  `}function u(){let e=document.activeElement?.id==="search-input"||document.activeElement?.id==="session-search-input"||document.activeElement?.id==="sd-search-input",s=t.mode==="session"?J(t.sessionDetail,{timeMode:t.timeMode,armedDeleteKey:t.armedDeleteKey,busyDeleteKey:t.busyDeleteKey,renderSummary:ne,renderObservation:ie}):t.initialLoading&&t.mode==="timeline"?be():t.mode==="timeline"?ye():ge();if(le.innerHTML=`
    ${ue()}
    <main class="viewer-shell">
      ${t.mode!=="session"?`
        <div class="viewer-hero">
          <div>
            <div class="eyebrow">Your Saved Context</div>
            <h1>Memory timeline</h1>
            <p>Browse observations, summaries, and prompts from your work.</p>
          </div>
          <div class="segmented" role="tablist">
            <button type="button" class="${t.mode==="timeline"?"active":""}" data-mode="timeline">Timeline</button>
            <button type="button" class="${t.mode==="sessions"?"active":""}" data-mode="sessions">Sessions</button>
          </div>
        </div>
      `:""}
      ${s}
    </main>
    <button type="button" class="btn scroll-top-btn ${t.scrolled?"visible":""}" id="scroll-top-btn" aria-label="Scroll to top">\u2191 Top</button>
    ${fe()}
    ${he()}
  `,e){let n=t.mode==="session"?"sd-search-input":t.mode==="timeline"?"search-input":"session-search-input",i=document.getElementById(n);i&&(i.focus(),i.setSelectionRange(i.value.length,i.value.length))}ve()}function ve(){let e=document.getElementById("project-select");e&&(e.onchange=()=>{t.project=e.value,t.timelineOffset=0,t.hybridResults=null,t.mode==="sessions"?R():F()}),document.querySelectorAll("[data-mode]").forEach(r=>{r.onclick=()=>{let d=r.dataset.mode,h=d==="sessions"?"#/sessions":"#/timeline";location.hash!==h?location.hash=h:(t.mode=d,d==="sessions"?R():u())}}),document.querySelectorAll("[data-kind]").forEach(r=>{r.onclick=()=>{t.kindFilter=r.dataset.kind||"all",u()}});let s=document.getElementById("search-input");s&&(s.oninput=()=>{t.searchQuery=s.value,t.searchQuery||(t.hybridResults=null),u()});let n=document.getElementById("search-form");n&&(n.onsubmit=r=>{r.preventDefault(),ce()});let i=document.getElementById("clear-hybrid-btn");i&&(i.onclick=()=>{t.hybridResults=null,u()});let l=document.getElementById("session-search-form");l&&(l.onsubmit=r=>{r.preventDefault();let d=document.getElementById("session-search-input");t.searchQuery=d?.value||"",R()}),document.querySelectorAll("[data-jump-day]").forEach(r=>{r.onclick=()=>{document.getElementById(r.dataset.jumpDay||"")?.scrollIntoView({behavior:"smooth",block:"start"})}}),document.querySelectorAll("[data-sum-uid]").forEach(r=>{r.onclick=()=>{let d=r.dataset.sumUid||"",h=r.dataset.sumSec||"",v=t.expandedSummarySections.get(d)||new Set,k;h==="__all__"?k=v.has("__all__")?new Set:new Set(["__all__"]):v.has("__all__")?k=new Set([h]):v.has(h)&&v.size===1?k=new Set:k=new Set([h]),t.expandedSummarySections.set(d,k),u()}});let y=document.getElementById("toggle-raw-steps-btn");y&&(y.onclick=()=>{t.showRawSteps=!t.showRawSteps,u()}),document.querySelectorAll("[data-obs-uid]").forEach(r=>{r.onclick=()=>{let d=r.dataset.obsUid||"",h=r.dataset.obsMode||"narrative";t.obsViewMode.set(d,h),u()}}),document.querySelectorAll("[data-expand-uid]").forEach(r=>{r.onclick=()=>{let d=r.dataset.expandUid||"";t.expandedNarratives.has(d)?t.expandedNarratives.delete(d):t.expandedNarratives.add(d),u()}}),document.querySelectorAll("[data-copy-uid]").forEach(r=>{r.onclick=()=>{let d=t.entries.find(v=>v.uid===r.dataset.copyUid);if(!d)return;let h=d.entryKind==="summary"?[d.title,d.investigated?`Investigated: ${d.investigated}`:"",d.learned?`Learned: ${d.learned}`:"",d.completed?`Completed: ${d.completed}`:"",d.nextSteps?`Next Steps: ${d.nextSteps}`:"",d.notes?`Notes: ${d.notes}`:""].filter(Boolean).join(`
`):`${d.title}
${d.narrative||d.promptText||""}`;q(h,"Copied memory card")}}),document.querySelectorAll("[data-sess-expand]").forEach(r=>{r.onclick=()=>{let d=r.dataset.sessExpand||"";t.expandedSessions.has(d)?t.expandedSessions.delete(d):t.expandedSessions.add(d),u()}});let p=document.getElementById("load-more-btn");p&&(p.onclick=()=>{t.timelineOffset+=50,F()});let a=document.getElementById("more-btn");a&&(a.onclick=r=>{r.stopPropagation(),t.moreMenuOpen=!t.moreMenuOpen,u()}),document.querySelectorAll("[data-theme-choice]").forEach(r=>{r.onclick=()=>{C(r.dataset.themeChoice||"system"),t.moreMenuOpen=!1,u()}});let m=document.getElementById("quick-theme-btn");m&&(m.onclick=()=>{let r=document.documentElement.getAttribute("data-theme")==="dark"?"dark":"light";C(r==="dark"?"light":"dark"),u()});let f=document.getElementById("settings-btn");f&&(f.onclick=()=>{de()});let c=document.getElementById("close-settings");c&&(c.onclick=()=>{t.settingsOpen=!1,u()});let g=document.getElementById("cancel-settings");g&&(g.onclick=()=>{t.settingsOpen=!1,u()});let b=document.getElementById("save-settings");b&&(b.onclick=async()=>{let r=Number(document.getElementById("cfg-recent").value),d=Number(document.getElementById("cfg-budget").value),h=document.getElementById("cfg-filter").checked,v=document.getElementById("cfg-rules").checked;await fetch("/api/settings",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({recentLimit:r,summaryBudgetChars:d,autoFilterNoise:h,injectApprovedRules:v})}),t.settingsOpen=!1,w("Settings saved"),u()});let $=document.getElementById("welcome-btn");$&&($.onclick=()=>{t.welcomeOpen=!0,u()});let I=document.getElementById("close-welcome");I&&(I.onclick=()=>{t.welcomeOpen=!1,u()});let j=document.getElementById("time-mode-btn");j&&(j.onclick=()=>{t.timeMode=t.timeMode==="clock"?"relative":"clock",u()}),document.querySelectorAll("[data-fold-toggle]").forEach(r=>{r.onclick=()=>{let d=r.dataset.foldToggle||"";t.expandedFolds.has(d)?t.expandedFolds.delete(d):t.expandedFolds.add(d),u()}}),document.querySelectorAll("[data-del-arm]").forEach(r=>{r.onclick=()=>{t.armedDeleteKey=`${r.dataset.delKind}:${r.dataset.delArm}`,u()}}),document.querySelectorAll("[data-del-cancel]").forEach(r=>{r.onclick=()=>{t.armedDeleteKey=null,u()}}),document.querySelectorAll("[data-del-confirm]").forEach(r=>{r.onclick=async()=>{let d=r.dataset.delConfirm||"",h=r.dataset.delKind,v=`${h}:${d}`;t.busyDeleteKey=v,t.armedDeleteKey=null,u();try{let k=h==="observation"?`/api/observations/${encodeURIComponent(d)}`:`/api/sessions/${encodeURIComponent(d)}?force=true`;if(!(await fetch(k,{method:"DELETE"})).ok)throw new Error("Delete failed");h==="observation"?(t.entries=t.entries.filter(x=>x.rawId!==d&&String(x.numericId)!==d),t.sessionDetail.data?.observations&&(t.sessionDetail.data.observations=t.sessionDetail.data.observations.filter(x=>x.raw_id!==d)),w("Observation deleted")):(t.sessions=t.sessions.filter(x=>x.id!==d),t.entries=t.entries.filter(x=>x.sessionId!==d),w("Session deleted"),t.mode==="session"&&t.sessionDetail.sessionId===d&&(location.hash="#/sessions"))}catch{w("Could not delete item")}finally{t.busyDeleteKey=null,u()}}});let E=document.getElementById("scroll-top-btn");E&&(E.onclick=()=>window.scrollTo({top:0,behavior:"smooth"})),t.mode==="session"&&V(t.sessionDetail,u,()=>{location.hash="#/sessions"})}document.addEventListener("click",e=>{let s=e.target;t.moreMenuOpen&&!s?.closest(".popover-wrap")&&(t.moreMenuOpen=!1,u())});function Z(){let e=document.getElementById("viewer-proc-pill");e&&(e.textContent=`${t.queueDepth} queued`,e.style.display=t.queueDepth>0||t.isProcessing?"":"none");let s=document.getElementById("viewer-brand-logo");s&&s.classList.toggle("spin",t.isProcessing);let n=document.getElementById("viewer-sse-pill");n&&(n.className=`badge ${t.sseConnected?"green":""}`,n.innerHTML=`<span class="dot ${t.sseConnected?"green":"amber"}"></span> ${t.sseConnected?"Live":"Connecting"}`)}G("/stream",e=>{if(e.type==="processing_status")t.isProcessing=!!e.isProcessing,t.queueDepth=Number(e.queueDepth||0),Z();else if(e.type==="new_observation"&&e.observation){let s=ee(e.observation),n=t.entries.findIndex(i=>i.uid===s.uid);n>=0?t.entries[n]=s:t.entries.unshift(s),t.entries.sort((i,l)=>l.createdAt-i.createdAt),u()}else if(e.type==="new_summary"&&e.summary){let s=te(e.summary),n=t.entries.findIndex(i=>i.uid===s.uid);n>=0?t.entries[n]=s:t.entries.unshift(s),t.entries.sort((i,l)=>l.createdAt-i.createdAt),u()}else if(e.type==="new_prompt"&&e.prompt){let s=se(e.prompt);t.entries.some(n=>n.uid===s.uid)||(t.entries.unshift(s),t.entries.sort((n,i)=>i.createdAt-n.createdAt),u())}else e.type==="item_deleted"&&(e.itemType==="observation"?(t.entries=t.entries.filter(s=>s.rawId!==e.id),t.sessionDetail.data?.observations&&(t.sessionDetail.data.observations=t.sessionDetail.data.observations.filter(s=>s.raw_id!==e.id))):e.itemType==="session"&&(t.sessions=t.sessions.filter(s=>s.id!==e.id),t.entries=t.entries.filter(s=>s.sessionId!==e.id)),u())},e=>{t.sseConnected=e,Z()});function oe(){let e=location.hash||"";if(e.startsWith("#/sessions/")){let s=decodeURIComponent(e.slice(11));t.mode="session",u(),Y(t.sessionDetail,s).then(()=>u())}else e==="#/sessions"?(t.mode="sessions",R()):(t.mode="timeline",u())}window.addEventListener("hashchange",oe);window.addEventListener("scroll",()=>{let e=window.scrollY>24;e!==t.scrolled&&(t.scrolled=e,document.querySelector(".topbar")?.classList.toggle("scrolled",e));let s=window.scrollY>420;document.getElementById("scroll-top-btn")?.classList.toggle("visible",s)},{passive:!0});oe();F();})();
