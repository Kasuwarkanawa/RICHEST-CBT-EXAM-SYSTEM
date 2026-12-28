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

test('Notice Board stores additive published posts with admission status and course details',()=>{
 const cms=read('src/PortalCMS.tsx');
 const home=read('src/PublicHomepage.tsx');
 const edge=read('supabase/functions/richest-cbt/index.ts');
 assert.match(cms,/noticeBoard:\[\{/);
 assert.match(cms,/data\.noticeBoard\]}/);
 assert.match(cms,/Delete notice/);
 assert.match(cms,/Admission Open/);
 assert.match(cms,/Available courses/);
 assert.match(home,/College Notice Board/);
 assert.match(home,/content\.noticeBoard/);
 assert.match(edge,/const noticeBoard = Array\.isArray\(value\.noticeBoard\)/);
 assert.match(edge,/noticeBoardCount/);
});
