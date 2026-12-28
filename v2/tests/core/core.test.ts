import assert from 'node:assert/strict';
import {test} from 'node:test';
import 'fake-indexeddb/auto';
import {createController,initializeController} from '../../src/controller';
import {MemoryRepository,openRepository} from '../../src/persistence';
import {newEvent,newWorkspace,validate} from '../../src/domain';
import {errorText} from '../../src/ui/shared';
const bytes=(s:string)=>new TextEncoder().encode(s);
async function db(){const repo=new MemoryRepository();const c=await initializeController(repo);const p=await c.previewImport('db-csv',bytes('name,sub,parade,memberCount\nSynthetic A,参加,参加,3\nSynthetic B,不参加,参加しない,5'),0);assert.equal(p.valid,true);assert.deepEqual(await c.commitPreview(p.token,0),{ok:true});return {repo,c};}
test('preview, stale revision, failed save, retry, undo and redo',async()=>{const {c,repo}=await db();let s=c.getSnapshot();const venue=s.event.venues[0].id;const p=await c.previewCommand({kind:'move',sources:[{kind:'waiting',venueId:venue,entryId:s.waiting[venue][0]}],destination:{kind:'slot',slotId:s.slots[0].id}},s.revision);assert.equal(p.valid,true);repo.fail=true;assert.equal((await c.commitPreview(p.token,s.revision)).ok,false);assert.equal(c.getSnapshot().revision,s.revision);assert.equal(c.getSnapshot().saveStatus,'error');repo.fail=false;assert.equal((await c.retrySave()).ok,true);assert.equal(c.getSnapshot().slots[0].occupancy.kind,'entry');assert.equal((await c.commitPreview(p.token,s.revision)).ok,false);assert.equal((await c.undo(2)).ok,true);assert.equal(c.getSnapshot().slots[0].occupancy.kind,'empty');assert.equal((await c.redo(3)).ok,true);});
test('invalid DB and protected slot do not mutate',async()=>{const {c}=await db();const s=c.getSnapshot();const p=await c.previewImport('db-csv',bytes('name,memberCount\nSynthetic A,-1'),s.revision);assert.equal(p.valid,false);const a=await c.previewCommand({kind:'setSpecial',slotId:s.slots[0].id,label:'休憩',locked:true},s.revision);assert.equal((await c.commitPreview(a.token,s.revision)).ok,true);const b=await c.previewCommand({kind:'clearSlot',slotId:s.slots[0].id},2);assert.equal(b.valid,false);});
test('IndexedDB reload and event isolation',async()=>{const repo=await openRepository('test-'+crypto.randomUUID());const w=newWorkspace();const other=newEvent('Synthetic other');w.events.push(other);await repo.save(validate(w),null);const c=await initializeController(repo);assert.equal((await c.selectEvent(other.event.id)).ok,true);const second=await initializeController(repo);assert.equal(second.getSnapshot().event.id,other.event.id);assert.equal(second.getSnapshot().events.length,2);});
test('irregular TT, JSON roundtrip and CSV export',async()=>{const {c}=await db();const p=await c.previewImport('tt-csv',bytes(',Main,,Sub,,Parade,\n9:00,Synthetic A,9:00,休憩,9:00,\n9:07,,9:07,Synthetic A,9:07,'),1);assert.equal(p.valid,true);assert.equal((await c.commitPreview(p.token,1)).ok,true);const s=c.getSnapshot();assert.equal(s.slots.length,6);assert.equal(s.entries[0].intervals[0],7);const j=await c.exportFile('json');const q=await c.previewImport('json',j.bytes,2);assert.equal(q.valid,true);const t=await c.exportFile('tt-csv');assert.match(new TextDecoder().decode(t.bytes),/9:07/);});

