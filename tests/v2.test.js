import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { iceConfiguration, safeCode } from '../server/index.js';
import { BLOCK_SIZE, FRAME_SIZE, MEMORY_LIMIT, MAX_FILE_SIZE, bytes, validOffer, validBlock, safeFileName, hashBuffer, pairingCode } from '../src/transfer-v2.js';

test('two-gigabyte ceiling and memory fallback are explicit', () => {
 assert.equal(MAX_FILE_SIZE, 2*1024**3);
 assert.equal(MEMORY_LIMIT, 100*1024**2);
 assert.equal(BLOCK_SIZE, 256*1024);
 assert.equal(FRAME_SIZE, 16*1024);
 assert.equal(bytes(1536), '1.5 KB');
});
test('strict file offer names, ids and sizes', () => {
 const good = { v:2,type:'file-offer',id:'3af4df10-789a-4cdf-bc23-e7ff78a23b6b',name:'hello.png',size:100 };
 assert.equal(validOffer(good),true);
 assert.equal(validOffer({...good,name:'../secret'}),false);
 assert.equal(validOffer({...good,name:'a/b'}),false);
 assert.equal(validOffer({...good,size:MAX_FILE_SIZE+1}),false);
 assert.equal(validOffer({...good,size:-1}),false);
 assert.equal(validOffer({...good,v:1}),false);
 assert.equal(safeFileName('a\\b'),false);
});
test('reject blocks that exceed bounded transfer units', () => {
 const good = {v:2,type:'block',index:0,length:BLOCK_SIZE,hash:'a'.repeat(64)};
 assert.equal(validBlock(good),true);
 assert.equal(validBlock({...good,length:BLOCK_SIZE+1}),false);
 assert.equal(validBlock({...good,index:-1}),false);
 assert.equal(validBlock({...good,hash:'nope'}),false);
});
test('SHA256 matches well-known test vector',async()=>{
 const digest = await hashBuffer(new TextEncoder().encode('abc'));
 assert.equal(digest,'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
test('short-lived TURN credentials use HMAC REST convention',()=>{
 const env={TURN_URLS:'turn:relay.example:3478,turns:relay.example:5349',TURN_SHARED_SECRET:'example-strong-key'};
 const config=iceConfiguration(1700000000000,env);
 assert.equal(config.turnConfigured,true);
 assert.equal(config.iceServers.length,2);
 assert.equal(config.iceServers[1].urls.length,2);
 const {username,credential}=config.iceServers[1];
 assert.ok(username.startsWith('1700003600:'));
 assert.equal(credential,createHmac('sha1',env.TURN_SHARED_SECRET).update(username).digest('base64'));
 assert.equal(iceConfiguration(1700000000000,{}).turnConfigured,false);
});
test('room codes validate alphabet',()=>{assert.equal(safeCode('ABC234'),true);assert.equal(safeCode('I0O1AB'),false);});

test('pairing verification code is symmetric and rejects invalid nonces',async()=>{
 const a='a'.repeat(32),b='b'.repeat(32);
 const one=await pairingCode(a,b);
 assert.equal(one,await pairingCode(b,a));
 assert.match(one,/^[A-F0-9]{4}-[A-F0-9]{4}$/);
 await assert.rejects(()=>pairingCode('bad',b),/Invalid pairing nonce/);
});
