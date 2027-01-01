/* Cross-pollinator: Forge Character Appearance -> Gallery trait proposal.
   Forge owns personality; Gallery owns appearance/art. This only proposes.
   Bee popup: what Bradley sees/edits is exactly what Gallery receives. */
(function(root){
'use strict';
var TRAITS=[
 ['trait-age','Age',/\b(\d{2,3}\s*(?:years?\s*old|year-old)|adult|middle-aged|elderly|older|young|youthful|aged|in (?:his|her|their) (?:twenties|thirties|forties|fifties|sixties))\b[^.;]*/i],
 ['trait-skin','Skin',/\b((?:light|medium|dark|deep|pale|fair|olive|tan|brown|black|blue|green|red|grey|gray|golden|silver)[- ](?:skinned|skin|complexion)|(?:Black|white|Asian|Latino|Latina|Hispanic|Native American)\s+(?:man|woman|person|male|female)|(?:skin|complexion|fur|scales?)\b[^.;]*)/i],
 ['trait-face','Face',/\b((?:square|angular|round|oval|long|narrow|broad|sharp|soft)[- ](?:jaw|face|cheekbones?)|(?:jaw|cheekbones?|nose|chin|facial features?)\b[^.;]*)/i],
 ['trait-eyes','Eyes',/\b((?:dark |light |bright |deep )?(?:brown|blue|green|hazel|grey|gray|amber|violet|purple|red|gold|black|white)[- ]eyes?|eyes?\b[^.;]*)/i],
 ['trait-hair','Hair',/\b((?:black|brown|blond|blonde|red|auburn|grey|gray|white|silver|blue|green|pink|purple)[- ]hair|hair\b[^.;]*|bald|shaved head)/i],
 ['trait-build','Build',/\b((?:tall|short|petite|slim|slender|athletic|muscular|broad|stocky|heavyset|curvy|lean|willowy|imposing|hulking)\b[^.;]*|(?:build|height|frame)\b[^.;]*)/i],
 ['trait-signature','Signature',/\b((?:scar|tattoo|glasses|eyepatch|prosthetic|birthmark|freckles?|beard|moustache|mustache)\b[^.;]*)/i],
 ['trait-palette','Palette',/\b((?:palette|colors?|colours?)\b[^.;]*)/i]
];
var ACTOR_DEF=['trait-actor-anchor','Actor anchor'];
var PROSE_DEF=['trait-appearance-prose','Appearance prose'];
var ROW_DEFS=TRAITS.map(function(d){return [d[0],d[1]];}).concat([ACTOR_DEF]);

function clean(v){return String(v||'').replace(/\s+/g,' ').trim().replace(/[.;]+$/,'');}
function shortOf(v){var s=clean(v);return s.length>64?s.slice(0,61).trim()+'…':s;}
function cloneRow(r){return {id:r.id,trait:r.trait,short:r.short||'',long:r.long||''};}
function rowHasValue(r){return Boolean(r&&(String(r.short||'').trim()||String(r.long||'').trim()));}

/* Pure helper: pre-populate popup rows from Appearance prose. Always the
   nine Gallery traits; Appearance prose row only as the zero-trait fallback. */
function rowsFromAppearance(appearance){
 var text=String(appearance||'');
 var rows=TRAITS.map(function(def){
  var m=text.match(def[2]);
  var long=m?clean(m[0]):'';
  return {id:def[0],trait:def[1],short:long?shortOf(long):'',long:long};
 });
 var actor=text.match(/\b(?:portrayed by|played by|actor anchor:?|resembles)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})/);
 rows.push({id:ACTOR_DEF[0],trait:ACTOR_DEF[1],
  short:actor?actor[1]:'',long:actor?actor[1]:''});
 if(!rows.some(rowHasValue)&&clean(text)){
  rows.push({id:PROSE_DEF[0],trait:PROSE_DEF[1],
   short:shortOf(text),long:clean(text)});
 }
 return rows;
}

/* Pure helper: Gallery-style appearance prose from edited rows. Long values
   carry the prose; Short is the fallback when Long was left empty. Actor
   anchor is identity metadata, not appearance prose. Fragment segments fully
   contained in a longer segment are dropped (case-insensitive,
   punctuation-normalized) so overlapping extractions do not stutter; the
   longest survivor keeps its place. No other prose rewriting. */
