import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const port = 3016;
const origin = `http://127.0.0.1:${port}`;
const server = spawn('node_modules/.bin/vite',['preview','--strictPort', '--host', '127.0.0.1', '--port', String(port)], { stdio: 'ignore' });
let browser;
try {
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`${origin}/`)).ok) { ready = true; break; } } catch { /* wait for preview */ }
    await delay(250);
  }
  if (!ready) throw new Error('Production preview failed to start');
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'es-ES' });
  await context.addInitScript(() => localStorage.setItem('ohara-reader.suwayomi-servers.v1', JSON.stringify([{ id: 'suwayomi-ui-fixture', name: 'Fixture Suwayomi', url: 'https://suwayomi.fixture.invalid' }])));
  const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lWQAAAAASUVORK5CYII=', 'base64');
  const browsePayloads = [];
  const actionPayloads = [];
  let transientImageAttempts = 0;
  let pageRead=0,writes=0;
  await context.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/api/suwayomi/auth') return route.fulfill({ json: { connected: true, serverUrl: 'https://suwayomi.fixture.invalid', version: 'fixture' } });
    if (url.pathname === '/api/suwayomi/action') { actionPayloads.push(request.postDataJSON()); return route.fulfill({ json: { ok: true } }); }
    if (url.pathname === '/api/suwayomi/graphql') {
      const query = request.postDataJSON()?.query || '';
      if(query.includes('query History('))return route.fulfill({json:{chapters:{pageInfo:{hasNextPage:false},nodes:[{id:10,name:'Chapter 1',chapterNumber:1,pageCount:4,lastReadAt:String(Math.floor(Date.now()/1000)),lastPageRead:pageRead,manga:{id:8,title:'Fixture Manga',thumbnailUrl:'/cover',sourceId:'5'}}]}}})
      if (query.includes('OharaDiscoverySources')) return route.fulfill({ json: { sources: { totalCount: 1, nodes: [{ id: '5', name: 'Authorised Fixture Source', lang: 'en', supportsLatest: true, iconUrl: '/source-icon' }] } } });
      if (query.includes('OharaSuwayomiLibraryPage')) return route.fulfill({ json: { mangas: { totalCount: 1, pageInfo: { hasNextPage: false }, nodes: [{ id: 8, title: 'Fixture Manga With A Long Title To Check Clamping', sourceId: 5, thumbnailUrl: '/cover', inLibrary: true, unreadCount: 1, lastReadChapter: { id: 11, name: 'Chapter 8', chapterNumber: 8, lastPageRead: 24, pageCount: 60, isRead: false }, author: 'Fixture Creator', source: { id: 5, name: 'Authorised Fixture Source', lang: 'en' } }] } } });
      if (query.includes('OharaCategories') || query.includes('OharaLibraryCategories')) return route.fulfill({ json: { categories: { totalCount: 1, nodes: [{ id: 1, name: 'Reading', isDefaultCategory: false }] } } });
      if (query.includes('OharaDownloadStatus')) return route.fulfill({ json: { downloadStatus: { state: 'STOPPED', queue: [] } } });
      if (query.includes('OharaLibraryUpdateStatus')) return route.fulfill({ json: { libraryUpdateStatus: { jobsInfo: { finishedJobs: 0, isRunning: false, skippedMangasCount: 0, totalJobs: 0 }, categoryUpdates: [], mangaUpdates: [] } } });
      if (query.includes('OharaUserSettings')) return route.fulfill({ json: { userSettings: { updateMangas: true, autoDownloadNewChapters: false, autoDownloadNewChaptersLimit: 0, autoDownloadIgnoreReUploads: false, excludeCompleted: false, excludeEntryWithUnreadChapters: false, excludeNotStarted: false, excludeUnreadChapters: false } } });
      if (query.includes('OharaTrackers')) return route.fulfill({ json: { trackers: { totalCount: 0, nodes: [] } } });
      if (query.includes('OharaSourceFilters')) return route.fulfill({ json: { source: { filters: [{ __typename: 'SelectFilter', name: 'Sort by', values: ['Recent', 'Title'], selectDefault: 0 }] } } });
      return route.fulfill({ json: { aboutServer: { version: 'fixture', name: 'Suwayomi fixture', buildType: 'debug' } } });
    }
    if (url.pathname === '/api/suwayomi/browse') { browsePayloads.push(request.postDataJSON()); return route.fulfill({ json: { fetchSourceManga: { mangas: [{ id: 8, title: 'Fixture Manga', sourceId: 5, thumbnailUrl: '/cover', source: { id: 5, name: 'Authorised Fixture Source', lang: 'en' } }], hasNextPage: false } } }); }
    if (url.pathname === '/api/suwayomi/fetch-manga') return route.fulfill({ json: { fetchMangaAndChapters: { manga: { id: 8, title: 'Fixture Manga', sourceId: 5, thumbnailUrl: '/cover', description: 'Isolated UI fixture', inLibrary: true, source: { id: 5, name: 'Authorised Fixture Source', lang: 'en' } }, chapters: [{id:9,uploadDate:Date.now()-172800000,chapterNumber:99},{id:8,chapterNumber:100},{ id: 10,uploadDate:Date.now()-1000, name: 'Chapter 1', chapterNumber: '1', pageCount: 1, lastPageRead: 0, isRead: false }] } } });
    if (url.pathname === '/api/suwayomi/chapter-pages') return route.fulfill({ json: { fetchChapterPages: { pages: ['/page','/page2','/page3','/page4'], chapter: { id: 10, pageCount: 4 } } } });
    if (url.pathname === '/api/suwayomi/image') {
      if (new URL(request.url()).searchParams.get('path') === '/cover' && transientImageAttempts++ === 0) return route.fulfill({ status: 503, json: { error: 'Temporary image upstream failure' } });
      return route.fulfill({ status: 200, contentType: 'image/png', body: image });
    }
    if (url.pathname === '/api/suwayomi/library') return route.fulfill({ json: { ok: true } });
    if (url.pathname === '/api/suwayomi/progress') {writes++;pageRead=request.postDataJSON().page;return route.fulfill({json:{ok:true}})}
    return route.fulfill({ status: 404, json: { error: `Unexpected fixture route: ${url.pathname}` } });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${origin}/?view=home`);
  await page.locator('.or-library-heading h2').filter({ hasText: /mi biblioteca|my library/i }).waitFor({ timeout: 10000 });
  await page.locator('.or-suwayomi-grid .or-cover-card').first().waitFor({ timeout: 10000 });
  if (browsePayloads.length) throw new Error('Home queried public source catalogs on startup');
  await page.waitForFunction(() => [...document.querySelectorAll('.or-suwayomi-grid img')].some(image => image.naturalWidth > 0), { timeout: 10000 });
  if (transientImageAttempts < 2) throw new Error('Transient cover failure was not retried once');
  for (const label of [/inicio|home/i, /explorar|explore/i, /novedades|updates/i, /descargas|downloads/i]) {
    if (!(await page.locator('.or-mobile-tabs').getByRole('link', { name: label }).count())) throw new Error(`Missing mobile navigation destination: ${label}`);
  }
  const mobileNavTops = await page.locator('.or-mobile-tabs a').evaluateAll(nodes => nodes.map(node => Math.round(node.getBoundingClientRect().top)));
  if (new Set(mobileNavTops).size !== 1 || await page.locator('.or-mobile-tabs a').count() !== 4) throw new Error('Mobile navigation must be four destinations on one row');
  const mobileColumns = await page.locator('.or-suwayomi-grid').evaluate(node => getComputedStyle(node).gridTemplateColumns.split(' ').length);
  if (mobileColumns !== 3) throw new Error('Expected three mobile manga columns, got ' + mobileColumns);
  if (await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)) throw new Error('Mobile layout overflows horizontally');
  page.setDefaultTimeout(8000);
  await page.locator('.or-continue-card').first().click()
  await page.locator('.or-reader-progress-range').waitFor()
  await page.waitForSelector('[data-step="0"] img')
  await page.keyboard.press('ArrowLeft')
  await page.waitForSelector('[data-step="0"] img[alt="Página 2"]')
  await page.keyboard.press('Escape')
  await page.locator('.or-continue-card__progress[aria-valuenow="50"]').waitFor()
  await delay(450)
  if(pageRead!==1||writes!==1)throw Error('Reader exit did not flush exactly once')
  await page.reload()
  await page.locator('.or-continue-card__progress[aria-valuenow="50"]').waitFor()
  await page.locator('.or-header-search').click()
  await page.locator('.source-pick').waitFor()
  await page.locator('.or-cover-card').first().click()
  await page.locator('.chapter-tools>button').first().click()
  await page.getByText('Descargar todos',{exact:true}).waitFor()
  await page.locator('.chapter-tools header button').click()
  await page.getByLabel('Ordenar y filtrar',{exact:true}).click()
  await page.getByText('Más antiguos',{exact:true}).waitFor()
  if(await page.getByText('Descargar todos',{exact:true}).count())throw Error('Two menus open')
  await page.goto(origin+'/?view=updates')
  await page.locator('.today .covers button').waitFor()
  if(!/Cap\. 1$/.test(await page.locator('.today .covers b').innerText()))throw Error('Incorrect date')
  await page.evaluate(()=>{
   const key=Object.keys(localStorage).find(k=>k.startsWith('ohara.today.1:'))
   const saved=JSON.parse(localStorage.getItem(key))
   for(const [id,day] of [[88,1],[89,2],[90,-1]]){
    const time=new Date();time.setDate(time.getDate()-day);time.setHours(12,0,0,0)
    saved.hits.push({time:+time,manga:{id,sourceId:'5',title:String(id)},chapter:{id,chapterNumber:id}})
   }
   localStorage.setItem(key,JSON.stringify(saved))
  })
  await page.reload()
  await page.locator('.today .covers button').waitFor()
  await delay(500)
  if(await page.locator('.today-grid button').count()!==1||!await page.locator('.today-grid').getByText(/Ayer.*88/).count())throw Error('Incorrect two-day window')
  if(browsePayloads.filter(p=>p.kind==='LATEST').length!==1)throw Error('Unexpected refresh '+JSON.stringify(browsePayloads))
  await page.goto(origin+'/settings')
  if(await page.locator('.universal-settings button.st-row').count()!==11||await page.locator('.or-header-more').count())throw Error('Old navigation')
  if(errors.length)throw Error(errors.join(','))
  console.log('Fixture smoke passed')
}finally{await browser?.close();server.kill('SIGTERM')}
