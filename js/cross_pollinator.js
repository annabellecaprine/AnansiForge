/* Cross-pollinator: Forge Character Appearance -> Gallery trait proposal.
   Forge owns personality; Gallery owns appearance/art. This only proposes. */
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
function clean(v){return String(v||'').replace(/\s+/g,' ').trim().replace(/[.;]+$/,'');}
function shortOf(v){var s=clean(v);return s.length>64?s.slice(0,61).trim()+'…':s;}
function buildGalleryTraitProposal(input){
 var name=clean(input&&input.name)||'Unnamed Character';
 var appearance=String((input&&input.appearance)||'');
 var traits=TRAITS.map(function(def){
  var m=appearance.match(def[2]);
  var long=m?clean(m[0]):'';
  return {id:def[0],trait:def[1],short:long?shortOf(long):'',long:long,
   evidence:long?[{source:'forge-appearance',quote:long}]:[]};
 });
 var actor=appearance.match(/\b(?:portrayed by|played by|actor anchor:?|resembles)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})/);
 if(actor)traits.push({id:'trait-actor-anchor',trait:'Actor anchor',
  short:actor[1],long:actor[1],evidence:[{source:'forge-appearance',quote:clean(actor[0])}]});
 if(!traits.some(function(t){return t.long;})&&clean(appearance)){
  traits.push({id:'trait-appearance-prose',trait:'Appearance prose',
   short:shortOf(appearance),long:clean(appearance),
   evidence:[{source:'forge-appearance',quote:clean(appearance)}]});}
 var prose=traits.filter(function(t){return t.long&&t.id!=='trait-actor-anchor';})
  .map(function(t){return t.long;}).join('; ');
 return {schema:'anansi-cross-pollinator',version:1,source:'forge-character',
  exportedAt:new Date().toISOString(),
  characters:[{id:(input&&input.id)||'',name:name,forgeIdentity:(input&&input.forgeIdentity)||null,
   promptProfile:{appearance:prose,signature:(traits.filter(function(t){return t.id==='trait-signature';})[0]||{}).long||'',
    palette:(traits.filter(function(t){return t.id==='trait-palette';})[0]||{}).long||'',
    forms:[{id:'form-base',name:'Base',traits:traits,appearanceProse:prose,
     appearanceModifiedFromTraits:false}],outfits:[],source:'forge-cross-pollinator',
    confidence:'proposal'}}]};
}
var DEFAULT_STATUS='Cross-pollinator tags Age/Skin/Face/Eyes/Hair/Build/Signature/Palette/Actor anchor from Appearance and sends directly to Gallery inbox on shared origin. Forge keeps personality; Gallery keeps art.';
function foundTraits(proposal){
 var ch=(proposal&&proposal.characters&&proposal.characters[0])||{};
 var form=((ch.promptProfile||{}).forms||[])[0]||{};
 return (form.traits||[]).filter(function(t){return t.long;})
  .map(function(t){return {trait:t.trait,value:t.long};});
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
function appearanceValue(){
 var dynamic=document.querySelector('[data-template-field="ACS-CHAR-APPEARANCE"]');
 if(dynamic)return dynamic.value||'';
 return (document.getElementById('char-appearance')||{}).value||'';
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
 btn.addEventListener('click',async function(){
  var name=(document.getElementById('comp-name')||{}).value||'';
  var appearance=appearanceValue();
  var proposal=buildGalleryTraitProposal({name:name,appearance:appearance});
   try{var ids=await window.ForgeDB.getAllIdentities();var m=ids.filter(function(i){return i.name===name;});
     if(m.length===1)proposal.characters[0].forgeIdentity={uuid:m[0].uuid,slug:m[0].slug};}catch(e){}
  var found=foundTraits(proposal);
  lastKey=currentKey();dirty=true;
  if(!found.length){
   if(status)status.textContent='\u25cb No traits found in Appearance for '+
    (clean(name)||'this character')+' \u2014 nothing sent to Gallery. '+
    'Add age/skin/face/eyes/hair/build wording and try again.';
   return;
  }
  try{var inbox=JSON.parse(localStorage.getItem('anansi-cross-pollinator-inbox')||'[]');
   localStorage.setItem('anansi-cross-pollinator-inbox',
    JSON.stringify(mergeInbox(inbox,proposal)));}
  catch(e){downloadProposal(proposal);}
  if(status)status.textContent='\u2713 Sent '+(clean(name)||'character')+
   ' to Gallery cross-pollinator inbox \u2014 found: '+
   found.map(function(t){return t.trait+': '+t.value;}).join(' \u00b7 ')+
   '. Open Gallery Profile readiness \u2192 Load cross-pollinator inbox.';
 });
}
var api={buildGalleryTraitProposal:buildGalleryTraitProposal,foundTraits:foundTraits,mergeInbox:mergeInbox,wire:wire};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.AnansiCrossPollinator=api;
if(typeof document!=='undefined'){
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',wire);else wire();
}
})(typeof window!=='undefined'?window:globalThis);
