import { test, expect, type Page } from '@playwright/test';
declare global { interface Window { cspViolations?: string[] } }

test('hospital follows today until the user explicitly pins a date', async ({page,request}) => {
  test.setTimeout(90000);
  await request.get('http://127.0.0.1:3025/__test/admin');
  await page.route('**/api/reports/hospital?**',route=>route.fulfill({json:{status:'disabled',message:'Fixture disabled'}}));
  await signIn(page);
  const keepSessionActive=()=>page.evaluate(()=>{
    localStorage.setItem('careops-last-activity',String(Date.now()));
    localStorage.setItem('careops-last-renewal',String(Date.now()));
    window.dispatchEvent(new Event('focus'));
  });
  await page.clock.setFixedTime(new Date('2026-11-25T16:59:58Z'));
  await keepSessionActive();
  await page.goto('/reports/hospital');
  const date=page.getByLabel('Ngày tham chiếu',{exact:true});
  await expect(page.getByRole('combobox',{name:'Thống kê',exact:true})).toHaveValue('day');
  await expect(date).toHaveValue('2026-11-25');
  await page.clock.setFixedTime(new Date('2026-11-25T17:00:02Z'));
  await keepSessionActive();
  await expect(date).toHaveValue('2026-11-26');
  await page.goto('/employees');
  await page.goto('/reports/hospital');
  await expect(date).toHaveValue('2026-11-26');
  await date.fill('2026-11-20');
  await page.clock.setFixedTime(new Date('2026-11-26T17:00:02Z'));
  await keepSessionActive();
  await expect(date).toHaveValue('2026-11-20');
  await page.reload();
  await expect(date).toHaveValue('2026-11-27');
});

test('hospital preserves the original layout while displaying corrected source values', async ({page,request}) => {
  await request.get('http://127.0.0.1:3025/__test/admin');
  let visits=1756;
  await page.route('**/api/reports/hospital?**', route => {
    const period=new URL(route.request().url()).searchParams.get('period');
    return route.fulfill({json:{status:'connected',
      metrics:{visits:1757,admissions:115,discharges:142,currentInpatients:787,bedOccupancy:73.69,revenue:200578543.87},
      ...(period==='day'?{fptSummary:{source:'fpt-dashboard',reportDate:'2026-11-23',visits,emergency:21,inpatients:825,revenue:202411481}}:{}),
      asOf:'2026-11-23T16:17:47',generatedAt:new Date().toISOString(),cacheSeconds:60,
      trend:[],departments:[],breakdown:{routine:1757,emergency:0},unavailable:{},
      cash:{collected:200578543.87,refunded:0,invalid:0},bedSnapshot:{active:977,occupied:720,asOf:'2026-11-23T16:17:47'},
    }});
  });
  await signIn(page);
  await page.goto('/reports/hospital');
  await page.getByRole('combobox',{name:'Thống kê',exact:true}).selectOption('day');
  const cards=page.getByRole('region',{name:'Chỉ số bệnh viện'});
  await expect(cards.getByRole('article')).toHaveCount(6);
  for (const name of ['Lượt khám','Nhập viện','Xuất viện','Đang điều trị','Cấp cứu','Tổng doanh thu']) await expect(cards.getByRole('heading',{name,exact:true})).toBeVisible();
  await expect(cards.getByRole('heading')).toHaveText(['Tổng doanh thu','Lượt khám','Đang điều trị','Cấp cứu','Nhập viện','Xuất viện']);
  const metricTypography = await cards.getByRole('article').filter({has:page.getByRole('heading',{name:'Cấp cứu',exact:true})}).evaluate(article => {
    const title = article.querySelector('h3');
    const value = title?.nextElementSibling?.firstElementChild;
    return { title: title ? parseFloat(getComputedStyle(title).fontSize) : 0, value: value ? parseFloat(getComputedStyle(value).fontSize) : 0 };
  });
  expect(metricTypography.title).toBeGreaterThanOrEqual(13);
  expect(metricTypography.value).toBeGreaterThanOrEqual(30);
  await expect(cards.getByRole('article').filter({has:page.getByRole('heading',{name:'Lượt khám',exact:true})})).toContainText('1.756');
  await expect(cards.getByRole('article').filter({has:page.getByRole('heading',{name:'Đang điều trị',exact:true})})).toContainText('825');
  await expect(cards.getByRole('article').filter({has:page.getByRole('heading',{name:'Cấp cứu',exact:true})})).toContainText('21');
  await expect(page.getByText(/Nguồn FPT|Chi tiết từ HIS|Tổng quan FPT/)).toHaveCount(0);
  await page.getByRole('group',{name:'Biểu đồ hoạt động khoa/phòng',exact:true}).getByRole('button',{name:'Xem biểu đồ chi tiết',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Diễn biến lượt khám',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Cơ cấu lượt khám',exact:true})).toBeVisible();
  await expect(cards.getByRole('article').filter({has:page.getByRole('heading',{name:'Tổng doanh thu',exact:true})})).toContainText('202.411.481');
  visits=1760;
  await expect(cards).toContainText('1.760');
  await page.screenshot({path:'test-results/hospital-fpt-source.png',fullPage:true});
  await page.setViewportSize({width:320,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.setViewportSize({width:1400,height:1000});
  await page.getByRole('combobox',{name:'Thống kê',exact:true}).selectOption('month');
  await expect(cards.getByRole('article').filter({has:page.getByRole('heading',{name:'Cấp cứu',exact:true})})).toContainText('0');
  await expect(cards.getByRole('heading',{name:'Đang điều trị',exact:true})).toBeVisible();
});

test('hospital metrics compare each report period with its previous period', async ({ page, request }) => {
  await request.get('http://127.0.0.1:3025/__test/admin');
  const previousDates: Record<string, string> = { day: '2026-12-09', month: '2026-11-01', year: '2025-01-01' };
  const requestedPeriods = new Set<string>();
  await page.route('**/api/reports/hospital?**', route => {
    const url = new URL(route.request().url());
    const period = url.searchParams.get('period') ?? 'day';
    const reportDate = url.searchParams.get('date') ?? '';
    requestedPeriods.add(`${period}:${reportDate}`);
    const previous = reportDate === previousDates[period];
    return route.fulfill({ json: {
      status: 'connected', revision: `${period}-${reportDate}`,
      metrics: previous
        ? { visits: 10, admissions: 6, discharges: 2, currentInpatients: 12, bedOccupancy: null, revenue: 100 }
        : { visits: 20, admissions: 3, discharges: 5, currentInpatients: 8, bedOccupancy: null, revenue: 200 },
      asOf: `${reportDate}T11:00:00`, generatedAt: new Date().toISOString(), cacheSeconds: 60,
      trend: [], departments: [], breakdown: previous ? { routine: 6, emergency: 4 } : { routine: 17, emergency: 3 }, unavailable: {},
    } });
  });
  await signIn(page);
  await page.clock.setFixedTime(new Date('2026-12-10T03:00:00Z'));
  await page.goto('/reports/hospital');
  const cards = page.getByRole('region', { name: 'Chỉ số bệnh viện' });
  const comparison = (name: string) => cards.getByRole('article').filter({ has: page.getByRole('heading', { name, exact: true }) }).locator('[data-comparison]');
  const visits = comparison('Lượt khám');
  await expect(visits).toHaveAttribute('data-direction', 'up');
  await expect(visits).toHaveAttribute('aria-label', 'Tăng 100% so với hôm qua');
  await expect(visits).toHaveCSS('color', 'rgb(22, 133, 114)');
  await expect(comparison('Cấp cứu')).toHaveAttribute('data-direction', 'down');
  await expect(comparison('Tổng doanh thu')).toHaveAttribute('data-direction', 'up');
  await expect.poll(() => requestedPeriods.has('day:2026-12-09')).toBe(true);

  await page.getByRole('combobox', { name: 'Thống kê', exact: true }).selectOption('month');
  const admissions = comparison('Nhập viện');
  await expect(admissions).toHaveAttribute('data-direction', 'down');
  await expect(admissions).toHaveAttribute('aria-label', 'Giảm 50% so với tháng trước');
  await expect.poll(() => requestedPeriods.has('month:2026-11-01')).toBe(true);

  await page.getByRole('combobox', { name: 'Thống kê', exact: true }).selectOption('year');
  await expect(comparison('Xuất viện')).toHaveAttribute('data-direction', 'up');
  await expect.poll(() => requestedPeriods.has('year:2025-01-01')).toBe(true);
});

test('public welcome introduces CareOps before login and keeps reports protected', async ({page}) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', {level:1})).toContainText('Một nền tảng.');
  await expect(page.locator('.sidebar-panel')).toHaveCount(0);
  await expect(page.getByRole('img', {name:/Minh họa 3D/})).toBeVisible();
  for (const width of [1440,768,390,320]) {
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.getByRole('link',{name:'Đăng nhập hệ thống',exact:true})).toBeVisible();
  }
  await page.setViewportSize({width:1440,height:1000});
  await expect(page.getByRole('link',{name:'Đăng nhập hệ thống',exact:true})).toHaveCount(1);
  await expect(page.getByRole('link',{name:'Đăng nhập hệ thống',exact:true})).toHaveAttribute('href','/login');
  await page.evaluate(() => scrollTo(0,0));
  await page.screenshot({path:'test-results/welcome-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByRole('link',{name:'Đăng nhập hệ thống',exact:true})).toBeInViewport();
  await page.evaluate(() => scrollTo(0,0));
  await page.screenshot({path:'test-results/welcome-mobile.png',fullPage:true});
  await page.getByRole('link',{name:'Đăng nhập hệ thống',exact:true}).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('.captcha-preview img')).toBeVisible();
  await page.goto('/reports/hospital');
  await expect(page).toHaveURL(/\/login$/);
});

test('programs distinguishes read-only HIS reporting from workflow integrations', async ({page, request}) => {
  await request.get('http://127.0.0.1:3025/__test/admin');
  await page.route('**/api/advanced-operations**', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({json: path.endsWith('/capabilities')
      ? {enabled:true, automationExecution:true, integrations:{his:false,sso:false}, hisReporting:{configured:true,readOnly:true}}
      : []});
  });
  await signIn(page);
  await page.goto('/programs');
  await expect(page.getByRole('heading', {name:'Nghiệp vụ chuyên sâu',exact:true})).toBeVisible();
  const integrations = page.locator('.programs-integrations');
  await expect(integrations.locator('summary')).toContainText('HIS báo cáo · Chỉ đọc');
  await integrations.locator('summary').click();
  await expect(integrations).toContainText('HIS báo cáo: Đã cấu hình · Chỉ đọc');
  await expect(integrations).toContainText('HIS nghiệp vụ: Chưa cấu hình');
  await page.setViewportSize({width:390,height:844});
  for (const button of await page.locator('.programs-tabs button').all()) {
    await expect(button).toBeInViewport();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({path:'test-results/programs-mobile.png',fullPage:true});
  await page.setViewportSize({width:1400,height:1000});
  await page.screenshot({path:'test-results/programs-desktop.png',fullPage:true});
});

async function openOtp(page: Page, remember = false) {
  await page.goto('/login');
  await expect(page.locator('.captcha-preview img')).toBeVisible();
  await page.locator('input[type=email]').fill('manager@example.invalid');
  await page.locator('.password-field input').fill('OnlyAFixturePassword-42');
  await page.locator('.password-toggle').click();
  await expect(page.locator('.password-field input')).toHaveAttribute('type', 'text');
  await expect(page.locator('.captcha-preview img')).toBeVisible();
  await page.locator('#login-captcha').fill('222222');
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  if (remember) await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  await expect(page.locator('.otp-digit')).toHaveCount(6);
  await expect(page.locator('.auth-card-subtitle')).toContainText('ma***@example.invalid');
  await expect(page.locator('.auth-card')).not.toContainText('manager@example.invalid');
}