import {readFileSync} from 'node:fs';
import {migrate,importData,exportData} from '../../src/io';
import {active,derive,applyCommand} from '../../src/domain';
const fixture=(name:string)=>readFileSync(new URL('../../../DataOrientation/'+name,import.meta.url));
const semantic=(w:ReturnType<typeof newWorkspace>)=>{const d=active(w);return d.slots.filter(s=>s.occupancy.kind!=='empty').map(s=>{const o=s.occupancy;return [s.minute,d.event.venues.find(v=>v.id===s.venueId)!.order,o.kind==='special'?'special:'+o.label:o.kind==='entry'?d.teams.find(t=>t.id===d.entries.find(e=>e.id===o.entryId)!.teamId)!.name:''];}).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));};
test('legacy JSON exact placements and CSV roundtrip',()=>{const raw=JSON.parse(fixture('tt-system_backup.json').toString('utf8').replace(/^\uFEFF/,''));const w=migrate(raw);const old=new Map<string,string>(raw.teams.map((t:{id:string;name:string})=>[t.id,t.name]));const expected=Object.entries(raw.timetable).flatMap(([time,row])=>Object.entries(row as Record<string,string|null>).filter(([,v])=>v).map(([vi,v])=>{const [h,m]=time.split(':').map(Number);return [h*60+m,+vi,old.get(v!)??v];})).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));assert.equal(active(w).teams.length,65);assert.deepEqual(semantic(w),expected);let fresh=newWorkspace();fresh=importData(fresh,'db-csv',exportData(w,'db-csv').bytes).workspace;fresh=importData(fresh,'tt-csv',exportData(w,'tt-csv').bytes).workspace;assert.deepEqual(semantic(fresh),expected);assert.deepEqual(semantic(migrate(JSON.parse(new TextDecoder().decode(exportData(w,'json').bytes)))),expected);});
test('waiting replacement, stable rename, delete, event isolation and full clear',async()=>{const {c}=await db();let s=c.getSnapshot();const venue=s.event.venues[0].id;const [a,b]=s.waiting[venue];async function cmd(command:import('../../src/contract').Command){const rev=c.getSnapshot().revision,p=await c.previewCommand(command,rev);assert.equal(p.valid,true,JSON.stringify(p.warnings));assert.equal((await c.commitPreview(p.token,rev)).ok,true);}const slot=s.slots[0].id;await cmd({kind:'move',sources:[{kind:'waiting',venueId:venue,entryId:a}],destination:{kind:'slot',slotId:slot}});await cmd({kind:'move',sources:[{kind:'waiting',venueId:venue,entryId:b}],destination:{kind:'slot',slotId:slot}});assert.ok(c.getSnapshot().waiting[venue].includes(a));await cmd({kind:'renameTeam',entryId:b,name:'Renamed'});assert.equal(c.getSnapshot().entries.find(e=>e.entry.id===b)?.team.name,'Renamed');await cmd({kind:'deleteTeam',entryId:b});assert.equal(c.getSnapshot().slots[0].occupancy.kind,'empty');const first=c.getSnapshot().event.id;await cmd({kind:'createEvent',name:'Other'});assert.equal(c.getSnapshot().entries.length,0);await c.selectEvent(first);assert.equal(c.getSnapshot().entries.length,1);await cmd({kind:'clearEvent'});assert.equal(c.getSnapshot().entries.length,0);assert.equal(c.getSnapshot().events.length,2);});
test('discard failed write preserves accepted revision',async()=>{const {c,repo}=await db();const r=c.getSnapshot().revision;const p=await c.previewCommand({kind:'clearEvent'},r);repo.fail=true;assert.equal((await c.commitPreview(p.token,r)).ok,false);assert.equal((await c.discardPending()).ok,true);assert.equal(c.getSnapshot().saveStatus,'saved');assert.equal(c.getSnapshot().revision,r);assert.equal(c.getSnapshot().entries.length,2);});

