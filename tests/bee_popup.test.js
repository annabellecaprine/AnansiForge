const assert=require('assert');
const fs=require('fs');
const path=require('path');
const {
  rowsFromAppearance, proposalFromRows, appearanceFromRows,
  smartFillRows, smartFillConflicts, foundTraits, writeConfirmMessage
}=require('../js/cross_pollinator.js');

const zoe='Adult woman, warm brown skin, dark eyes, long dark wavy hair, athletic build, portrayed by Gina Torres.';
const rows=rowsFromAppearance(zoe);
assert.deepStrictEqual(rows.map(r=>r.trait),
  ['Age','Skin','Face','Eyes','Hair','Build','Signature','Palette','Actor anchor']);
assert.strictEqual(rows.find(r=>r.trait==='Actor anchor').long,'Gina Torres');
assert(rows.find(r=>r.trait==='Hair').long.includes('hair'));
assert(!rows.some(r=>r.trait==='Appearance prose'));

// Zero-trait fallback adds Appearance prose row only.
const fallback=rowsFromAppearance('A mysterious figure.');
assert.strictEqual(fallback.length,10);
assert.strictEqual(fallback[9].trait,'Appearance prose');
assert.strictEqual(rowsFromAppearance('').length,9);

// Edited rows verbatim, empty omitted, same proposal shape.
const edited=rows.map(r=>({...r}));
edited.find(r=>r.trait==='Hair').short='Edited  Short ';
edited.find(r=>r.trait==='Hair').long='Edited Long — exactly as typed.';
edited.find(r=>r.trait==='Face').short='';
edited.find(r=>r.trait==='Face').long='';
const proposal=proposalFromRows({name:'Zoe Washburne',rows:edited,
  forgeIdentity:{uuid:'u1',slug:'zoe-washburne'}});
assert.strictEqual(proposal.schema,'anansi-cross-pollinator');
assert.strictEqual(proposal.version,1);
assert.strictEqual(proposal.source,'forge-character');
const ch=proposal.characters[0];
assert.strictEqual(ch.forgeIdentity.uuid,'u1');
const traits=ch.promptProfile.forms[0].traits;
assert(!traits.some(t=>t.trait==='Face'));
assert.strictEqual(traits.find(t=>t.trait==='Hair').short,'Edited  Short ');
assert.strictEqual(traits.find(t=>t.trait==='Hair').long,'Edited Long — exactly as typed.');
assert.strictEqual(traits.find(t=>t.trait==='Hair').evidence[0].quote,
  'Edited Long — exactly as typed.');
assert(foundTraits(proposal).some(t=>t.trait==='Hair'));

// Short-only row still sends and is named.
const shortOnly=proposalFromRows({name:'X',rows:[
  {id:'trait-eyes',trait:'Eyes',short:'amber',long:''}]});
assert.strictEqual(foundTraits(shortOnly)[0].value,'amber');

// Write to Appearance: long values joined, actor excluded, short fallback.
assert.strictEqual(appearanceFromRows([
  {id:'trait-age',trait:'Age',short:'adult',long:'adult woman'},
  {id:'trait-eyes',trait:'Eyes',short:'amber',long:''},
  {id:'trait-actor-anchor',trait:'Actor anchor',short:'Gina Torres',long:'Gina Torres'}
]),'adult woman; amber');

