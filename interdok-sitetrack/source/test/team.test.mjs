import assert from 'node:assert/strict';
import test from 'node:test';
import {describeProject,compareProjects,combinedProject} from '../combine.js';
import {projectIdentity, packRecord, unpackPhotos, makeBackup, readBackup, tagKey} from '../storage.js';

const time = '2026-12-15T10:00:00.000Z';
const tag = (name,kind='input') => ({tag:name,key:tagKey(kind,name),kind,description:''});
const mark = {tool:'arrow',width:9,color:'red',points:[3,4,90,80]};
const photo = (i, data='abc') => ({id:'photo-'+i,blob:new Blob([data],{type:'image/jpeg'}),caption:'Foto '+i,marks:[mark]});
const record = (name,floor,photos=[]) => ({tagKey:tagKey('input',name),floor,column:'',nearby:'',location:'',photos,updatedAt:time});
const create = (tags,records=[]) => ({projectId:'project-1',name:'Øst',createdAt:time,tags:tags.map(name=>tag(name)),records});
const compare = async (a,b) => compareProjects(await describeProject(a),await describeProject(b));
const receive = project => readBackup(makeBackup(project,project.records));

test('three phones combine one-sided work and explicitly resolve conflicts and new tags before re-export',async () => {
  const a = create(['TT','XV','PT'], [record('TT','1'),record('PT','3')]);
  const b = create(['TT','XV','PT','B'], [record('TT','2',[photo(1),photo(2),photo(3)]),record('XV','4',[photo(4)])]);
  const c = create(['TT','XV','PT','C'], [record('C','5')]);
  const first = await compare(a,await receive(b));
  assert.deepEqual(first.counts,{conflict:1,same:0,automatic:2,local:0,incoming:1});
  assert.throws(() => combinedProject(first,new Map()),{code:'missing-choice'});
  assert.throws(() => combinedProject(first,new Map([['input:tt','omit']])),{code:'missing-choice'});
  const ab = combinedProject(first,new Map([['input:tt','incoming'],['input:b','incoming']]));
  assert.equal(ab.records[0].floor,'2');
  assert.equal(a.records[0].floor,'1');
  const second = await compare(ab,await receive(c));
  assert.deepEqual(second.counts,{conflict:0,same:0,automatic:3,local:1,incoming:1});
  const abc = combinedProject(second,new Map([['input:b','local'],['input:c','incoming']]));
  assert.deepEqual(abc.tags.map(t => t.tag),['TT','XV','PT','B','C']);
  assert.equal(abc.records.flatMap(r=>r.photos).length,4);
  const bFinal = await receive(abc), cFinal = await receive(abc);
  for (const final of [bFinal,cFinal]) {
    const check = await compare(abc,final);
    assert.equal(check.issues.length,0);
    assert.equal(check.local.hash,check.incoming.hash);
    assert.equal(check.local.version,check.incoming.version);
  }
  const less = combinedProject(second,new Map([['input:b','omit'],['input:c','omit']]));
  assert.equal(less.tags.length,3);
  assert(!less.records.some(x=>x.tagKey === 'input:c'));
});

test('photo bytes, captions, strokes, cleared registrations and tag descriptions all participate in conflict review',async () => {
  const a = create(['TT'],[record('TT','1',[photo(1)])]);
  for (const other of [photo(1,'xyz'), {...photo(1),caption:'Ny'}, {...photo(1),marks:[]}]) {
    assert.equal((await compare(a,create(['TT'],[record('TT','1',[other])]))).counts.conflict,1);
  }
  assert.equal((await compare(a,create(['TT'],[record('TT','')]))).counts.conflict,1);
  assert.equal((await compare(a,{...a,tags:[{...tag('TT'),description:'Ny tekst'}]})).counts.conflict,1);
  assert.equal((await compare(a,{...a,records:[{...a.records[0],updatedAt:'2026-12-15T11:00:00Z'}]})).counts.same,1);
  const different = await compare(a,{...a,tags:[tag('TT','output')],records:[]});
  assert.equal(different.issues.length,2);
});

test('project identity survives transfers and renaming, separate local ids and revisions never leave the phone',async () => {
  const modern = {...create(['TT']),id:'never-share-id',revision:'only-local'};
  const copy = await receive(modern);
  assert.equal(projectIdentity(copy),modern.projectId);
  assert.equal(projectIdentity({...copy,name:'Ny'}),modern.projectId);
  assert.equal(copy.id,undefined);
  assert.equal(copy.revision,undefined);
  const old = {...modern,projectId:undefined};
  assert.equal(projectIdentity(await receive(old)),projectIdentity(old));
  assert.notEqual(projectIdentity({...old,createdAt:'2026-12-15T11:05:00Z'}),projectIdentity(old));
});

test('four separate binary photos survive import, IndexedDB structured cloning, reopening, old Blob storage and re-export',async () => {
  const project = create(['TT'],[record('TT','3',[1,2,3,4].map(i=>photo(i,'xyz'.repeat(i*92001))))]);
  const copy = await receive(project);
  const packed = structuredClone(await packRecord(copy.records[0]));
  assert(packed.photos.every(p=>p.bytes instanceof ArrayBuffer && !p.blob));
  for (const input of [packed.photos,copy.records[0].photos]) {
    const photos = await unpackPhotos(input);
    for (const [i,p] of photos.entries()) {
      assert.equal(p.blob.type,'image/jpeg');
      assert.equal(await p.blob.text(),'xyz'.repeat((i+1)*92001));
      assert.deepEqual(p.marks,[mark]);
    }
    const again = await receive({...copy,records:[{...packed,photos}]});
    assert.equal((await compare(project,again)).counts.same,1);
  }
});

test('an unreadable photo blocks export instead of silently omitting it', () => {
  const broken = {...photo(1),unreadable:true};
  const project = create(['TT'], [record('TT','1',[broken])]);
  assert.throws(() => makeBackup(project,project.records), /invalid-photo/);
});
