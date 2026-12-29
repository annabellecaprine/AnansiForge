const assert=require('assert');
const {buildGalleryTraitProposal}=require('../js/cross_pollinator.js');
const p=buildGalleryTraitProposal({name:'Dick Grayson',appearance:'Adult, light skin, square jaw, blue eyes, black hair, athletic build, scar on chin, palette blue and black, portrayed by Brenton Thwaites.'});
const traits=p.characters[0].promptProfile.forms[0].traits;
assert.strictEqual(p.schema,'anansi-cross-pollinator');
assert(traits.filter(t=>t.long).length>=8);
assert.strictEqual(traits.find(t=>t.trait==='Actor anchor').short,'Brenton Thwaites');
assert(traits.every(t=>!t.long||t.evidence.length));
console.log('cross-pollinator ok');
