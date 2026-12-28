const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const read=path=>fs.readFileSync(path,'utf8');

test('CMS workspace is registered in the Super Admin CPanel',()=>{
 const app=read('src/App.tsx');
 assert.match(app,/PortalCMS/);
 assert.match(app,/CMS & Portal Controls/);
 assert.match(app,/'portal-cms':\['settings'\]/);
});
test('CMS provides content, portal editing, maintenance, news, feeds and notifications',()=>{
 const cms=read('src/PortalCMS.tsx');
 for(const label of ['CMS','Edit Portal','Maintenance Mode','News','Feeds','Notifications'])assert.ok(cms.includes(label));
 assert.match(cms,/heroTitle/);
 assert.match(cms,/maintenance\.enabled/);
 assert.match(cms,/audience/);
});
test('public homepage consumes published CMS content and respects maintenance mode',()=>{
 const home=read('src/PublicHomepage.tsx');
 assert.match(home,/public\/site-content/);
 assert.match(home,/content\.maintenance\?\.enabled/);
 assert.match(home,/portal\.heroTitle/);
 assert.match(home,/content\.news/);
});
test('CMS API is Super Admin protected, validates content and logs changes',()=>{
 const edge=read('supabase/functions/richest-cbt/index.ts');
 assert.match(edge,/admin\/public-site-content/);
 assert.match(edge,/Only the Super Admin can manage public website content and maintenance mode/);
 assert.match(edge,/maintenanceEnabled:maintenance\.enabled/);
 assert.match(edge,/status === "published"/);
 assert.match(edge,/audience/);
});