async function signIn(page: Page, remember = false) {
  await openOtp(page, remember);
  await page.locator('input[autocomplete=one-time-code]').fill('123456');
  const responsePromise = page.waitForResponse(response => response.url().endsWith('/api/auth/verify-login-otp') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Xác nhận và đăng nhập' }).click();
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  await expect(page).toHaveURL(/\/checklist$/);
  await expect(page.locator('.sidebar-usercard')).toBeVisible();
}
test.beforeEach(async ({ request }) => { await request.get('http://127.0.0.1:3025/__test/reset'); });

test('hospital report keeps connection settings off the web and supports mobile layout', async ({ page, request }) => {
  await request.get('http://127.0.0.1:3025/__test/admin');
  await page.route('**/api/reports/hospital?**', route => route.fulfill({ json: { status: 'disabled', message: 'Nguồn SQL báo cáo chưa được bật tại backend' } }));
  let sourceRequests = 0;
  await page.route('**/192.168.0.19/**', route => { sourceRequests++; return route.abort(); });
  await signIn(page);
  await page.getByRole('link', { name: 'Báo cáo bệnh viện', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Báo cáo bệnh viện', exact: true })).toBeVisible();
  await expect(page.getByLabel('Chưa có dữ liệu', { exact: true })).toHaveCount(6);
  await expect(page.locator('.sidebar-item[aria-current="page"]')).toHaveCount(1);
  await page.getByRole('combobox', { name: 'Thống kê', exact: true }).selectOption('year');
  await page.getByLabel('Ngày tham chiếu').fill('2026-11-19');
  await page.screenshot({ path: 'test-results/hospital-reports-desktop.png', fullPage: true });
  await expect(page.getByRole('button', { name: /Nguồn dữ liệu/ })).toHaveCount(0);
  await expect(page.locator('form')).toHaveCount(0);
  expect(sourceRequests).toBe(0);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/hospital-reports-mobile.png', fullPage: true });
});

test('collapsed navigation uses the available width and hospital report resets to today when reopened', async ({ page, request }) => {
  test.setTimeout(90000);
  await request.get('http://127.0.0.1:3025/__test/admin');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.route('**/api/reports/hospital?**', route => route.fulfill({ json: { status: 'disabled', message: 'Fixture source disabled' } }));
  await signIn(page);
  await page.getByRole('button', { name: 'Thu gọn menu HuuNghi CareOps', exact: true }).click();
  await expect(page.locator('.sidebar-panel')).toHaveClass(/is-collapsed/);
  const shell = await page.locator('.page-shell').boundingBox();
  const sidebar = await page.locator('.sidebar-panel').boundingBox();
  expect(shell!.width).toBeGreaterThan(1700);
  expect(shell!.x - sidebar!.x - sidebar!.width).toBeLessThanOrEqual(24);
  expect(1920 - shell!.x - shell!.width).toBeLessThanOrEqual(36);
  await page.screenshot({ path: 'test-results/collapsed-workspace-wide.png' });
  await page.goto('/reports/hospital');
  await page.getByRole('combobox', { name: 'Thống kê', exact: true }).selectOption('day');
  await page.getByLabel('Ngày tham chiếu', { exact: true }).fill('2026-11-18');
  const today = await page.evaluate(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()));
  await page.goto('/employees');
  const reportRequests: string[] = [];
  page.on('request', req => { if (req.url().includes('/api/reports/hospital?')) reportRequests.push(req.url()); });
  await page.goto('/reports/hospital');
  await expect(page.getByRole('combobox', { name: 'Thống kê', exact: true })).toHaveValue('day');
  await expect(page.getByLabel('Ngày tham chiếu', { exact: true })).toHaveValue(today);
  await expect.poll(() => reportRequests.length).toBeGreaterThan(0);
  expect(reportRequests.every(url => new URL(url).searchParams.get('period') === 'day' && new URL(url).searchParams.get('date') === today)).toBe(true);
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Thống kê', exact: true })).toHaveValue('day');
  await expect(page.getByLabel('Ngày tham chiếu', { exact: true })).toHaveValue(today);
  await page.getByRole('combobox', { name: 'Thống kê', exact: true }).selectOption('year');
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Thống kê', exact: true })).toHaveValue('day');
  await expect(page.getByLabel('Ngày tham chiếu', { exact: true })).toHaveValue(today);
});

test('hospital report automatically refreshes without blanking the current snapshot', async ({ page, request }) => {
  test.setTimeout(120000);
  await request.get('http://127.0.0.1:3025/__test/admin');
  let visits = 10;
  let clsRequested = 5;
  let clsPerformed = 3;
  let clsWaiting = 2;
  let unavailable = false;
  let requests = 0;
  await page.route('**/api/reports/hospital?**', route => {
    requests++;
    return unavailable ? route.fulfill({ status: 503, json: { message: 'Unavailable' } }) : route.fulfill({ json: {
      status: 'connected', revision: `${visits}-${clsRequested}-${clsPerformed}-${clsWaiting}`, metrics: { visits, admissions: 1, discharges: 0, currentInpatients: 2, bedOccupancy: 60, revenue: 150 },
      bedSnapshot: { active: 100, occupied: 60, asOf: '2026-11-19T10:00:00' }, cash: { collected: 200, refunded: 50, invalid: 0 },
      asOf: '2026-11-19T10:00:00', generatedAt: new Date().toISOString(), cacheSeconds: 60,
      trend: [{ day: '2026-11-18', visits: Math.floor(visits / 2), admissions: 0 }, { day: '2026-11-19', visits: visits - Math.floor(visits / 2), admissions: 1 }], breakdown: { routine: visits, emergency: 0 }, departments: [{ id: 1, name: 'Khoa kiểm thử', visits, admissions: 1, discharges: 0, currentInpatients: 2, revenue: 150 }], unavailable: {},
      cls: { requested: clsRequested, performed: clsPerformed, waiting: clsWaiting, trend: [{ day: '2026-11-19', requested: clsRequested, performed: clsPerformed, waiting: clsWaiting }], byServiceType: [{ name: 'Cận Lâm Sàng', requested: clsRequested }], byServiceGroup: [
        { name: 'Xét nghiệm', requested: clsRequested, performed: clsPerformed, waiting: clsWaiting },
        { name: 'Chẩn đoán hình ảnh', requested: 4, performed: 3, waiting: 1 },
        { name: 'Thăm dò chức năng', requested: 3, performed: 2, waiting: 1 },
        { name: 'Siêu âm', requested: 2, performed: 1, waiting: 1 },
        { name: 'Nội soi', requested: 2, performed: 1, waiting: 1 },
      ] },
    } });
  });
  await signIn(page);
  await page.clock.install();
  await page.goto('/reports/hospital');
  const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Lượt khám', exact: true }) });
  const clinicalGroup = page.getByRole('group', { name: 'Biểu đồ hoạt động khoa/phòng', exact: true });
  const serviceCharts = page.getByRole('group', { name: 'Biểu đồ dịch vụ CLS', exact: true });
  await expect(clinicalGroup).toHaveAttribute('data-expanded', 'true');
  await expect(serviceCharts).toHaveAttribute('data-expanded', 'true');
  await expect(clinicalGroup.getByRole('region')).toHaveCount(2);
  await expect(clinicalGroup.getByRole('region', { name: 'Diễn biến lượt khám', exact: true })).toHaveCount(0);
  await clinicalGroup.getByRole('button', { name: 'Xem biểu đồ chi tiết', exact: true }).click();
  await expect(serviceCharts.getByRole('region')).toHaveCount(1);
  await expect(serviceCharts.getByRole('region', { name: 'Tình hình CLS', exact: true })).toHaveCount(0);
  await serviceCharts.getByRole('button', { name: 'Xem biểu đồ chi tiết', exact: true }).click();
  const clsCards = page.getByRole('region', { name: 'Tình hình CLS', exact: true });
  await expect(clsCards).toHaveAttribute('data-expanded', 'false');
  await expect(card.getByText('10', { exact: true })).toBeVisible();
  await expect(clsCards.locator('strong').first()).toContainText('5');
  await expect(page.getByRole('list', { name: 'Số lượt chỉ định theo nhóm dịch vụ' }).getByRole('listitem')).toHaveCount(5);
  await expect(page.locator('#activity-board-heading')).toHaveText('Dịch vụ & khoa/phòng');
  await expect(clinicalGroup.getByRole('region')).toHaveCount(7);
  await expect(serviceCharts.getByRole('region')).toHaveCount(5);
  await expect(page.getByRole('region', { name: 'Dịch vụ & khoa/phòng', exact: true }).getByRole('heading', { name: /^(Hoạt động theo khoa\/phòng|Nhóm dịch vụ CLS)$/ })).toHaveText(['Hoạt động theo khoa/phòng', 'Nhóm dịch vụ CLS']);
  await expect(page.getByRole('img', { name: 'Biểu đồ chỉ định CLS theo ngày' })).toBeVisible();
  await expect(page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Cấp cứu', exact: true }) }).getByText('0', { exact: true })).toBeVisible();
  await expect(page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Tổng doanh thu', exact: true }) }).getByText('150', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Chưa có dữ liệu', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Chỉ số cận lâm sàng', { exact: true })).toHaveCount(0);
  await clsCards.getByRole('button', { name: 'Thu gọn tình hình CLS', exact: true }).click();
  const board = page.getByRole('region', { name: 'Dịch vụ & khoa/phòng', exact: true });
  await expect(board.getByRole('region', { name: 'Theo dõi nhóm dịch vụ CLS', exact: true })).toBeVisible();
  await expect(board.getByRole('region', { name: 'Theo dõi hoạt động khoa/phòng', exact: true })).toBeVisible();
  await board.getByRole('button', { name: 'Chạy danh sách', exact: true }).click();
  await expect(board.getByRole('button', { name: 'Dừng chạy', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await board.getByRole('button', { name: 'Dừng chạy', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  const serviceFeed = page.getByLabel('Danh sách Nhóm dịch vụ CLS', { exact: true });
  await serviceFeed.scrollIntoViewIfNeeded();
  await board.getByRole('button', { name: 'Chạy danh sách', exact: true }).click();
  await serviceFeed.scrollIntoViewIfNeeded();
  await expect(serviceFeed).toBeInViewport();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(100);
  await page.clock.runFor(500);
  await expect.poll(() => serviceFeed.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  const movingTop = await serviceFeed.evaluate(element => element.scrollTop);
  await page.clock.runFor(500);
  await expect.poll(() => serviceFeed.evaluate(element => element.scrollTop)).toBeGreaterThan(movingTop);
  await serviceFeed.hover();
  const pausedTop = await serviceFeed.evaluate(element => element.scrollTop);
  await page.clock.runFor(4600);
  expect(await serviceFeed.evaluate(element => element.scrollTop)).toBe(pausedTop);
  await board.getByRole('button', { name: 'Dừng chạy', exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await board.getByRole('heading', { name: 'Dịch vụ & khoa/phòng', exact: true }).scrollIntoViewIfNeeded();
  const departmentBounds = await board.getByRole('region', { name: 'Theo dõi hoạt động khoa/phòng', exact: true }).boundingBox();
  const serviceBounds = await board.getByRole('region', { name: 'Theo dõi nhóm dịch vụ CLS', exact: true }).boundingBox();
  expect(departmentBounds!.x).toBeLessThan(serviceBounds!.x);
  const clinicalBounds = await clinicalGroup.boundingBox();
  const clsBounds = await serviceCharts.boundingBox();
  expect(departmentBounds!.height).toBeLessThan(400);
  expect(serviceBounds!.height).toBeLessThan(300);
  expect(departmentBounds!.x).toBeLessThan(clinicalBounds!.x);
  expect(departmentBounds!.width).toBeGreaterThan(clinicalBounds!.width);
  expect(Math.abs(departmentBounds!.y - clinicalBounds!.y)).toBeLessThan(3);
  expect(clsBounds!.x).toBeLessThan(serviceBounds!.x);
  expect(serviceBounds!.width).toBeGreaterThan(clsBounds!.width);
  expect(serviceBounds!.y).toBeGreaterThan(departmentBounds!.y);
  expect(Math.abs(clsBounds!.y - serviceBounds!.y)).toBeLessThan(3);
  await clinicalGroup.getByRole('button', { name: 'Ẩn biểu đồ chi tiết', exact: true }).click();
  await serviceCharts.getByRole('button', { name: 'Ẩn biểu đồ chi tiết', exact: true }).click();
  const compactDepartmentBounds = await board.getByRole('region', { name: 'Theo dõi hoạt động khoa/phòng', exact: true }).boundingBox();
  const compactServiceBounds = await board.getByRole('region', { name: 'Theo dõi nhóm dịch vụ CLS', exact: true }).boundingBox();
  const compactClinicalBounds = await clinicalGroup.boundingBox();
  expect(compactClinicalBounds!.height).toBeLessThan(400);
  expect(compactServiceBounds!.y - compactDepartmentBounds!.y).toBeLessThan(400);
  expect(Math.abs(compactDepartmentBounds!.width - departmentBounds!.width)).toBeLessThan(3);
  expect(Math.abs(compactServiceBounds!.width - serviceBounds!.width)).toBeLessThan(3);
  const departmentTableFontSize = await board.getByRole('region', { name: 'Theo dõi hoạt động khoa/phòng', exact: true }).locator('table').evaluate(table => getComputedStyle(table).fontSize);
  const serviceFeedFontSize = await board.getByRole('region', { name: 'Theo dõi nhóm dịch vụ CLS', exact: true }).locator('strong').first().evaluate(text => getComputedStyle(text).fontSize);
  expect(Number.parseFloat(departmentTableFontSize)).toBeGreaterThanOrEqual(14);
  expect(Number.parseFloat(serviceFeedFontSize)).toBeGreaterThanOrEqual(15);
  await page.screenshot({ path: 'test-results/hospital-live-board-desktop.png' });
  await clinicalGroup.getByRole('button', { name: 'Xem biểu đồ chi tiết', exact: true }).click();
  await serviceCharts.getByRole('button', { name: 'Xem biểu đồ chi tiết', exact: true }).click();
  const pharmacyCard = serviceCharts.getByRole('region', { name: 'Tình hình phát thuốc', exact: true });
  const clsDetailBounds = await clsCards.boundingBox();
  const pharmacyBounds = await pharmacyCard.boundingBox();
  expect(clsDetailBounds!.x).toBeLessThan(pharmacyBounds!.x);
  expect(Math.abs(clsDetailBounds!.y - pharmacyBounds!.y)).toBeLessThan(3);
  expect(clsDetailBounds!.width).toBeGreaterThan(pharmacyBounds!.width);
  const clinicalDetailCards = [
    page.getByRole('region', { name: 'Diễn biến lượt khám', exact: true }),
    page.getByRole('region', { name: 'Nhập viện theo ngày', exact: true }),
    page.getByRole('region', { name: 'Đang điều trị theo khoa', exact: true }),
    page.getByRole('region', { name: 'Xuất viện theo khoa', exact: true }),
    page.getByRole('region', { name: 'Cơ cấu lượt khám', exact: true }),
    page.getByRole('region', { name: 'Sử dụng giường bệnh', exact: true }),
    page.getByRole('region', { name: 'Doanh thu và hoàn trả', exact: true }),
  ];
  const clinicalDetailBounds = await Promise.all(clinicalDetailCards.map(card => card.boundingBox()));
  expect(clinicalDetailBounds.slice(0, 4).every(bounds => Math.abs(bounds!.y - clinicalDetailBounds[0]!.y) < 3)).toBe(true);
  expect(clinicalDetailBounds.slice(4).every(bounds => Math.abs(bounds!.y - clinicalDetailBounds[4]!.y) < 3)).toBe(true);
  expect(clinicalDetailBounds[0]!.x).toBeLessThan(clinicalDetailBounds[1]!.x);
  expect(clinicalDetailBounds[1]!.x).toBeLessThan(clinicalDetailBounds[2]!.x);
  expect(clinicalDetailBounds[2]!.x).toBeLessThan(clinicalDetailBounds[3]!.x);
  expect(clinicalDetailBounds[4]!.x).toBeLessThan(clinicalDetailBounds[5]!.x);
  expect(clinicalDetailBounds[5]!.x).toBeLessThan(clinicalDetailBounds[6]!.x);
  expect(clinicalDetailBounds[4]!.y).toBeGreaterThan(clinicalDetailBounds[0]!.y);
  const bedChart = page.getByRole('region', { name: 'Sử dụng giường bệnh', exact: true });
  await expect(bedChart.getByRole('img', { name: 'giường đang dùng: 60%', exact: true })).toBeVisible();
  await bedChart.getByRole('button', { name: 'Thu gọn biểu đồ Sử dụng giường bệnh', exact: true }).click();
  await expect(bedChart.getByRole('img', { name: 'giường đang dùng: 60%', exact: true })).toBeHidden();
  await bedChart.getByRole('button', { name: 'Mở rộng biểu đồ Sử dụng giường bệnh', exact: true }).click();
  await expect(bedChart.getByRole('img', { name: 'giường đang dùng: 60%', exact: true })).toBeVisible();
  await bedChart.getByRole('button', { name: 'Thu gọn biểu đồ Sử dụng giường bệnh', exact: true }).click();
  const revenueChart = page.getByRole('region', { name: 'Doanh thu và hoàn trả', exact: true });
  await expect(revenueChart.getByText('150', { exact: true }).first()).toBeVisible();
  await revenueChart.getByRole('button', { name: 'Thu gọn biểu đồ Doanh thu và hoàn trả', exact: true }).click();
  await expect(revenueChart.getByText('150', { exact: true }).first()).toBeHidden();
  await revenueChart.getByRole('button', { name: 'Mở rộng biểu đồ Doanh thu và hoàn trả', exact: true }).click();
  await expect(revenueChart.getByText('150', { exact: true }).first()).toBeVisible();
  await revenueChart.getByRole('button', { name: 'Thu gọn biểu đồ Doanh thu và hoàn trả', exact: true }).click();
  const clsChart = clsCards;
  await clsChart.getByRole('button', { name: 'Thu gọn tình hình CLS', exact: true }).click();
  await expect(clsChart.locator('div[hidden]')).toHaveCount(1);
  await clsChart.getByRole('button', { name: 'Mở rộng tình hình CLS', exact: true }).click();
  await expect(clsChart.locator('div[hidden]')).toHaveCount(0);
  await clsChart.getByRole('button', { name: 'Thu gọn tình hình CLS', exact: true }).click();
  for (const width of [390, 768, 1400]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByRole('region', { name: 'Diễn biến lượt khám', exact: true }).scrollIntoViewIfNeeded();
  const compactChartBounds = await clinicalGroup.boundingBox();
  expect(compactChartBounds!.height).toBeLessThan(800);
  await page.screenshot({ path: 'test-results/hospital-chart-grid-desktop.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('region', { name: 'Sử dụng giường bệnh', exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/hospital-chart-grid-mobile.png' });
  await page.setViewportSize({ width: 1400, height: 1000 });
  await clsCards.getByRole('button', { name: 'Mở rộng tình hình CLS', exact: true }).click();
  visits = 20; clsRequested = 15; clsPerformed = 12; clsWaiting = 3;
  await page.clock.runFor(5100);
  await expect(card.getByText('20', { exact: true })).toBeVisible();
  await expect(clsCards.locator('strong').first()).toContainText('15');
  await expect(page.getByRole('region', { name: 'CLS đã thực hiện', exact: true }).locator('strong').first()).toContainText('12');
  await expect(page.getByRole('region', { name: 'CLS chờ kết quả', exact: true }).locator('strong').first()).toContainText('3');
  unavailable = true;
  await page.clock.runFor(5100);
  await expect(page.locator('p[role="status"]')).toContainText('Chưa cập nhật được số liệu mới');
  await expect(card.getByText('20', { exact: true })).toBeVisible();
  unavailable = false; visits = 30; clsRequested = 25; clsPerformed = 20; clsWaiting = 5;
  await page.clock.runFor(5100);
  await expect(card.getByText('30', { exact: true })).toBeVisible();
  await expect(clsCards.locator('strong').first()).toContainText('25');
  await expect(page.getByRole('region', { name: 'CLS đã thực hiện', exact: true }).locator('strong').first()).toContainText('20');
  await expect(page.getByRole('region', { name: 'CLS chờ kết quả', exact: true }).locator('strong').first()).toContainText('5');
  await expect(page.locator('p[role="status"]')).toHaveCount(0);
  await page.goto('/employees');
  const before = requests;
  await page.clock.runFor(61000);
  expect(requests).toBe(before);
});

test('hospital long lists return to a bounded scrolling frame after expand and collapse', async ({ page, request }) => {
  await request.get('http://127.0.0.1:3025/__test/admin');
  await page.route('**/api/reports/hospital?**', route => route.fulfill({ json: {
    status: 'connected', metrics: { visits: 80, admissions: 0, discharges: 0, currentInpatients: 0, bedOccupancy: null, revenue: null }, trend: [], breakdown: { routine: 80, emergency: 0 }, unavailable: {}, asOf: '2026-11-19T10:00:00', generatedAt: new Date().toISOString(),
    departments: Array.from({ length: 83 }, (_, id) => ({ id, name: `Khoa ${id + 1}`, visits: 1, admissions: 0, discharges: 0, currentInpatients: 0, revenue: 0 })),
    cls: { requested: 12, performed: 0, waiting: 12, trend: [], byServiceType: [], byServiceGroup: Array.from({ length: 12 }, (_, id) => ({ name: `Dịch vụ ${id + 1}`, requested: 1, performed: 0, waiting: 1 })) },
  } }));
  await signIn(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/reports/hospital');
  const board = page.getByRole('region', { name: 'Dịch vụ & khoa/phòng', exact: true });
  await expect(board.getByRole('region', { name: 'Theo dõi hoạt động khoa/phòng', exact: true })).toBeVisible();
  await expect(board.getByRole('button', { name: 'Dừng chạy', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(board.getByRole('list', { name: 'Số lượt chỉ định theo nhóm dịch vụ', exact: true }).getByRole('listitem')).toHaveCount(12);
  const initialBoardHeight = await board.evaluate(el => el.clientHeight);
  for (const [regionName, listName] of [
    ['Theo dõi hoạt động khoa/phòng', 'Danh sách Hoạt động theo khoa/phòng'],
    ['Theo dõi nhóm dịch vụ CLS', 'Danh sách Nhóm dịch vụ CLS'],
  ]) {
    const region = page.getByRole('region', { name: regionName, exact: true });
    const list = page.getByLabel(listName, { exact: true });
    await expect(list).toHaveAttribute('data-expanded', 'false');
    await list.scrollIntoViewIfNeeded();
    await page.mouse.move(0, 0);
    await expect.poll(() => list.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    await list.evaluate(el => { el.scrollTop = 0; });
    const initialHeight = await list.evaluate(el => el.clientHeight);
    expect(initialHeight).toBeLessThanOrEqual(300);
    expect(await list.evaluate(el => el.scrollHeight)).toBeGreaterThan(initialHeight);
    await region.getByRole('button', { name: 'Xem tất cả', exact: true }).click();
    await expect(list).toHaveAttribute('data-expanded', 'true');
    expect(await list.evaluate(el => el.clientHeight)).toBeGreaterThan(initialHeight * 2);
    await region.getByRole('button', { name: 'Thu gọn', exact: true }).click();
    await expect(list).toHaveAttribute('data-expanded', 'false');
    await expect.poll(() => list.evaluate(el => el.clientHeight)).toBe(initialHeight);
    await expect.poll(() => board.evaluate(el => el.clientHeight)).toBe(initialBoardHeight);
    await expect(region.getByRole('button', { name: 'Xem tất cả', exact: true })).toBeVisible();
  }
});

test('hospital annual report waits for its background job and displays results without reloading', async ({ page, request }) => {
  await request.get('http://127.0.0.1:3025/__test/admin');
  let ready = false;
  await page.route('**/api/reports/hospital?**', route => route.fulfill({ json: ready ? {
    status: 'connected', metrics: { visits: 123, admissions: 0, discharges: 0, currentInpatients: 0, bedOccupancy: null, revenue: null }, trend: [], departments: [], breakdown: { routine: 123, emergency: 0 }, unavailable: {}, asOf: '2026-11-19T10:00:00', generatedAt: new Date().toISOString(),
  } : { status: 'loading', message: 'Đang tổng hợp báo cáo năm từ HIS' } }));
  await signIn(page);
  await page.clock.install();
  await page.goto('/reports/hospital');
  await page.getByRole('combobox', { name: 'Thống kê', exact: true }).selectOption('year');
  await expect(page.getByRole('status')).toContainText('Đang tổng hợp báo cáo năm');
  await expect(page.locator('p[role="alert"]')).toHaveCount(0);
  ready = true;
  await page.clock.runFor(1100);
  await expect(page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Lượt khám', exact: true }) }).getByText('123', { exact: true })).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);
});

test('hospital daily report waits without a false stale snapshot and displays results automatically', async ({ page, request }) => {
  await request.get('http://127.0.0.1:3025/__test/admin');
  let ready = false;
  await page.route('**/api/reports/hospital?**', route => route.fulfill({ json: ready ? {
    status: 'connected', metrics: { visits: 123, admissions: 0, discharges: 0, currentInpatients: 0, bedOccupancy: null, revenue: null }, trend: [], departments: [], breakdown: { routine: 123, emergency: 0 }, unavailable: {}, asOf: '2026-11-19T10:00:00', generatedAt: new Date().toISOString(),
  } : { status: 'loading', message: 'Đang tổng hợp báo cáo ngày từ HIS' } }));
  await signIn(page);
  await page.clock.install();
  await page.goto('/reports/hospital');
  await page.getByRole('combobox', { name: 'Thống kê', exact: true }).selectOption('day');
  await expect(page.getByRole('status')).toContainText('Đang tổng hợp báo cáo ngày');
  await expect(page.locator('p[role="alert"]')).toHaveCount(0);
  await expect(page.getByText('Đang hiển thị bản trước', { exact: true })).toHaveCount(0);
  ready = true;
  await page.clock.runFor(1100);
  await expect(page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Lượt khám', exact: true }) }).getByText('123', { exact: true })).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);
});

test('hospital live report renders a changed snapshot as soon as the waiting response arrives', async ({ page, request }) => {
  await request.get('http://127.0.0.1:3025/__test/admin');
  let visits = 10;
  let revision = 'a'.repeat(64);
  let deliver: (() => void) | undefined;
  const snapshot = () => ({ status: 'connected', revision, metrics: { visits, admissions: 0, discharges: 0, currentInpatients: 0, bedOccupancy: null, revenue: null }, trend: [], departments: [], breakdown: { routine: visits, emergency: 0 }, unavailable: {}, asOf: '2026-11-19T10:00:00', generatedAt: new Date().toISOString() });
  await page.route('**/api/reports/hospital?**', async route => {
    if (new URL(route.request().url()).searchParams.has('since')) {
      await new Promise<void>(resolve => { deliver = resolve; });
    }
    await route.fulfill({ json: snapshot() }).catch(() => undefined);
  });
  await signIn(page);
  await page.goto('/reports/hospital');
  const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Lượt khám', exact: true }) });
  await expect(card.getByText('10', { exact: true })).toBeVisible();
  await expect.poll(() => typeof deliver).toBe('function');
  visits = 20; revision = 'b'.repeat(64);
  deliver!();
  await expect(card.getByText('20', { exact: true })).toBeVisible({ timeout: 2000 });
  await expect(page.getByText('Tự cập nhật', { exact: true })).toBeVisible();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('hospital SQL report renders aggregates, changes periods and labels stale data on failure', async ({ page, request }) => {
  await page.addInitScript(() => {
    window.cspViolations = [];
    document.addEventListener('securitypolicyviolation', event => {
      window.cspViolations!.push(`${event.effectiveDirective}: ${event.blockedURI}`);
    });
  });
  await request.get('http://127.0.0.1:3025/__test/admin');
  let unavailable = false;
  await page.route('**/api/reports/hospital?**', route => {
    if (unavailable) return route.fulfill({ status: 503, json: { message: 'Không lấy được số liệu SQL' } });
    const period = new URL(route.request().url()).searchParams.get('period');
    const visits = period === 'year' ? 456 : 123;
    return route.fulfill({ json: { status: 'connected', metrics: { visits, admissions: 9, discharges: 4, currentInpatients: 40, bedOccupancy: null, revenue: null }, asOf: '2026-11-19T10:00:00', generatedAt: new Date().toISOString(), cacheSeconds: 60, trend: [{ day: '2026-11-18', visits: 10, admissions: 2 }, { day: '2026-11-19', visits: visits - 10, admissions: 7 }], breakdown: { routine: visits - 3, emergency: 3 }, departments: [{ id: 1, name: 'Khoa kiểm thử', visits, admissions: 9, discharges: 4, currentInpatients: 40, revenue: null }], unavailable: { bedOccupancy: 'Chưa thống nhất', revenue: 'Chưa thống nhất' }, cls: { requested: 14, performed: 12, waiting: 2, trend: [{ day: '2026-11-18', requested: 6, performed: 5, waiting: 1 }, { day: '2026-11-19', requested: 8, performed: 7, waiting: 1 }], byServiceType: [{ name: 'Cận Lâm Sàng', requested: 10 }, { name: 'Thăm dò chức năng', requested: 4 }], byServiceGroup: [{ name: 'Xét nghiệm', requested: 10, performed: 8, waiting: 2 }] } } });
  });
  await signIn(page);
  await page.goto('/reports/hospital');
  await expect(page.getByRole('heading', { name: 'Báo cáo bệnh viện', exact: true })).toBeVisible();
  const cspBaseline = await page.evaluate(() => window.cspViolations?.length ?? 0);
  const reportScroller = page.locator('.dashboard-main');
  await expect(reportScroller).toHaveCSS('overflow-y', 'auto');
  const clinicalCharts = page.getByRole('group', { name: 'Biểu đồ hoạt động khoa/phòng', exact: true });
  await expect(clinicalCharts).toHaveAttribute('data-expanded', 'true');
  await expect(clinicalCharts.getByRole('region')).toHaveCount(2);
  await expect.poll(() => reportScroller.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
  const visitsCard = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Lượt khám', exact: true }) });
  await expect(visitsCard.getByText('123', { exact: true })).toBeVisible();
  const visitsChart = page.getByRole('region', { name: 'Diễn biến lượt khám', exact: true });
  await expect(visitsChart).toHaveCount(0);
  await clinicalCharts.getByRole('button', { name: 'Xem biểu đồ chi tiết', exact: true }).click();
  const expandedVisitsChart = page.getByRole('region', { name: 'Diễn biến lượt khám', exact: true });
  await expect(expandedVisitsChart).toHaveAttribute('data-expanded', 'false');
  await expect(page.getByRole('img', { name: 'Biểu đồ lượt khám theo ngày' })).toBeVisible();
  await expandedVisitsChart.getByRole('button', { name: 'Thu gọn biểu đồ Diễn biến lượt khám', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Biểu đồ lượt khám theo ngày' })).toBeHidden();
  await expandedVisitsChart.getByRole('button', { name: 'Mở rộng biểu đồ Diễn biến lượt khám', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Biểu đồ lượt khám theo ngày' })).toBeVisible();
  await clinicalCharts.getByRole('button', { name: 'Thu gọn Biểu đồ hoạt động khoa/phòng', exact: true }).click();
  await expect(reportScroller).toHaveCSS('overflow-y', 'auto');
  await expect(page.getByRole('heading', { name: 'Dịch vụ & khoa/phòng' })).toBeVisible();
  const serviceCharts = page.getByRole('group', { name: 'Biểu đồ dịch vụ CLS', exact: true });
  await expect(serviceCharts).toHaveAttribute('data-expanded', 'true');
  await expect(serviceCharts.getByRole('region')).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Tình hình CLS', exact: true })).toHaveCount(0);
  await serviceCharts.getByRole('button', { name: 'Xem biểu đồ chi tiết', exact: true }).click();
  const clsChart = page.getByRole('region', { name: 'Tình hình CLS', exact: true });
  await expect(clsChart).toHaveAttribute('data-expanded', 'false');
  await expect(clsChart.locator('div[hidden]')).toHaveCount(0);
  await clsChart.getByRole('button', { name: 'Thu gọn tình hình CLS', exact: true }).click();
  await expect(clsChart.locator('div[hidden]')).toHaveCount(1);
  await clsChart.getByRole('button', { name: 'Mở rộng tình hình CLS', exact: true }).click();
  await expect(clsChart.locator('div[hidden]')).toHaveCount(0);
  await expect(clsChart.locator('strong').first()).toContainText('14');
  await clsChart.getByRole('button', { name: 'Thu gọn tình hình CLS', exact: true }).click();
  await serviceCharts.getByRole('button', { name: 'Thu gọn Biểu đồ dịch vụ CLS', exact: true }).click();
  await expect(reportScroller).toHaveCSS('overflow-y', 'auto');
  await expect(page.getByRole('rowheader', { name: 'Khoa kiểm thử', exact: true })).toBeVisible();
  await expect(page.getByLabel('Chưa có dữ liệu', { exact: true })).toHaveCount(1);
  await page.getByRole('combobox', { name: 'Thống kê', exact: true }).selectOption('year');
  await expect(visitsCard.getByText('456', { exact: true })).toBeVisible();
  unavailable = true;
  await page.getByRole('button', { name: /Tải lại/ }).click();
  await expect(page.locator('p[role="status"]').filter({ hasText: 'Chưa cập nhật được số liệu mới' })).toBeVisible();
  await expect(visitsCard.getByText('456', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Chưa có dữ liệu', { exact: true })).toHaveCount(1);
  unavailable = false;
  await page.getByRole('button', { name: /Tải lại/ }).click();
  await expect(visitsCard.getByText('456', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.evaluate(() => window.cspViolations?.length ?? 0)).toBe(cspBaseline);
  // Check application behavior before collecting visual artifacts.
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.screenshot({ path: 'test-results/hospital-live-aggregates-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'test-results/hospital-live-aggregates-mobile.png', fullPage: true });
});

test('surface and button motion responds to interaction and respects reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openOtp(page);
  const orbit = page.locator('.otp-security-mark');
  await expect(orbit).toBeVisible();
  expect(await orbit.evaluate(element => getComputedStyle(element, '::before').animationName)).toBe('otp-orbit');
  await page.locator('input[autocomplete=one-time-code]').fill('123456');
  await page.locator('.auth-primary').click();
  await expect(page).toHaveURL(/\/checklist$/);
  const card = page.locator('.stat-card').first();
  await card.hover();
  await expect(card).toHaveClass(/surface-active/);
  await expect.poll(() => card.evaluate(element => getComputedStyle(element).transform)).not.toBe('none');
  const action = page.locator('.topbar .primary-action').first();
  await action.hover();
  await expect.poll(() => action.evaluate(element => getComputedStyle(element).transform)).not.toBe('none');
  await page.screenshot({ path: 'test-results/qa-motion-dashboard.png', fullPage: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await card.hover();
  await expect(card).not.toHaveClass(/surface-active/);
  await expect.poll(() => card.evaluate(element => getComputedStyle(element).transform)).toBe('none');
  await action.hover();
  await expect.poll(() => action.evaluate(element => getComputedStyle(element).transform)).toBe('none');
});

test('custom report designer saves column order, previews data and creates a disabled delivery schedule',async({page,request})=>{
 await request.get('http://127.0.0.1:3025/__test/admin');let saved:any=null;const schedules:any[]=[];const columnLabels={title:'Công việc',assignee:'Người thực hiện',department:'Khoa/phòng',dueDate:'Hạn thực hiện',progress:'Tiến độ (%)',status:'Trạng thái'};
 await page.route('**/api/reports/builder/**',route=>{const path=new URL(route.request().url()).pathname,method=route.request().method();if(path.endsWith('/capabilities'))return route.fulfill({json:{enabled:true}});if(path.endsWith('/templates')&&method==='POST'){saved={...route.request().postDataJSON(),id:1,version:1,active:true};return route.fulfill({json:{id:1}});}if(path.endsWith('/templates'))return route.fulfill({json:{items:saved?[saved]:[],columns:columnLabels}});if(path.endsWith('/schedules')&&method==='POST'){const body=route.request().postDataJSON();expect(body.active).toBe(false);schedules.push({...body,id:1,version:1,title:saved.title,nextRun:'2026-12-01T07:00:00'});return route.fulfill({json:{id:1}});}if(path.endsWith('/schedules'))return route.fulfill({json:{items:schedules,people:[{id:1,name:'Admin fixture'}],jobs:[],deliveryEnabled:true}});if(path.endsWith('/preview'))return route.fulfill({json:{columns:saved.config.columns.map((key:string)=>({key,label:columnLabels[key as keyof typeof columnLabels]})),rows:[{title:'Scoped report fixture',assignee:'Staff fixture',department:'A',dueDate:'2026-11-05',progress:50,status:'doing'}],total:1,page:1,pageSize:100,bounds:{start:'2026-11-01',end:'2026-11-30'}}});return route.fulfill({status:404,json:{message:'Unexpected fixture route'}});});
 await signIn(page);await page.goto('/reports/templates');await page.getByLabel('Tên mẫu',{exact:true}).fill('Mẫu báo cáo tháng');await page.getByRole('button',{name:'Đưa Công việc xuống',exact:true}).click();await page.getByRole('button',{name:'Lưu mẫu báo cáo',exact:true}).click();await expect(page.getByRole('status')).toContainText('Đã lưu mẫu');expect(saved.config.columns[0]).toBe('assignee');await page.getByRole('button',{name:'Xem trước',exact:true}).click();await expect(page.getByRole('cell',{name:'Scoped report fixture',exact:true})).toBeVisible();await page.getByRole('checkbox',{name:'Admin fixture',exact:true}).check();await page.getByRole('button',{name:'Tạo lịch gửi',exact:true}).click();await expect(page.getByRole('status')).toContainText('trạng thái tắt');await expect(page.getByRole('button',{name:'Kiểm tra & bật lịch',exact:true})).toBeVisible();
});

test('backup operations queues a confirmed verification without replacing live data',async({page,request})=>{
 await request.get('http://127.0.0.1:3025/__test/admin');let requested=false;const id='6e3b96c3-09c5-4f5f-86f8-492967ddc0d1';await page.route('**/api/operations/backups**',route=>{const path=new URL(route.request().url()).pathname;if(path.endsWith('/capabilities'))return route.fulfill({json:{enabled:true,workerConfigured:true}});if(path.endsWith('/verify')){requested=true;return route.fulfill({json:{id:'fixture-verify',state:'queued'}});}return route.fulfill({json:{policy:{enabled:false,hourVN:2,retentionDays:30,nextRun:'2026-11-06T19:00:00Z'},jobs:[{id,kind:'backup',state:'completed',summary:{tables:3,rows:32,files:1,archiveBytes:1000,verified:true}}]}});});await signIn(page);await page.goto('/settings/operations');await page.getByRole('button',{name:'Kiểm tra khôi phục lại',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Kiểm tra khôi phục bản sao',exact:true});await expect(dialog).toContainText('Không thay cơ sở dữ liệu đang sử dụng');await dialog.getByRole('button',{name:'Xác nhận',exact:true}).click();await expect(page.getByRole('status')).toContainText('Đã ghi nhận yêu cầu');expect(requested).toBe(true);
});

test('global search uses the server scope and opens the matching task detail',async({page,request})=>{
  await request.get('http://127.0.0.1:3025/__test/edit');
  await page.route('**/api/work/search?*',route=>{expect(new URL(route.request().url()).searchParams.get('q')).toBe('Kiểm tra');return route.fulfill({json:{query:'Kiểm tra',page:1,limit:8,groups:[{type:'tasks',total:1,items:[{id:902,title:'Kiểm tra trong khoa',subtitle:'Nhân viên thử nghiệm',href:'/workflow/tasks/902'}]}]}});});
  await signIn(page);const search=page.getByRole('combobox',{name:'Tìm công việc, nhân sự, khoa phòng'});await search.fill('Kiểm tra');await page.getByRole('option',{name:'Kiểm tra trong khoa Công việc · Nhân viên thử nghiệm'}).click();await expect(page).toHaveURL(/\/workflow\/tasks\/902$/);await expect(page.getByRole('heading',{name:'Công việc cập nhật tiến độ',exact:true})).toBeVisible();
});

test('account session management confirms and revokes a different device',async({page})=>{
  let items=[{id:'old-session',current:false,remembered:true,sameDeviceAsCurrent:false,createdAt:new Date().toISOString(),lastActiveAt:new Date().toISOString(),expiresAt:new Date(Date.now()+600000).toISOString()},{id:'current-session',current:true,remembered:true,sameDeviceAsCurrent:true,createdAt:new Date().toISOString(),lastActiveAt:new Date().toISOString(),expiresAt:new Date(Date.now()+600000).toISOString()}];
  await page.route('**/api/auth/sessions**',route=>{const path=new URL(route.request().url()).pathname;if(path.endsWith('/capabilities'))return route.fulfill({json:{enabled:true}});if(path.endsWith('/revoke')){items=items.filter(item=>item.id!=='old-session');return route.fulfill({json:{revoked:true}});}return route.fulfill({json:{items}});});
  await signIn(page);await page.goto('/account');await page.getByRole('button',{name:'Kết thúc phiên này',exact:true}).click();await page.getByRole('dialog',{name:'Kết thúc phiên từ xa'}).getByRole('button',{name:'Xác nhận kết thúc phiên',exact:true}).click();await expect(page.getByText('Phiên trình duyệt khác',{exact:true})).toHaveCount(0);await expect(page.getByText('Phiên hiện tại',{exact:true})).toBeVisible();
});

test('KPI quarter and year choices are sent to the server',async({page})=>{
  const periods:string[]=[];await page.route('**/api/kpi/ranking?*',route=>{const period=new URL(route.request().url()).searchParams.get('period')||'';periods.push(period);return route.fulfill({json:[]});});
  await signIn(page);await page.goto('/kpi');const period=page.getByRole('combobox',{name:'Kỳ KPI'});await period.selectOption('quarter');await expect.poll(()=>periods.includes('quarter')).toBe(true);await period.selectOption('year');await expect.poll(()=>periods.includes('year')).toBe(true);
});

test('personal in-app notification preferences persist after reload',async({page})=>{
  let preferences={upcoming:true,overdue:true,mentions:true,handoffs:true,approvals:true};await page.route('**/api/notifications',route=>route.fulfill({json:[]}));await page.route('**/api/notifications/preferences**',route=>{if(new URL(route.request().url()).pathname.endsWith('/capabilities'))return route.fulfill({json:{enabled:true}});if(route.request().method()==='PUT'){expect(route.request().postDataJSON()).not.toHaveProperty('userId');preferences=route.request().postDataJSON();}return route.fulfill({json:preferences});});
  await signIn(page);await page.goto('/notifications');await page.getByLabel('Khi được nhắc tên trong bình luận',{exact:true}).uncheck();await page.getByRole('button',{name:'Lưu tùy chọn thông báo',exact:true}).click();await expect(page.getByText('Đã lưu tùy chọn thông báo.',{exact:true})).toBeVisible();await page.reload();await expect(page.getByLabel('Khi được nhắc tên trong bình luận',{exact:true})).not.toBeChecked();
});

test('collaboration panel configures members and approval levels then captures typed values and comments',async({page})=>{
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());
  const raw={id:902,title:'Checklist phối hợp',assignee:'Nhân viên thử nghiệm',assigneeId:3,createdById:2,reviewerId:undefined as number|undefined,approvalState:'draft',status:'todo',progress:0,priority:'medium',dueDate:day,checklist:[{id:301,title:'Số đo',completed:false,fieldType:'tick',numberValue:null as number|null,signedById:null as number|null},{id:302,title:'Xác nhận',completed:false,fieldType:'tick',numberValue:null as number|null,signedById:null as number|null}]};
  const data={participants:[] as {userId:number;name:string;available:boolean}[],steps:[] as {position:number;reviewerId:number;reviewerName:string;state:string}[],fields:raw.checklist.map(field=>({...field,lowerBound:null as number|null,upperBound:null as number|null,signedAt:null as string|null})),people:[{id:6,name:'Nhân viên phối hợp'}],mentionPeople:[{id:2,name:'Trưởng khoa thử nghiệm'},{id:3,name:'Nhân viên thử nghiệm'},{id:6,name:'Nhân viên phối hợp'}],canEditMembers:true,canPlan:true,canComment:true,canFill:true};
  let comments:{id:number;authorId:number;authorName:string;body:string;mentions:number[];createdAt:string}[]=[];
  await page.route('**/api/tasks',route=>route.fulfill({json:[raw]}));await page.route('**/api/tasks/902',route=>route.fulfill({json:raw}));await page.route('**/api/work/lookups',route=>route.fulfill({json:{assignees:[{id:3,name:'Nhân viên thử nghiệm'},{id:6,name:'Nhân viên phối hợp'}],reviewers:[{id:5,name:'Trưởng nhóm thử nghiệm'},{id:1,name:'Admin fixture'}]}}));
  await page.route('**/api/work/collaboration/**',async route=>{
    const path=new URL(route.request().url()).pathname,body=route.request().method()==='GET'?{}:route.request().postDataJSON();
    if(path.endsWith('/capabilities'))return route.fulfill({json:{enabled:true}});
    if(path.endsWith('/participants'))data.participants=body.userIds.map((id:number)=>({userId:id,name:'Nhân viên phối hợp',available:true}));
    if(path.endsWith('/approvals')){data.steps=body.reviewerIds.map((id:number,index:number)=>({position:index+1,reviewerId:id,reviewerName:id===5?'Trưởng nhóm thử nghiệm':'Admin fixture',state:'pending'}));raw.reviewerId=body.reviewerIds[0];}
    if(/\/fields\/\d+$/.test(path)){const id=Number(path.split('/').at(-1));const field=data.fields.find(field=>field.id===id)!;field.fieldType=body.type;field.lowerBound=body.min??null;field.upperBound=body.max??null;raw.checklist.find(field=>field.id===id)!.fieldType=body.type;}
    if(path.endsWith('/value')){const id=Number(path.split('/').at(-2));const field=data.fields.find(field=>field.id===id)!;field.completed=true;field.numberValue=body.value??null;field.signedById=body.sign?2:null;field.signedAt=body.sign?new Date().toISOString():null;Object.assign(raw.checklist.find(field=>field.id===id)!,field);raw.progress=raw.checklist.filter(field=>field.completed).length*50;raw.status='doing';data.canPlan=false;}
    if(path.endsWith('/comments')){if(route.request().method()==='POST'){expect(body.mentions).toEqual([6]);comments=[{id:1,authorId:2,authorName:'Trưởng khoa thử nghiệm',body:body.body,mentions:body.mentions,createdAt:new Date().toISOString()}];}return route.fulfill({json:{items:comments,total:comments.length,page:1}});}
    return route.fulfill({json:data});
  });
  await signIn(page);let panel=page.locator('.task-collaboration').first();await panel.locator('summary').first().click();await panel.getByText('Thiết lập người phối hợp',{exact:true}).click();await panel.getByLabel('Nhân viên phối hợp',{exact:true}).check();await panel.getByRole('button',{name:'Lưu người phối hợp',exact:true}).click();await expect(panel.getByRole('listitem').filter({hasText:'Nhân viên phối hợp'})).toBeVisible();
  await panel.getByText('Cấu hình tối đa 5 cấp duyệt',{exact:true}).click();await panel.getByRole('button',{name:'Thêm cấp duyệt',exact:true}).click();await panel.getByLabel('Người duyệt cấp 1',{exact:true}).selectOption('5');await panel.getByRole('button',{name:'Thêm cấp duyệt',exact:true}).click();await panel.getByLabel('Người duyệt cấp 2',{exact:true}).selectOption('1');await panel.getByRole('button',{name:'Lưu lộ trình duyệt',exact:true}).click();await page.getByRole('dialog',{name:'Xác nhận cấu hình phê duyệt'}).getByRole('button',{name:'Xác nhận',exact:true}).click();
  await panel.getByText('Kiểu dữ liệu mục checklist',{exact:true}).click();await panel.getByLabel('Mục cần cấu hình',{exact:true}).selectOption('301');await panel.getByLabel('Kiểu mục checklist',{exact:true}).selectOption('number');await panel.getByLabel('Giới hạn dưới',{exact:true}).fill('2');await panel.getByLabel('Giới hạn trên',{exact:true}).fill('5');await panel.getByRole('button',{name:'Lưu kiểu checklist',exact:true}).click();await panel.getByLabel('Mục cần cấu hình',{exact:true}).selectOption('302');await panel.getByLabel('Kiểu mục checklist',{exact:true}).selectOption('signature');await panel.getByRole('button',{name:'Lưu kiểu checklist',exact:true}).click();
  await panel.getByLabel('Giá trị Số đo',{exact:true}).fill('3.25');await panel.getByRole('button',{name:'Lưu giá trị & hoàn thành mục',exact:true}).click();await expect(page.locator('.task-status-doing')).toBeVisible();panel=page.locator('.task-collaboration').first();if(!await panel.evaluate((node:HTMLDetailsElement)=>node.open))await panel.locator('summary').first().click();await panel.getByLabel('Tôi xác nhận đã thực hiện mục này bằng tài khoản của mình.',{exact:true}).check();await panel.getByRole('button',{name:'Ký xác nhận mục',exact:true}).click();await expect(panel).toContainText('Đã xác nhận bằng tài khoản #2');
  await panel.getByLabel('Nội dung bình luận',{exact:true}).fill('<script>chỉ là văn bản</script>');await panel.getByText('@ Nhắc người tham gia',{exact:true}).click();await panel.getByLabel('@Nhân viên phối hợp',{exact:true}).check();await panel.getByRole('button',{name:'Gửi bình luận',exact:true}).click();await expect(panel.locator('.collaboration-comments')).toContainText('<script>chỉ là văn bản</script>');await expect(panel.locator('.collaboration-comments script')).toHaveCount(0);
});

test('galaxy background animates in depth, can pause and remembers the visual preference', async ({ page, request }) => {
  await request.get('http://127.0.0.1:3025/__test/work'); await signIn(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const canvas=page.locator('.galaxy-backdrop canvas'); await expect(canvas).toBeVisible();
  const initial=await canvas.evaluate((node:HTMLCanvasElement)=>node.toDataURL());
  await expect.poll(()=>canvas.evaluate((node:HTMLCanvasElement)=>node.toDataURL())).not.toBe(initial);
  const heroCanvas=page.locator('.workspace-galaxy canvas');
  await expect(heroCanvas).toBeVisible();
  await expect(page.locator('.workspace-hero h2')).toHaveCSS('color','rgb(244, 249, 255)');
  await expect(page.locator('.workspace-hero h2 em')).toHaveCSS('color','rgb(135, 231, 255)');
  const contrast=await page.locator('.workspace-hero h2').evaluate(node=>{
    const rgb=getComputedStyle(node).color.match(/[\d.]+/g)!.slice(0,3).map(Number);
    const luminance=(values:number[])=>values.map(value=>{const s=value/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;}).reduce((sum,value,index)=>sum+value*[.2126,.7152,.0722][index],0);
    return (luminance(rgb)+.05)/(luminance([22,58,105])+.05);
  });
  expect(contrast).toBeGreaterThan(4.5);
  await page.locator('.galaxy-control').click(); await expect(page.locator('.galaxy-backdrop')).toHaveClass(/galaxy-still/);
  expect(await heroCanvas.evaluate(async(node:HTMLCanvasElement)=>{const before=node.toDataURL();await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));return before===node.toDataURL();})).toBe(true);
  await page.reload(); await expect(page.locator('.galaxy-backdrop')).toHaveClass(/galaxy-still/);
  await expect(page.getByText('Kiểm tra chờ phê duyệt',{exact:true})).toBeVisible();
  await expect(page.locator('.dashboard-page')).toHaveCSS('opacity','1');
  expect(await page.getByLabel('Lý do nếu từ chối').evaluate(input=>input.getBoundingClientRect().width)).toBeGreaterThan(150);
  await page.screenshot({path:'test-results/galaxy-dashboard-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844}); expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:'test-results/galaxy-dashboard-mobile.png',fullPage:true});
  await page.locator('.galaxy-control').click(); await expect(page.locator('.galaxy-backdrop')).toHaveClass(/galaxy-off/);
  await expect(heroCanvas).toBeHidden();
});

test('activity journal explains task changes without showing raw data', async ({ page }) => {
  await page.route('**/api/work/activity*', route => route.fulfill({
    json: {
      items: [{
        id: 501,
        actorName: 'Admin fixture',
        action: 'update',
        summary: 'Phần Mềm',
        createdAt: '2026-11-04T16:44:37+07:00',
        beforeData: { status: 'done', progress: 100 },
        afterData: { status: 'todo', progress: 0 },
      }],
      total: 1,
      page: 1,
      limit: 25,
    },
  }));
  await signIn(page);
  await page.goto('/workflow');
  await page.getByRole('tab', { name: 'Nhật ký', exact: true }).click();

  const entry = page.locator('.workflow-audit article');
  await expect(entry).toContainText('Admin fixture');
  await expect(entry).toContainText('Cập nhật');
  await expect(entry).toContainText('Phần Mềm');
  await entry.getByText('Xem thay đổi', { exact: true }).click();
  await expect(entry.locator('.workflow-audit-changes')).toContainText('Hoàn thành');
  await expect(entry.locator('.workflow-audit-changes')).toContainText('Chưa làm');
  await expect(entry.getByText('Dữ liệu kỹ thuật', { exact: true })).toHaveCount(0);
  await expect(entry.locator('pre')).toHaveCount(0);
});

test('checklist period selection stays selected when it has no matching tasks', async ({ page }) => {
  await page.route('**/api/tasks', route => route.fulfill({
    json: [{
      id: 1001,
      title: 'Công việc ngoài khoảng đã chọn',
      assignee: 'Nhân viên thử nghiệm',
      assigneeId: 3,
      createdById: 2,
      departmentId: 10,
      departmentName: 'Khoa thử nghiệm',
      status: 'todo',
      progress: 0,
      priority: 'medium',
      dueDate: '2000-01-01',
      checklist: [],
    }],
  }));
  await signIn(page);

  const period = page.getByRole('combobox', { name: 'Chọn khoảng thời gian' });
  await period.selectOption('today');
  await expect(period).toHaveValue('today');
  await expect(page.locator('.board-summary')).toContainText('0 công việc');

  await period.selectOption('week');
  await expect(period).toHaveValue('week');
  await expect(page.locator('.board-summary')).toContainText('0 công việc');

  await period.selectOption('all');
  await expect(period).toHaveValue('all');
  await expect(page.getByText('Công việc ngoài khoảng đã chọn', { exact: true })).toBeVisible();
});

test('page titles integrate with page content instead of sitting in a separate card', async ({ page }) => {
  await signIn(page);
  await page.goto('/tasks');
  const header = page.locator('.dashboard-page > .page-header');
  await expect(header).toBeVisible();
  const styles = await header.evaluate(element => {
    const style = getComputedStyle(element);
    return {
      backgroundColor: style.backgroundColor,
      backgroundImage: style.backgroundImage,
      backdropFilter: style.backdropFilter,
      borderRadius: style.borderRadius,
      boxShadow: style.boxShadow,
      bottomBorder: style.borderBottomWidth,
      titleAccent: getComputedStyle(element.querySelector('.page-title')!, '::before').width,
      titleColor: getComputedStyle(element.querySelector('.page-title')!).color,
      titleWeight: getComputedStyle(element.querySelector('.page-title')!).fontWeight,
      eyebrowDisplay: getComputedStyle(element.querySelector('.eyebrow')!).display,
      headingLayout: getComputedStyle(element.querySelector(':scope > div:first-child')!).display,
      galaxyActive: !!document.querySelector('.galaxy-backdrop:not(.galaxy-off)'),
    };
  });
  expect(styles.backgroundColor).toBe('rgba(0, 0, 0, 0)');
  expect(styles.backgroundImage).toBe('none');
  expect(styles.backdropFilter).toBe('none');
  expect(styles.borderRadius).toBe('0px');
  expect(styles.boxShadow).toBe('none');
  expect(styles.bottomBorder).toBe('1px');
  expect(styles.titleAccent).toBe('3px');
  expect(styles.titleWeight).toBe('800');
  expect(styles.eyebrowDisplay).toBe('none');
  expect(styles.headingLayout).toBe('flex');
  expect(styles.titleColor).toBe(styles.galaxyActive ? 'rgb(244, 249, 255)' : 'rgb(21, 54, 83)');
});

test('menu navigation preserves the shell and galaxy yields to interaction', async ({ page, request }) => {
  await request.get('http://127.0.0.1:3025/__test/work');
  await signIn(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const canvas = page.locator('.galaxy-backdrop canvas');
  await expect(canvas).toBeVisible();
  const originalCanvas = await canvas.elementHandle();
  const documents: string[] = [];
  page.on('request', request => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents.push(request.url()); });
  for (const path of ['/tasks', '/archive', '/checklist']) {
    await page.locator(`.sidebar-item[href="${path}"]`).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.locator(`.sidebar-item[href="${path}"]`)).toHaveAttribute('aria-current', 'page');
    expect(await originalCanvas!.evaluate(node => node.isConnected)).toBe(true);
  }
  expect(documents).toEqual([]);
  await expect.poll(() => canvas.evaluate((node: HTMLCanvasElement) => node.width * node.height)).toBeLessThanOrEqual(910_000);
  const paused = await canvas.evaluate(async (node: HTMLCanvasElement) => {
    window.dispatchEvent(new Event('scroll'));
    const initial = node.toDataURL();
    await new Promise(resolve => requestAnimationFrame(resolve));
    return initial === node.toDataURL();
  });
  expect(paused).toBe(true);
  const frozen = await canvas.evaluate((node: HTMLCanvasElement) => node.toDataURL());
  await expect.poll(() => canvas.evaluate((node: HTMLCanvasElement) => node.toDataURL())).not.toBe(frozen);
  // Ring glow is rasterized once; moving frames only blur the pulse and planet rim.
  const work = await page.evaluate(async () => {
    const prototype = CanvasRenderingContext2D.prototype;
    const stroke = prototype.stroke, clear = prototype.clearRect;
    let glowStrokes = 0, frames = 0;
    prototype.stroke = function (path?: Path2D) {
      if (this.shadowBlur > 0) glowStrokes++;
      return Reflect.apply(stroke, this, path ? [path] : []);
    };
    prototype.clearRect = function (...args: Parameters<typeof clear>) {
      frames++; return clear.apply(this, args);
    };
    try { await new Promise(resolve => setTimeout(resolve, 500)); }
    finally { prototype.stroke = stroke; prototype.clearRect = clear; }
    return { glowStrokes, frames };
  });
  expect(work.frames).toBeGreaterThan(0);
  expect(work.glowStrokes / work.frames).toBeLessThanOrEqual(3);
});

test('timer, estimate, returned work and transfer are usable from a task card', async ({page,request})=>{
  await request.get('http://127.0.0.1:3025/__test/edit');
  let task={id:902,title:'Công việc đo giờ',assignee:'Trưởng khoa thử nghiệm',assigneeId:2,createdById:2,status:'doing',progress:0,priority:'medium',dueDate:new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date()),checklist:[]};
  let detail={estimateMinutes:0,totalSeconds:0,activeTimer:null as null|{userId:number;actorName:string;seconds:number},entries:[],returnRequestedBy:null as number|null,returnReason:null as string|null,canManage:true,canStart:true,canReturn:true,canWithdraw:false,canTransfer:true};
  await page.route('**/api/tasks',route=>route.fulfill({json:[task]}));await page.route('**/api/tasks/902',route=>route.fulfill({json:task}));
  await page.route('**/api/work/coordination/**',async route=>{
    const path=new URL(route.request().url()).pathname;const body=route.request().method()==='GET'?{}:route.request().postDataJSON();
    if(path.endsWith('/capabilities'))return route.fulfill({json:{enabled:true}});
    if(path.endsWith('/estimate'))detail.estimateMinutes=body.minutes;
    if(path.endsWith('/start'))detail.activeTimer={userId:2,actorName:'Trưởng khoa thử nghiệm',seconds:2};
    if(path.endsWith('/return'))detail={...detail,activeTimer:null,returnRequestedBy:2,returnReason:body.reason,canStart:false,canReturn:false,canWithdraw:true};
    if(path.endsWith('/resolve-return'))detail={...detail,returnRequestedBy:null,returnReason:null,canStart:true,canReturn:true,canWithdraw:false};
    if(path.endsWith('/transfer')){expect(body.reason).toBe('Đổi người trực xử lý');task={...task,assigneeId:3,assignee:'Nhân viên thử nghiệm'};}
    return route.fulfill({json:detail});
  });
  await signIn(page);const panel=page.locator('.task-coordination').first();await panel.locator('summary').first().click();
  await panel.getByLabel('Ước lượng (phút)').fill('45');await panel.getByRole('button',{name:'Lưu ước lượng',exact:true}).click();await expect(panel).toContainText('Dự kiến 45 phút');
  await panel.getByRole('button',{name:'Bắt đầu đo giờ',exact:true}).click();await expect(panel.getByRole('button',{name:'Dừng đo giờ',exact:true})).toBeVisible();
  await panel.getByRole('textbox',{name:'Lý do điều phối'}).fill('Cần làm rõ yêu cầu');await panel.getByRole('button',{name:'Yêu cầu trả việc',exact:true}).click();await expect(panel).toContainText('Đang yêu cầu trả việc');
  await panel.getByRole('textbox',{name:'Lý do điều phối'}).fill('Đã làm rõ yêu cầu');await panel.getByRole('button',{name:'Rút yêu cầu trả việc',exact:true}).click();await expect(panel.getByRole('button',{name:'Bắt đầu đo giờ',exact:true})).toBeVisible();
  await panel.getByRole('textbox',{name:'Lý do điều phối'}).fill('Đổi người trực xử lý');await panel.getByLabel('Người nhận công việc').selectOption('3');await panel.getByRole('button',{name:'Chuyển việc kèm lý do',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Xác nhận chuyển công việc'});await expect(dialog).toContainText('Nhân viên thử nghiệm');await dialog.getByRole('button',{name:'Xác nhận chuyển việc',exact:true}).click();await expect(dialog).not.toBeVisible();
});

test('handoff requires a recipient confirmation and supports cancelling a proposal',async({page})=>{
  let records=[{id:70,initiatorId:1,receiverId:2,initiatorName:'Admin fixture',receiverName:'Trưởng khoa thử nghiệm',reason:'Tiếp nhận ca mới',state:'pending',taskCount:1,createdAt:new Date().toISOString()}];
  await page.route('**/api/work/coordination/**',async route=>{
    const url=new URL(route.request().url()),path=url.pathname,body=route.request().method()==='GET'?{}:route.request().postDataJSON();
    if(path.endsWith('/capabilities'))return route.fulfill({json:{enabled:true}});
    if(path.endsWith('/decision')){const id=Number(path.split('/').at(-2));records=records.map(record=>record.id===id?{...record,state:body.action==='accept'?'accepted':body.action==='cancel'?'cancelled':'rejected'}:record);return route.fulfill({json:{state:'accepted'}});}
    if(/\/handoffs\/\d+$/.test(path))return route.fulfill({json:{items:[{id:902,title:'Việc cần bàn giao',assignee:'Nhân viên thử nghiệm',progress:25}]}});
    if(path.endsWith('/handoffs')&&route.request().method()==='POST'){expect(body.taskIds).toEqual([902]);records=[{...records[0],id:71,initiatorId:2,receiverId:3,initiatorName:'Trưởng khoa thử nghiệm',receiverName:'Nhân viên thử nghiệm',reason:body.reason,state:'pending'},...records];}
    return route.fulfill({json:{items:records,total:records.length,page:1}});
  });
  await page.route('**/api/work/tasks?*',route=>route.fulfill({json:{items:new URL(route.request().url()).searchParams.get('status')==='todo'?[{id:902,title:'Việc cần bàn giao',assigneeId:2,assignee:'Trưởng khoa thử nghiệm',status:'todo',progress:0}]:[],total:1}}));
  await signIn(page);await page.goto('/workflow/handoffs');
  await page.getByRole('button',{name:'Kiểm tra danh sách & xác nhận',exact:true}).click();let dialog=page.getByRole('dialog',{name:'Xử lý bàn giao #70'});await dialog.getByLabel('Lý do xác nhận / từ chối').fill('Đã kiểm tra và nhận việc');await dialog.getByRole('button',{name:'Xác nhận tiếp nhận toàn bộ',exact:true}).click();await expect(page.getByText('Đã tiếp nhận',{exact:true})).toBeVisible();
  await page.getByLabel('Người đang thực hiện',{exact:true}).selectOption('2');await page.getByLabel('Người tiếp nhận',{exact:true}).selectOption('3');await page.getByRole('button',{name:'Tải việc chưa hoàn thành',exact:true}).click();await page.getByRole('checkbox').check();await page.getByLabel('Lý do bàn giao',{exact:true}).fill('Bàn giao đợt tiếp theo');await page.getByRole('button',{name:'Kiểm tra & gửi đề nghị',exact:true}).click();
  dialog=page.getByRole('dialog',{name:'Xác nhận gửi bàn giao'});await dialog.getByRole('button',{name:'Gửi đề nghị bàn giao',exact:true}).click();await expect(page.getByText('Chờ tiếp nhận',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Từ chối / hủy đề nghị',exact:true}).click();dialog=page.getByRole('dialog',{name:'Xử lý bàn giao #71'});await dialog.getByLabel('Lý do xác nhận / từ chối').fill('Điều chỉnh danh sách');await dialog.getByRole('button',{name:'Hủy đề nghị bàn giao',exact:true}).click();await expect(page.getByText('Đã hủy',{exact:true})).toBeVisible();
});

test('manager grants and revokes a dated review delegation from the interface',async({page})=>{
  let items:unknown[]=[];
  await page.route('**/api/work/review-delegations**',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith('/capabilities'))return route.fulfill({json:{enabled:true}});
    if(path.endsWith('/revoke'))items=items.map(item=>({...item as object,active:false}));
    else if(route.request().method()==='POST'){const body=route.request().postDataJSON();expect(body.delegateId).toBe(5);items=[{...body,id:1,ownerId:2,delegateId:5,ownerName:'Trưởng khoa thử nghiệm',delegateName:'Trưởng nhóm thử nghiệm',active:true}];}
    return route.fulfill({json:{items,people:[{id:5,name:'Trưởng nhóm thử nghiệm'}]}});
  });
  await signIn(page);await page.goto('/workflow/delegations');await page.getByLabel('Người duyệt thay',{exact:true}).selectOption('5');await page.getByLabel('Lý do ủy quyền',{exact:true}).fill('Đi công tác theo kế hoạch');await page.getByRole('button',{name:'Kiểm tra & lập ủy quyền',exact:true}).click();await page.getByRole('dialog',{name:'Xác nhận ủy quyền duyệt'}).getByRole('button',{name:'Xác nhận lập ủy quyền',exact:true}).click();await expect(page.getByText('Đang hiệu lực',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Thu hồi ủy quyền',exact:true}).click();await expect(page.getByText('Đã thu hồi',{exact:true})).toBeVisible();
});

test('started work with zero progress stays in progress after reloading', async ({ page }) => {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  await page.route('**/api/tasks', route => route.fulfill({json: [{id: 902, title: 'Việc đã bắt đầu 0%', assignee: 'Nhân viên thử nghiệm', assigneeId: 3, createdById: 2, status: 'doing', progress: 0, priority: 'medium', dueDate: day, checklist: []}]}));
  await signIn(page);
  const card = page.locator('.task-card').filter({hasText: 'Việc đã bắt đầu 0%'});
  await expect(card.locator('.task-tag')).toHaveText('ĐANG LÀM');
  await page.reload();
  await expect(card.locator('.task-tag')).toHaveText('ĐANG LÀM');
});

test('manager searches, saves and removes task prerequisites on a small screen', async ({ page, request }) => {
  await request.get('http://127.0.0.1:3025/__test/work');
  let saved: number[] = [];
  await page.route('**/api/work/dependencies/capabilities', route => route.fulfill({ json: { enabled: true } }));
  await page.route('**/api/work/tasks/901/dependencies', async route => {
    if (route.request().method() === 'PUT') saved = route.request().postDataJSON().dependencyIds;
    await route.fulfill({ json: { items: saved.map(id => ({ id, title: 'Chuẩn bị hồ sơ', completed: false })), blocked: saved.length > 0, canEdit: true } });
  });
  await signIn(page); await page.goto('/workflow');
  await page.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  const panel = page.locator('.task-dependencies');
  await panel.locator('summary').click();
  await expect(panel).toContainText('Không có việc tiên quyết.');
  await page.route('**/api/work/tasks?*', route => route.fulfill({ json: { items: [{ id: 800, title: 'Chuẩn bị hồ sơ', status: 'todo', assignee: 'Nhân viên thử nghiệm' }], total: 1, page: 1, limit: 10 } }));
  await panel.getByRole('textbox', { name: 'Tìm việc tiên quyết' }).fill('Chuẩn bị');
  await panel.getByRole('button', { name: 'Tìm', exact: true }).click();
  await panel.getByRole('button', { name: 'Chọn', exact: true }).click();
  await panel.getByRole('button', { name: 'Lưu phụ thuộc', exact: true }).click();
  await expect(panel).toContainText('Đang chờ việc tiên quyết hoàn tất và được duyệt.');
  expect(saved).toEqual([800]);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await panel.getByRole('button', { name: 'Bỏ phụ thuộc Chuẩn bị hồ sơ' }).click();
  await panel.getByRole('button', { name: 'Lưu phụ thuộc', exact: true }).click();
  await expect(panel).toContainText('Không có việc tiên quyết.');
  expect(saved).toEqual([]);
});

test('task prerequisites hide unavailable titles and show server conflicts without losing the draft', async ({ page, request }) => {
  await request.get('http://127.0.0.1:3025/__test/work');
  await page.route('**/api/work/dependencies/capabilities', route => route.fulfill({ json: { enabled: true } }));
  await page.route('**/api/work/tasks/901/dependencies', route => route.request().method() === 'PUT'
    ? route.fulfill({ status: 409, json: { message: 'Liên kết này tạo vòng phụ thuộc công việc' } })
    : route.fulfill({ json: { items: [{ id: 800, title: null, completed: false }], blocked: true, canEdit: true } }));
  await signIn(page); await page.goto('/workflow');
  await page.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  const panel = page.locator('.task-dependencies'); await panel.locator('summary').click();
  await expect(panel).toContainText('Công việc ngoài phạm vi xem hiện tại');
  await panel.getByRole('button', { name: 'Bỏ phụ thuộc đã ẩn' }).click();
  await panel.getByRole('button', { name: 'Lưu phụ thuộc', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('vòng phụ thuộc');
  await expect(panel.getByRole('button', { name: 'Hủy thay đổi', exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Hủy thay đổi', exact: true }).click();
  await expect(panel).toContainText('Công việc ngoài phạm vi xem hiện tại');
});

test('read-only task dependencies have no editing controls', async ({ page, request }) => {
  await request.get('http://127.0.0.1:3025/__test/work');
  await request.get('http://127.0.0.1:3025/__test/director');
  await page.route('**/api/work/dependencies/capabilities', route => route.fulfill({ json: { enabled: true } }));
  await page.route('**/api/work/tasks/901/dependencies', route => route.fulfill({ json: { items: [{id: 800, title: 'Việc đã hoàn tất', completed: true}], blocked: false, canEdit: false } }));
  await signIn(page);
  const panel = page.locator('.task-dependencies').first();
  const dependencyResponse = page.waitForResponse(response => response.url().includes('/api/work/tasks/901/dependencies'));
  const summary = panel.locator('summary');
  await summary.scrollIntoViewIfNeeded();
  await summary.focus();
  await summary.press('Enter');
  await expect(panel).toHaveAttribute('open', '');
  expect((await dependencyResponse).status()).toBe(200);
  await expect(panel).toContainText('Đã đủ điều kiện bắt đầu.');
  await expect(panel.getByRole('button')).toHaveCount(0);
});

test('manager configures KPI weights, validates total weight and assigns a position', async ({ page }) => {
  await signIn(page); await page.goto('/kpi/policies');
  await page.getByRole('button', { name: '+ Tạo phiên bản công thức', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Phiên bản công thức KPI mới' });
  await form.getByLabel('Tên công thức', { exact: true }).fill('KPI điều dưỡng thử nghiệm');
  await form.getByLabel('Hoàn thành (%)', { exact: true }).fill('60');
  await expect(form.getByRole('button', { name: 'Lưu phiên bản', exact: true })).toBeDisabled();
  await form.getByLabel('Hoàn thành (%)', { exact: true }).fill('70');
  await form.getByRole('button', { name: 'Lưu phiên bản', exact: true }).click();
  await page.getByRole('button', { name: 'Đóng thông báo', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'KPI điều dưỡng thử nghiệm', exact: true })).toBeVisible();
  await page.getByLabel('Vị trí KPI của Nhân viên thử nghiệm', { exact: true }).fill('Điều dưỡng');
  await page.getByRole('button', { name: 'Lưu vị trí', exact: true }).click();
  await page.getByRole('button', { name: 'Đóng thông báo', exact: true }).click();
  await expect(page.getByLabel('Vị trí KPI của Nhân viên thử nghiệm', { exact: true })).toHaveValue('Điều dưỡng');
  await page.screenshot({ path: 'test-results/kpi-policies-desktop.png', fullPage: true });
});

test('admin inspects saved KPI history and closes an ended period', async ({ page, request }) => {
  await request.get('http://127.0.0.1:3025/__test/admin'); await signIn(page); await page.goto('/kpi');
  await page.getByRole('button', { name: 'Nhân viên thử nghiệm', exact: true }).click();
  const history = page.getByRole('dialog', { name: 'Lịch sử KPI · Nhân viên thử nghiệm' });
  await expect(history).toContainText('82.5 điểm'); await expect(history).toContainText('Công thức kỳ trước');
  await history.getByRole('button', { name: 'Đóng cửa sổ' }).click();
  await page.getByLabel('Mốc ngày', { exact: true }).fill('2026-10-01');
  await page.getByRole('button', { name: 'Chốt kỳ KPI', exact: true }).click();
  await page.getByRole('button', { name: 'Xác nhận chốt kỳ', exact: true }).click();
  await page.getByRole('button', { name: 'Đóng thông báo', exact: true }).click();
  await expect(page.getByText('Đã chốt', { exact: true })).toBeVisible();
});

test('read-only director can view KPI without configuration or write controls', async ({ page, request }) => {
  await request.get('http://127.0.0.1:3025/__test/director'); await signIn(page); await page.goto('/kpi');
  await expect(page.getByRole('heading', { name: 'Xếp hạng KPI', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Công thức & chỉ tiêu' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Chốt kỳ KPI', exact: true })).toHaveCount(0);
  await page.goto('/kpi/policies'); await expect(page).toHaveURL(/\/checklist$/);
});

test('completing and reopening work never rewrites its recurrence setting', async ({ page, request }) => {
  await request.get('http://127.0.0.1:3025/__test/edit'); await signIn(page);
  const checkbox = page.getByRole('checkbox', { name: 'Đánh dấu hoàn thành: Công việc cập nhật tiến độ', exact: true });
  for (const status of ['done', 'todo']) {
    const pending = page.waitForResponse(response => response.url().endsWith('/api/tasks/902') && response.request().method() === 'PATCH');
    await checkbox.click(); const response = await pending;
    expect(response.request().postDataJSON()).not.toHaveProperty('isRecurring');
    expect((await response.json()).isRecurring).toBe(true);
    await page.getByRole('button', { name: 'Đóng thông báo', exact: true }).click();
    if (status === 'done') await expect(checkbox).toBeChecked(); else await expect(checkbox).not.toBeChecked();
  }
});

test('reviewer approves a locked submission and the work journal records the action', async ({ page, request }) => {
  await request.get('http://127.0.0.1:3025/__test/work');
  await signIn(page); await page.goto('/workflow');
  await expect(page.getByRole('button', { name: 'Chi tiết', exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/work-approvals-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Chi tiết', exact: true }).click();
  await expect(page.getByText('Chờ duyệt · Đã khóa chỉnh sửa', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Duyệt hoàn thành', exact: true }).click();
  await page.getByRole('button', { name: 'Đóng thông báo', exact: true }).click();
  await expect(page.getByText('Đã duyệt · Checklist đã khóa', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Đóng', exact: true }).click();
  await page.getByRole('tab', { name: 'Nhật ký', exact: true }).click();
  await expect(page.locator('.workflow-audit article').first().locator('.workflow-state')).toHaveText('Đã duyệt');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/work-audit-mobile.png', fullPage: true });
});

test('recurring template saves a versioned monthly schedule from the user interface', async ({ page }) => {
  await signIn(page); await page.goto('/workflow');
  await page.getByRole('tab', { name: 'Mẫu định kỳ', exact: true }).click();
  await page.getByRole('button', { name: '+ Tạo mẫu lặp lại', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Mẫu công việc định kỳ' });
  await form.getByLabel('Tên mẫu').fill('Checklist định kỳ thử nghiệm');
  await form.getByLabel('Người thực hiện').selectOption('3'); await form.getByLabel('Người duyệt').selectOption('2');
  await form.getByLabel('Chu kỳ').selectOption('monthly'); await form.getByLabel('Các bước checklist').fill('Kiểm tra\nXác nhận');
  await form.getByRole('button', { name: 'Lưu mẫu', exact: true }).click();
  await page.getByRole('button', { name: 'Đóng thông báo', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Checklist định kỳ thử nghiệm', exact: true })).toBeVisible();
  await expect(page.getByText('Phiên bản 1', { exact: true })).toBeVisible();
});

test('admin exports a genuine xlsx with logo and the PDF print layout has signature spaces', async ({ page, request }) => {
  await request.get('http://127.0.0.1:3025/__test/admin'); await signIn(page); await page.goto('/reports');
  const button = page.getByRole('button', { name: 'Xuất Excel (.xlsx)', exact: true }); await expect(button).toBeEnabled();
  const pending = page.waitForEvent('download'); await button.click(); const download = await pending;
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/); await download.saveAs('test-results/work-report.xlsx');
  await page.emulateMedia({ media: 'print' }); await expect(page.locator('.report-print-header')).toBeVisible(); await expect(page.locator('.report-signatures')).toBeVisible();
  await page.pdf({ path: 'test-results/work-report.pdf', format: 'A4', printBackground: true });
});

test('changing report department uses the server scope and never reuses the previous period data', async ({ page, request }) => {
  await request.get('http://127.0.0.1:3025/__test/admin'); await signIn(page); await page.goto('/reports');
  const completed = page.locator('.metric-card').filter({ hasText: 'Đã hoàn thành' }).locator('.stat-value');
  await expect(completed).toHaveText('1');
  await page.route('**/api/reports?*', async route => {
    const url = new URL(route.request().url());
    expect(url.searchParams.get('scope')).toBe('department'); expect(url.searchParams.get('scopeId')).toBe('10');
    await route.fulfill({ json: { data: { tasks: [], totalTasks: 0, completedTasks: 0, lateTasks: 0, avgScore: 0, chartData: [], categories: [], highlights: [] } } });
  });
  const scoped = page.waitForResponse(response => response.url().includes('/api/reports?') && new URL(response.url()).searchParams.get('scopeId') === '10');
  await page.getByRole('combobox', { name: 'Khoa/phòng báo cáo' }).selectOption('10'); await scoped;
  await expect(page.getByText('Đang tổng hợp báo cáo…', { exact: true })).toBeHidden();
  await expect(completed).toHaveText('0');
  await page.screenshot({ path: 'test-results/work-reports.png', fullPage: true });
});

test('remembered personal device restores access after browser session cookies disappear', async ({ page, context }) => {
  await signIn(page, true);
  const cookie = (await context.cookies()).find(value => value.name === 'careops_device');
  expect(cookie?.httpOnly).toBe(true); expect(cookie?.secure).toBe(true);
  expect(cookie!.expires).toBeGreaterThan(Date.now() / 1000 + 29 * 86400);
  expect(await page.evaluate(() => document.cookie.includes('careops_device'))).toBe(false);
  await page.close();
  await context.clearCookies({ name: 'careops_session' }); await context.clearCookies({ name: 'careops_refresh' });
  page = await context.newPage();
  await page.goto('/checklist'); await expect(page.locator('.sidebar-usercard')).toBeVisible();
  await expect(page).toHaveURL(/\/checklist$/);
});

test('explicit logout keeps device trust but requires password and CAPTCHA without another OTP', async ({ page }) => {
  let otpVerifications = 0; page.on('request', request => { if (request.url().endsWith('/api/auth/verify-login-otp')) otpVerifications++; });
  await signIn(page, true);
  await page.locator('.user-chip').click();
  await page.getByRole('menuitem', { name: 'Đăng xuất', exact: true }).click();
  await expect(page).toHaveURL(/\/login(?:\?.*)?$/);
  await expect(page.locator('input[type=email]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Quên thiết bị này', exact: true })).toBeVisible();
  await page.locator('input[type=email]').fill('manager@example.invalid');
  await page.locator('.password-field input').fill('OnlyAFixturePassword-42');
  await expect(page.locator('.captcha-preview img')).toBeVisible(); await page.locator('#login-captcha').fill('222222');
  await expect(page.getByRole('checkbox')).toBeChecked();
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  await expect(page).toHaveURL(/\/checklist$/); expect(otpVerifications).toBe(1);
});

test('forgetting the device removes persistent trust and requires OTP again', async ({ page, context }) => {
  await signIn(page, true); await page.goto('/account');
  await page.getByRole('button', { name: 'Quên thiết bị này và đăng xuất', exact: true }).click();
  await expect(page).toHaveURL(/\/login/);
  expect((await context.cookies()).some(value => value.name === 'careops_device')).toBe(false);
  await openOtp(page);
});

test('idle lock stays locked until the remembered-device continue button is pressed', async ({ page }) => {
  await signIn(page, true);
  await page.evaluate(() => localStorage.setItem('careops-last-activity', String(Date.now() - 31 * 60000)));
  await expect(page).toHaveURL(/\/login\?reason=idle/);
  await page.getByRole('button', { name: 'Tiếp tục trên thiết bị này', exact: true }).click();
  await expect(page).toHaveURL(/\/checklist$/); await expect(page.locator('.sidebar-usercard')).toBeVisible();
});

test('OTP moves focus, supports Backspace and pasting all six digits on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openOtp(page);
  const cells = page.locator('.otp-digit');
  await cells.nth(0).press('1');
  await expect(cells.nth(1)).toBeFocused();
  await cells.nth(1).press('Backspace');
  await expect(cells.nth(0)).toBeFocused();
  await expect(cells.nth(0)).toHaveValue('');
  await cells.nth(0).evaluate(element => {
    const clipboardData = new DataTransfer(); clipboardData.setData('text', '123456');
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  });
  for (let index = 0; index < 6; index++) await expect(cells.nth(index)).toHaveValue(String(index + 1));
  await expect(page.locator('.auth-primary')).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/otp-mobile.png', fullPage: true });
});

test('HTTPS headers, nonce and strict Origin survive the gateway', async ({ request }) => {
  const first = await request.get('/login'); const second = await request.get('/login');
  expect(first.headers()['strict-transport-security']).toBe('max-age=31536000');
  const csp = first.headers()['content-security-policy'];
  expect(csp).not.toContain('unsafe-eval'); expect(csp).not.toBe(second.headers()['content-security-policy']);
  expect(await first.text()).toContain(csp.match(/nonce-([^']+)/)![1]);
  expect((await request.post('/api/auth/login', { data: {} })).status()).toBe(403);
  expect((await request.post('/api/auth/login', { headers: { Origin: 'https://evil.example.invalid' }, data: {} })).status()).toBe(403);
});
test('OTP session is HttpOnly, survives reload and respects manager permissions', async ({ page, context }) => {
  await signIn(page);
  const cookie = (await context.cookies()).find(cookie => cookie.name === 'careops_session');
  expect(cookie?.httpOnly).toBe(true); expect(cookie?.secure).toBe(true); expect(cookie?.sameSite).toBe('Lax');
  expect(await page.evaluate(() => document.cookie.includes('careops_session'))).toBe(false);
  expect(await page.evaluate(() => !!localStorage.getItem('accessToken') || !!localStorage.getItem('refreshToken'))).toBe(false);
  await expect(page.locator('a[href="/reports"]')).toHaveCount(0);
  await page.reload(); await expect(page.locator('.sidebar-usercard')).toBeVisible(); await expect(page).toHaveURL(/\/checklist$/);
});

test('reload restores an expired access cookie using the HttpOnly refresh cookie', async ({ page, context }) => {
  await signIn(page);
  const before = (await context.cookies()).find(cookie => cookie.name === 'careops_refresh');
  expect(before?.httpOnly).toBe(true); expect(before?.secure).toBe(true);
  await context.clearCookies({ name: 'careops_session' });
  await page.reload(); await expect(page.locator('.sidebar-usercard')).toBeVisible(); await expect(page).toHaveURL(/\/checklist$/);
  const after = (await context.cookies()).find(cookie => cookie.name === 'careops_refresh');
  expect(after?.value).not.toBe(before?.value);
  expect(await page.evaluate(() => document.cookie.includes('careops_refresh'))).toBe(false);
});

test('activity renews without exposing tokens to browser JavaScript', async ({ page }) => {
  await signIn(page);
  const renewed = page.waitForResponse(response => response.url().endsWith('/api/auth/refresh'));
  await page.evaluate(() => { localStorage.setItem('careops-last-activity', String(Date.now() - 30000)); localStorage.setItem('careops-last-renewal', String(Date.now() - 90000)); });
  const response = await renewed; expect(response.status()).toBe(200);
  const data = await response.json(); expect(data.user.id).toBe(2); expect(data.accessToken).toBeUndefined(); expect(data.refreshToken).toBeUndefined();
});

test('idle warning allows continuation and 30 idle minutes sign out', async ({ page }) => {
  await signIn(page);
  await page.evaluate(() => { localStorage.setItem('careops-last-activity', String(Date.now() - 29 * 60000 - 10000)); localStorage.setItem('careops-last-renewal', String(Date.now())); });
  await expect(page.locator('.session-idle-notice')).toBeVisible();
  await page.getByRole('button', { name: 'Tiếp tục làm việc', exact: true }).click();
  await expect(page.locator('.session-idle-notice')).toBeHidden();
  await page.evaluate(() => { localStorage.setItem('careops-last-activity', String(Date.now() - 31 * 60000)); });
  await expect(page).toHaveURL(/\/login/);
});
test('429 blocks submission and countdown survives reload', async ({ page }) => {
  await page.goto('/login'); await page.locator('input[type=email]').fill('rate@example.invalid'); await page.locator('.password-field input').fill('OnlyAFixturePassword-42');
  await expect(page.locator('.captcha-preview img')).toBeVisible(); await page.locator('#login-captcha').fill('222222');
  await page.locator('.auth-primary').click(); await expect(page.locator('.auth-alert[role=status]')).toContainText('giây'); await expect(page.locator('.auth-primary')).toBeDisabled();
  await page.reload(); await expect(page.locator('.auth-alert[role=status]')).toContainText('giây');
  await expect(page.locator('.captcha-preview img')).toBeVisible(); await page.locator('#login-captcha').fill('222222');
  await expect(page.locator('.auth-primary')).toBeEnabled({ timeout: 10000 });
});

test('incorrect CAPTCHA stays on login and refreshes the image', async ({ page }) => {
  await page.goto('/login');
  await page.locator('input[type=email]').fill('manager@example.invalid');
  await page.locator('.password-field input').fill('OnlyAFixturePassword-42');
  await expect(page.locator('.captcha-preview img')).toBeVisible();
  await page.locator('#login-captcha').fill('AAAAAA');
  await page.locator('.auth-primary').click();
  await expect(page.locator('.auth-alert-error')).toContainText('CAPTCHA');
  await expect(page.locator('#login-captcha')).toHaveValue('');
  await expect(page.locator('.captcha-preview img')).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});
test('403 keeps the session; a subsequent 401 signs out', async ({ page, request, context }) => {
  await signIn(page); await request.get('http://127.0.0.1:3025/__test/forbidden'); await page.reload();
  await expect(page.getByRole('alert').filter({ hasText: 'không có quyền' })).toBeVisible(); await expect(page).toHaveURL(/\/checklist$/);
  expect((await context.cookies()).some(cookie => cookie.name === 'careops_session')).toBe(true);
  await request.get('http://127.0.0.1:3025/__test/expire'); await page.getByRole('button', { name: 'Thử lại', exact: true }).click(); await expect(page).toHaveURL(/\/login/);
  expect((await context.cookies()).some(cookie => cookie.name === 'careops_session')).toBe(false);
});
test('Ant Design and dashboard run without CSP violations', async ({ page }) => {
  await page.addInitScript(() => {
    window.cspViolations = [];
    document.addEventListener('securitypolicyviolation', event => window.cspViolations?.push(event.effectiveDirective));
  });
  await signIn(page); await page.goto('/employees'); await expect(page.getByRole('heading', { name: 'Quản lý nhân viên' })).toBeVisible();
  expect(await page.evaluate(() => window.cspViolations)).toEqual([]);
});