// Dedupe: fragments fully contained in a longer segment drop out.
// Bradley's exact example collapses to the longest survivor only.
assert.strictEqual(appearanceFromRows([
  {id:'trait-skin',trait:'Skin',short:'',long:'Black woman'},
  {id:'trait-hair',trait:'Hair',short:'',
   long:'hair and a composed, confident presence'},
  {id:'trait-build',trait:'Build',short:'',
   long:'Tall, athletic Black woman with long dark hair and a composed, confident presence'}
]),'Tall, athletic Black woman with long dark hair and a composed, confident presence');
// Case/punctuation-insensitive containment; non-contained fragments kept,
// survivor order preserved, exact duplicates keep the first.
assert.strictEqual(appearanceFromRows([
  {id:'trait-eyes',trait:'Eyes',short:'',long:'dark eyes'},
  {id:'trait-skin',trait:'Skin',short:'',long:'Warm brown skin'},
  {id:'trait-build',trait:'Build',short:'',
   long:'Tall build, DARK  eyes! and warm-brown skin'}
]),'Tall build, DARK  eyes! and warm-brown skin');
assert.strictEqual(appearanceFromRows([
  {id:'trait-age',trait:'Age',short:'',long:'adult woman'},
  {id:'trait-eyes',trait:'Eyes',short:'',long:'amber eyes'},
  {id:'trait-hair',trait:'Hair',short:'',long:'adult woman'}
]),'adult woman; amber eyes');

// Write confirm shows preview + current first line, truncated sensibly.
const confirmMsg=writeConfirmMessage('New preview text.','Current first line\nsecond line');
assert(confirmMsg.includes('Appearance preview: New preview text.'));
assert(confirmMsg.includes('Current Appearance begins: Current first line'));
assert(!confirmMsg.includes('second line'));
const longConfirm=writeConfirmMessage('x'.repeat(900),'y'.repeat(400));
assert(longConfirm.includes('…'));
assert(longConfirm.length<900);

// Smart Fill empty-only vs overwrite.
const blank=rowsFromAppearance('');
const filled=smartFillRows(blank,rows,false);
assert.strictEqual(filled.find(r=>r.trait==='Hair').long,
  rows.find(r=>r.trait==='Hair').long);
const custom=rows.map(r=>({...r}));
custom.find(r=>r.trait==='Hair').long='My edited hair';
assert.deepStrictEqual(smartFillConflicts(custom,rows),['Hair']);
assert.strictEqual(
  smartFillRows(custom,rows,false).find(r=>r.trait==='Hair').long,
  'My edited hair');
assert.strictEqual(
  smartFillRows(custom,rows,true).find(r=>r.trait==='Hair').long,
  rows.find(r=>r.trait==='Hair').long);
// Fallback prose row is added by Smart Fill when extraction produced it.
assert(smartFillRows(blank,fallback,false)
  .some(r=>r.trait==='Appearance prose'&&r.long));

// Wiring: bee buttons both surfaces, popup copy/buttons, no flower button.
const root=path.join(__dirname,'..');
const index=fs.readFileSync(path.join(root,'index.html'),'utf8');
const editor=fs.readFileSync(path.join(root,'js/template_editor.js'),'utf8');
const bee=fs.readFileSync(path.join(root,'js/cross_pollinator.js'),'utf8');
assert(index.includes('🐝 Send appearance to Gallery'));
assert(editor.includes('🐝 Send appearance to Gallery'));
assert(!index.includes('🌸')&&!editor.includes('🌸'));
assert(bee.includes('What you see is exactly what Gallery receives. Edit anything before sending.'));
assert(bee.includes('✨ Smart Fill empty fields'));
assert(bee.includes('Write to Appearance'));
assert(bee.includes('data-bee-send>Send to Gallery'));
assert(bee.includes('Smart Fill fills empty fields only. Overwriting asks first.'));
assert(bee.includes("event.key==='Escape'"));
assert(bee.includes('aria-label='));
assert(index.includes('cross_pollinator.js?v=5'));
// Live preview pane above buttons, updated on row input and Smart Fill
// re-render, with a plain empty state.
assert(bee.includes('Appearance preview (what Write to Appearance will use)'));
assert(bee.includes('data-bee-preview'));
assert(bee.includes('readonly'));
assert(bee.includes('Nothing yet — fill a trait row to preview the Appearance text.'));
assert(bee.indexOf('data-bee-preview')<bee.indexOf('data-bee-smart'));
assert(bee.includes("rowsMount.addEventListener('input'"));
assert(bee.includes('updatePreview();'));
assert(bee.includes('writeConfirmMessage(prose,current)'));
assert(index.includes('template_editor.js?v=5'));

console.log('bee popup ok');