test('original tracked DB and TT CSV import, exact placement parity',()=>{let w=newWorkspace();w=importData(w,'db-csv',fixture('database-sample.csv')).workspace;w=importData(w,'tt-csv',fixture('tt-sample.csv')).workspace;const old=migrate(JSON.parse(fixture('tt-system_backup.json').toString('utf8').replace(/^\uFEFF/,'')));assert.equal(active(w).teams.length,65);assert.deepEqual(semantic(w),semantic(old));});
test('corrupt current record recovers from previous backup and heals on next save',async()=>{const name='test-'+crypto.randomUUID();const repo=await openRepository(name);const c=await initializeController(repo);const p=await c.previewImport('db-csv',bytes('name,sub,parade,memberCount\nSynthetic A,参加,参加,3'),c.getSnapshot().revision);assert.equal(p.valid,true);assert.deepEqual(await c.commitPreview(p.token,c.getSnapshot().revision),{ok:true});const p2=await c.previewCommand({kind:'createEvent',name:'Later event'},c.getSnapshot().revision);assert.equal(p2.valid,true);assert.deepEqual(await c.commitPreview(p2.token,c.getSnapshot().revision),{ok:true});assert.equal(c.getSnapshot().events.length,2);
// Simulate storage damage: overwrite 'current' with an invalid workspace. 'previous' still holds the pre-createEvent state.
const raw=await new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open(name,1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
await new Promise<void>((resolve,reject)=>{const tx=raw.transaction('workspace','readwrite');tx.objectStore('workspace').put({schemaVersion:2,revision:'corrupt'},'current');tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});
raw.close();
const recovered=await initializeController(repo);assert.equal(recovered.getSnapshot().events.length,1);assert.equal(recovered.getSnapshot().entries.length,1);
const p3=await recovered.previewCommand({kind:'createEvent',name:'Healed'},recovered.getSnapshot().revision);assert.equal(p3.valid,true);assert.deepEqual(await recovered.commitPreview(p3.token,recovered.getSnapshot().revision),{ok:true});
const again=await initializeController(repo);assert.equal(again.getSnapshot().events.length,2);});

async function changeStored(name:string,mutate:(store:IDBObjectStore)=>void){const raw=await new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open(name,1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});await new Promise<void>((resolve,reject)=>{const tx=raw.transaction('workspace','readwrite');mutate(tx.objectStore('workspace'));tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});raw.close();}
async function savedTwice(){const name='test-'+crypto.randomUUID(),repo=await openRepository(name),c=await initializeController(repo);const p=await c.previewImport('db-csv',bytes('name\nSynthetic recovery'),0);assert.equal((await c.commitPreview(p.token,0)).ok,true);return {name,repo,c};}
test('missing current recovers previous and announces it; competing recovery is CAS protected',async()=>{const {name,repo}=await savedTwice();await changeStored(name,s=>s.delete('current'));const a=await initializeController(repo),b=await initializeController(await openRepository(name));assert.match(a.getSnapshot().recoveryNotice??'',/復旧/);assert.equal(a.getSnapshot().revision,0);for(const c of [a,b]){const p=await c.previewCommand({kind:'createEvent',name:'Recovered event'},0);assert.equal((await c.commitPreview(p.token,0)).ok,c===a);}assert.match(b.getSnapshot().saveError??'',/revision conflict/);});
test('unsupported future schema and both corrupt records fail closed without overwrite',async()=>{const {name,repo}=await savedTwice();await changeStored(name,s=>s.put({schemaVersion:99,revision:1},'current'));await assert.rejects(()=>initializeController(repo),/Unsupported storage schema/);await assert.rejects(()=>repo.save(newWorkspace(),null),/Unsupported storage schema/);await changeStored(name,s=>{s.put({schemaVersion:2,revision:'bad'},'current');s.put({schemaVersion:2,revision:'bad'},'previous');});await assert.rejects(()=>initializeController(repo),/No valid storage backup/);await assert.rejects(()=>repo.save(newWorkspace(),null),/No valid storage backup/);});
test('import preview contains DB diff and timetable counts, duplicate event rejected',async()=>{const {c}=await db();const p=await c.previewImport('db-csv',bytes('name,sub,parade,memberCount\nSynthetic A,参加,参加,4\nSynthetic B,不参加,参加しない,5\nSynthetic C,参加,参加,8'),1);assert.equal(p.valid,true);assert.match(p.changes.join(' '),/追加 1、保持 2、うち情報変更 1/);const t=await c.previewImport('tt-csv',bytes(',Main,,Sub,,Parade,\n9:00,Synthetic A,9:00,休憩,9:00,'),1);assert.equal(t.valid,true);assert.match(t.changes.join(' '),/出演配置 0 → 1/);const e=await c.previewCommand({kind:'createEvent',name:c.getSnapshot().event.name},1);assert.equal(e.valid,false);});
test('rejects prototype-key IDs, null collection items, non-object tagVisibility and trimmed duplicate venue names',async()=>{
  const base=newWorkspace();
  const protoVenue=structuredClone(base);
  const oldVid=protoVenue.events[0].event.venues[0].id;
  protoVenue.events[0].event.venues[0].id='__proto__';
  protoVenue.events[0].slots.forEach(s=>{if(s.venueId===oldVid)s.venueId='__proto__';});
  assert.throws(()=>validate(protoVenue),/Invalid venues/);
  assert.throws(()=>migrate({...structuredClone(base),events:[null]}),/Invalid workspace/);
  const nullTeam=structuredClone(base);
  (nullTeam.events[0].teams as unknown[]).push(null);
  assert.throws(()=>validate(nullTeam),/Invalid collections/);
  assert.throws(()=>applyCommand(base,{kind:'move',sources:[{kind:'waiting',venueId:'constructor',entryId:'x'}],destination:{kind:'waiting',venueId:'constructor'}}),/Unknown venue/);
  assert.throws(()=>applyCommand(base,{kind:'settings',venueNames:['メイン','メイン ','パレ'],settings:base.events[0].event.settings}),/Duplicate or invalid venue name/);
  assert.equal(errorText(new Error('Duplicate or invalid venue name')),'会場名が空欄、または重複しています。');
  const trimmed=applyCommand(base,{kind:'settings',venueNames:[' メイン ',' サブ ',' パレ '],settings:base.events[0].event.settings});
  assert.deepEqual(active(trimmed).event.venues.map(v=>v.name),['メイン','サブ','パレ']);
  const legacyRaw=JSON.parse(fixture('tt-system_backup.json').toString('utf8').replace(/^\uFEFF/,''));
  legacyRaw.settings.tagVisibility='abc';
  assert.throws(()=>migrate(legacyRaw),/Invalid tag settings/);
});

