const express=require('express');const path=require('path');const app=express();app.use(express.json());
// ==== Données dynamiques ====
let units=[{id:1,name:'Unité 1'}]; // démarrage avec 1 unité pour la démo
let nextUnitId=2;
let agents=[]; // {id, unite, prenom, nom, live_chat, eviter[], actif}
let nextAgentId=1;
// Seed: Unité 1 avec 6 agents actifs
for(let i=1;i<=6;i++){agents.push({id:nextAgentId++,unite:1,prenom:'Agent',nom:String(i),live_chat:i%3===0,eviter:[],actif:true});}

const TEL=[{c:'T1',l:'T1 (9h–11h)'},{c:'T2',l:'T2 (10h30–12h30)'},{c:'T3',l:'T3 (12h30–14h30)'},{c:'T4',l:'T4 (14h–16h)'},{c:'T5',l:'T5 (15h–17h)'}];
const CHAT=[{c:'L1',l:'L1 (9h–11h)'},{c:'L2',l:'L2 (10h30–12h30)'},{c:'L3',l:'L3 (12h30–14h30)'},{c:'L4',l:'L4 (14h–16h)'},{c:'L5',l:'L5 (15h–17h)'}];

let besoinsParMois={}; // {mois:{[unitId]:{T1:{tel,chat,chatCode},...}}}
let planning={};       // {mois:[{uniteLabel,days}]}
let souhaits=[];let audits=[];let alertes=[];
// events with real dates: {id, agentId, unite, type, start, end, slots[], statut}
let events=[];let nextEventId=1;

// Utils
function moisCourant(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;}
function moisToRange(m){const [Y,M]=m.split('-').map(x=>parseInt(x));const first=new Date(Y,M-1,1);const last=new Date(Y,M,0);return {first,last};}
function dateToISO(d){return d.toISOString().slice(0,10);}
function inRange(dateISO,startISO,endISO){return dateISO>=startISO && dateISO<=endISO;}
function initMois(m){
  besoinsParMois[m]=besoinsParMois[m]||{};
  units.forEach(u=>{
    if(!besoinsParMois[m][u.id]){besoinsParMois[m][u.id]={};for(let i=0;i<5;i++){besoinsParMois[m][u.id][TEL[i].c]={tel:6,chat:2,chatCode:CHAT[i].c};}}
  });
  planning[m]=planning[m]||[];
}
function unitById(id){return units.find(u=>u.id===id);}
function isAgentUnavailableOn(agentId, unite, dateISO, slot){
  return events.some(e=>e.agentId===agentId && e.unite===unite && e.statut==='approuvé' && inRange(dateISO,e.start,e.end) && e.slots.includes(slot));
}

// ==== API Units ====
app.get('/api/units',(req,res)=>res.json({units}));
app.post('/api/units/create',(req,res)=>{const name=(req.body.name||'Unité '+nextUnitId).trim();const u={id:nextUnitId++,name};units.push(u);audits.push({qui:'Manager',action:'unit_create',details:u,date:new Date().toISOString()});res.json({ok:true,unit:u});});
app.post('/api/units/rename',(req,res)=>{const {id,name}=req.body;const u=unitById(parseInt(id));if(!u)return res.status(404).json({ok:false});u.name=name;audits.push({qui:'Manager',action:'unit_rename',details:{id,name},date:new Date().toISOString()});res.json({ok:true});});
app.post('/api/units/delete',(req,res)=>{const {id}=req.body;const uid=parseInt(id);units=units.filter(u=>u.id!==uid);agents=agents.filter(a=>a.unite!==uid);Object.values(besoinsParMois).forEach(obj=>{delete obj[uid];});audits.push({qui:'Manager',action:'unit_delete',details:{id:uid},date:new Date().toISOString()});res.json({ok:true});});

// ==== API Agents ====
app.get('/api/agents',(req,res)=>{res.json({agents});});
app.post('/api/agents/add',(req,res)=>{const {unite,prenom,nom,live_chat}=req.body;const a={id:nextAgentId++,unite:parseInt(unite),prenom:prenom||'Agent',nom:nom||String(nextAgentId),live_chat:!!live_chat,eviter:[],actif:true};agents.push(a);audits.push({qui:'Manager',action:'agent_add',details:a,date:new Date().toISOString()});res.json({ok:true,agent:a});});
app.post('/api/agents/update',(req,res)=>{(req.body.agents||[]).forEach(up=>{const a=agents.find(x=>x.id===up.id);if(a){if(typeof up.prenom==='string')a.prenom=up.prenom;if(typeof up.nom==='string')a.nom=up.nom;if(typeof up.live_chat==='boolean')a.live_chat=up.live_chat;if(Array.isArray(up.eviter))a.eviter=up.eviter;if(typeof up.actif==='boolean')a.actif=up.actif;}});audits.push({qui:'Manager',action:'agents_update',date:new Date().toISOString()});res.json({ok:true});});

