import {expect,test} from '@playwright/test'
import {mkdir} from 'node:fs/promises'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const shots=resolve(fileURLToPath(new URL('../../screenshots/v2/',import.meta.url)))
const tabs=['ライブモニタリング','衝突予測','検知エリア設定','速度計測・キャリブレーション','イベント設定','イベント履歴','AIモデル性能評価','デバイス管理','展示会デモ']

test('V2 pages retain all features and capture redesigned surfaces at 1440x900',async({page})=>{
 await mkdir(shots,{recursive:true});const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message))
 await page.setViewportSize({width:1440,height:900});await page.goto('/');await expect(page.getByRole('heading',{name:tabs[0]})).toBeVisible()
 for(let i=0;i<tabs.length;i++){
  await page.getByRole('button',{name:tabs[i],exact:true}).click();await expect(page.getByRole('heading',{name:tabs[i],level:1})).toBeVisible();await page.waitForTimeout(300)
  if(i===8){const stage=page.getByTestId('warehouse-scene');await expect(stage).toBeVisible({timeout:15000});await expect(stage.locator('canvas')).toHaveCount(1,{timeout:15000});await expect.poll(async()=>Number(await stage.getAttribute('data-frame-index')),{timeout:15000}).toBeGreaterThanOrEqual(0)}
  await page.screenshot({path:resolve(shots,`0${i+1}-${['monitor','collision','zones','speed','rules','history','models','device','demo'][i]}.png`),fullPage:true})
 }
 await page.getByTestId('warehouse-scene').waitFor();await expect(page.locator('.warehouse-canvas canvas')).toHaveCount(1)
 expect(errors).toEqual([])
 for(const lang of ['en','ko','ja']){await page.getByLabel('Language').selectOption(lang);await expect(page.getByTestId('warehouse-scene')).toBeVisible()}
})

test('3D stage consumes selected deterministic C++ frame and camera controls respond',async({page})=>{
 await page.goto('/#demo');if(process.env.SENTRIVA_REPLAY_URL)expect(new URL(page.url()).host).toBe(new URL(process.env.SENTRIVA_REPLAY_URL).host);const stage=page.getByTestId('warehouse-scene');await expect(stage).toBeVisible({timeout:15000});await expect(stage.locator('canvas')).toHaveCount(1,{timeout:15000})
 const choose=page.locator('.scenario-list-v2 button');await choose.nth(1).click();await expect(choose.nth(1)).toHaveClass(/selected/)
 const frameIndex=await stage.getAttribute('data-frame-index');expect(Number(frameIndex)).toBeGreaterThanOrEqual(0)
 const slider=page.getByRole('slider',{name:'再生位置'});await slider.fill('2.2');await expect(stage.locator('.warehouse-risk')).toBeVisible();await expect(stage.locator('.warehouse-risk')).toContainText('TTC')
 await expect(page.locator('.demo-state-grid>div').first()).toContainText('発生中')
 await page.getByRole('button',{name:'俯瞰',exact:true}).click();await expect(page.getByRole('button',{name:'俯瞰',exact:true})).toHaveClass(/chosen/)
 await page.getByRole('button',{name:'追跡',exact:true}).click();await expect(page.getByLabel('追跡対象')).toBeVisible()
 const count=Number(await stage.getAttribute('data-track-count'));expect(count).toBeGreaterThan(0)
 const before=Number(await stage.getAttribute('data-frame-index'));await slider.fill('3.2');await expect.poll(async()=>Number(await stage.getAttribute('data-frame-index'))).not.toBe(before)
})
