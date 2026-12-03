"use strict";(()=>{function o(e){return String(e??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")}function ce(e){if(!e)return"";try{return new Date(e).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"}).toLowerCase()}catch{return""}}function C(e){if(!e)return"";try{return new Date(e).toLocaleDateString([],{month:"short",day:"numeric"})}catch{return""}}function I(e){let s=new Date(e),i=s.getFullYear(),n=String(s.getMonth()+1).padStart(2,"0"),l=String(s.getDate()).padStart(2,"0");return`${i}-${n}-${l}`}function K(e){let s=new Date,i=new Date(e),n=I(s.getTime()),l=I(s.getTime()-864e5),y=I(e),u=i.toLocaleDateString([],{month:"short",day:"numeric"});return y===n?`Today \xB7 ${u}`:y===l?`Yesterday \xB7 ${u}`:u}function F(e){if(!e)return"";let s=Math.max(0,Date.now()-e),i=Math.floor(s/6e4);if(i<1)return"just now";if(i<60)return`${i} min`;let n=Math.floor(i/60);if(n<24)return`${n} hr`;let l=Math.floor(n/24);return`${l} ${l===1?"day":"days"}`}function x(e,s="clock"){return e?s==="relative"?`${F(e)} ago`:ce(e):""}function q(e){if(!e)return"AntigravityMem";let s=e.replace(/\\/g,"/").split("/").filter(Boolean);return s[s.length-1]||e}function M(e){let s=document.querySelector(".toast");s&&s.remove();let i=document.createElement("div");i.className="toast",i.textContent=e,document.body.appendChild(i),setTimeout(()=>i.remove(),2600)}async function z(e,s="Copied to clipboard"){try{await navigator.clipboard.writeText(e),M(s)}catch{let i=document.createElement("textarea");i.value=e,document.body.appendChild(i),i.select(),document.execCommand("copy"),i.remove(),M(s)}}var U=`
<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-30 12 12)"/>
  <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(30 12 12)"/>
  <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/>
</svg>`,w=(e,s=14)=>`<svg width="${s}" height="${s}" style="width:${s/16}rem;height:${s/16}rem;flex-shrink:0;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${e}</svg>`,v={search:w('<circle cx="11" cy="11" r="7.5"/><path d="m20 20-3.8-3.8"/>',13),clock:w('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),settings:w('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>'),sun:w('<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>'),moon:w('<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>'),database:w('<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.66 3.58 3 8 3s8-1.34 8-3V5"/><path d="M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3"/>'),refresh:w('<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>'),eye:w('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>'),terminal:w('<path d="m4 17 6-6-6-6"/><path d="M12 19h8"/>',15)};var V="antigravity-mem:theme";function A(){try{let e=localStorage.getItem(V);if(e==="light"||e==="dark"||e==="system")return e}catch{}return"system"}function D(e){try{localStorage.setItem(V,e)}catch{}let s=e==="system"?window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light":e;document.documentElement.setAttribute("data-theme",s)}function Q(){let e=A();return D(e),window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change",()=>{A()==="system"&&D("system")}),e}function W(e,s,i){let n=null,l=!1,y=null,u=()=>{l||(n=new EventSource(e),n.onopen=()=>i?.(!0),n.onmessage=a=>{if(a.data)try{s(JSON.parse(a.data))}catch{}},n.onerror=()=>{i?.(!1),n?.close(),l||(y=window.setTimeout(u,2500))})};return u(),()=>{l=!0,y!==null&&clearTimeout(y),n?.close()}}function G(e){let s=!1,i=!0,n="ALL",l="",y=null,u=document.createElement("button");u.type="button",u.className="console-fab",u.title="Open memory logs",u.setAttribute("aria-label","Open memory logs"),u.innerHTML=v.terminal;let a=document.createElement("div");a.className="console-drawer",a.style.display="none";async function m(){try{l=(await(await fetch("/api/logs")).json()).logs||"",f()}catch{}}function f(){let g=l?l.split(`
`).filter(r=>n==="ALL"||r.includes(`[${n}]`)):[];a.innerHTML=`
      <div style="display:flex;align-items:center;justify-content:space-between;padding:0.5rem 0.875rem;border-bottom:1px solid var(--border-subtle);background:var(--bg-elevated);">
        <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
          <strong style="font-size:0.7812rem;">Daemon Console Logs</strong>
          ${["ALL","INFO","DEBUG","WARN","ERROR"].map(r=>`
            <button type="button" class="pill-btn btn sm ${n===r?"active":""}" data-log-lvl="${r}">${r}</button>
          `).join("")}
        </div>
        <div style="display:flex;align-items:center;gap:0.5rem;">
          <label style="display:inline-flex;align-items:center;gap:0.3125rem;font-size:0.75rem;color:var(--text-secondary);cursor:pointer;">
            <input type="checkbox" id="console-auto" ${i?"checked":""} /> Auto-refresh
          </label>
          <button type="button" class="btn sm" id="console-refresh">Refresh</button>
          <button type="button" class="btn sm" id="console-clear">Clear</button>
          <button type="button" class="btn sm ghost" id="console-close">\u2715</button>
        </div>
      </div>
      <pre class="console-pre">${g.length?o(g.join(`
`)):"No matching log lines yet."}</pre>
    `,a.querySelectorAll("[data-log-lvl]").forEach(r=>{r.onclick=()=>{n=r.dataset.logLvl||"ALL",f()}});let b=a.querySelector("#console-auto");b&&(b.onchange=()=>{i=b.checked});let k=a.querySelector("#console-refresh");k&&(k.onclick=()=>{m()});let j=a.querySelector("#console-clear");j&&(j.onclick=async()=>{await fetch("/api/logs/clear",{method:"POST"}),l="",f()});let _=a.querySelector("#console-close");_&&(_.onclick=()=>c(!1));let T=a.querySelector(".console-pre");T&&(T.scrollTop=T.scrollHeight)}function c(g){s=g??!s,a.style.display=s?"flex":"none",s&&(m(),y===null&&(y=window.setInterval(()=>{s&&i&&m()},2500)))}u.onclick=()=>c(),document.addEventListener("keydown",g=>{g.key==="Escape"&&s&&c(!1)}),e.appendChild(u),e.appendChild(a)}function N(e){if(e.entryKind!=="observation")return!1;let s=(e.subtitle||"").trim();if(!s.startsWith("Action: ")||s==="Action: turn_synthesis"||s==="Action: memory_observe")return!1;let i=e.facts||[],n=(e.title||"").trim(),l=(e.narrative||"").trim(),y=/^(Read|Searched|Ran|Edited)\s+/i.test(n)||l===n||l.startsWith("Captured call to ");return i.length<=1&&y}function B(e){let s=[],i=0;for(;i<e.length;){let n=e[i];if(n.entryKind!=="prompt"){s.push(n),i++;continue}let l=(n.promptText||"").trim(),y=[n],u=i+1;for(;u<e.length&&e[u].entryKind==="prompt"&&(e[u].promptText||"").trim()===l;)y.push(e[u]),u++;y.length>=2?s.push({entryKind:"folded-prompt",uid:`fold-${n.uid}`,promptText:n.promptText||"(empty prompt)",items:y}):s.push(n),i=u}return s}function L(e,s,i,n){let l=`${s}:${e}`;return n===l?'<span class="muted mono" style="font-size:0.6875rem;">Deleting\u2026</span>':i===l?`
      <span class="inline-confirm" role="group" aria-label="Confirm delete">
        <span class="inline-confirm-label">Delete?</span>
        <button type="button" class="btn sm danger" data-del-confirm="${o(e)}" data-del-kind="${s}">Confirm</button>
        <button type="button" class="btn sm ghost" data-del-cancel>Cancel</button>
      </span>
    `:`<button type="button" class="btn sm ghost" data-del-arm="${o(e)}" data-del-kind="${s}" title="Delete ${s}">\u{1F5D1} Delete</button>`}function J(){return{sessionId:null,loading:!1,error:null,data:null,checkpoints:[],checkpointIndex:null,kindFilter:"all",query:""}}async function Y(e,s){e.sessionId=s,e.loading=!0,e.error=null;try{let[i,n]=await Promise.all([fetch(`/api/sessions/${encodeURIComponent(s)}`),fetch(`/api/sessions/${encodeURIComponent(s)}/checkpoints`).catch(()=>null)]);if(!i.ok)throw new Error(i.status===404?"Session not found":`HTTP ${i.status}`);e.data=await i.json();let l=n&&n.ok?await n.json().catch(()=>null):null;e.checkpoints=Array.isArray(l?.checkpoints)?l.checkpoints:e.data?.checkpoints||[],e.checkpointIndex=e.checkpoints.length>0?e.checkpoints.length-1:null}catch(i){e.data=null,e.checkpoints=[],e.checkpointIndex=null,e.error=i?.message||"Failed to load session"}finally{e.loading=!1}}function Z(e,s){if(e.loading)return`
      <div style="margin-bottom:0.875rem;"><button type="button" class="btn sm ghost" id="sd-back-btn">\u2190 Sessions</button></div>
      <div class="skeleton-card" style="height:11.25rem;margin-bottom:0.875rem;"></div>
      <div class="skeleton-card" style="height:7.5rem;"></div>
    `;if(e.error||!e.data)return`
      <div style="margin-bottom:0.875rem;"><button type="button" class="btn sm ghost" id="sd-back-btn">\u2190 Sessions</button></div>
      <div class="empty-box">${o(e.error||"Session not found.")}</div>
    `;let i=e.data.session,n=e.data.summary,l=e.data.observations||[],y=e.query.trim().toLowerCase(),u=l.filter(c=>e.kindFilter!=="all"&&String(c.type||"other").toLowerCase()!==e.kindFilter?!1:y?`${c.title||""} ${c.narrative||""} ${c.subtitle||""}`.toLowerCase().includes(y):!0),a=u.map(c=>({...c,entryKind:"observation",uid:`sd-obs-${c.raw_id||c.id}`,filterKind:String(c.type||"other").toLowerCase(),createdAt:Number(c.created_at_epoch||Date.now()),numericId:c.id,rawId:c.raw_id,filesRead:H(c.files_read),filesModified:H(c.files_modified),facts:H(c.facts),concepts:H(c.concepts)})),m=B(a),f=["all","discovery","change","feature","decision","bugfix"];return`
    <div style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;margin-bottom:0.875rem;">
      <button type="button" class="btn sm ghost" id="sd-back-btn">\u2190 All Sessions</button>
      <div style="display:flex;align-items:center;gap:0.5rem;">
        <span class="badge ${i.status==="active"?"blue":"green"}">${o(String(i.status||"").toUpperCase())}</span>
        ${L(i.id,"session",s.armedDeleteKey,s.busyDeleteKey)}
      </div>
    </div>

    <div style="margin-bottom:1rem;">
      <h1 style="margin:0;font-size:1.375rem;">${o(i.title||"Session Detail")}</h1>
      <div class="muted mono" style="font-size:0.75rem;margin-top:0.25rem;">
        ${o(i.project||"")} \xB7 Started ${o(C(i.created_at))} ${o(x(i.created_at,s.timeMode))} (${o(F(i.created_at))} ago) \xB7 ${l.length} observations
      </div>
    </div>

    ${i.summary||n?.completed?`<div class="inset-group" style="margin-bottom:1.125rem;">${s.renderSummary({uid:`sum-${i.id}`,entryKind:"summary",filterKind:"summary",title:n?.request||i.title||"Session Summary",project:i.project||"AntigravityMem",createdAt:Number(n?.created_at_epoch||i.created_at),numericId:n?.id,sessionId:i.id,investigated:n?.investigated||"",learned:n?.learned||"",completed:n?.completed||"",nextSteps:n?.next_steps||"",notes:n?.notes||""})}</div>`:""}

    ${e.checkpoints.length>0?(()=>{let c=Math.max(0,Math.min(e.checkpointIndex??e.checkpoints.length-1,e.checkpoints.length-1)),g=e.checkpoints[c],b=null;if(g?.summary_json)try{b=JSON.parse(g.summary_json)}catch{}return`
        <section class="card" style="margin-bottom:1.125rem;" aria-label="Turn progression">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.625rem;flex-wrap:wrap;margin-bottom:0.625rem;">
            <div style="display:flex;align-items:center;gap:0.5rem;">
              <strong style="font-size:0.8438rem;">Turn Progression</strong>
              <span class="badge blue">Turn ${Number(g.prompt_number||c+1)} / ${e.checkpoints.length}</span>
              <span class="badge">${o(g.reason||"turn")}</span>
            </div>
            <div style="display:flex;align-items:center;gap:0.375rem;">
              <button type="button" class="btn sm" id="sd-chk-prev" ${c<=0?"disabled":""}>\u2039 Prev</button>
              <button type="button" class="btn sm" id="sd-chk-next" ${c>=e.checkpoints.length-1?"disabled":""}>Next \u203A</button>
            </div>
          </div>
          ${e.checkpoints.length>1?`
            <input id="sd-chk-range" type="range" min="0" max="${e.checkpoints.length-1}" value="${c}" style="width:100%;margin-bottom:0.625rem;accent-color:var(--accent-primary);" aria-label="Scrub summary checkpoints" />
          `:""}
          <div class="mono muted" style="font-size:0.7188rem;margin-bottom:0.375rem;">
            ${o(C(g.created_at))} ${o(x(g.created_at,s.timeMode))}
            ${g.prompt_chars?` \xB7 ${Number(g.prompt_chars).toLocaleString()} chars`:""}
          </div>
          <div class="mem-body">${o(g.summary||"")}</div>
          ${b?.filesChanged?.length?`
            <div class="file-chips" style="margin-top:0.5rem;">
              ${b.filesChanged.slice(0,8).map(k=>`<span class="file-chip">${o(k)}</span>`).join("")}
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
        <span class="search-icon">${v.search}</span>
        <input id="sd-search-input" class="input" type="search" aria-label="Filter observations in this session" value="${o(e.query)}" placeholder="Filter observations in this session..." />
      </div>
      <span class="mono muted" style="font-size:0.75rem;margin-left:auto;">${u.length} of ${l.length}</span>
    </div>

    ${m.length===0?'<div class="empty-box">No observations match this filter in this session.</div>':`
      <div class="inset-group">
        ${m.map(c=>c.entryKind==="folded-prompt"?"":s.renderObservation(c)).join("")}
      </div>
    `}
  `}function H(e){if(Array.isArray(e))return e.map(String);if(typeof e=="string"&&e.trim())try{let s=JSON.parse(e);return Array.isArray(s)?s.map(String):[]}catch{}return[]}function X(e,s,i){let n=document.getElementById("sd-back-btn");n&&(n.onclick=i);let l=document.getElementById("sd-chk-prev");l&&(l.onclick=()=>{e.checkpointIndex=Math.max(0,(e.checkpointIndex??0)-1),s()});let y=document.getElementById("sd-chk-next");y&&(y.onclick=()=>{e.checkpointIndex=Math.min(e.checkpoints.length-1,(e.checkpointIndex??0)+1),s()});let u=document.getElementById("sd-chk-range");u&&(u.oninput=()=>{e.checkpointIndex=Number(u.value),s()}),document.querySelectorAll("[data-sd-kind]").forEach(m=>{m.onclick=()=>{e.kindFilter=m.dataset.sdKind||"all",s()}});let a=document.getElementById("sd-search-input");a&&(a.oninput=()=>{e.query=a.value,s();let m=document.getElementById("sd-search-input");m&&(m.focus(),m.setSelectionRange(m.value.length,m.value.length))})}var de=[{key:"all",label:"All"},{key:"prompt",label:"Prompt"},{key:"summary",label:"Summary"},{key:"discovery",label:"Discovery"},{key:"change",label:"Change"},{key:"feature",label:"Feature"},{key:"decision",label:"Decision"},{key:"bugfix",label:"Bugfix"},{key:"security_note",label:"Security Note"},{key:"other",label:"Other"}],t={mode:"timeline",project:"all",projects:[],kindFilter:"all",showRawSteps:!1,searchQuery:"",hybridResults:null,hybridMode:"",entries:[],counts:{},sessions:[],sessionsHasMore:!1,timelineOffset:0,timelineHasMore:!1,isProcessing:!1,queueDepth:0,sseConnected:!1,expandedNarratives:new Set,obsViewMode:new Map,expandedSummarySections:new Map,expandedSessions:new Set,expandedFolds:new Set,timeMode:"clock",armedDeleteKey:null,busyDeleteKey:null,scrolled:!1,initialLoading:!0,sessionDetail:J(),openMenuUid:null,moreMenuOpen:!1,settingsOpen:!1,welcomeOpen:!1,settings:{recentLimit:5,summaryBudgetChars:2e4,injectApprovedRules:!0,autoFilterNoise:!0,model:"",port:37788,stopDebounceMs:3e5},contextPreview:"Loading context preview...",stats:null},me=document.getElementById("app");Q();G(document.body);function R(e){if(Array.isArray(e))return e.map(String);if(typeof e=="string"&&e.trim())try{let s=JSON.parse(e);return Array.isArray(s)?s.map(String):[]}catch{}return[]}function se(e){let s=String(e.type||"other").toLowerCase(),i=new Set(["discovery","change","feature","decision","bugfix"]);return{uid:`obs-${e.raw_id||e.id}-${e.created_at_epoch}`,entryKind:"observation",filterKind:i.has(s)?s:"other",title:e.title||e.subtitle||"Observation",project:e.project||"AntigravityMem",createdAt:Number(e.created_at_epoch||Date.now()),numericId:e.id,rawId:e.raw_id,subtitle:e.subtitle,narrative:e.narrative||"",facts:R(e.facts),filesRead:R(e.files_read),filesModified:R(e.files_modified),concepts:R(e.concepts)}}function ne(e){return{uid:`sum-${e.session_id||e.id}`,entryKind:"summary",filterKind:"summary",title:e.request||"Session Summary",project:e.project||"AntigravityMem",createdAt:Number(e.created_at_epoch||Date.now()),numericId:e.id,sessionId:e.session_id,investigated:e.investigated||"",learned:e.learned||"",completed:e.completed||"",nextSteps:e.next_steps||"",notes:e.notes||""}}function ie(e){return{uid:`prm-${e.content_session_id||e.id}`,entryKind:"prompt",filterKind:"prompt",title:"User Prompt",project:e.project||"AntigravityMem",createdAt:Number(e.created_at_epoch||Date.now()),numericId:e.id,sessionId:e.content_session_id,promptText:e.prompt_text||""}}async function P(){let e=t.project!=="all"?`&project=${encodeURIComponent(t.project)}`:"";try{let[s,i,n,l,y,u]=await Promise.all([fetch("/api/projects").then(m=>m.json()).catch(()=>({projects:[]})),fetch(`/api/timeline/counts?${e.replace(/^&/,"")}`).then(m=>m.json()).catch(()=>({counts:{}})),fetch(`/api/observations?offset=${t.timelineOffset}&limit=50${e}`).then(m=>m.json()).catch(()=>({items:[]})),fetch(`/api/summaries?offset=${t.timelineOffset}&limit=50${e}`).then(m=>m.json()).catch(()=>({items:[]})),fetch(`/api/prompts?offset=${t.timelineOffset}&limit=50${e}`).then(m=>m.json()).catch(()=>({items:[]})),fetch("/api/stats").then(m=>m.json()).catch(()=>null)]);Array.isArray(s.projects)&&(t.projects=s.projects),i.counts&&(t.counts=i.counts),u&&(t.stats=u);let a=[...(n.items||[]).map(se),...(l.items||[]).map(ne),...(y.items||[]).map(ie)];if(t.timelineOffset===0)t.entries=a;else{let m=new Set(t.entries.map(f=>f.uid));for(let f of a)m.has(f.uid)||t.entries.push(f)}t.entries.sort((m,f)=>f.createdAt-m.createdAt),t.timelineHasMore=!!(n.hasMore||l.hasMore||y.hasMore)}finally{t.initialLoading=!1}p()}async function O(){let e=t.project!=="all"?`&project=${encodeURIComponent(t.project)}`:"",s=t.searchQuery?`&q=${encodeURIComponent(t.searchQuery)}`:"",i=await fetch(`/api/sessions?offset=0&limit=100${e}${s}`).then(n=>n.json()).catch(()=>({items:[]}));t.sessions=i.items||[],t.sessionsHasMore=!!i.hasMore,p()}async function ue(){let e=t.searchQuery.trim();if(!e){t.hybridResults=null,p();return}let s=t.project!=="all"?`&project=${encodeURIComponent(t.project)}`:"",i=await fetch(`/api/search/hybrid?q=${encodeURIComponent(e)}&limit=30${s}`).then(n=>n.json()).catch(()=>({items:[],mode:"error"}));t.hybridResults=i.items||[],t.hybridMode=i.mode||"fts5",p()}async function pe(){t.settingsOpen=!0,p();let e=t.project!=="all"?t.project:t.projects[0]||"",[s,i]=await Promise.all([fetch("/api/settings").then(n=>n.json()).catch(()=>t.settings),fetch(`/api/context/preview?project=${encodeURIComponent(e)}`).then(n=>n.text()).catch(()=>"Unavailable")]);t.settings={...t.settings,...s},t.contextPreview=i,p()}function ye(){let e=t.searchQuery.trim().toLowerCase();return t.entries.filter(s=>t.kindFilter!=="all"&&s.filterKind!==t.kindFilter||!t.showRawSteps&&!e&&t.kindFilter==="all"&&N(s)?!1:e?`${s.title} ${s.narrative||""} ${s.completed||""} ${s.investigated||""} ${s.learned||""} ${s.nextSteps||""} ${s.notes||""} ${s.promptText||""} ${s.project} ${(s.filesModified||[]).join(" ")} ${(s.filesRead||[]).join(" ")}`.toLowerCase().includes(e):!0)}function ge(e){return e==="summary"?"amber":e==="prompt"?"purple":e==="bugfix"?"red":e==="feature"?"green":e==="decision"?"orange":"blue"}function fe(){let e=A(),s=document.documentElement.getAttribute("data-theme")==="dark",i=`<span id="viewer-proc-pill" class="badge blue" style="${t.queueDepth>0||t.isProcessing?"":"display:none;"}">${t.queueDepth} queued</span>`;return`
    <header class="topbar ${t.scrolled?"scrolled":""}">
      <div class="topbar-left">
        <a class="pill-btn" href="/">\u2190 My Work</a>
        <div class="brand">
          <span id="viewer-brand-logo" class="${t.isProcessing?"spin":""}" style="display:inline-flex;">${U}</span>
          <span>antigravity-mem</span>
          ${i}
        </div>
      </div>
      <div class="topbar-right">
        <span id="viewer-sse-pill" class="badge ${t.sseConnected?"green":""}">
          <span class="dot ${t.sseConnected?"green":"amber"}"></span>
          ${t.sseConnected?"Live":"Connecting"}
        </span>
        <button type="button" class="pill-btn" id="time-mode-btn" title="Toggle clock vs relative timestamps">
          ${v.clock}
          <span>${t.timeMode==="clock"?"Clock":"Relative"}</span>
        </button>
        <select id="project-select" class="select" aria-label="Project">
          <option value="all" ${t.project==="all"?"selected":""}>All Projects</option>
          ${t.projects.map(n=>`<option value="${o(n)}" ${t.project===n?"selected":""}>${o(q(n))}</option>`).join("")}
        </select>
        <button type="button" class="pill-btn" id="settings-btn" title="Settings & Context Preview">
          ${v.settings}
          <span>Settings</span>
        </button>
        <button type="button" class="pill-btn icon-only" id="quick-theme-btn" title="Toggle light/dark theme" aria-label="Toggle theme">
          ${s?v.sun:v.moon}
        </button>
        <button type="button" class="pill-btn" id="welcome-btn" title="How it works" aria-label="Help">?</button>
        <div class="popover-wrap">
          <button type="button" class="pill-btn" id="more-btn" aria-label="More options">\u2022\u2022\u2022</button>
          ${t.moreMenuOpen?`
            <div class="popover" id="more-menu">
              <div class="popover-label">Appearance</div>
              ${["system","light","dark"].map(n=>`
                <button type="button" class="popover-item" data-theme-choice="${n}">
                  <span>${n==="system"?"System":n==="light"?"Light":"Dark"}</span>
                  <span>${e===n?"\u2713":""}</span>
                </button>
              `).join("")}
              <div class="popover-sep"></div>
              <a class="popover-item" href="/">Open My Work \u2192</a>
            </div>
          `:""}
        </div>
      </div>
    </header>
  `}function oe(e){return e?e[0].toUpperCase()+e.slice(1).replace("_"," "):"Note"}function ae(e){let s=t.expandedSummarySections.get(e.uid)||new Set,i=s.has("__all__"),n=[{key:"investigated",label:"Investigated",value:e.investigated},{key:"learned",label:"Learned",value:e.learned},{key:"completed",label:"Completed",value:e.completed}].filter(a=>!!a.value),l=[{key:"notes",label:"Notes",value:e.notes}].filter(a=>!!a.value),y=[...n,...l],u=y.length+(e.nextSteps?1:0);return`
    <article class="inset-row mem-card">
      <div class="mem-top">
        <div class="mem-meta">
          <span class="badge amber">Session summary</span>
          <span>${o(e.project)}</span>
        </div>
        <span class="mono muted" style="font-size:0.7188rem;">${o(x(e.createdAt,t.timeMode))}</span>
      </div>
      <div class="mem-title">${o(e.title)}</div>
      ${n.filter(a=>i||s.has(a.key)).map(a=>`
        <div class="section-box"><strong>${o(a.label)}:</strong> ${o(a.value)}</div>
      `).join("")}
      ${e.nextSteps?`
        <div class="next-steps-box">
          <div class="next-steps-label">Next steps</div>
          <div>${o(e.nextSteps)}</div>
        </div>
      `:""}
      ${l.filter(a=>i||s.has(a.key)).map(a=>`
        <div class="section-box"><strong>${o(a.label)}:</strong> ${o(a.value)}</div>
      `).join("")}
      ${y.length>0?`
        <div class="section-pills">
          ${y.map(a=>`
            <button type="button" class="pill-btn btn sm ${i||s.has(a.key)?"active":""}" data-sum-uid="${o(e.uid)}" data-sum-sec="${a.key}">
              ${o(a.label)}
            </button>
          `).join("")}
          <button type="button" class="pill-btn btn sm ${i?"active":""}" data-sum-uid="${o(e.uid)}" data-sum-sec="__all__">
            ${i?"Hide sections":`All sections (${u})`}
          </button>
        </div>
      `:""}
      <div class="mem-foot">
        ${e.sessionId?`<a class="mono session-link" style="font-size:0.7188rem;" href="#/sessions/${encodeURIComponent(e.sessionId)}">Session ${o(e.sessionId.replace(/^sess_/,"#").slice(0,10))} \u2192</a>`:'<span class="mono muted" style="font-size:0.7188rem;">Session</span>'}
        <button type="button" class="btn sm ghost" data-copy-uid="${o(e.uid)}">Copy summary</button>
      </div>
    </article>
  `}function re(e){let s=t.obsViewMode.get(e.uid)||"narrative",i=s==="facts"&&e.facts?.length?e.facts.map(m=>`\u2022 ${m}`).join(`
`):e.narrative||"",n=i.length>220,l=t.expandedNarratives.has(e.uid),y=n&&!l?`${i.slice(0,220)}\u2026`:i,u=[...new Set([...e.filesModified||[],...e.filesRead||[]])].slice(0,6),a=e.rawId||String(e.numericId||"");return`
    <article class="inset-row mem-card">
      <div class="mem-top">
        <div class="mem-meta">
          <span class="badge ${ge(e.filterKind)}">${o(oe(e.filterKind))}</span>
          <span>${o(e.project)}</span>
        </div>
        <span class="mono muted" style="font-size:0.7188rem;">${o(x(e.createdAt,t.timeMode))}</span>
      </div>
      <div class="mem-title">${o(e.title)}</div>
      ${y&&i!==e.title?`<div class="mem-body">${o(y)} ${n?`<button type="button" class="btn sm ghost" style="padding:0 0.25rem;color:var(--accent-primary);" data-expand-uid="${o(e.uid)}">${l?"Show less":"Show more"}</button>`:""}</div>`:""}
      ${u.length?`<div class="file-chips">${u.map(m=>`<span class="file-chip">${o(m)}</span>`).join("")}</div>`:""}
      <div class="mem-foot">
        <span class="mono muted" style="font-size:0.7188rem;">#${o(e.numericId??"")}${e.concepts?.length?` \xB7 ${o(e.concepts.join(", "))}`:""}</span>
        <div style="display:flex;gap:0.375rem;align-items:center;flex-wrap:wrap;">
          ${e.facts?.length?`
            <div class="segmented">
              <button type="button" class="${s==="facts"?"active":""}" data-obs-mode="facts" data-obs-uid="${o(e.uid)}">Facts ${e.facts.length}</button>
              <button type="button" class="${s==="narrative"?"active":""}" data-obs-mode="narrative" data-obs-uid="${o(e.uid)}">Narrative</button>
            </div>
          `:""}
          <button type="button" class="btn sm ghost" data-copy-uid="${o(e.uid)}">Copy</button>
          ${a?L(a,"observation",t.armedDeleteKey,t.busyDeleteKey):""}
        </div>
      </div>
    </article>
  `}function ee(e){return`
    <article class="inset-row mem-card">
      <div class="mem-top">
        <div class="mem-meta">
          <span class="badge purple">Prompt</span>
          <span>${o(e.project)}</span>
        </div>
        <span class="mono muted" style="font-size:0.7188rem;">${o(x(e.createdAt,t.timeMode))} \xB7 #${o(e.numericId??"")}</span>
      </div>
      <div class="mem-body" style="color:var(--text-primary);">${o(e.promptText||"(empty prompt)")}</div>
    </article>
  `}function he(){let e=ye(),s=new Map;for(let a of e){let m=I(a.createdAt),f=s.get(m)||{label:K(a.createdAt),short:C(a.createdAt),items:[]};f.items.push(a),s.set(m,f)}let i=de.map(a=>{let m=t.counts[a.key]??(a.key==="all"?t.entries.length:0);return`
      <button type="button" class="pill-btn ${t.kindFilter===a.key?"active":""}" data-kind="${a.key}">
        ${t.kindFilter===a.key?"\u2713 ":""}${o(a.label)}
        <span class="chip-count">${m}</span>
      </button>
    `}).join(""),n=t.hybridResults!==null?`
    <div style="margin-bottom:1.25rem;">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.5rem;">
        <div class="day-header" style="margin:0;">Hybrid search (${o(t.hybridMode)}) \xB7 ${t.hybridResults.length}</div>
        <button type="button" class="btn sm" id="clear-hybrid-btn">Clear results</button>
      </div>
      ${t.hybridResults.length===0?`<div class="empty-box">No deep hybrid matches found for "${o(t.searchQuery)}".</div>`:`
        <div class="inset-group">
          ${t.hybridResults.map(a=>`
            <article class="inset-row mem-card">
              <div class="mem-top">
                <div class="mem-meta">
                  <span class="badge blue">${o(oe(a.type))}</span>
                  <span class="mono muted">score ${a.score.toFixed(2)}</span>
                </div>
                <span class="mono muted" style="font-size:0.7188rem;">${o(C(a.date))}</span>
              </div>
              <div class="mem-title">${o(a.title)}</div>
              <div class="mem-body">${o(a.snippet)}</div>
            </article>
          `).join("")}
        </div>
      `}
    </div>
  `:"",l=s.size===0?'<div class="empty-box">No memory items match this filter.</div>':Array.from(s.entries()).map(([a,m])=>{let f=B(m.items);return`
        <section class="day-group" id="day-${a}">
          <h2 class="day-header">${o(m.label)}</h2>
          <div class="inset-group">
            ${f.map(c=>{if(c.entryKind==="folded-prompt"){let g=t.expandedFolds.has(c.uid),b=c.promptText.length>72?`${c.promptText.slice(0,72)}\u2026`:c.promptText;return`
                  <div class="fold-row">
                    <span><strong class="mono">${c.items.length}\xD7</strong> repeated prompt: ${o(b)}</span>
                    <button type="button" class="btn sm" data-fold-toggle="${o(c.uid)}">${g?"Collapse":"Show all"}</button>
                  </div>
                  ${g?c.items.map(k=>ee(k)).join(""):""}
                `}return c.entryKind==="summary"?ae(c):c.entryKind==="prompt"?ee(c):re(c)}).join("")}
          </div>
        </section>
      `}).join(""),y=s.size>0?`
    <aside class="date-rail" aria-label="Jump to date">
      ${Array.from(s.entries()).slice(0,12).map(([a,m])=>`
        <button type="button" data-jump-day="day-${a}">${o(m.short)}</button>
      `).join("")}
    </aside>
  `:"",u=t.entries.filter(a=>N(a)).length;return`
    <div class="chip-row">${i}</div>
    <form class="search-row" id="search-form">
      <div class="search-wrap">
        <span class="search-icon">${v.search}</span>
        <input id="search-input" class="input" type="search" aria-label="Search memories" value="${o(t.searchQuery)}" placeholder="Filter loaded memories, or press Enter for hybrid search\u2026" />
      </div>
      <button type="submit" class="btn">Hybrid Search</button>
      ${u>0?`<button type="button" class="pill-btn btn sm ${t.showRawSteps?"active":""}" id="toggle-raw-steps-btn" title="Show or hide legacy per-tool raw steps">${t.showRawSteps?"\u2713 ":""}Raw steps <span class="chip-count">${u}</span></button>`:""}
      <span class="mono muted" style="font-size:0.75rem;margin-left:auto;">${e.length} of ${t.counts.all||t.entries.length}</span>
    </form>
    ${n}
    ${l}
    ${t.timelineHasMore?'<div style="text-align:center;margin-top:1rem;"><button type="button" class="btn" id="load-more-btn">Load older memories</button></div>':""}
    ${y}
  `}function be(){let e=new Map;for(let s of t.sessions){let i=I(s.created_at_epoch),n=e.get(i)||{label:K(s.created_at_epoch),items:[]};n.items.push(s),e.set(i,n)}return`
    <form class="search-row" id="session-search-form">
      <div class="search-wrap">
        <span class="search-icon">${v.search}</span>
        <input id="session-search-input" class="input" type="search" aria-label="Find a session" value="${o(t.searchQuery)}" placeholder="Find a session by prompt, title, or summary\u2026" />
      </div>
      <button type="submit" class="btn">Filter</button>
      <span class="mono muted" style="font-size:0.75rem;margin-left:auto;">${t.sessions.length} sessions</span>
    </form>
    ${e.size===0?'<div class="empty-box">No sessions found.</div>':Array.from(e.entries()).map(([s,i])=>`
      <section class="day-group">
        <h2 class="day-header">${o(i.label)}</h2>
        <div class="inset-group">
          ${i.items.map(n=>{let l=t.expandedSessions.has(n.id);return`
              <article class="inset-row mem-card">
                <div class="mem-top">
                  <div class="mem-meta">
                    <span class="badge ${n.status==="active"?"blue":"green"}">${o(n.status[0].toUpperCase()+n.status.slice(1))}</span>
                    <span>${o(n.project)}</span>
                    <span class="mono muted">${o(n.short_id)}</span>
                    <span class="mono muted">\xB7 ${n.memory_count} memories</span>
                  </div>
                  <span class="mono muted" style="font-size:0.7188rem;">${o(x(n.created_at_epoch,t.timeMode))}</span>
                </div>
                <div class="mem-title">
                  <a class="session-link" href="#/sessions/${encodeURIComponent(n.id)}">${o(n.title)}</a>
                </div>
                ${n.summary?`<div class="mem-body">${o(l||n.summary.length<=220?n.summary:`${n.summary.slice(0,220)}\u2026`)}</div>`:'<div class="muted" style="font-size:0.7812rem;">No summary yet</div>'}
                <div class="mem-foot">
                  <div style="display:flex;gap:0.5rem;align-items:center;">
                    ${n.summary&&n.summary.length>220?`<button type="button" class="btn sm ghost" data-sess-expand="${o(n.id)}">${l?"Show less":"Show full summary"}</button>`:""}
                    <a class="btn sm" href="#/sessions/${encodeURIComponent(n.id)}">Open detail \u2192</a>
                  </div>
                  ${L(n.id,"session",t.armedDeleteKey,t.busyDeleteKey)}
                </div>
              </article>
            `}).join("")}
        </div>
      </section>
    `).join("")}
  `}function ve(){return t.settingsOpen?`
    <div class="modal-backdrop" id="settings-backdrop">
      <div class="modal" role="dialog" aria-label="Settings">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:0.875rem 1.125rem;border-bottom:1px solid var(--border-subtle);">
          <strong>Memory Settings & Live Context Preview</strong>
          <button type="button" class="btn sm ghost" id="close-settings" aria-label="Close settings">\u2715</button>
        </div>
        <div class="settings-grid">
          <div class="preview-pane">
            <div style="font-size:0.6875rem;text-transform:uppercase;letter-spacing:0.08em;opacity:0.7;margin-bottom:0.625rem;">Live Context Injection Preview (/api/context/preview)</div>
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
                <div style="font-weight:600;font-size:0.7812rem;">Auto-filter noise & fast-path tiny tools</div>
                <div class="muted" style="font-size:0.7188rem;">Skip LLM calls for bookkeeping and &lt;600-char payloads</div>
              </div>
              <input type="checkbox" id="cfg-filter" ${t.settings.autoFilterNoise?"checked":""} />
            </div>
            <div class="toggle-line">
              <div>
                <div style="font-weight:600;font-size:0.7812rem;">Inject approved My Rules into context</div>
                <div class="muted" style="font-size:0.7188rem;">Include active rules alongside MY-RULES.md</div>
              </div>
              <input type="checkbox" id="cfg-rules" ${t.settings.injectApprovedRules?"checked":""} />
            </div>
            <div class="card" style="padding:0.75rem;font-size:0.75rem;">
              <div><strong>Model:</strong> <span class="mono">${o(t.settings.model||"auto")}</span></div>
              <div><strong>Port:</strong> <span class="mono">${t.settings.port}</span> \xB7 <strong>Stop Debounce:</strong> <span class="mono">${Math.round(t.settings.stopDebounceMs/1e3)}s</span></div>
              ${t.stats?`<div><strong>Token Economics:</strong> ${Number(t.stats.tokensSaved||0).toLocaleString()} saved (${t.stats.averageCompressionPct||0}% avg)</div>`:""}
            </div>
            <div style="display:flex;justify-content:flex-end;gap:0.5rem;margin-top:auto;">
              <button type="button" class="btn" id="cancel-settings">Cancel</button>
              <button type="button" class="btn primary" id="save-settings">Save Settings</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `:""}function $e(){return t.welcomeOpen?`
    <div class="modal-backdrop" id="welcome-backdrop">
      <div class="modal" style="max-width:35rem;padding:1.375rem;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.625rem;">
          <strong style="font-size:1rem;">Antigravity Memory \u2014 Classic Viewer</strong>
          <button type="button" class="btn sm ghost" id="close-welcome" aria-label="Close help">\u2715</button>
        </div>
        <p style="color:var(--text-secondary);margin-top:0;">
          Browse every captured observation, user prompt, and session summary across your projects with zero-subprocess FTS5 + Gemini semantic hybrid search.
        </p>
        <ul style="color:var(--text-secondary);padding-left:1.125rem;font-size:0.8125rem;">
          <li><strong>Timeline | Sessions:</strong> Switch between chronological events and per-session summaries.</li>
          <li><strong>Hybrid Search:</strong> Type to filter instantly, or press <strong>Enter</strong> to run FTS5 + embedding cosine search.</li>
          <li><strong>My Work:</strong> Use the top-left <strong>\u2190 My Work</strong> button to manage active Focus Areas, Work Requests, Build Story, and My Rules.</li>
        </ul>
      </div>
    </div>
  `:""}function ke(){return`
    <div aria-busy="true" style="display:flex;flex-direction:column;gap:0.75rem;">
      <div class="skeleton-line" style="width:16.25rem;height:1.25rem;"></div>
      <div class="skeleton-card"></div>
      <div class="skeleton-card"></div>
      <div class="skeleton-card"></div>
    </div>
  `}function p(){let e=document.activeElement?.id==="search-input"||document.activeElement?.id==="session-search-input"||document.activeElement?.id==="sd-search-input",s=t.mode==="session"?Z(t.sessionDetail,{timeMode:t.timeMode,armedDeleteKey:t.armedDeleteKey,busyDeleteKey:t.busyDeleteKey,renderSummary:ae,renderObservation:re}):t.initialLoading&&t.mode==="timeline"?ke():t.mode==="timeline"?he():be();if(me.innerHTML=`
    ${fe()}
    <main class="viewer-shell">
      ${t.mode!=="session"?`
        <div class="viewer-header">
          <h1>${t.mode==="timeline"?"Memory timeline":"Sessions"}</h1>
          <div class="segmented" role="tablist" aria-label="View mode">
            <button type="button" class="${t.mode==="timeline"?"active":""}" data-mode="timeline">Timeline</button>
            <button type="button" class="${t.mode==="sessions"?"active":""}" data-mode="sessions">Sessions</button>
          </div>
        </div>
      `:""}
      ${s}
    </main>
    <button type="button" class="btn scroll-top-btn ${t.scrolled?"visible":""}" id="scroll-top-btn" aria-label="Scroll to top">\u2191 Top</button>
    ${ve()}
    ${$e()}
  `,e){let i=t.mode==="session"?"sd-search-input":t.mode==="timeline"?"search-input":"session-search-input",n=document.getElementById(i);n&&(n.focus(),n.setSelectionRange(n.value.length,n.value.length))}we()}function we(){let e=document.getElementById("project-select");e&&(e.onchange=()=>{t.project=e.value,t.timelineOffset=0,t.hybridResults=null,t.mode==="sessions"?O():P()}),document.querySelectorAll("[data-mode]").forEach(r=>{r.onclick=()=>{let d=r.dataset.mode,h=d==="sessions"?"#/sessions":"#/timeline";location.hash!==h?location.hash=h:(t.mode=d,d==="sessions"?O():p())}}),document.querySelectorAll("[data-kind]").forEach(r=>{r.onclick=()=>{t.kindFilter=r.dataset.kind||"all",p()}});let s=document.getElementById("search-input");s&&(s.oninput=()=>{t.searchQuery=s.value,t.searchQuery||(t.hybridResults=null),p()});let i=document.getElementById("search-form");i&&(i.onsubmit=r=>{r.preventDefault(),ue()});let n=document.getElementById("clear-hybrid-btn");n&&(n.onclick=()=>{t.hybridResults=null,p()});let l=document.getElementById("session-search-form");l&&(l.onsubmit=r=>{r.preventDefault();let d=document.getElementById("session-search-input");t.searchQuery=d?.value||"",O()}),document.querySelectorAll("[data-jump-day]").forEach(r=>{r.onclick=()=>{document.getElementById(r.dataset.jumpDay||"")?.scrollIntoView({behavior:"smooth",block:"start"})}}),document.querySelectorAll("[data-sum-uid]").forEach(r=>{r.onclick=()=>{let d=r.dataset.sumUid||"",h=r.dataset.sumSec||"",$=t.expandedSummarySections.get(d)||new Set,E;h==="__all__"?E=$.has("__all__")?new Set:new Set(["__all__"]):$.has("__all__")?E=new Set([h]):$.has(h)&&$.size===1?E=new Set:E=new Set([h]),t.expandedSummarySections.set(d,E),p()}});let y=document.getElementById("toggle-raw-steps-btn");y&&(y.onclick=()=>{t.showRawSteps=!t.showRawSteps,p()}),document.querySelectorAll("[data-obs-uid]").forEach(r=>{r.onclick=()=>{let d=r.dataset.obsUid||"",h=r.dataset.obsMode||"narrative";t.obsViewMode.set(d,h),p()}}),document.querySelectorAll("[data-expand-uid]").forEach(r=>{r.onclick=()=>{let d=r.dataset.expandUid||"";t.expandedNarratives.has(d)?t.expandedNarratives.delete(d):t.expandedNarratives.add(d),p()}}),document.querySelectorAll("[data-copy-uid]").forEach(r=>{r.onclick=()=>{let d=t.entries.find($=>$.uid===r.dataset.copyUid);if(!d)return;let h=d.entryKind==="summary"?[d.title,d.investigated?`Investigated: ${d.investigated}`:"",d.learned?`Learned: ${d.learned}`:"",d.completed?`Completed: ${d.completed}`:"",d.nextSteps?`Next Steps: ${d.nextSteps}`:"",d.notes?`Notes: ${d.notes}`:""].filter(Boolean).join(`
`):`${d.title}
${d.narrative||d.promptText||""}`;z(h,"Copied memory card")}}),document.querySelectorAll("[data-sess-expand]").forEach(r=>{r.onclick=()=>{let d=r.dataset.sessExpand||"";t.expandedSessions.has(d)?t.expandedSessions.delete(d):t.expandedSessions.add(d),p()}});let u=document.getElementById("load-more-btn");u&&(u.onclick=()=>{t.timelineOffset+=50,P()});let a=document.getElementById("more-btn");a&&(a.onclick=r=>{r.stopPropagation(),t.moreMenuOpen=!t.moreMenuOpen,p()}),document.querySelectorAll("[data-theme-choice]").forEach(r=>{r.onclick=()=>{D(r.dataset.themeChoice||"system"),t.moreMenuOpen=!1,p()}});let m=document.getElementById("quick-theme-btn");m&&(m.onclick=()=>{let r=document.documentElement.getAttribute("data-theme")==="dark"?"dark":"light";D(r==="dark"?"light":"dark"),p()});let f=document.getElementById("settings-btn");f&&(f.onclick=()=>{pe()});let c=document.getElementById("close-settings");c&&(c.onclick=()=>{t.settingsOpen=!1,p()});let g=document.getElementById("cancel-settings");g&&(g.onclick=()=>{t.settingsOpen=!1,p()});let b=document.getElementById("save-settings");b&&(b.onclick=async()=>{let r=Number(document.getElementById("cfg-recent").value),d=Number(document.getElementById("cfg-budget").value),h=document.getElementById("cfg-filter").checked,$=document.getElementById("cfg-rules").checked;await fetch("/api/settings",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({recentLimit:r,summaryBudgetChars:d,autoFilterNoise:h,injectApprovedRules:$})}),t.settingsOpen=!1,M("Settings saved"),p()});let k=document.getElementById("welcome-btn");k&&(k.onclick=()=>{t.welcomeOpen=!0,p()});let j=document.getElementById("close-welcome");j&&(j.onclick=()=>{t.welcomeOpen=!1,p()});let _=document.getElementById("time-mode-btn");_&&(_.onclick=()=>{t.timeMode=t.timeMode==="clock"?"relative":"clock",p()}),document.querySelectorAll("[data-fold-toggle]").forEach(r=>{r.onclick=()=>{let d=r.dataset.foldToggle||"";t.expandedFolds.has(d)?t.expandedFolds.delete(d):t.expandedFolds.add(d),p()}}),document.querySelectorAll("[data-del-arm]").forEach(r=>{r.onclick=()=>{t.armedDeleteKey=`${r.dataset.delKind}:${r.dataset.delArm}`,p()}}),document.querySelectorAll("[data-del-cancel]").forEach(r=>{r.onclick=()=>{t.armedDeleteKey=null,p()}}),document.querySelectorAll("[data-del-confirm]").forEach(r=>{r.onclick=async()=>{let d=r.dataset.delConfirm||"",h=r.dataset.delKind,$=`${h}:${d}`;t.busyDeleteKey=$,t.armedDeleteKey=null,p();try{let E=h==="observation"?`/api/observations/${encodeURIComponent(d)}`:`/api/sessions/${encodeURIComponent(d)}?force=true`;if(!(await fetch(E,{method:"DELETE"})).ok)throw new Error("Delete failed");h==="observation"?(t.entries=t.entries.filter(S=>S.rawId!==d&&String(S.numericId)!==d),t.sessionDetail.data?.observations&&(t.sessionDetail.data.observations=t.sessionDetail.data.observations.filter(S=>S.raw_id!==d)),M("Observation deleted")):(t.sessions=t.sessions.filter(S=>S.id!==d),t.entries=t.entries.filter(S=>S.sessionId!==d),M("Session deleted"),t.mode==="session"&&t.sessionDetail.sessionId===d&&(location.hash="#/sessions"))}catch{M("Could not delete item")}finally{t.busyDeleteKey=null,p()}}});let T=document.getElementById("scroll-top-btn");T&&(T.onclick=()=>window.scrollTo({top:0,behavior:"smooth"})),t.mode==="session"&&X(t.sessionDetail,p,()=>{location.hash="#/sessions"})}document.addEventListener("click",e=>{let s=e.target;t.moreMenuOpen&&!s?.closest(".popover-wrap")&&(t.moreMenuOpen=!1,p())});function te(){let e=document.getElementById("viewer-proc-pill");e&&(e.textContent=`${t.queueDepth} queued`,e.style.display=t.queueDepth>0||t.isProcessing?"":"none");let s=document.getElementById("viewer-brand-logo");s&&s.classList.toggle("spin",t.isProcessing);let i=document.getElementById("viewer-sse-pill");i&&(i.className=`badge ${t.sseConnected?"green":""}`,i.innerHTML=`<span class="dot ${t.sseConnected?"green":"amber"}"></span> ${t.sseConnected?"Live":"Connecting"}`)}W("/stream",e=>{if(e.type==="processing_status")t.isProcessing=!!e.isProcessing,t.queueDepth=Number(e.queueDepth||0),te();else if(e.type==="new_observation"&&e.observation){let s=se(e.observation),i=t.entries.findIndex(n=>n.uid===s.uid);i>=0?t.entries[i]=s:t.entries.unshift(s),t.entries.sort((n,l)=>l.createdAt-n.createdAt),p()}else if(e.type==="new_summary"&&e.summary){let s=ne(e.summary),i=t.entries.findIndex(n=>n.uid===s.uid);i>=0?t.entries[i]=s:t.entries.unshift(s),t.entries.sort((n,l)=>l.createdAt-n.createdAt),p()}else if(e.type==="new_prompt"&&e.prompt){let s=ie(e.prompt);t.entries.some(i=>i.uid===s.uid)||(t.entries.unshift(s),t.entries.sort((i,n)=>n.createdAt-i.createdAt),p())}else e.type==="item_deleted"&&(e.itemType==="observation"?(t.entries=t.entries.filter(s=>s.rawId!==e.id),t.sessionDetail.data?.observations&&(t.sessionDetail.data.observations=t.sessionDetail.data.observations.filter(s=>s.raw_id!==e.id))):e.itemType==="session"&&(t.sessions=t.sessions.filter(s=>s.id!==e.id),t.entries=t.entries.filter(s=>s.sessionId!==e.id)),p())},e=>{t.sseConnected=e,te()});function le(){let e=location.hash||"";if(e.startsWith("#/sessions/")){let s=decodeURIComponent(e.slice(11));t.mode="session",p(),Y(t.sessionDetail,s).then(()=>p())}else e==="#/sessions"?(t.mode="sessions",O()):(t.mode="timeline",p())}window.addEventListener("hashchange",le);window.addEventListener("scroll",()=>{let e=window.scrollY>24;e!==t.scrolled&&(t.scrolled=e,document.querySelector(".topbar")?.classList.toggle("scrolled",e));let s=window.scrollY>420;document.getElementById("scroll-top-btn")?.classList.toggle("visible",s)},{passive:!0});le();P();})();
