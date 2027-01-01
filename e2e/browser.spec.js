import {test,expect} from '@playwright/test';

test('landing screen and cross-tab QR invitation workflow',async({browser})=>{
  const a=await browser.newContext();
  const b=await browser.newContext();
  try{
    const pageA=await a.newPage();
    const pageB=await b.newPage();
    await pageA.goto('/');
    await expect(pageA.getByRole('button',{name:/create a new room/i})).toBeEnabled();
    await pageA.getByRole('button',{name:/create a new room/i}).click();
    await expect(pageA.getByText('YOUR ROOM CODE')).toBeVisible();
    const code=(await pageA.locator('.v2-code').innerText()).trim();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    await pageB.goto('/?room='+code);
    await pageB.locator('#joinCode').fill(code);
    await pageB.getByRole('button',{name:'Join room'}).click();
    await expect(pageA.locator('.v2-status.connected')).toBeVisible({timeout:25000});
    await expect(pageB.locator('.v2-status.connected')).toBeVisible({timeout:25000});
    await pageA.getByRole('button',{name:/network x-ray/i}).click();
    await expect(pageA.getByText('Connection path')).toBeVisible();
  }finally{await a.close();await b.close();}
});

test('transfer small file over real browser WebRTC DataChannel',async({browser})=>{
  const a=await browser.newContext({acceptDownloads:true});
  const b=await browser.newContext({acceptDownloads:true});
  try{
    const sender=await a.newPage(),receiver=await b.newPage();
    // File System Access picker is not automatable reliably; use the in-memory <=100 MiB fallback.
    await receiver.addInitScript(()=>{
      Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true});
    });
    await sender.goto('/');await receiver.goto('/');
    await sender.getByRole('button',{name:/create a new room/i}).click();
    const code=(await sender.locator('.v2-code').innerText()).trim();
    await receiver.locator('#joinCode').fill(code);
    await receiver.getByRole('button',{name:'Join room'}).click();
    await expect(sender.locator('.v2-status.connected')).toBeVisible({timeout:25000});
    await expect(receiver.locator('.v2-status.connected')).toBeVisible({timeout:25000});
    await sender.locator('.v2-drop input[type=file]').setInputFiles({name:'hello.txt',mimeType:'text/plain',buffer:Buffer.from('PeerDrop end-to-end browser transfer test')});
    await expect(receiver.getByText('Incoming file')).toBeVisible({timeout:10000});
    const downloadPromise=receiver.waitForEvent('download',{timeout:25000});
    await receiver.getByRole('button',{name:/accept & save/i}).click();
    const download=await downloadPromise;
    expect(download.suggestedFilename()).toBe('hello.txt');
    await expect(sender.getByText('Verified & complete')).toBeVisible({timeout:10000});
  }finally{await a.close();await b.close();}
});

test('architecture explainer opens from homepage and advances through the system flow',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:/How it works/i}).click();
  await expect(page).toHaveURL(/\/how-it-works$/);
  await expect(page.getByText('Interactive network architecture')).toBeVisible();
  await expect(page.getByText('Create & join')).toBeVisible();
  await page.getByRole('button',{name:'Next stage'}).click();
  await expect(page.getByText('Negotiate a route')).toBeVisible();
  await page.getByRole('tab',{name:/Transfer protocol/i}).click();
  await expect(page.getByText('Window scheduler')).toBeVisible();
  await page.getByRole('button',{name:/Back to PeerDrop/i}).click();
  await expect(page.getByRole('button',{name:/Create a new room/i})).toBeVisible();
});

test('three real browser clients exchange verified swarm chunks and resume local cache after reload',async({browser})=>{
 const contexts=await Promise.all([0,1,2].map(()=>browser.newContext({acceptDownloads:true})));
 try{
  const [host,b,c]=await Promise.all(contexts.map(ctx=>ctx.newPage()));
  await host.goto('/group');
  await expect(host.getByRole('button',{name:'Create group'})).toBeEnabled();
  await host.getByRole('button',{name:'Create group'}).click();
  await expect(host.locator('.group-pane').first().locator('h2')).toHaveText(/^[A-HJ-NP-Z2-9]{6}$/);
  const code=(await host.locator('.group-pane').first().locator('h2').innerText()).trim();
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
  await Promise.all([b.goto('/group?code='+code),c.goto('/group?code='+code)]);
  await expect(host.getByText('2 / 4')).toBeVisible({timeout:25000});
  const bytes=Buffer.from('real WebRTC group transfer '.repeat(4000));
  await host.locator('.group-upload input[type=file]').setInputFiles({name:'team-notes.txt',mimeType:'text/plain',buffer:bytes});
  await expect(b.getByText('team-notes.txt')).toBeVisible({timeout:25000});
  await expect(c.getByText('team-notes.txt')).toBeVisible({timeout:25000});
  await expect(b.getByRole('button',{name:'Download verified file'})).toBeEnabled({timeout:25000});
  await expect(c.getByRole('button',{name:'Download verified file'})).toBeEnabled({timeout:25000});
  const downloadEvent=b.waitForEvent('download',{timeout:20000});
  await b.getByRole('button',{name:'Download verified file'}).click();
  const download=await downloadEvent;
  expect(download.suggestedFilename()).toBe('team-notes.txt');
  await b.reload();
  await expect(b.getByRole('button',{name:'Download verified file'})).toBeEnabled({timeout:25000});
  await expect(b.getByText(/reused from local verified cache/i)).toBeVisible();
 }finally{await Promise.all(contexts.map(c=>c.close()))}
});
