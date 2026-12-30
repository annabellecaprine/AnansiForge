// Identity Registry slice 1 — additive, no auto-merge.
(function(){
  function slugify(name){return String(name||"").toLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"")||"unnamed";}
  function baseName(name){return String(name||"").replace(/\s*\([^)]*\)\s*$/,"").trim();}
  function diffNote(a,b){
    var fields=["content","description","appearance","personality"];
    var diffs=fields.filter(function(f){return (a[f]||"")!==(b[f]||"");});
    return diffs.length?("differs in: "+diffs.join(", ")):"literal duplicate (checked fields identical)";}
  function duplicateGroups(components){
    var byBase={};
    components.filter(function(c){return (c.category||c.type)==="character";}).forEach(function(c){
      var k=String(c.name||"").trim().toLowerCase();(byBase[k]=byBase[k]||[]).push(c);});
    return Object.keys(byBase).filter(function(k){return byBase[k].length>1;})
      .map(function(k){var g=byBase[k];return{slug:slugify(g[0].name),type:'character',name:g[0].name,
        members:g.map(function(c){return{id:c.id,type:(c.category||c.type),name:c.name,diff:diffNote(g[0],c)};})};});}
  function newIdentity(name){return{uuid:(crypto.randomUUID?crypto.randomUUID():String(Date.now())+"-"+Math.random().toString(16).slice(2)),
    slug:slugify(name),type:"character",name:name,representations:[],memberships:[],createdAt:new Date().toISOString()};}
  function classifyOrg(name){
    var n=String(name||"").toLowerCase();
    var loc=["tower","school","hall","yard","farm","lands","conservatory","academy","house","labs","helicarrier","watchtower","club","media","cave","clocktower","krakoa","madripoor","dusthaven","serenity","waverider","kaer morhen","folly"];
    return loc.some(function(k){return n.indexOf(k)>=0;})?"institution":"ensemble";}
  window.AnansiIdentityRegistry={slugify:slugify,newIdentity:newIdentity,classifyOrg:classifyOrg,
    relationshipBoxes:function(ensembleName,members){
      var boxes=[];
      (members||[]).forEach(function(a){(members||[]).forEach(function(b){
        if(a!==b)boxes.push({ensemble:ensembleName,from:a,to:b,text:"",activation:"archive"});});});
      return boxes;},baseName:baseName,diffNote:diffNote,duplicateGroups:duplicateGroups};
})();
