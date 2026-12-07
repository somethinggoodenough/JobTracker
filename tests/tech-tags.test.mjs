import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localD1 } from './local-d1.mjs';
import { parseTagFilter, techTag, techTags } from '../src/shared/lib/tech-tags.ts';
import { createResume, listResumes, updateResume } from '../src/modules/resumes/server/resume-repository.ts';
import { resumeTagFacets } from '../src/modules/resumes/server/resume-tags.ts';
import { jobTagFacets, refreshJobTags } from '../src/modules/jobs/server/job-tags.ts';
import { jobQuery } from '../src/modules/jobs/server/job-query.ts';
import { AI_POLICY } from '../src/modules/screening/domain/classification.ts';

test('Tags normalize aliases, keep unknown spellings and dedupe', () => {
  assert.deepEqual(techTag(' k8s '), { key: 'kubernetes', label: 'Kubernetes' });
  assert.deepEqual(techTag('FastAPI'), { key: 'fastapi', label: 'FastAPI' });
  assert.deepEqual(techTags(['Python', 'python3', 'py', 'Go', 'golang']).map(tag => tag.label), ['Python', 'Go']);
  assert.deepEqual(parseTagFilter('Python, k8s,,python'), ['python', 'kubernetes']);
});

const resume = (name, tech_stack) => ({ name, target_role: 'Backend', tech_stack, created_at: '2026-12-01T12:00:00.000Z' });
const names = result => result.resumes.map(r => r.name).sort();

test('Resume tag filters match exact tags, require all of them, and follow edits', async t => {
  const { db } = localD1(t);
  const a = await createResume(db, resume('A', ['Python', 'k8s']));
  await createResume(db, resume('B', ['JavaScript', 'Python']));
  await createResume(db, resume('C', ['Java']));
  const list = query => listResumes(db, new URL('http://x/api/resumes?' + query));
  assert.deepEqual(names(await list('tags=python')), ['A', 'B']);
  assert.deepEqual(names(await list('tags=python,kubernetes')), ['A']);
  assert.deepEqual(names(await list('tags=java')), ['C'], 'Java must not match JavaScript');
  assert.deepEqual(names(await list('q=kube')), ['A'], 'free text matches tag prefixes');
  assert.deepEqual({ ...(await resumeTagFacets(db)).find(tag => tag.key === 'python') }, { key: 'python', label: 'Python', count: 2 });
  await updateResume(db, a.id, { ...resume('A', ['Rust']), version: a.version });
  assert.deepEqual(names(await list('tags=kubernetes')), []);
  assert.deepEqual(names(await list('tags=rust')), ['A']);
});

test('Job tags are rebuilt from accepted analyses and filter jobs with AND', async t => {
  const { db } = localD1(t);
  const now = new Date().toISOString();
  db.prepare("INSERT INTO sources(id,name,url,adapter) VALUES(1,'S','https://s.test','auto')").exec();
  const job = (id, stack, accepted = true) => db.prepare(`INSERT INTO jobs(id,source_id,source_external_key,dedupe_key,canonical_url,company,title,location,description,posted_at,
    publication_verified,first_seen_at,last_seen_at,updated_at,ai_policy,ai_analysis) VALUES(?1,1,?2,?2,?3,'Co','T','New York','jd',?4,1,?4,?4,?4,?5,?6)`)
    .bind(id, 'k' + id, 'https://s.test/' + id, now, AI_POLICY, JSON.stringify({ accepted, categories: ['backend_distributed'], careerLevel: 'new_grad',
      countries: ['US'], techStack: stack.map(name => ({ name, evidence: name })) })).exec();
  job(1, ['Python', 'Kubernetes']); job(2, ['python', 'Go']); job(3, ['Rust'], false);
  assert.deepEqual(await refreshJobTags(db), { jobs: 2, tags: 4 });
  const ids = async query => {
    const q = jobQuery(new URL('http://x/api/jobs?' + query));
    return (await db.prepare(`SELECT j.id FROM jobs j WHERE ${q.where} ORDER BY j.id`).bind(...q.bindings).all()).results.map(r => r.id);
  };
  assert.deepEqual(await ids('tags=python'), [1, 2]);
  assert.deepEqual(await ids('tags=python,k8s'), [1]);
  assert.deepEqual(await ids('tags=rust'), [], 'rejected jobs carry no tags');
  assert.deepEqual((await jobTagFacets(db, new URL('http://x/api/jobs/tags?tags=python'))).map(tag => [tag.label, tag.count]),
    [['Python', 2], ['Go', 1], ['Kubernetes', 1]]);
});