function normalizeSegment(v){
 return String(v||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
}
function appearanceFromRows(rows){
 var segments=(Array.isArray(rows)?rows:[])
  .filter(function(r){return r&&r.id!==ACTOR_DEF[0]&&rowHasValue(r);})
  .map(function(r){return String(r.long||'').trim()?r.long:r.short;});
 var normalized=segments.map(normalizeSegment);
 return segments.filter(function(segment,i){
  if(!normalized[i])return false;
  return !normalized.some(function(other,j){
   if(j===i||!other)return false;
   if(other.length>normalized[i].length)return other.indexOf(normalized[i])!==-1;
   return other===normalized[i]&&j<i;
  });
 }).join('; ');
}

/* Pure helper: informed Write-to-Appearance confirmation. Shows the preview
   that will be written and the current Appearance first line, each truncated
   sensibly, so the overwrite decision is made with eyes open. */
function truncateForConfirm(v,max){
 var text=String(v||'').trim();
 return text.length>max?text.slice(0,max-1).trim()+'…':text;
}
function writeConfirmMessage(prose,current){
 var firstLine=String(current||'').split(/\r?\n/)[0];
 return 'Replace the current Appearance text with this preview?\n\n'+
  'Current Appearance begins: '+truncateForConfirm(firstLine,200)+'\n\n'+
  'Appearance preview: '+truncateForConfirm(prose,500)+'\n\n'+
  'This does not save the record or send anything to Gallery.';
}

/* Pure helper: SAME proposal shape the sight-unseen sender produced, built
   from edited rows only. Empty rows omitted; edited values verbatim. */
function proposalFromRows(input){
 input=input||{};
 var name=clean(input.name)||'Unnamed Character';
 var rows=(Array.isArray(input.rows)?input.rows:[]).filter(rowHasValue);
 var traits=rows.map(function(r){
  var evidenceValue=String(r.long||'').trim()?r.long:r.short;
  return {id:r.id,trait:r.trait,short:r.short||'',long:r.long||'',
   evidence:evidenceValue?[{source:'forge-appearance',quote:evidenceValue}]:[]};
 });
 var prose=appearanceFromRows(rows);
 function longOf(id){
  var row=rows.filter(function(r){return r.id===id;})[0];
  return row?(row.long||''):'';}
 return {schema:'anansi-cross-pollinator',version:1,source:'forge-character',
  exportedAt:new Date().toISOString(),
  characters:[{id:input.id||'',name:name,forgeIdentity:input.forgeIdentity||null,
   promptProfile:{appearance:prose,signature:longOf('trait-signature'),
    palette:longOf('trait-palette'),
    forms:[{id:'form-base',name:'Base',traits:traits,appearanceProse:prose,
     appearanceModifiedFromTraits:false}],outfits:[],source:'forge-cross-pollinator',
    confidence:'proposal'}}]};
}

function buildGalleryTraitProposal(input){
 input=input||{};
 return proposalFromRows({name:input.name,id:input.id,
  forgeIdentity:input.forgeIdentity,
  rows:rowsFromAppearance(input.appearance)});
}

/* Pure helper: Smart Fill. Fills empty cells from extracted rows; with
   overwrite=true, extracted non-empty values replace edited ones. Rows the
   extractor does not know are preserved; a fallback prose row is added when
   extraction produced one and the popup does not have it yet. */
function smartFillRows(rows,extracted,overwrite){
 var byId={};
 (Array.isArray(extracted)?extracted:[]).forEach(function(r){byId[r.id]=r;});
 var seen={};
 var out=(Array.isArray(rows)?rows:[]).map(function(r){
  seen[r.id]=true;
  var next=cloneRow(r),found=byId[r.id];
  if(!found)return next;
  ['short','long'].forEach(function(key){
   if(found[key]&&(overwrite||!String(next[key]||'').trim()))next[key]=found[key];
  });
  return next;
 });
 (Array.isArray(extracted)?extracted:[]).forEach(function(r){
  if(!seen[r.id])out.push(cloneRow(r));
 });
 return out;
}
function smartFillConflicts(rows,extracted){
 var byId={};
 (Array.isArray(extracted)?extracted:[]).forEach(function(r){byId[r.id]=r;});
 return (Array.isArray(rows)?rows:[]).filter(function(r){
  var found=byId[r.id];if(!found)return false;
  return ['short','long'].some(function(key){
   return found[key]&&String(r[key]||'').trim()&&r[key]!==found[key];});
 }).map(function(r){return r.trait;});
}

var DEFAULT_STATUS='🐝 Bee popup reviews Age/Skin/Face/Eyes/Hair/Build/Signature/Palette/Actor anchor from Appearance before sending to Gallery inbox on shared origin. Forge keeps personality; Gallery keeps art.';
function foundTraits(proposal){
 var ch=(proposal&&proposal.characters&&proposal.characters[0])||{};
 var form=((ch.promptProfile||{}).forms||[])[0]||{};
 return (form.traits||[]).filter(function(t){
   return String(t.long||'').trim()||String(t.short||'').trim();})
  .map(function(t){return {trait:t.trait,value:t.long||t.short};});
}
function mergeInbox(inbox,proposal){
 var name=clean(((proposal.characters||[])[0]||{}).name).toLowerCase();
 var kept=(Array.isArray(inbox)?inbox:[]).filter(function(x){
  return clean(((x.characters||[])[0]||{}).name).toLowerCase()!==name;});
 kept.push(proposal);return kept;
}
function downloadProposal(proposal){
 var blob=new Blob([JSON.stringify(proposal,null,2)+'\n'],{type:'application/json'});
 var a=document.createElement('a');a.href=URL.createObjectURL(blob);
 a.download='gallery-trait-proposal-'+proposal.characters[0].name.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.json';
 document.body.appendChild(a);a.click();a.remove();
 setTimeout(function(){URL.revokeObjectURL(a.href);},1000);
}
function appearanceField(){
 return document.querySelector('[data-template-field="ACS-CHAR-APPEARANCE"]')||
  document.getElementById('char-appearance');
}
function appearanceValue(){
 var field=appearanceField();
 return field?(field.value||''):'';
}
function escapeHTML(v){return String(v==null?'':v)
 .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
 .replace(/"/g,'&quot;').replace(/'/g,'&#39;');}

function ensureStyles(){
 if(document.getElementById('bee-popup-styles'))return;
 var style=document.createElement('style');
 style.id='bee-popup-styles';
 style.textContent=[
  '.bee-popup-overlay{position:fixed;inset:0;z-index:1200;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,.7);backdrop-filter:blur(4px);box-sizing:border-box}',
  '.bee-popup{background:var(--bg-secondary,#12141c);color:var(--text-primary,#f3f4f6);border:1px solid var(--border-color,#444);border-radius:14px;max-width:680px;width:100%;max-height:92vh;overflow:auto;padding:18px;box-sizing:border-box}',
  '.bee-popup-head{display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap}',
  '.bee-popup-head h3{margin:0}',
  '.bee-popup-name{color:var(--text-secondary,#9ca3af)}',
  '.bee-popup-note{color:var(--text-secondary,#9ca3af);margin:8px 0 12px;line-height:1.45}',
  '.bee-popup-table{display:grid;grid-template-columns:120px minmax(0,1fr) minmax(0,1.4fr);gap:8px;align-items:center}',
  '@media (max-width:560px){.bee-popup-table{grid-template-columns:86px minmax(0,1fr) minmax(0,1.2fr)}}',
  '.bee-popup-table input{width:100%;box-sizing:border-box}',
  '.bee-popup-preview{margin-top:14px}',
  '.bee-popup-preview label{display:block;font-weight:600;margin-bottom:6px}',
  '.bee-popup-preview textarea{width:100%;box-sizing:border-box;min-height:64px;resize:vertical}',
  '.bee-popup-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}',
  '.bee-popup-status{margin:10px 0 0;line-height:1.45}'
 ].join('\n');
 document.head.appendChild(style);
}

function openBeePopup(options){
 options=options||{};
 ensureStyles();
 var previous=document.getElementById('bee-popup-overlay');
 if(previous)previous.remove();
 var opener=options.opener||document.activeElement;
 var statusEl=options.statusEl||null;
 var name=(document.getElementById('comp-name')||{}).value||'';
 var rows=rowsFromAppearance(appearanceValue());

 var overlay=document.createElement('div');
 overlay.id='bee-popup-overlay';
 overlay.className='bee-popup-overlay';
 overlay.innerHTML=
  '<div class="bee-popup" role="dialog" aria-modal="true" aria-labelledby="bee-popup-title">'+
   '<div class="bee-popup-head"><h3 id="bee-popup-title">🐝 Send appearance to Gallery</h3>'+
   '<span class="bee-popup-name">'+escapeHTML(clean(name)||'Unnamed Character')+'</span></div>'+
   '<p class="bee-popup-note">What you see is exactly what Gallery receives. Edit anything before sending.</p>'+
   '<div class="bee-popup-table" role="table" aria-label="Gallery appearance traits">'+
    '<strong>Trait</strong><strong>Short</strong><strong>Long</strong>'+
    '<span data-bee-rows style="display:contents"></span>'+
   '</div>'+
   '<div class="bee-popup-preview">'+
    '<label for="bee-appearance-preview">Appearance preview (what Write to Appearance will use)</label>'+
    '<textarea id="bee-appearance-preview" data-bee-preview readonly '+
     'placeholder="Nothing yet — fill a trait row to preview the Appearance text."></textarea>'+
   '</div>'+
   '<div class="bee-popup-actions">'+
    '<button type="button" class="secondary small" data-bee-smart>✨ Smart Fill empty fields</button>'+
    '<button type="button" class="secondary small" data-bee-write>Write to Appearance</button>'+
    '<button type="button" class="primary small" data-bee-send>Send to Gallery</button>'+
    '<button type="button" class="secondary small" data-bee-cancel>Cancel</button>'+
   '</div>'+
   '<p class="bee-popup-note">Smart Fill fills empty fields only. Overwriting asks first. Sending does not change Appearance unless you choose Write to Appearance.</p>'+
   '<p class="bee-popup-status" data-bee-status role="status"></p>'+
  '</div>';
 document.body.appendChild(overlay);

 var rowsMount=overlay.querySelector('[data-bee-rows]');
 var popupStatus=overlay.querySelector('[data-bee-status]');
 var previewEl=overlay.querySelector('[data-bee-preview]');
 function updatePreview(){
  if(previewEl)previewEl.value=appearanceFromRows(rows);
 }
 rowsMount.addEventListener('input',function(){
  readRows();
  updatePreview();
 });
 function renderRows(){
  rowsMount.innerHTML=rows.map(function(r,i){
   return '<span>'+escapeHTML(r.trait)+'</span>'+
    '<input type="text" data-bee-row="'+i+'" data-bee-key="short" value="'+escapeHTML(r.short)+
     '" aria-label="'+escapeHTML(r.trait)+' short">'+
    '<input type="text" data-bee-row="'+i+'" data-bee-key="long" value="'+escapeHTML(r.long)+
     '" aria-label="'+escapeHTML(r.trait)+' long">';
  }).join('');
  updatePreview();
 }
 function readRows(){
  overlay.querySelectorAll('[data-bee-row]').forEach(function(input){
   rows[Number(input.dataset.beeRow)][input.dataset.beeKey]=input.value;
  });
  return rows;
 }
 function close(){
  overlay.remove();
  document.removeEventListener('keydown',onKey,true);
  if(opener&&opener.focus)opener.focus();
 }
 function onKey(event){
  if(event.key==='Escape'){event.preventDefault();close();}
 }
 document.addEventListener('keydown',onKey,true);
 overlay.addEventListener('mousedown',function(event){
  if(event.target===overlay)close();
 });
 overlay.querySelector('[data-bee-cancel]').addEventListener('click',close);

 overlay.querySelector('[data-bee-smart]').addEventListener('click',function(){
  readRows();
  var extracted=rowsFromAppearance(appearanceValue());
  var conflicts=smartFillConflicts(rows,extracted);
  var overwrite=false;
  if(conflicts.length){
   overwrite=window.confirm('Smart Fill found different values for: '+
    conflicts.join(', ')+'. Overwrite your edited values? Cancel keeps your edits and fills empty fields only.');
  }
  rows=smartFillRows(rows,extracted,overwrite);
  renderRows();
  popupStatus.textContent=conflicts.length&&!overwrite
   ?'○ Smart Fill filled empty fields only; your edits were kept.'
   :'✓ Smart Fill applied from the current Appearance field.';
 });

 overlay.querySelector('[data-bee-write]').addEventListener('click',function(){
  readRows();
  var prose=appearanceFromRows(rows);
  if(!prose){
   popupStatus.textContent='○ Nothing to write — fill at least one trait row first.';
   return;
  }
  var field=appearanceField();
  if(!field){
   popupStatus.textContent='○ Appearance field not found — nothing written.';
   return;
  }
  var current=field.value||'';
  if(current.trim()&&current!==prose&&!window.confirm(
    writeConfirmMessage(prose,current))){
   popupStatus.textContent='○ Write cancelled; Appearance unchanged.';
   return;
  }
  field.value=prose;
  field.dispatchEvent(new Event('input',{bubbles:true}));
  popupStatus.textContent='✓ Appearance updated from trait rows. Not saved, not sent.';
  if(statusEl)statusEl.textContent='✓ Appearance updated from bee popup trait rows. Save the character to keep it; nothing was sent to Gallery.';
 });

 overlay.querySelector('[data-bee-send]').addEventListener('click',async function(){
  readRows();
  var proposal=proposalFromRows({name:name,rows:rows});
  var found=foundTraits(proposal);
  if(!found.length){
   popupStatus.textContent='○ No traits filled for '+(clean(name)||'this character')+
    ' — nothing sent to Gallery. Fill a row or use Smart Fill.';
   return;
  }
  try{var ids=await window.ForgeDB.getAllIdentities();
   var m=ids.filter(function(i){return i.name===name;});
   if(m.length===1)proposal.characters[0].forgeIdentity={uuid:m[0].uuid,slug:m[0].slug};}catch(e){}
  var delivered='inbox';
  try{var inbox=JSON.parse(localStorage.getItem('anansi-cross-pollinator-inbox')||'[]');
   localStorage.setItem('anansi-cross-pollinator-inbox',
    JSON.stringify(mergeInbox(inbox,proposal)));}
  catch(e){downloadProposal(proposal);delivered='download';}
  if(options.onSent)options.onSent();
  if(statusEl)statusEl.textContent='✓ Sent '+(clean(name)||'character')+
   (delivered==='inbox'
    ?' to Gallery cross-pollinator inbox'
    :' as a downloaded Gallery trait proposal (inbox unavailable)')+
   ' — traits sent: '+found.map(function(t){return t.trait+': '+t.value;}).join(' · ')+
   '. Open Gallery Profile readiness → Load cross-pollinator inbox.';
  close();
 });

 renderRows();
 var first=overlay.querySelector('[data-bee-row="0"][data-bee-key="short"]');
 if(first)first.focus();
 return overlay;
}

function wire(){
 [['cross-pollinator-export','cross-pollinator-status'],
  ['template-cross-pollinator-export','template-cross-pollinator-status']]
 .forEach(function(pair){wireButton(pair[0],pair[1]);});
}
function wireButton(btnId,statusId){
 var btn=document.getElementById(btnId);
 if(!btn||btn.dataset.wired)return;btn.dataset.wired='1';
 var status=document.getElementById(statusId);
 function currentKey(){
  return ((document.getElementById('comp-name')||{}).value||'')+'\n'+appearanceValue();
 }
 var lastKey=currentKey(),dirty=false;
 function resetIfSwitched(){
  var key=currentKey();
  if(key!==lastKey){lastKey=key;
   if(dirty&&status){status.textContent=DEFAULT_STATUS;dirty=false;}}
 }
 ['comp-name','char-appearance'].forEach(function(id){
  var el=document.getElementById(id);
  if(el)el.addEventListener('input',resetIfSwitched);});
 /* Character switches populate fields programmatically (no input event). */
 setInterval(resetIfSwitched,500);
 btn.addEventListener('click',function(){
  openBeePopup({opener:btn,statusEl:status,onSent:function(){
   lastKey=currentKey();dirty=true;
  }});
 });
}
var api={buildGalleryTraitProposal:buildGalleryTraitProposal,foundTraits:foundTraits,
 mergeInbox:mergeInbox,wire:wire,rowsFromAppearance:rowsFromAppearance,
 proposalFromRows:proposalFromRows,appearanceFromRows:appearanceFromRows,
 writeConfirmMessage:writeConfirmMessage,
 smartFillRows:smartFillRows,smartFillConflicts:smartFillConflicts,
 openBeePopup:openBeePopup,ROW_DEFS:ROW_DEFS};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.AnansiCrossPollinator=api;
if(typeof document!=='undefined'){
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',wire);else wire();
}
})(typeof window!=='undefined'?window:globalThis);
