import {expect,test} from '@playwright/test'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'

const navNames=['ライブモニタリング','衝突予測','検知エリア設定','速度計測・キャリブレーション','イベント設定','イベント履歴','AIモデル性能評価','デバイス管理','展示会デモ']
const shotDir=resolve(fileURLToPath(new URL('.',import.meta.url)),'../../screenshots/public-replay')

test('all nine interactive pages render and capture in Japanese',async({page})=>{
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message))
 await page.goto('/');await expect(page.getByRole('heading',{name:navNames[0]})).toBeVisible()
 await expect(page.getByLabel('解析ソース')).toBeVisible();await expect(page.getByTestId('video-stage')).toBeVisible()
 for(let i=0;i<navNames.length;i++){
  const tab=page.getByRole('button',{name:navNames[i],exact:true});await tab.click()
  await expect(page.getByRole('heading',{name:navNames[i],level:1})).toBeVisible()
  await page.waitForTimeout(180)
  await page.screenshot({path:resolve(shotDir,`0${i+1}-${['monitor','collision','zones','speed','rules','history','models','device','demo'][i]}.png`),fullPage:true})
 }
 expect(errors).toEqual([])
 await page.getByLabel('Language').selectOption('en');await expect(page.getByRole('heading',{name:'Exhibition demo',level:1})).toBeVisible()
 await page.getByLabel('Language').selectOption('ko');await expect(page.getByRole('heading',{name:'전시회 데모',level:1})).toBeVisible()
 await page.getByLabel('Language').selectOption('ja')
})

test('synthetic scenario playback recomputes rules and speed with saved browser settings',async({page})=>{
 await page.goto('/')
 await page.getByRole('button',{name:'展示会デモ',exact:true}).click()
 const scenarios=['normal','collision','pedestrian','forklift','loading','overspeed']
 const choose=page.locator('.scenario-list-v2 button')
 for(let i=0;i<scenarios.length;i++){await choose.nth(i).click();await expect(choose.nth(i)).toHaveClass(/selected/)}
 await choose.nth(1).click()
 await page.getByLabel('SENTRIVA').getByRole('button',{name:'衝突予測',exact:true}).click()
 await expect(page.getByLabel('安全包絡距離 (m)')).toBeVisible()
 const safe=page.getByLabel('安全包絡距離 (m)');await safe.fill('0.2')
 await page.getByRole('button',{name:'保存',exact:true}).click()
 await expect(safe).toHaveValue('0.2')
 await page.getByLabel('SENTRIVA').getByRole('button',{name:'速度計測・キャリブレーション',exact:true}).click()
 await page.getByLabel('解析ソース').selectOption('overspeed')
 const slider=page.getByRole('slider',{name:'再生位置'}).first()
 await slider.fill('4.1')
 await expect(page.getByText('6.0 km/h')).toBeVisible()
 await page.getByLabel('SENTRIVA').getByRole('button',{name:'イベント履歴',exact:true}).click()
 await page.getByLabel('Language').selectOption('en')
 await page.getByLabel('Result provenance').selectOption('browser')
 await expect(page.getByRole('row').filter({hasText:'Forklift overspeed'})).toBeVisible()
 await page.getByLabel('Language').selectOption('ja')
 await page.reload()
 await page.getByLabel('SENTRIVA').getByRole('button',{name:'衝突予測',exact:true}).click()
 await page.getByLabel('解析ソース').selectOption('collision')
 await expect(page.getByLabel('安全包絡距離 (m)')).toHaveValue('0.2')
})

test('polygon presets, validation and downloads stay session-local',async({page})=>{
 await page.goto('/');await page.getByRole('button',{name:'検知エリア設定',exact:true}).click()
 await expect(page.getByLabel('解析ソース')).toBeVisible();await page.getByLabel('解析ソース').selectOption('fp32')
 await expect(page.getByText('P · Walkway')).toBeVisible()
 await page.getByRole('button',{name:'エリアを作成'}).click()
 const canvas=page.getByTestId('overlay-canvas');const box=(await canvas.boundingBox())!
 for(const [x,y] of [[.2,.2],[.45,.2],[.35,.5]])await canvas.click({position:{x:x*box.width,y:y*box.height}})
 await page.getByLabel('名称',{exact:true}).fill('Test ingress')
 await page.getByRole('button',{name:'保存',exact:true}).click()
 await expect(page.getByText('Test ingress')).toBeVisible()
 await page.getByRole('button',{name:'イベント履歴',exact:true}).click()
 await expect(page.getByRole('button',{name:'CSV'})).toBeVisible()
 const json=page.waitForEvent('download');await page.getByRole('button',{name:'JSON'}).click();await expect(await json).toBeTruthy()
})