test('derive preserves first-match team lookup, stable sort for simultaneous appearances, and own waiting descriptors',()=>{
  const w=newWorkspace();
  const d=active(w);
  const [v0,v1,v2]=d.event.venues;
  d.teams=[
    {id:'team-dup',name:'First Team',region:'関西'},
    {id:'team-dup',name:'Second Team',region:'関東'},
  ];
  d.entries=[
    {id:'entry-1',eventId:d.event.id,teamId:'team-dup',block:'A',memberCount:10,mainJudging:'',parade:'参加',sub:'参加',eligibleVenueIds:[v0.id,v1.id,v2.id],note:'',remarks:''},
  ];
  // Place entry-1 at the exact same minute (600) across v2, v0, v1 in reverse/non-order to verify stable sort follows d.slots order.
  d.slots=[
    {id:v2.id+':600',venueId:v2.id,minute:600,occupancy:{kind:'entry',entryId:'entry-1'}},
    {id:v0.id+':600',venueId:v0.id,minute:600,occupancy:{kind:'entry',entryId:'entry-1'}},
    {id:v1.id+':600',venueId:v1.id,minute:600,occupancy:{kind:'entry',entryId:'entry-1'}},
  ];
  const res=derive(d);
  assert.equal(res.entries[0].team.name,'First Team');
  assert.deepEqual(res.entries[0].appearances.map(a=>a.slotId),[v2.id+':600',v0.id+':600',v1.id+':600']);
  assert.deepEqual(res.entries[0].intervals,[0,0]);
  assert.deepEqual(res.warnings,[
    {code:'short-interval-1',entryId:'entry-1',slotIds:[v2.id+':600',v0.id+':600'],message:'出演間隔 0 分',severity:'warning'},
    {code:'short-interval-2',entryId:'entry-1',slotIds:[v0.id+':600',v1.id+':600'],message:'出演間隔 0 分',severity:'warning'},
  ]);
  for(const v of d.event.venues){
    assert.deepEqual(Object.getOwnPropertyDescriptor(res.waiting,v.id),{value:[],enumerable:true,configurable:true,writable:true});
  }
  // Prototype-safety check for Object.defineProperty on waiting even when derive() is called directly with '__proto__'.
  const protoEvent=structuredClone(d);
  protoEvent.event.venues[0].id='__proto__';
  protoEvent.entries[0].eligibleVenueIds=['__proto__'];
  protoEvent.slots=[];
  const protoRes=derive(protoEvent);
  assert.equal(Object.getPrototypeOf(protoRes.waiting),Object.prototype);
  assert.equal(Object.prototype.hasOwnProperty.call(protoRes.waiting,'__proto__'),true);
  assert.deepEqual(Object.getOwnPropertyDescriptor(protoRes.waiting,'__proto__')?.value,['entry-1']);
});

