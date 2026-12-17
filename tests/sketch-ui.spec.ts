import { test, expect } from '@playwright/test';
import { Pool } from 'pg';
import { randomUUID, createHmac } from 'node:crypto';

test('save and restore both instruments through the private sketch library', async ({ page, context, baseURL }) => {
  test.skip(!process.env.DATABASE_URL || !process.env.BETTER_AUTH_SECRET, 'Requires migrated test database and auth secret');
  test.setTimeout(90000);
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const id = randomUUID(), token = randomUUID();
  try {
    await pool.query('INSERT INTO "user" (id,name,email,email_verified) VALUES ($1,$2,$3,true)', [id,'Sketch UI test',id+'@example.test']);
    await pool.query('INSERT INTO "session" (id,token,user_id,expires_at) VALUES ($1,$2,$3,now()+interval \'1 hour\')', [randomUUID(),token,id]);
    const signature = createHmac('sha256', process.env.BETTER_AUTH_SECRET!).update(token).digest('base64');
    await context.addCookies([{ name:'better-auth.session_token', value:encodeURIComponent(token+'.'+signature), url:baseURL! }]);
    await page.goto('/lab/dsp-for-artists/make-some-art');
    await page.getByRole('button',{name:'More tutorial actions'}).click();
    await page.getByRole('menuitem',{name:'Save Sketch',exact:true}).click();
    await page.getByRole('textbox',{name:'Name',exact:true}).fill('DSP snapshot');
    await page.getByRole('dialog').getByRole('button',{name:'Save',exact:true}).click();
    await expect(page.getByText('Sketch saved.',{exact:true})).toBeVisible();
    await page.goto('/instruments/wave-interference');
    await page.getByRole('button',{name:'Sketch actions'}).click();
    await page.getByRole('menuitem',{name:'Save Sketch',exact:true}).click();
    await page.getByRole('textbox',{name:'Name',exact:true}).fill('Wave snapshot');
    await page.getByRole('dialog').getByRole('button',{name:'Save',exact:true}).click();
    await expect(page.getByText('Sketch saved.',{exact:true})).toBeVisible();
    await page.goto('/account/sketches');
    await expect(page.getByRole('heading',{name:'My Sketches'})).toBeVisible();
    const dsp = page.locator('.MuiCard-root').filter({hasText:'DSP snapshot'});
    await dsp.getByRole('button',{name:'Rename'}).click();
    await page.getByRole('dialog').getByRole('textbox',{name:'Name'}).fill('Renamed DSP');
    await page.getByRole('dialog').getByRole('button',{name:'Rename'}).click();
    await expect(page.getByText('Renamed DSP',{exact:true})).toBeVisible();
    await page.locator('.MuiCard-root').filter({hasText:'Renamed DSP'}).getByRole('button',{name:'Open'}).click();
    await expect(page).toHaveURL(/\/lab\/dsp-for-artists\/make-some-art\?savedSketch=/);
    await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem('postoccupancy:open-sketch'))).toBeNull();
    await page.reload();
    await expect(page.getByText('Renamed DSP',{exact:true})).toBeVisible();
    await page.goto('/account/sketches');
    await page.locator('.MuiCard-root').filter({hasText:'Wave snapshot'}).getByRole('button',{name:'Open'}).click();
    await expect(page).toHaveURL(/\/instruments\/wave-interference\?savedSketch=/);
    await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem('postoccupancy:open-sketch'))).toBeNull();
    await expect(page.getByText('Wave snapshot',{exact:true})).toBeVisible();
    await page.reload();
    await expect(page.getByText('Wave snapshot',{exact:true})).toBeVisible();
    await page.goto('/account/sketches');
    await page.locator('.MuiCard-root').filter({hasText:'Wave snapshot'}).getByRole('button',{name:'Delete'}).click();
    await page.getByRole('dialog').getByRole('button',{name:'Delete',exact:true}).click();
    await expect(page.getByText('Wave snapshot',{exact:true})).toHaveCount(0);
    await context.clearCookies();
    await page.goto('/account/sketches');
    await expect(page).toHaveURL(/\/account\/sign-in$/);
  } finally {
    await pool.query('DELETE FROM "user" WHERE id=$1',[id]);
    await pool.end();
  }
});
