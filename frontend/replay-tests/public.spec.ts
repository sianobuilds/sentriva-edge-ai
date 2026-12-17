import { expect, test } from '@playwright/test'

type RecordedTrack = {class_name:string; track_id:number; confidence:number; bbox:[number,number,number,number]}
type RecordedFrame = {timestamp:number; width:number; height:number; tracks:RecordedTrack[]}

test('public replay serves real tracks, playable media, and working overlay controls', async ({page, request}) => {
  const media = await request.head('/replay/clip.webm')
  expect(media.ok()).toBe(true)
  expect(media.headers()['content-type']).toContain('video/webm')
  const tracks: {frames:RecordedFrame[]} = await (await request.get('/replay/tracks.json')).json()
  expect(tracks.frames).toHaveLength(244)
  expect(new Set(tracks.frames.flatMap(item => item.tracks.map(track => track.class_name))))
    .toEqual(new Set(['Person','Forklift']))
  await page.addInitScript(() => {
    const context = CanvasRenderingContext2D.prototype
    const {clearRect, strokeRect, fillText} = context
    context.clearRect = function(...args) {
      if (this.canvas.dataset.testid === 'overlay-canvas') {
        this.canvas.dataset.labels = '[]'; this.canvas.dataset.boxes = '[]'
      }
      clearRect.apply(this,args)
    }
    context.strokeRect = function(...args) {
      if (this.canvas.dataset.testid === 'overlay-canvas') {
        this.canvas.dataset.boxes = JSON.stringify([...JSON.parse(this.canvas.dataset.boxes || '[]'), args])
      }
      strokeRect.apply(this,args)
    }
    context.fillText = function(...args) {
      if (this.canvas.dataset.testid === 'overlay-canvas') {
        this.canvas.dataset.labels = JSON.stringify([...JSON.parse(this.canvas.dataset.labels || '[]'), args[0]])
      }
      fillText.apply(this,args)
    }
  })
  const apiRequests: string[] = []
  page.on('request', req => {if (/^\/(api|ws)\//.test(new URL(req.url()).pathname)) apiRequests.push(req.url())})
  await page.goto('/')
  await expect(page.getByRole('heading',{name:'ライブモニタリング'})).toBeVisible()
  await page.locator('.replay-player').getByRole('button',{name:'再生',exact:true}).click()
  const video = page.getByTestId('video-stage').locator('video')
  await expect.poll(() => video.evaluate(element => (element as HTMLVideoElement).currentTime)).toBeGreaterThan(.4)
  expect(await video.evaluate(element => [(element as HTMLVideoElement).videoWidth,(element as HTMLVideoElement).videoHeight])).toEqual([1920,1080])
  await page.locator('.replay-player').getByRole('button',{name:'一時停止',exact:true}).click()
  const canvas = page.getByTestId('overlay-canvas')
  const frame = tracks.frames.find(item => item.timestamp > 2 && item.tracks.length >= 2)!
  const target = frame.timestamp + .04
  await video.evaluate((element, at) => {(element as HTMLVideoElement).currentTime = at}, target)
  await expect.poll(() => video.evaluate((element, at) => Math.abs((element as HTMLVideoElement).currentTime - at), target)).toBeLessThan(.02)
  await expect.poll(async () => JSON.parse((await canvas.getAttribute('data-labels')) || '[]')).toEqual(
    frame.tracks.map(track => `${track.class_name} #${track.track_id} ${Math.round(track.confidence * 100)}%`))
  await expect.poll(() => canvas.evaluate((element, recorded) => {
    const bounds = element.getBoundingClientRect()
    const width = Math.min(bounds.width, bounds.height * recorded.width / recorded.height)
    const height = width * recorded.height / recorded.width
    const actual: number[][] = JSON.parse((element as HTMLCanvasElement).dataset.boxes || '[]')
    return actual.length === recorded.tracks.length && recorded.tracks.every((track, i) => {
      const [x,y,w,h] = track.bbox
      const projected = [(bounds.width - width) / 2 + x * width, (bounds.height - height) / 2 + y * height, w * width, h * height]
      return actual[i].every((value, coordinate) => Math.abs(value - projected[coordinate]) < 1)
    })
  }, frame)).toBe(true)
  const ink = () => canvas.evaluate(element => {
    const surface = element as HTMLCanvasElement
    const pixels = surface.getContext('2d')!.getImageData(0,0,surface.width,surface.height).data
    return pixels.some((value, index) => index % 4 === 3 && value > 0)
  })
  await expect.poll(ink).toBe(true)
  for (const label of ['検出ボックス','トラッキングID','信頼度','移動軌跡','検知エリア設定','測定線','予測経路']) await page.getByLabel(label,{exact:true}).uncheck()
  await expect.poll(ink).toBe(false)
  await page.locator('.replay-player').getByRole('slider',{name:'再生位置'}).press('End')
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
  await page.getByRole('button',{name:'エリアを作成'}).click()
  const canvas = page.getByTestId('overlay-canvas')
  const bounds = (await canvas.boundingBox())!
  for (const [x,y] of [[.25,.30],[.6,.4],[.45,.65]]) {
    await canvas.click({position:{x:x*bounds.width,y:y*bounds.height}})
  }
  await page.getByLabel('名称',{exact:true}).fill('搬入口')
  await page.getByRole('button',{name:'保存',exact:true}).click()
  await expect(page.getByText('設定を保存しました。')).toBeVisible()
  await page.getByRole('button',{name:'AIモデル性能評価',exact:true}).click()
  const report=page.locator('.panel').filter({has:page.getByRole('heading',{name:'クラス別ホールドアウト評価'})})
  const forklift = report.getByRole('row').filter({hasText:'Forklift'})
  await expect(forklift).toHaveCount(2)
  await expect(forklift.first()).toContainText('79.96 %')
  await page.getByRole('button',{name:'検知エリア設定',exact:true}).click()
  await page.reload()
  await page.getByRole('button',{name:'搬入口',exact:false}).click()
  await expect(page.getByLabel('名称',{exact:true})).toHaveValue('搬入口')
  await page.getByLabel('Language').selectOption('en')
  await expect(page.getByRole('heading',{name:'Detection zones',level:1})).toBeVisible()
  await page.getByLabel('Language').selectOption('ko')
  await expect(page.getByRole('heading',{name:'감지 구역',level:1})).toBeVisible()
})
