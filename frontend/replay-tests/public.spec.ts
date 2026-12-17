import { expect, test } from '@playwright/test'

test('public replay serves real tracks, playable media, and working overlay controls', async ({page, request}) => {
  const bytes = await request.get('/replay/clip.webm')
  expect(bytes.ok()).toBe(true)
  expect((await bytes.body()).subarray(0,4).toString('hex')).toEqual('1a45dfa3')
  const tracks = await (await request.get('/replay/tracks.json')).json()
  expect(tracks.frames).toHaveLength(244)
  expect(new Set(tracks.frames.flatMap((item: {tracks:{class_name:string}[]}) => item.tracks.map(track => track.class_name))))
    .toEqual(new Set(['Person','Forklift']))
  const apiRequests: string[] = []
  page.on('request', req => {if (/^\/(api|ws)\//.test(new URL(req.url()).pathname)) apiRequests.push(req.url())})
  await page.goto('/')
  await expect(page.getByRole('heading',{name:'ライブモニタリング'})).toBeVisible()
  await page.getByRole('button',{name:'再生',exact:true}).click()
  const video = page.getByTestId('video-stage').locator('video')
  await expect.poll(() => video.evaluate(element => (element as HTMLVideoElement).currentTime)).toBeGreaterThan(.4)
  await page.getByRole('button',{name:'一時停止',exact:true}).click()
  const canvas = page.getByTestId('overlay-canvas')
  const ink = () => canvas.evaluate(element => {
    const surface = element as HTMLCanvasElement
    const pixels = surface.getContext('2d')!.getImageData(0,0,surface.width,surface.height).data
    return pixels.some((value, index) => index % 4 === 3 && value > 0)
  })
  await expect.poll(ink).toBe(true)
  for (const label of ['検出ボックス','トラッキングID','信頼度','移動軌跡']) await page.getByLabel(label,{exact:true}).uncheck()
  await expect.poll(ink).toBe(false)
  await page.getByRole('slider',{name:'再生位置'}).press('End')
  await expect.poll(() => video.evaluate(element => (element as HTMLVideoElement).currentTime)).toBeGreaterThan(20)
  await page.reload()
  await expect(page.getByLabel('検出ボックス',{exact:true})).not.toBeChecked()
  await page.getByLabel('検出ボックス',{exact:true}).check()
  await expect.poll(ink).toBe(true)
  expect(apiRequests).toEqual([])
})

test('public settings persist across navigation and refresh and show measured class results', async ({page}) => {
  await page.goto('/')
  await page.getByRole('button',{name:'検知エリア設定',exact:true}).click()
  await expect(page.getByTestId('video-stage').locator('video')).toBeVisible()
  const canvas = page.getByTestId('overlay-canvas')
  const bounds = (await canvas.boundingBox())!
  for (const [x,y] of [[.25,.30],[.6,.4],[.45,.65]]) {
    await canvas.click({position:{x:x*bounds.width,y:y*bounds.height}})
  }
  await page.getByLabel('名称',{exact:true}).fill('搬入口')
  await page.getByRole('button',{name:'保存',exact:true}).click()
  await expect(page.getByText('設定を保存しました。')).toBeVisible()
  await page.getByRole('button',{name:'AIモデル性能評価',exact:true}).click()
  const forklift = page.getByRole('row').filter({hasText:'Forklift'})
  await expect(forklift).toHaveCount(2)
  await expect(forklift.first()).toContainText('79.96 %')
  await page.getByRole('button',{name:'検知エリア設定',exact:true}).click()
  await page.reload()
  await expect(page.getByLabel('名称',{exact:true})).toHaveValue('搬入口')
  await page.getByLabel('Language').selectOption('en')
  await expect(page.getByRole('heading',{name:'Detection zones',level:1})).toBeVisible()
  await page.getByLabel('Language').selectOption('ko')
  await expect(page.getByRole('heading',{name:'감지 구역',level:1})).toBeVisible()
})
