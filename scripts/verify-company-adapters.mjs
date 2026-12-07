import fs from 'node:fs';
import path from 'node:path';
import { crawlSource } from '../src/modules/crawling/crawl-source.ts';
const profiles=JSON.parse(fs.readFileSync('data/company-adapters.json','utf8'));
const names=process.argv.slice(2);
const candidates=profiles.filter(p=>!names.length||names.includes(p.name));
const results=[]; let cursor=0;
let previous=[];
try{previous=JSON.parse(fs.readFileSync('outputs/company-adapter-verification.json','utf8')).sources||[];}catch{}
const persist=()=>fs.writeFileSync('outputs/company-adapter-verification.json',JSON.stringify({generatedAt:new Date().toISOString(),sources:[...previous.filter(p=>!results.some(r=>r.name===p.name)),...results]},null,2));
fs.mkdirSync('outputs',{recursive:true});
await Promise.all(Array.from({length:3},async()=>{
  while(cursor<candidates.length){const p=candidates[cursor++];const start=Date.now();
    try{const jobs=await crawlSource({...p,id:1});
      const invalid=jobs.filter(j=>!j.title||!j.canonicalUrl||!j.externalId||!j.description);
      const result={name:p.name,adapter:p.adapter,url:p.url,ok:(jobs.length>0||p.allowEmpty===true)&&invalid.length===0,empty:jobs.length===0&&p.allowEmpty===true,partial:!!jobs.warnings?.length,warnings:jobs.warnings||[],jobs:jobs.length,invalid:invalid.length,elapsedMs:Date.now()-start,
        recentJobs:jobs.filter(j=>!j.postedAt||Date.parse(j.postedAt)>Date.now()-7*86400000).length,
        sample:jobs.slice(0,2).map(j=>({title:j.title,company:j.company,url:j.canonicalUrl,location:j.location,postedAt:j.postedAt,jdLength:j.description.length})),error:jobs.length===0&&!p.allowEmpty?'接口返回零职位，尚未确认是否为正确招聘板':invalid.length?'部分职位缺少必要字段':null};
      results.push(result);persist();console.log(JSON.stringify(result));
    }catch(e){const result={name:p.name,adapter:p.adapter,url:p.url,ok:false,jobs:0,error:e.message,elapsedMs:Date.now()-start};results.push(result);persist();console.log(JSON.stringify(result));}
  }
}));
persist();
