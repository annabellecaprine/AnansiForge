/* Cross-pollinator: Forge Character Appearance -> Gallery trait proposal.
   Forge owns personality; Gallery owns appearance/art. This only proposes. */
(function(root){
'use strict';
var TRAITS=[
 ['trait-age','Age',/\b(\d{2,3}\s*(?:years?\s*old|year-old)|adult|middle-aged|elderly|in (?:his|her|their) (?:twenties|thirties|forties|fifties|sixties))\b[^.;]*/i],
 ['trait-skin','Skin',/\b((?:light|medium|dark|deep|pale|fair|olive|tan|brown|black|blue|green|red|grey|gray|golden|silver)[- ](?:skinned|skin|complexion)|(?:skin|complexion|fur|scales?)\b[^.;]*)/i],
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
 var prose=traits.filter(function(t){return t.long&&t.id!=='trait-actor-anchor';})
  .map(function(t){return t.long;}).join('; ');
 return {schema:'anansi-cross-pollinator',version:1,source:'forge-character',
  exportedAt:new Date().toISOString(),
  characters:[{id:(input&&input.id)||'',name:name,
   promptProfile:{appearance:prose,signature:(traits.filter(function(t){return t.id==='trait-signature';})[0]||{}).long||'',
    palette:(traits.filter(function(t){return t.id==='trait-palette';})[0]||{}).long||'',
    forms:[{id:'form-base',name:'Base',traits:traits,appearanceProse:prose,
     appearanceModifiedFromTraits:false}],outfits:[],source:'forge-cross-pollinator',
    confidence:'proposal'}}]};
}
function downloadProposal(proposal){
 var blob=new Blob([JSON.stringify(proposal,null,2)+'\n'],{type:'application/json'});
 var a=document.createElement('a');a.href=URL.createObjectURL(blob);
 a.download='gallery-trait-proposal-'+proposal.characters[0].name.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.json';
 document.body.appendChild(a);a.click();a.remove();
 setTimeout(function(){URL.revokeObjectURL(a.href);},1000);
}
function wire(){
 var btn=document.getElementById('cross-pollinator-export');
 if(!btn||btn.dataset.wired)return;btn.dataset.wired='1';
 btn.addEventListener('click',function(){
  var name=(document.getElementById('comp-name')||{}).value||'';
  var appearance=(document.getElementById('char-appearance')||{}).value||'';
  var proposal=buildGalleryTraitProposal({name:name,appearance:appearance});
  try{var inbox=JSON.parse(localStorage.getItem('anansi-cross-pollinator-inbox')||'[]');
   if(!Array.isArray(inbox))inbox=[];inbox.push(proposal);
   localStorage.setItem('anansi-cross-pollinator-inbox',JSON.stringify(inbox));}
  catch(e){downloadProposal(proposal);}
  var filled=proposal.characters[0].promptProfile.forms[0].traits.filter(function(t){return t.long;}).length;
  var status=document.getElementById('cross-pollinator-status');
  if(status)status.textContent='✓ Sent to Gallery cross-pollinator inbox — '+filled+' trait row(s) tagged. Open Gallery Profile readiness → Load cross-pollinator inbox.';
 });
}
var api={buildGalleryTraitProposal:buildGalleryTraitProposal,wire:wire};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.AnansiCrossPollinator=api;
if(typeof document!=='undefined'){
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',wire);else wire();
}
})(typeof window!=='undefined'?window:globalThis);
