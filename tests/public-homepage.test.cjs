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
 for(const id of ['#about','#admissions','#programmes','#health-technology','#news','#contact']) assert.ok(homepage.includes(id),id);
 assert.match(css,/@media\(max-width:850px\)/);
 assert.match(css,/@media\(max-width:560px\)/);
});
test('public communication UI does not claim unconnected comments or broadcasts are live',()=>{
 assert.match(homepage,/will be published here/);
 assert.match(homepage,/will be enabled through the website communication service/);
});