// ==== API Besoins ====
app.get('/api/besoins',(req,res)=>{const m=req.query.mois||moisCourant();const u=parseInt(req.query.unite||units[0]?.id||1);initMois(m);res.json({mois:m,unite:u,besoins:besoinsParMois[m][u]});});
app.post('/api/besoins',(req,res)=>{const {mois,unite,code,tel,chat}=req.body;initMois(mois);if(!besoinsParMois[mois][unite]||!besoinsParMois[mois][unite][code])return res.status(400).json({ok:false});if(typeof tel==='number')besoinsParMois[mois][unite][code].tel=tel;if(typeof chat==='number')besoinsParMois[mois][unite][code].chat=chat;audits.push({qui:'Manager',action:'maj_besoins',details:{mois,unite,code,tel,chat},date:new Date().toISOString()});res.json({ok:true});});

// ==== API Events (dates réelles) ====
app.get('/api/events',(req,res)=>{const m=req.query.mois;let list=events;if(m){const [Y,M]=m.split('-').map(Number);const first=new Date(Y,M-1,1), last=new Date(Y,M,0);const f=first.toISOString().slice(0,10), l=last.toISOString().slice(0,10);list=events.filter(e=>!(e.end< f || e.start> l));}res.json({events:list});});
app.post('/api/events/create',(req,res)=>{const {agentId,unite,type,start,end,slots,statut}=req.body;const id=nextEventId++;events.push({id,agentId,unite:parseInt(unite),type,start,end,slots:(slots||[]),statut:statut||'approuvé'});audits.push({qui:'Manager',action:'event_create',details:{id,agentId,unite,type,start,end,slots},date:new Date().toISOString()});res.json({ok:true});});
app.post('/api/events/traiter',(req,res)=>{const {id,action}=req.body;const e=events.find(x=>x.id===id);if(!e)return res.status(404).json({ok:false});e.statut=(action==='approuver')?'approuvé':'refusé';audits.push({qui:'Manager',action:`event_${e.statut}`,details:e,date:new Date().toISOString()});res.json({ok:true});});

// ==== Génération (par unité) ====
function computeUnitMonth(m,uId){
  const [Y,M]=m.split('-').map(Number);const first=new Date(Y,M-1,1), last=new Date(Y,M,0);
  const unitAgents=agents.filter(a=>a.unite===uId && a.actif);
  const days=[];
  for(let d=new Date(first); d<=last; d.setDate(d.getDate()+1)){
    const iso=d.toISOString().slice(0,10);
    const slots={};
    for(let i=0;i<5;i++){
      const t=TEL[i], need=besoinsParMois[m][uId][t.c];
      const availTel=unitAgents.filter(a=>!isAgentUnavailableOn(a.id,uId,iso,t.c) && !a.eviter.includes(t.c));
      const telAssigned=availTel.slice(0,need.tel);
      const availChat=unitAgents.filter(a=>a.live_chat && !isAgentUnavailableOn(a.id,uId,iso,t.c) && !a.eviter.includes(t.c));
      const chatAssigned=availChat.slice(0,need.chat);
      slots[t.c]={need_tel:need.tel,has_tel:telAssigned.length,need_chat:need.chat,has_chat:chatAssigned.length};
    }
    days.push({date:iso,slots});
  }
  return days;
}
function refreshAlertsForUnit(m,uId){
  alertes=alertes.filter(a=>!(a.unite===uId && a.mois===m));
  const days=computeUnitMonth(m,uId);
  days.forEach(day=>{for(const t of TEL){const s=day.slots[t.c];
    if(s.has_tel<s.need_tel) alertes.push({mois:m,unite:uId,type:'TEL',message:`${day.date} ${t.c} — besoin ${s.need_tel}, actuel ${s.has_tel}`,date:new Date().toISOString()});
    if(s.has_chat<s.need_chat) alertes.push({mois:m,unite:uId,type:'CHAT',message:`${day.date} ${t.c} — besoin ${s.need_chat}, actuel ${s.has_chat}`,date:new Date().toISOString()});
  }});
  return days;
}
app.post('/api/generer_unite',(req,res)=>{const {mois,unite}=req.body;const m=mois||moisCourant();const uId=parseInt(unite);initMois(m);const days=refreshAlertsForUnit(m,uId);planning[m]=planning[m]||[];planning[m][uId]={unite:unitById(uId)?.name||('Unité '+uId),days};res.json({ok:true});});
app.get('/api/calendar',(req,res)=>{const m=req.query.mois||moisCourant();const uId=parseInt(req.query.unite||units[0]?.id||1);initMois(m);const days=computeUnitMonth(m,uId);res.json({mois:m,unite:uId,days});});
app.get('/api/alertes',(req,res)=>{const m=req.query.mois||moisCourant();const u=req.query.unite?parseInt(req.query.unite):null;const list=alertes.filter(a=>a.mois===m && (u? a.unite===u : true));res.json({alertes:list});});

// ==== Static ====
app.use('/',express.static(path.join(__dirname,'public')));
app.get('/',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
const PORT=process.env.PORT||4000;app.listen(PORT,()=>console.log('🏗️ CallPlanner PRO – Unités dynamiques',PORT));