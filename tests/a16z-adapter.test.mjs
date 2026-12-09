// a16z portfolio board: postings carry the hiring company's name (never "a16z"), the JD comes
// from the job page, and the board's own URL resolves to the dedicated adapter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { a16zDescription, a16zListings, a16zRecord } from '../src/modules/crawling/adapters/community/a16z.ts';
import { normalizeSource } from '../src/modules/crawling/crawl-source.ts';

const posting = (overrides = {}) => ({
  id: 'ats:abc', external_id: 'ats:abc', ats_posting_id: 'f1faeca1-0545-44d2-87e3-aa74dc88b083', company_id: 'c1',
  title: 'Software Engineer, Backend', apply_url: 'https://jobs.ashbyhq.com/base-power/f1faeca1-0545-44d2-87e3-aa74dc88b083/application',
  location: 'Austin, TX · Austin, Texas, United States', remote: false, workplace_type: 'OnSite', department: 'Software Engineering',
  employment_type: null, is_internship: false, compensation_summary: null, description_html: null, posted_at: '2026-12-09T02:15:41.560Z',
  company_name: 'Base Power', company_slug: 'base-power-company', ...overrides,
});
// The page embeds its data as Next.js flight chunks: JSON strings pushed onto self.__next_f.
function page(jobs) {
  const flight = `4:["$","div",null,{"initialData":${JSON.stringify({ jobs, total: 18404, page: 0, perPage: 25, isDone: false })}}]`;
  const half = Math.floor(flight.length / 2);
  const push = text => `<script>self.__next_f.push([1,${JSON.stringify(text)}])</script>`;
  const links = jobs.map(job => `<a href="/jobs/${job.company_slug}/${job.ats_posting_id}--software-engineer-backend">${job.title}</a>`).join('');
  return `<html><body>${links}${push(flight.slice(0, half))}${push(flight.slice(half))}</body></html>`;
}

test('Listings come from the embedded payload with the hiring company and the job page path', () => {
  const listings = a16zListings(page([posting(), posting({ external_id: 'ats:def', ats_posting_id: '5506141008', company_name: 'Arc', company_slug: 'arc-boat-company' })]));
  assert.deepEqual(listings.map(job => [job.company_name, job.path]), [
    ['Base Power', '/jobs/base-power-company/f1faeca1-0545-44d2-87e3-aa74dc88b083--software-engineer-backend'],
    ['Arc', '/jobs/arc-boat-company/5506141008--software-engineer-backend'],
  ]);
  assert.equal(a16zListings(page([posting({ company_name: '' })])).length, 0, 'postings without a company are dropped');
  assert.throws(() => a16zListings('<html>changed</html>'), /页面结构已改变/);
});

test('A record names the company, links to the ATS posting and keeps the JD', () => {
  const html = `<header>Base Power</header><article class="min-w-0" aria-labelledby="about-role"><div><h2 id="about-role">About the role</h2></div>
    <div class="prose-job"><h2><strong>About Base</strong></h2><p>Base is America&#x2019;s next-generation power company.</p><ul><li>Build Go services</li></ul></div></article><aside>Similar jobs</aside>`;
  const description = a16zDescription(html);
  assert.match(description, /About Base/); assert.match(description, /Build Go services/); assert.doesNotMatch(description, /Similar jobs|About the role/);
  const job = a16zRecord(posting(), description);
  assert.equal(job.company, 'Base Power');
  assert.equal(job.canonicalUrl, 'https://jobs.ashbyhq.com/base-power/f1faeca1-0545-44d2-87e3-aa74dc88b083');
  assert.equal(job.applyUrl, posting().apply_url);
  assert.equal(job.postedAt, '2026-12-09T02:15:41.560Z');
  assert.equal(a16zRecord(posting({ is_internship: true }), description).employmentType, 'Internship');
  assert.equal(a16zDescription('<article>no role section</article>'), '');
});

test('The board URL resolves to the a16z adapter even for sources saved as "auto"', () => {
  assert.deepEqual(normalizeSource('https://jobs.a16z.com/jobs', 'auto').adapter, 'a16z');
});