test('preview warning diff ignores external snapshot.warnings mutation and matches reference derive/filter on high-density fixture',async()=>{
  const {c}=await db();
  let s=c.getSnapshot();
  const [v0,v1]=s.event.venues;
  const [entryA,entryB]=s.waiting[v0.id];
  const slot=(vid:string,min:number)=>s.slots.find(x=>x.venueId===vid&&x.minute===min)!.id;
  async function commitMove(entryId:string,vid:string,min:number){
    const rev=c.getSnapshot().revision;
    const p=await c.previewCommand({kind:'move',sources:[{kind:'waiting',venueId:vid,entryId}],destination:{kind:'slot',slotId:slot(vid,min)}},rev);
    assert.equal(p.valid,true);
    assert.deepEqual(await c.commitPreview(p.token,rev),{ok:true});
    return p;
  }
  // Create an existing short-interval warning for entryA (9:00 Main, 9:10 Sub => 10 min).
  await commitMove(entryA,v0.id,540);
  const pA=await commitMove(entryA,v1.id,550);
  assert.equal(pA.warnings.length,1);
  assert.equal(pA.warnings[0].entryId,entryA);

  // Mutate snapshot.warnings externally; preview() must still derive from current workspace rather than snapshot.warnings.
  c.getSnapshot().warnings.length=0;
  c.getSnapshot().warnings.push({code:'fake',message:'tampered',severity:'warning'});

  // Moving entryB to Main 9:05 does not add a warning; entryA's pre-existing warning must NOT reappear as new.
  const revNoNew=c.getSnapshot().revision;
  const pNoNew=await c.previewCommand({kind:'move',sources:[{kind:'waiting',venueId:v0.id,entryId:entryB}],destination:{kind:'slot',slotId:slot(v0.id,545)}},revNoNew);
  assert.equal(pNoNew.valid,true);
  assert.deepEqual(pNoNew.warnings,[]);

  // Moving entryA's Sub slot from 9:10 to 9:15 changes its warning (15 min) so only the updated warning is emitted.
  const pUpdated=await c.previewCommand({kind:'move',sources:[{kind:'slot',slotId:slot(v1.id,550)}],destination:{kind:'slot',slotId:slot(v1.id,555)}},revNoNew);
  assert.equal(pUpdated.valid,true);
  assert.equal(pUpdated.warnings.length,1);
  assert.equal(pUpdated.warnings[0].message,'出演間隔 15 分');

  // Moving entryA's Sub slot to 12:00 clears all warnings (nextWarnings.length === 0 fast path).
  const pCleared=await c.previewCommand({kind:'move',sources:[{kind:'slot',slotId:slot(v1.id,550)}],destination:{kind:'slot',slotId:slot(v1.id,720)}},revNoNew);
  assert.equal(pCleared.valid,true);
  assert.deepEqual(pCleared.warnings,[]);

  // Exact parity against reference O(N*S) derive and O(W*N*S) warning diff on high-density fixture (28w & 74w).
  const hdRaw=JSON.parse(readFileSync(new URL('../browser/fixtures/high-density.json',import.meta.url),'utf8'));
  const hdBase=migrate(hdRaw);
  const referenceDerive=(d:ReturnType<typeof active>)=>{
    const waiting:Record<string,string[]>={};
    const warnings:Array<{code:string;entryId?:string;slotIds?:string[];message:string;severity:'warning'|'error'}>=[];
    const entries=d.entries.map(entry=>{
      const team=d.teams.find(t=>t.id===entry.teamId)!;
      const appearances=d.slots.filter(sl=>sl.occupancy.kind==='entry'&&sl.occupancy.entryId===entry.id).map(sl=>({venueId:sl.venueId,slotId:sl.id,minute:sl.minute})).sort((a,b)=>a.minute-b.minute);
      const intervals=[0,1].map(i=>appearances[i+1]?appearances[i+1].minute-appearances[i].minute:null);
      const own:typeof warnings=[];
      intervals.forEach((n,i)=>{if(n!==null&&n<d.event.settings.thresholds[i])own.push({code:'short-interval-'+(i+1),entryId:entry.id,slotIds:[appearances[i].slotId,appearances[i+1].slotId],message:'出演間隔 '+n+' 分',severity:'warning'});});
      warnings.push(...own);
      return {entry,team,appearances,intervals,warnings:own};
    });
    for(const v of d.event.venues)Object.defineProperty(waiting,v.id,{value:entries.filter(e=>e.entry.eligibleVenueIds.includes(v.id)&&!e.appearances.some(a=>a.venueId===v.id)).map(e=>e.entry.id),enumerable:true,configurable:true,writable:true});
    return {entries,waiting,warnings};
  };
  for(const th of [[60,60],[240,240]] as Array<[number,number]>){
    const w=structuredClone(hdBase);
    active(w).event.settings.thresholds=th;
    assert.deepEqual(derive(active(w)),referenceDerive(active(w)));
    const ctrl=createController(new MemoryRepository(),w);
    const snap=ctrl.getSnapshot();
    const vid=snap.event.venues.find(v=>snap.waiting[v.id].length>0)!.id;
    const emptySlot=snap.slots.find(sl=>sl.venueId===vid&&sl.occupancy.kind==='empty')!;
    const cmd={kind:'move' as const,sources:[{kind:'waiting' as const,venueId:vid,entryId:snap.waiting[vid][0]}],destination:{kind:'slot' as const,slotId:emptySlot.id}};
    const p=await ctrl.previewCommand(cmd,snap.revision);
    assert.equal(p.valid,true);
    const nextW=applyCommand(w,cmd);
    const expectedWarnings=referenceDerive(active(nextW)).warnings.filter(nw=>!referenceDerive(active(w)).warnings.some(old=>old.code===nw.code&&old.entryId===nw.entryId&&old.message===nw.message&&JSON.stringify(old.slotIds)===JSON.stringify(nw.slotIds)));
    assert.deepEqual(p.warnings,expectedWarnings);
  }
});
