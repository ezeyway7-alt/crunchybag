import {test,expect} from '@playwright/test';

test('customer submits a dummy table order without opening WhatsApp or calling production',async({page})=>{
  const external=[];
  page.on('request',request=>{if(!request.url().startsWith('http://127.0.0.1:3200/'))external.push(request.url());});
  await page.goto('/?table=T-04');
  await expect(page.getByText('Dry run · message preview only, nothing is sent.')).toBeVisible();
  await expect(page.getByLabel('Table number')).toHaveValue('T-04');
  await page.getByLabel('Your name').fill('Test customer');
  await page.getByRole('spinbutton',{name:'Crispy Chicken Burger quantity'}).fill('2');
  await page.getByLabel('Order notes').fill('No onion');
  await expect(page.locator('#total')).toHaveText('NPR 500.00');
  await page.getByRole('button',{name:'Submit test order'}).click();
  await expect(page.getByRole('heading',{name:'Preview ready. Nothing was sent.'})).toBeVisible();
  await expect(page.locator('#message')).toContainText('2 × Crispy Chicken Burger');
  await expect(page.locator('#message')).toContainText('Table: T-04');
  await expect(page.locator('#message')).toContainText('Notes: No onion');
  const reference=await page.locator('#message').textContent();
  await page.reload();
  await page.getByRole('button',{name:'Submit test order'}).click();
  await expect(page.locator('#message')).toHaveText(reference);
  expect(external).toEqual([]);
});

test('owner setup requires its token and does not expose QR in dry-run mode',async({page})=>{
  await page.goto('/setup');
  await page.getByLabel('Setup token').fill('wrong-token');
  await page.getByRole('button',{name:'Open connection controls'}).click();
  await expect(page.getByRole('alert')).toContainText('setup token');
  await page.getByLabel('Setup token').fill('browser-test-token');
  await page.getByRole('button',{name:'Open connection controls'}).click();
  await expect(page.locator('#status')).toContainText('dry-run');
  await expect(page.getByRole('button',{name:'Connect WhatsApp'})).toBeDisabled();
  await expect(page.locator('#qr')).toBeHidden();
});
