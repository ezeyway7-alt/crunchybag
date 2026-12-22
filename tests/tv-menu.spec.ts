import {test,expect} from '@playwright/test';

test('TV uses its outlet POS menu and updates when POS visibility changes', async ({page}) => {
  const sockets: any[] = [];
  let visible = true;
  const requests: string[] = [];
  await page.setViewportSize({width:1920,height:1080});
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.routeWebSocket('**/ws/**', socket => { sockets.push(socket); });
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    let data: any = {};
    if (path.includes('branches')) data = [{id:1,name:'Main',branch_code:'MAIN'},{id:2,name:'Outlet B',branch_code:'B'}];
    else if (path.endsWith('/catalog/menu/')) {
      requests.push(url.search);
      const correct = url.searchParams.get('outlet_id') === '2' && url.searchParams.get('channel') === 'tv';
      const names = correct ? (visible ? ['Outlet B POS item'] : []) : ['Wrong outlet website item'];
      data = {branch_id:2,channel:'tv',categories:[{id:'food',name:'Food',products:names.map((name,i)=>({
        id:`item-${i}`,category:'food',name,base_price:'200.00',is_available:true,show_on_pos:true,
        images:[],variants:[],modifier_groups:[],dietary_tags:[],
      }))}]};
    } else if (path.includes('/orders/display/')) data = {tickets:[]};
    await route.fulfill({json:data});
  });
  await page.goto('/tv?outlet_id=2');
  await expect(page.locator('.tv-menu-page').first()).toContainText('Outlet B POS item');
  await expect(page.locator('.tv-menu-screen')).not.toContainText('Wrong outlet website item');
  expect(requests.some(query=>query.includes('outlet_id=2') && query.includes('channel=tv'))).toBeTruthy();
  visible = false;
  for (const socket of sockets) if (socket.url().includes('/outlets/2/menu/'))
    socket.send(JSON.stringify({event_type:'MENU_UPDATED',revision:2}));
  await expect(page.locator('.tv-menu-screen')).not.toContainText('Outlet B POS item');
  visible = true;
  for (const socket of sockets) if (socket.url().includes('/outlets/2/menu/'))
    socket.send(JSON.stringify({event_type:'MENU_UPDATED',revision:3}));
  await expect(page.locator('.tv-menu-page').first()).toContainText('Outlet B POS item');
});

test('TV menu fits eight products in two rows with compact header and footer',async({page})=>{
  await page.setViewportSize({width:1920,height:1080});
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.routeWebSocket('**/ws/**',()=>{});
  await page.route('**/api/v1/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    let data:any={};
    if(path.includes('branches'))data=[{id:1,name:'TV Outlet',branch_code:'TV'}];
    else if(path.endsWith('/catalog/menu/'))data={categories:[{id:'food',name:'Food',products:Array.from({length:12},(_,i)=>({id:`item-${i}`,category:'food',name:`Menu item ${i+1}`,description:'Fresh food',base_price:'200.00',variants:[],modifier_groups:[],images:[],dietary_tags:[],is_available:true,is_web_visible:true}))}]};
    else if(path.includes('/orders/display/'))data={tickets:[]};
    await route.fulfill({json:data});
  });
  await page.goto('/tv');
  await expect(page.getByRole('heading',{name:'Our Menu',exact:true})).toBeVisible();
  const first=page.locator('.tv-menu-page').first();
  await expect(first.locator('article')).toHaveCount(8);
  for(const size of [{width:1920,height:1080},{width:1366,height:768}]){
    await page.setViewportSize(size);
    const boxes=await first.locator('article').evaluateAll(nodes=>nodes.map(node=>{const r=node.getBoundingClientRect();return {top:r.top,bottom:r.bottom};}));
    expect(new Set(boxes.map(r=>Math.round(r.top))).size).toBe(2);
    const header=await page.locator('header').boundingBox();
    const footer=await page.locator('footer').boundingBox();
    for(const box of boxes){expect(box.top).toBeGreaterThanOrEqual(header!.y+header!.height);expect(box.bottom).toBeLessThanOrEqual(footer!.y);}
  }
  await expect(page.locator('.tv-menu-screen')).not.toContainText(/Tihar|Chhath|Diwali/i);
});
