const assert=require('assert');
const {buildGalleryTraitProposal,foundTraits,mergeInbox}=require('../js/cross_pollinator.js');
const p=buildGalleryTraitProposal({name:'Dick Grayson',appearance:'Adult, light skin, square jaw, blue eyes, black hair, athletic build, scar on chin, palette blue and black, portrayed by Brenton Thwaites.'});
const traits=p.characters[0].promptProfile.forms[0].traits;
assert.strictEqual(p.schema,'anansi-cross-pollinator');
assert(traits.filter(t=>t.long).length>=8);
assert.strictEqual(traits.find(t=>t.trait==='Actor anchor').short,'Brenton Thwaites');
assert(traits.every(t=>!t.long||t.evidence.length));
// Found traits are named with values (status line clarity).
const found=foundTraits(p);
assert(found.some(t=>t.trait==='Eyes'&&/blue eyes/.test(t.value)));
assert(found.some(t=>t.trait==='Actor anchor'&&t.value==='Brenton Thwaites'));
// Zero-trait appearance still sends the prose fallback trait (Dec 30 fix:
// never silently send nothing when Appearance has content).
const fallback=foundTraits(buildGalleryTraitProposal({name:'Blank',appearance:'A mysterious figure.'}));
assert.strictEqual(fallback.length,1);
assert.strictEqual(fallback[0].trait,'Appearance prose');
// Re-sending the same character replaces, never duplicates (zero-change inbox).
let inbox=mergeInbox([],p); inbox=mergeInbox(inbox,p);
assert.strictEqual(inbox.length,1);
inbox=mergeInbox(inbox,buildGalleryTraitProposal({name:'Other',appearance:'blue eyes'}));
assert.strictEqual(inbox.length,2);
console.log('cross-pollinator ok');
