import type { BackupFile } from "./storage";
import type { PlannerState, MediaRecord } from "./types";
import { PALETTE } from "./types";
import { fmtDate } from "./calc";

const esc = (s: string) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Replaces in-document audio/video players with a readable placeholder for print/Word. */
function mediaToText(html: string) {
  return html.replace(
    /<figure[^>]*data-media-id="[^"]*"[^>]*data-media-name="([^"]*)"[^>]*>[\s\S]*?<\/figure>/gi,
    (_m, name) => `<p style="color:#666;font-style:italic">[Media: ${name}]</p>`
  );
}

function cleanForExport(html: string) {
  return mediaToText(html)
    .replace(/\scontenteditable="[^"]*"/g, "")
    .replace(/<div class="img-handle"[^>]*><\/div>/g, "");
}

// ---------- Reporting PDF (reporting chapters only) ----------
export function reportingPrintHtml(state: PlannerState) {
  const reps = state.reports;
  const date = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const toc = reps
    .map((r, i) => `<li><a href="#ch-${i + 1}"><span class="n">${i + 1}</span><span class="t">${esc(r.title || "Untitled")}</span></a></li>`)
    .join("");
  const chapters = reps
    .map(
      (r, i) => `<section class="chapter" id="ch-${i + 1}"><div class="eyebrow">Chapter ${i + 1}</div><h1 class="ct">${esc(r.title || "Untitled")}</h1><div class="body">${cleanForExport(r.content)}</div></section>`
    )
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(state.settings.name)} — Report</title>
<style>
@page{size:A4;margin:22mm 20mm}
*{box-sizing:border-box}body{font-family:Georgia,'Iowan Old Style','Times New Roman',serif;color:#1d1d1f;line-height:1.6;font-size:11.5pt;margin:0}
h1,h2,h3,h4,.eyebrow,.cover,.toc{font-family:'Segoe UI',Inter,system-ui,sans-serif}
.cover{height:250mm;display:flex;flex-direction:column;justify-content:space-between;page-break-after:always;padding:10mm 0}
.cover .brand{font-size:10pt;letter-spacing:.18em;text-transform:uppercase;color:#6b7280}
.cover h1{font-size:34pt;line-height:1.1;margin:0 0 6mm;font-weight:650;letter-spacing:-.02em}
.cover .rule{width:28mm;height:2px;background:#4f46e5;margin:8mm 0}
.cover .meta{color:#4b5563;font-size:11pt}
.toc{page-break-after:always}.toc h2{font-size:18pt;margin:0 0 8mm}
.toc ol{list-style:none;padding:0;margin:0}.toc li{border-bottom:1px solid #e5e7eb}
.toc a{display:flex;gap:6mm;padding:3mm 0;color:#111827;text-decoration:none}.toc .n{color:#4f46e5;width:8mm;font-variant-numeric:tabular-nums}
.chapter{page-break-before:always}.chapter:first-of-type{page-break-before:auto}
.eyebrow{font-size:9pt;letter-spacing:.16em;text-transform:uppercase;color:#4f46e5;margin-bottom:2mm}
.ct{font-size:22pt;margin:0 0 8mm;letter-spacing:-.01em}
.body h1{font-size:17pt}.body h2{font-size:14pt}.body h3{font-size:12pt}
.body img{max-width:100%;height:auto;display:block;margin:4mm auto;page-break-inside:avoid}
.body table{border-collapse:collapse;width:100%}.body td,.body th{border:1px solid #d1d5db;padding:2mm}
.hint{font-family:system-ui,sans-serif;background:#eef2ff;border:1px solid #c7d2fe;color:#3730a3;padding:10px 14px;border-radius:8px;margin:12px;font-size:13px}
@media print{.hint{display:none}}
</style></head><body>
<div class="hint">Choose <b>Save as PDF</b> as the printer to create the PDF.</div>
<div class="cover"><div class="brand">Project Report</div><div><h1>${esc(state.settings.name || "Project")}</h1><div class="rule"></div>
<div class="meta">Prepared ${esc(date)}<br>${reps.length} chapter${reps.length === 1 ? "" : "s"}</div></div><div class="meta">Project Planner</div></div>
<nav class="toc"><h2>Contents</h2><ol>${toc}</ol></nav>
${chapters}
</body></html>`;
}

/** Prints an HTML document through a hidden iframe (no pop-up needed). */
export function printHtml(html: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const f = document.createElement("iframe");
    f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
    document.body.appendChild(f);
    const doc = f.contentDocument;
    if (!doc || !f.contentWindow) return reject(new Error("Printing is not available in this browser."));
    doc.open();
    doc.write(html);
    doc.close();
    const imgs = Array.from(doc.images);
    Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => ((i.onload = r), (i.onerror = r)))))).then(() => {
      setTimeout(() => {
        f.contentWindow!.focus();
        f.contentWindow!.print();
        setTimeout(() => f.remove(), 1500);
        resolve();
      }, 150);
    });
  });
}

// ---------- Word (.doc as MHTML so images are embedded) ----------
export function wordDocument(title: string, html: string) {
  const parts: { loc: string; type: string; data: string }[] = [];
  const body = cleanForExport(html).replace(/src="data:([^;"]+);base64,([^"]+)"/g, (_m, type: string, data: string) => {
    const ext = (type.split("/")[1] || "png").replace("jpeg", "jpg").replace("svg+xml", "svg");
    const loc = `image${String(parts.length + 1).padStart(3, "0")}.${ext}`;
    parts.push({ loc, type, data });
    return `src="${loc}"`;
  });
  const doc = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${esc(title)}</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>@page{size:21cm 29.7cm;margin:2.2cm 2cm}body{font-family:Calibri,'Segoe UI',sans-serif;font-size:11pt;line-height:1.5;color:#1f2937}
h1{font-size:22pt;color:#111827}h2{font-size:16pt;color:#1f2937}h3{font-size:13pt}img{max-width:16cm}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:4pt}</style></head>
<body><h1>${esc(title)}</h1>${body}</body></html>`;
  const boundary = "----=_NextPart_PlannerDoc";
  const lines = [
    "MIME-Version: 1.0",
    `Content-Type: multipart/related; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/html; charset="utf-8"',
    "Content-Transfer-Encoding: base64",
    "Content-Location: document.htm",
    "",
    chunk(utf8ToBase64(doc)),
  ];
  for (const p of parts) {
    lines.push("", `--${boundary}`, `Content-Type: ${p.type}`, "Content-Transfer-Encoding: base64", `Content-Location: ${p.loc}`, "", chunk(p.data));
  }
  lines.push("", `--${boundary}--`, "");
  return lines.join("\r\n");
}
function utf8ToBase64(s: string) {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const chunk = (b64: string) => b64.replace(/(.{76})/g, "$1\r\n");

// ---------- Share HTML: standalone, self-contained, read-only copy ----------
export function shareHtml(backup: BackupFile) {
  const s = backup.state;
  const json = JSON.stringify(backup).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(s.settings.name)} — Project Planner (shared copy)</title>
<style>${SHARE_CSS}</style></head><body>
<header class="top"><div><div class="brand">Project Planner · shared copy</div><h1 id="pname"></h1><p class="muted" id="pmeta"></p></div>
<div class="acts"><button id="dl">Download backup</button></div></header>
<p class="note">This file is a snapshot. It contains every task, structure box, risk, cost item, chapter and media file. To keep editing, open <b>Project Planner → Restore Backup</b> and choose this HTML file (or the downloaded backup). Changes made on one device do not sync to another.</p>
<nav class="tabs" id="tabs"></nav><main id="main"></main>
<script id="planner-share-data" type="application/json">${json}</script>
<script>${SHARE_JS}</script></body></html>`;
}

const SHARE_CSS = `*{box-sizing:border-box}body{margin:0;font-family:Inter,'Segoe UI',system-ui,sans-serif;background:#f7f7f8;color:#18181b;font-size:14px}
.top{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;padding:28px 32px 8px;flex-wrap:wrap}.brand{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#71717a}
h1{margin:4px 0;font-size:26px;letter-spacing:-.02em}h2{font-size:16px;margin:0 0 12px}.muted{color:#71717a;margin:0}
button{font:inherit;border:1px solid #d4d4d8;background:#fff;border-radius:8px;padding:8px 14px;cursor:pointer}button:hover{background:#f4f4f5}
.note{margin:8px 32px 16px;padding:10px 14px;background:#eef2ff;border:1px solid #c7d2fe;color:#3730a3;border-radius:10px;font-size:13px}
.tabs{display:flex;gap:4px;padding:0 32px;flex-wrap:wrap}.tabs button{border:0;background:transparent;color:#52525b}.tabs button.on{background:#18181b;color:#fff}
main{padding:16px 32px 48px}.card{background:#fff;border:1px solid #e4e4e7;border-radius:14px;padding:18px;margin-bottom:16px;overflow:auto}
table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #f0f0f2;vertical-align:top}th{font-size:12px;color:#71717a;font-weight:500}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px}.stat .v{font-size:22px;font-weight:600}.stat .l{font-size:12px;color:#71717a}
.wbs{position:relative;background-image:radial-gradient(#e4e4e7 1px,transparent 1px);background-size:24px 24px}.node{position:absolute;width:200px;padding:10px 12px;border:1.5px solid;border-radius:12px;font-size:13px;font-weight:500;background:#fff}
.node img{max-width:100%;border-radius:6px;margin-top:6px;display:block}.node .nt{font-weight:400;font-size:12px;color:#52525b;margin-top:4px;white-space:pre-wrap}
.doc{max-width:820px;margin:auto;line-height:1.65}.doc img{max-width:100%;height:auto}.pill{display:inline-block;padding:2px 8px;border-radius:99px;background:#f4f4f5;font-size:12px}
.bar{height:8px;background:#f4f4f5;border-radius:99px;overflow:hidden}.bar i{display:block;height:100%;background:#4f46e5}`;

// Vanilla viewer for the shared file (kept dependency-free).
const SHARE_JS = `(function(){
var B=JSON.parse(document.getElementById('planner-share-data').textContent),S=B.state,M={};(B.media||[]).forEach(function(m){M[m.id]=m});
function e(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
var PAL=${JSON.stringify(PALETTE.map((p) => ({ key: p.key, bg: p.bg, border: p.border })))};
function pal(k){for(var i=0;i<PAL.length;i++)if(PAL[i].key===k)return PAL[i];return PAL[0]}
document.getElementById('pname').textContent=S.settings.name||'Project';
document.getElementById('pmeta').textContent=(S.settings.start||'—')+' → '+(S.settings.deadline||'—')+' · '+S.tasks.length+' tasks';
document.getElementById('dl').onclick=function(){var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(B)],{type:'application/json'}));a.download=(S.settings.name||'project').replace(/[^\\w-]+/g,'-')+'-backup.json';a.click()};
var tasksById={};S.tasks.forEach(function(t,i){tasksById[t.id]=Object.assign({n:i+1},t)});
function prog(t){return t.status==='Complete'?100:t.status==='Not Started'?0:t.progress}
var views={
Overview:function(){var est=0,act=0,p=0;S.tasks.forEach(function(t){est+=t.est;act+=t.actual;p+=prog(t)});var avg=S.tasks.length?p/S.tasks.length:0;
 var c=function(s){return S.tasks.filter(function(t){return t.status===s}).length};
 return '<div class="card"><h2>Progress</h2><div class="bar"><i style="width:'+avg.toFixed(1)+'%"></i></div><p class="muted" style="margin-top:8px">'+avg.toFixed(0)+'% overall</p></div><div class="grid">'+
 [['Total tasks',S.tasks.length],['Complete',c('Complete')],['In progress',c('In Progress')],['Blocked',c('Blocked')],['Estimated hours',est+'h'],['Actual hours',act+'h'],['Estimated cost','€'+(est*S.settings.rate).toFixed(2)],['Actual cost','€'+(act*S.settings.rate).toFixed(2)]].map(function(x){return '<div class="card stat"><div class="l">'+x[0]+'</div><div class="v">'+x[1]+'</div></div>'}).join('')+'</div>'},
Tasks:function(){return '<div class="card"><table><tr><th>#</th><th>Task</th><th>Est.</th><th>Actual</th><th>Status</th><th>Priority</th><th>Start</th><th>Due</th><th>Progress</th><th>Depends on</th><th>Notes</th></tr>'+S.tasks.map(function(t,i){var d=tasksById[t.dep];return '<tr><td>'+(i+1)+'</td><td>'+e(t.title||'Untitled')+'</td><td>'+t.est+'h</td><td>'+t.actual+'h</td><td><span class="pill">'+e(t.status)+'</span></td><td>'+e(t.priority)+'</td><td>'+e(t.start||'—')+'</td><td>'+e(t.due||'—')+'</td><td>'+prog(t)+'%</td><td>'+(d?('Task '+d.n):'—')+'</td><td>'+e(t.notes)+'</td></tr>'}).join('')+'</table></div>'},
Structure:function(){var W=S.wbs,html='',lines='',pos={};var r=W.root;if(r.visible){pos.root={x:r.x,y:r.y,w:280};html+=box('root',r.title,r.color,r.x,r.y,280,'',r.image)}
 W.nodes.forEach(function(n){var title=n.kind==='task'&&tasksById[n.taskId]?(tasksById[n.taskId].n+'. '+(tasksById[n.taskId].title||'Untitled')):n.title;pos[n.id]={x:n.x,y:n.y,w:200};html+=box(n.id,title,n.color,n.x,n.y,200,n.notes,n.image)});
 var mx=0,my=0;Object.keys(pos).forEach(function(k){mx=Math.max(mx,pos[k].x);my=Math.max(my,pos[k].y)});
 return '<div class="card"><div class="wbs" id="wbs" style="width:'+Math.max(W.width,mx+520)+'px;height:'+Math.max(W.height,my+360)+'px"><svg id="wsvg" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none"></svg>'+html+'</div></div>'},
Risks:function(){return '<div class="card"><table><tr><th>Risk</th><th>Impact</th><th>Probability</th><th>Index</th><th>Level</th><th>Action plan</th><th>Responsible</th></tr>'+S.risks.map(function(r){var s=r.impact*r.probability;return '<tr><td>'+e(r.description)+'</td><td>'+r.impact+'</td><td>'+r.probability+'</td><td>'+s+'</td><td>'+(s>=17?'Critical':s>=10?'High':s>=5?'Moderate':'Low')+'</td><td>'+e(r.actionPlan)+'</td><td>'+e(r.responsible)+'</td></tr>'}).join('')+'</table></div>'},
Costing:function(){var tot=0;var rows=S.costItems.map(function(c,i){var s=(+c.amount1||0)+(+c.amount2||0)+(+c.amount3||0);tot+=s;return '<tr><td>'+(i+1)+'</td><td>'+e(c.title)+(c.image?'<br><img src="'+c.image+'" style="max-width:160px;border-radius:8px;margin-top:6px">':'')+'</td><td>'+e(c.description)+'</td><td>€'+s.toFixed(2)+'</td></tr>'}).join('');return '<div class="card"><h2>Total €'+tot.toFixed(2)+'</h2><table><tr><th>#</th><th>Item</th><th>Description</th><th>Total</th></tr>'+rows+'</table></div>'},
Reporting:function(){return S.reports.map(function(r){return '<div class="card"><div class="doc"><h1>'+e(r.title)+'</h1>'+r.content.replace(/<figure([^>]*)data-media-id="([^"]+)"([^>]*)>[\\s\\S]*?<\\/figure>/g,function(m,a,id){var md=M[id];if(!md)return '<p class="muted">[Media unavailable]</p>';return md.type.indexOf('video')===0?'<video controls style="max-width:100%" src="'+md.dataUrl+'"></video>':'<audio controls src="'+md.dataUrl+'"></audio>'})+'</div></div>'}).join('')},
Resources:function(){var out='';[['sources','Sources'],['materials','Materials'],['media','Images & Videos']].forEach(function(c){out+='<div class="card"><h2>'+c[1]+' ('+S.resources[c[0]].length+')</h2>'+S.resources[c[0]].map(function(r){return '<div style="padding:8px 0;border-bottom:1px solid #f0f0f2"><b>'+e(r.title)+'</b>'+(r.url?' · <a target="_blank" rel="noopener" href="'+e(r.url)+'">Open source link</a>':'')+'<div class="muted">'+e(r.note)+'</div>'+r.attachments.map(function(a){var m=M[a.mediaId];return m?'<div><a download="'+e(a.name)+'" href="'+m.dataUrl+'">'+e(a.name)+'</a></div>':'<div class="muted">'+e(a.name)+' (unavailable)</div>'}).join('')+'</div>'}).join('')+'</div>'});return out}};
function box(id,t,c,x,y,w,notes,img){var p=pal(c||'default');return '<div class="node" data-id="'+id+'" style="left:'+x+'px;top:'+y+'px;width:'+w+'px;background:'+p.bg+';border-color:'+p.border+(c==='charcoal'?';color:#fff':'')+'">'+e(t)+(img?'<img src="'+img+'">':'')+(notes?'<div class="nt">'+e(notes)+'</div>':'')+'</div>'}
function lines(){var svg=document.getElementById('wsvg');if(!svg)return;var W=S.wbs,h='';function c(id){var el=document.querySelector('.node[data-id="'+id+'"]');if(!el)return null;return {x:el.offsetLeft+el.offsetWidth/2,y:el.offsetTop,b:el.offsetTop+el.offsetHeight,l:el.offsetLeft,r:el.offsetLeft+el.offsetWidth}}
 W.nodes.forEach(function(n){var par=n.kind==='side'?n.parentId:(W.root.visible?'root':null);if(!par)return;var a=c(par),b=c(n.id);if(!a||!b)return;var d;if(b.y>=a.b){var my=(a.b+b.y)/2;d='M'+a.x+' '+a.b+' C'+a.x+' '+my+' '+b.x+' '+my+' '+b.x+' '+b.y}else if(b.b<=a.y){var my2=(a.y+b.b)/2;d='M'+a.x+' '+a.y+' C'+a.x+' '+my2+' '+b.x+' '+my2+' '+b.x+' '+b.b}else{var r=b.x>=a.x,x1=r?a.r:a.l,x2=r?b.l:b.r,y1=(a.y+a.b)/2,y2=(b.y+b.b)/2,mx=(x1+x2)/2;d='M'+x1+' '+y1+' C'+mx+' '+y1+' '+mx+' '+y2+' '+x2+' '+y2}h+='<path d="'+d+'" fill="none" stroke="#a3acbd" stroke-width="2" stroke-linecap="round"/>'});
 W.links.forEach(function(l){var a=c(l.from),b=c(l.to);if(!a||!b)return;h+='<line x1="'+a.x+'" y1="'+a.b+'" x2="'+b.x+'" y2="'+b.y+'" stroke="#6366f1" stroke-width="1.5" stroke-dasharray="5 4"/>'+(l.label?'<text x="'+(a.x+b.x)/2+'" y="'+((a.b+b.y)/2-4)+'" font-size="12" fill="#4338ca" text-anchor="middle">'+e(l.label)+'</text>':'')});svg.innerHTML=h}
var tabs=document.getElementById('tabs'),main=document.getElementById('main');Object.keys(views).forEach(function(k,i){var b=document.createElement('button');b.textContent=k;b.onclick=function(){[].forEach.call(tabs.children,function(x){x.className=''});b.className='on';main.innerHTML=views[k]();setTimeout(lines,30)};tabs.appendChild(b);if(!i)b.click()});
})();`;

export function mediaFigureHtml(m: Pick<MediaRecord, "id" | "name" | "type">, src: string) {
  const isVideo = m.type.startsWith("video");
  const player = isVideo
    ? `<video controls preload="metadata" src="${src}"></video>`
    : `<audio controls preload="metadata" src="${src}"></audio>`;
  return `<figure class="media-block" contenteditable="false" data-media-id="${esc(m.id)}" data-media-type="${esc(m.type)}" data-media-name="${esc(m.name)}">${player}<figcaption>${esc(m.name)}</figcaption></figure><p><br></p>`;
}

export { fmtDate, esc };
