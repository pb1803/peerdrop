import test from 'node:test';
import assert from 'node:assert/strict';
import {clampWindow,nextWindow,validateAck} from '../src/window-scheduler.js';
import {safeRelativePath,packageFolder,MAX_FOLDER_BYTES} from '../src/folder-pack.js';
import {unzipSync,strFromU8} from 'fflate';
import {File} from 'node:buffer';
globalThis.File ??= File;

test('adaptive window observes bounded additive increase and multiplicative decrease',()=>{
  assert.equal(clampWindow(0),1);assert.equal(clampWindow(100),8);
  assert.equal(nextWindow({window:2,rttMs:100,ackLatencyMs:50,bufferedBytes:0}),3);
  assert.equal(nextWindow({window:8,rttMs:100,ackLatencyMs:1500,bufferedBytes:2000000}),4);
  assert.equal(nextWindow({window:1,rttMs:100,ackLatencyMs:1500,bufferedBytes:2000000}),1);
});
test('sender cannot advance with invalid acknowledged offsets',()=>{
  assert.equal(validateAck(262144,0,1048576,262144),true);
  assert.equal(validateAck(13,0,1048576,262144),false);
  assert.equal(validateAck(1048577,0,1048576,262144),false);
});
test('zip folder preserves safe nested paths',async()=>{
  const a=new File(['hello'],'a.txt');
  const b=new File(['world'],'b.txt');
  Object.defineProperty(a,'webkitRelativePath',{value:'notes/a.txt'});
  Object.defineProperty(b,'webkitRelativePath',{value:'notes/nested/b.txt'});
  const zipped=await packageFolder([a,b]);
  assert.equal(zipped.name,'notes.zip');
  const entries=unzipSync(new Uint8Array(await zipped.arrayBuffer()));
  assert.equal(strFromU8(entries['notes/a.txt']),'hello');
  assert.equal(strFromU8(entries['notes/nested/b.txt']),'world');
  assert.equal(safeRelativePath('../bad.txt'),false);
  assert.equal(safeRelativePath('safe/nested/hello.txt'),true);
  assert.equal(safeRelativePath('/absolute'),false);
});
test('folder packaging declines unsafe or oversized files',async()=>{
  const bad=new File(['x'],'bad.txt');
  Object.defineProperty(bad,'webkitRelativePath',{value:'../bad.txt'});
  await assert.rejects(()=>packageFolder([bad]),/Invalid/);
  const tooBig={size:MAX_FOLDER_BYTES+1,name:'huge.bin'};
  await assert.rejects(()=>packageFolder([tooBig]),/50 MiB/);
});
