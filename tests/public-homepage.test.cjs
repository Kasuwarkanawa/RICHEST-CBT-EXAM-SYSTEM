const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const homepage=fs.readFileSync(path.join(root,'src','PublicHomepage.tsx'),'utf8');
const app=fs.readFileSync(path.join(root,'src','App.tsx'),'utf8');
const css=fs.readFileSync(path.join(root,'src','public-home.css'),'utf8');
test('public homepage exposes separate new and returning student actions',()=>{
 assert.match(homepage,/Apply for New Admission/);
 assert.match(homepage,/Returning Student Registration/);
 assert.match(app,/onNewAdmission=\{\(\)=>\{/);
 assert.match(app,/onReturningStudent=\{\(\)=>\{/);
});
test('public homepage includes college information and health technology sections',()=>{
 for(const phrase of ['ABOUT THE COLLEGE','OUR VISION','OUR MISSION','HEALTH TECHNOLOGY HUB','PUBLIC HEALTH','DIGITAL HEALTH','News, notices and college updates']) assert.ok(homepage.includes(phrase),phrase);
});
test('homepage navigation and responsive layout are present',()=>{
 for(const id of ['#about','#admissions','#programmes','#health-technology','#news','#community','#contact']) assert.ok(homepage.includes(id),id);
 assert.match(css,/@media\(max-width:850px\)/);
 assert.match(css,/@media\(max-width:560px\)/);
});
test('public communication UI does not claim unconnected comments or broadcasts are live',()=>{
 assert.match(homepage,/will be published here/);
 assert.match(homepage,/Every submission is reviewed by the College/);
});

test('public homepage loads published broadcast, news and notifications from the secure API',()=>{
 assert.match(homepage,/studentRequest\('\/public\/site-content'\)/);
 assert.match(homepage,/content\.broadcast/);
 assert.match(homepage,/content\.notifications/);
 assert.match(homepage,/news\.map/);
});
test('public website content editing is restricted to the Super Admin API and workspace',()=>{
 const api=fs.readFileSync(path.join(root,'supabase','functions','richest-cbt','index.ts'),'utf8');
 const workspace=fs.readFileSync(path.join(root,'src','AcademicWorkspace.tsx'),'utf8');
 assert.match(api,/route === "admin\/public-site-content" && req\.method === "PUT"/);
 assert.match(api,/user\.cbtProfile\.role !== "super_admin"/);
 assert.match(api,/route === "public\/site-content"/);
 assert.match(workspace,/Public Website Updates/);
 assert.match(workspace,/Publish Website Updates/);
});

test('public community comments are submitted for moderation and only approved comments are public',()=>{
 const api=fs.readFileSync(path.join(root,'supabase','functions','richest-cbt','index.ts'),'utf8');
 const migration=fs.readFileSync(path.join(root,'supabase','migrations','20261228090000_public_comments_moderation.sql'),'utf8');
 assert.match(homepage,/studentRequest\('\/public\/comments'\)/);
 assert.match(homepage,/Every submission is reviewed by the College/);
 assert.match(api,/route === "public\/comments"/);
 assert.match(api,/status: "pending"/);
 assert.match(api,/\.eq\("status", "approved"\)/);
 assert.match(api,/\.gte\("created_at", since\)/);
 assert.match(api,/count \|\| 0\) >= 3/);
 assert.match(migration,/enable row level security/i);
 assert.match(migration,/revoke all on public\.cbt_public_comments from anon, authenticated/i);
});
test('only Super Admin can approve, reject or hide public comments',()=>{
 const api=fs.readFileSync(path.join(root,'supabase','functions','richest-cbt','index.ts'),'utf8');
 const workspace=fs.readFileSync(path.join(root,'src','AcademicWorkspace.tsx'),'utf8');
 assert.match(api,/route === "admin\/public-comments"/);
 assert.match(api,/user\.cbtProfile\.role !== "super_admin"/);
 assert.match(api,/\["approved","rejected","hidden"\]/);
 assert.match(workspace,/Community Comment Moderation/);
 assert.match(workspace,/moderatePublicComment/);
 assert.match(workspace,/Approve/);
 assert.match(workspace,/Reject/);
 assert.match(workspace,/Hide/);
});


test('campus gallery and hero use verified illustrative clinical, CBT and health technology photographs',()=>{
 assert.ok(homepage.includes('https://businesspost.ng/wp-content/uploads/2023/06/health-workforce.jpg'));
 assert.ok(homepage.includes('https://khpt.1cdn.vn/2026/03/29/3%281%29.jpg'));
 assert.ok(homepage.includes('OOU-ICT-CBT-Centre-2.webp'));
 assert.ok(homepage.includes('proex-software-peripherals-1024x789.png'));
 assert.ok(homepage.includes('not photographs of RICHEST students or facilities'));
 assert.ok(!homepage.includes('stanna.edu.ng'));
 assert.ok(css.includes('richest-highlight-banner'));
 assert.ok(css.includes('generated-images/9419507b-62bb-4f19-8bf2-4047fadf0ecb.jpg'));
});
