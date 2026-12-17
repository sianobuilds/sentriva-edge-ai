import { expect, test, type Page } from '@playwright/test'
import type { Frame } from '../src/types'
import { fileURLToPath } from 'node:url'

async function capture(page: Page, name: string) {
  if (process.env.SENTRIVA_CAPTURE !== '1') return
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({path: fileURLToPath(new URL(`../../screenshots/${name}.png`, import.meta.url)), animations:'disabled'})
}

test.afterEach(async ({page}) => {
  if (!page.isClosed()) await page.request.post('/api/inference/stop').catch(() => {})
})

test('Japanese portal opens the recorded sample and renders native live detections', async ({page}) => {
  const verified = new Set<string>()
  page.on('websocket', socket => {
    if (!socket.url().endsWith('/ws/inference')) return
    socket.on('framereceived', ({payload}) => {
      const frame: Frame | null = JSON.parse(String(payload)).frame
      if (frame?.mode === 'LIVE INFERENCE' && frame.model_id &&
          [0, 1].every(id => frame.tracks.some(track => track.class_id === id &&
            track.tracking_status !== 'OCCLUDED' && track.track_id > 0 &&
            track.bbox.every(Number.isFinite) && track.bbox[2] > 0 && track.bbox[3] > 0))) verified.add(frame.model_id)
    })
  })
  await page.goto('/')
  await expect(page.getByRole('heading', {name:'ライブモニタリング'})).toBeVisible()
  await expect(page.getByText('接続中', {exact:true})).toBeVisible()
  await page.getByRole('button',{name:'解析開始',exact:true}).click()
  const frameImage = page.getByTestId('video-stage').locator('img')
  await expect(frameImage).toHaveAttribute('src', /^data:image\/jpeg;base64,/)
  await expect(page.getByText('ONNX Runtime CPU',{exact:true})).toBeVisible()
  await expect.poll(() => verified.has('fp32')).toBe(true)
  const boxes = page.getByLabel('検出ボックス',{exact:true})
  await boxes.uncheck()
  await expect(boxes).not.toBeChecked()
  await boxes.check()
  await page.getByRole('button',{name:'一時停止',exact:true}).click()
  await expect(page.getByText('一時停止中',{exact:true})).toBeVisible()
  await capture(page, '01-live-monitoring')
  await page.getByRole('button',{name:'再開',exact:true}).click()
  await expect(page.getByText('解析中',{exact:true})).toBeVisible()
  await page.getByLabel('モデル',{exact:true}).selectOption('int8')
  await expect.poll(() => verified.has('int8'),{timeout:10_000}).toBe(true)
  await page.getByRole('button',{name:'解析停止',exact:true}).click()
  await expect(page.getByText('停止',{exact:true})).toBeVisible()
})

test('polygon editor saves and edits normalized points and persists on reload', async ({page}) => {
  await page.goto('/#zones')
  await page.getByRole('button',{name:'エリアを作成',exact:true}).click()
  await page.getByLabel('名称',{exact:true}).fill('出荷通路')
  const canvas = page.getByTestId('overlay-canvas')
  const box = (await canvas.boundingBox())!
  for (const [x,y] of [[.28,.28],[.56,.28],[.55,.53],[.27,.55]]) {
    await canvas.click({position:{x:box.width*x,y:box.height*y}})
  }
  await page.getByRole('button',{name:'保存',exact:true}).click()
  await expect(page.getByText('設定を保存しました。')).toBeVisible()
  await page.getByRole('button',{name:/出荷通路/}).click()
  await page.getByLabel('名称',{exact:true}).fill('搬入口')
  await page.getByRole('button',{name:'保存',exact:true}).click()
  await expect(page.getByRole('button',{name:/搬入口/})).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button',{name:/搬入口/})).toBeVisible()
  const data = await (await page.request.get('/api/zones')).json()
  expect(data[0].vertices).toHaveLength(4)
  expect(data[0].vertices.flat().every((v:number) => v >= 0 && v <= 1)).toBe(true)
  await page.getByRole('button',{name:/搬入口/}).click()
  await capture(page, '03-zone-editor')
})

test('speed line editor and event confirmation settings are stored', async ({page}) => {
  await page.goto('/#speed')
  await page.getByRole('button',{name:'測定線',exact:true}).click()
  await page.getByRole('button',{name:'測定線を作成',exact:true}).click()
  const canvas = page.getByTestId('overlay-canvas')
  const box = (await canvas.boundingBox())!
  for (const [x,y] of [[.3,.35],[.3,.66],[.62,.34],[.62,.66]]) {
    await canvas.click({position:{x:box.width*x,y:box.height*y}})
  }
  await page.getByLabel('速度制限 (km/h)',{exact:true}).fill('7')
  await page.getByRole('button',{name:'保存',exact:true}).click()
  await expect(page.getByText('設定を保存しました。')).toBeVisible()
  expect((await (await page.request.get('/api/speed/lines')).json())[0].limit).toBe(7)
  await page.getByRole('button',{name:'イベント設定',exact:true}).click()
  await page.getByLabel('発生確認時間 (秒)',{exact:true}).fill('0.15')
  await page.getByRole('button',{name:'保存',exact:true}).click()
  await expect(page.getByText('設定を保存しました。')).toBeVisible()
  expect((await (await page.request.get('/api/event-rules')).json()).COLLISION_RISK.enter).toBe(.15)
  await capture(page, '05-event-settings')
})

test('exhibition runs native events, full screen, event detail and export', async ({page}) => {
  await page.goto('/#demo')
  await expect(page.getByRole('heading',{name:'展示会デモ'})).toBeVisible()
  await page.getByRole('button',{name:'全画面表示',exact:true}).click()
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true)
  await page.evaluate(() => document.exitFullscreen())
  await page.getByRole('button',{name:'解析開始',exact:true}).click()
  await expect(page.getByTestId('video-stage').locator('img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/)
  await expect(page.getByText('衝突リスク',{exact:true}).last()).toBeVisible({timeout:10_000})
  await expect.poll(async () => (await (await page.request.get('/api/events')).json()).length).toBeGreaterThan(0)
  await capture(page, '09-exhibition-demo')
  await page.getByRole('button',{name:'イベント履歴',exact:true}).click()
  const row = page.getByRole('row').filter({hasText:'テストデータ'})
  await expect(row.first()).toBeVisible()
  await row.first().getByRole('button').click()
  const detail = page.getByRole('dialog',{name:'イベント詳細'})
  await expect(detail).toBeVisible()
  await expect(detail.getByText('イベント状態',{exact:true})).toBeVisible()
  await page.request.post('/api/inference/stop')
  await expect(detail.getByText('終了',{exact:true})).toBeVisible()
  await capture(page, '06-event-history')
  const exported = await page.request.get('/api/events/export?format=json')
  expect((await exported.json())[0].test_data).toBe(true)
  await detail.getByRole('button',{name:'閉じる',exact:true}).click()
  await page.getByLabel('実行モード',{exact:true}).selectOption('LIVE INFERENCE')
  await expect(row).toHaveCount(0)
  await page.getByLabel('実行モード',{exact:true}).selectOption('SYNTHETIC SCENARIO TEST')
  await expect(row.first()).toBeVisible()
  const downloaded = page.waitForEvent('download')
  await page.getByRole('link',{name:'CSV',exact:true}).click()
  expect((await downloaded).suggestedFilename()).toMatch(/\.csv$/)
})

test('recent events includes both overlapping zone alerts and restores them after reload', async ({page}) => {
  await page.goto('/#demo')
  await expect(page.getByText('接続中',{exact:true})).toBeVisible()
  const current = await (await page.request.get('/api/configuration')).json()
  current.source_scope = 'scenario-pedestrian'
  current.zones = ['zone-one','zone-two'].map(id => ({
    id, name: id, type: 'PEDESTRIAN_ZONE', vertices: [[0,0],[1,0],[1,1],[0,1]]
  }))
  current.rules.PEDESTRIAN_ZONE_INTRUSION.enter = 0
  expect((await page.request.post('/api/configuration', {data:current})).ok()).toBe(true)
  expect((await page.request.post('/api/demo/start', {data:{scenario_id:'pedestrian',apply_preset:false}})).ok()).toBe(true)
  const alerts = page.locator('.signal').filter({hasText:'歩行者エリア侵入'})
  await expect(alerts).toHaveCount(2)
  await page.reload()
  await expect(alerts).toHaveCount(2)
})

test('actual model measurements, device status and language switching', async ({page}) => {
  await page.goto('/#models')
  await expect(page.getByRole('heading',{name:'AIモデル性能評価'})).toBeVisible()
  await expect(page.getByRole('columnheader',{name:'INT8',exact:true})).toBeVisible()
  await expect(page.getByText('test · 213 images')).toBeVisible()
  await expect(page.getByText('70.75 %',{exact:true})).toBeVisible()
  await expect(page.getByText('70.50 %',{exact:true})).toBeVisible()
  await capture(page, '07-model-evaluation')
  await page.getByRole('button',{name:'デバイス管理',exact:true}).click()
  await expect(page.getByText('カメラ未接続',{exact:true})).toBeVisible()
  await capture(page, '08-device-management')
  await page.getByLabel('Language').selectOption('ko')
  await expect(page.getByRole('heading',{name:'디바이스 관리'})).toBeVisible()
  await page.getByLabel('Language').selectOption('en')
  await expect(page.getByRole('heading',{name:'Device management'})).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading',{name:'Device management'})).toBeVisible()
})

test('recorded inference replay synchronizes the original browser video', async ({page}) => {
  await page.goto('/')
  await page.getByLabel('実行モード',{exact:true}).selectOption('RECORDED INFERENCE REPLAY')
  await page.getByRole('button',{name:'解析開始',exact:true}).click()
  const video = page.getByTestId('video-stage').locator('video')
  await expect(video).toBeVisible()
  await expect.poll(() => video.evaluate(element => (element as HTMLVideoElement).currentTime)).toBeGreaterThan(.5)
  await expect(page.getByTestId('video-stage').getByText('記録済み推論リプレイ')).toBeVisible()
  const before = await (await page.request.get('/api/inference/status')).json()
  await page.getByLabel('実行モード',{exact:true}).selectOption('LIVE INFERENCE')
  const playhead = page.getByRole('slider',{name:'再生位置',exact:true})
  await playhead.press('PageUp')
  await playhead.press('Enter')
  await expect.poll(async () => (await (await page.request.get('/api/inference/status')).json()).run_id).not.toBe(before.run_id)
  await expect.poll(() => video.evaluate(element => (element as HTMLVideoElement).currentTime)).toBeGreaterThan(2)
  expect((await (await page.request.get('/api/inference/status')).json()).mode).toBe('RECORDED INFERENCE REPLAY')
})

test('calibration validates and persists, collision tab renders tracked predictions', async ({page}) => {
  await page.goto('/#speed')
  await expect(page.getByText('接続中',{exact:true})).toBeVisible()
  const canvas = page.getByTestId('overlay-canvas')
  const box = (await canvas.boundingBox())!
  const corners = [[.20,.25],[.78,.25],[.80,.70],[.21,.70]]
  const world = [[0,0],[8,0],[8,5],[0,5]]
  for (const [i,[x,y]] of corners.entries()) {
    await canvas.click({position:{x:box.width*x,y:box.height*y}})
    await page.getByLabel(`${i + 1} X (m)`,{exact:true}).fill(String(world[i][0]))
    await page.getByLabel(`${i + 1} Y (m)`,{exact:true}).fill(String(world[i][1]))
  }
  await page.getByRole('button',{name:'行列を検証',exact:true}).click()
  await expect(page.getByText(/RMS 0.000 m/)).toBeVisible()
  await page.getByRole('button',{name:'保存',exact:true}).click()
  await expect(page.getByText('設定を保存しました。')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('3 Y (m)',{exact:true})).toHaveValue('5')
  await capture(page, '04-speed-calibration')
  await page.getByRole('button',{name:'展示会デモ',exact:true}).click()
  await page.getByRole('button',{name:'解析開始',exact:true}).click()
  await page.getByRole('button',{name:'衝突予測',exact:true}).click()
  await expect(page.getByRole('heading',{name:'追跡ペア',exact:true})).toBeVisible()
  await expect(page.getByText(/Person #1 · Forklift #2/)).toBeVisible()
  await expect(page.getByText('TTC',{exact:true})).toBeVisible()
  await capture(page, '02-collision-prediction')
})

test('overspeed is captured, exhibition loops and reset preserves history', async ({page}) => {
  await page.goto('/#demo')
  await expect(page.getByText('接続中',{exact:true})).toBeVisible()
  await page.getByRole('combobox').last().selectOption('overspeed')
  await page.getByLabel('自動リピート',{exact:true}).check()
  await page.getByRole('button',{name:'解析開始',exact:true}).click()
  await expect.poll(async () => {
    const list = await (await page.request.get('/api/events?event_type=FORKLIFT_OVERSPEED')).json()
    return list.length
  }, {timeout:16_000}).toBeGreaterThanOrEqual(2)
  const events = await (await page.request.get('/api/events?event_type=FORKLIFT_OVERSPEED')).json()
  expect(events[0].test_data).toBe(true)
  expect(events[0].details.kmh).toBeGreaterThan(events[0].details.limit)
  const snapshot = await page.request.get(events[0].snapshot_path)
  expect(snapshot.headers()['content-type']).toBe('image/jpeg')
  expect((await snapshot.body()).subarray(0,2).toString('hex')).toBe('ffd8')
  await page.getByRole('button',{name:'デモをリセット',exact:true}).click()
  await expect.poll(async () => (await (await page.request.get('/api/inference/status')).json()).state).toBe('idle')
  await expect(page.getByTestId('video-stage').locator('img')).toHaveCount(0)
  expect((await (await page.request.get('/api/events?event_type=FORKLIFT_OVERSPEED')).json()).length).toBeGreaterThanOrEqual(2)
})

test('device exports and imports configuration and restarts the selected run', async ({page}) => {
  await page.goto('/#device')
  await expect(page.getByText('接続中',{exact:true})).toBeVisible()
  const downloaded = page.waitForEvent('download')
  await page.getByRole('button',{name:'エクスポート',exact:true}).click()
  expect((await downloaded).suggestedFilename()).toBe('sentriva-config.json')
  const config = await (await page.request.get('/api/configuration')).json()
  config.detector_threshold = .41
  await page.locator('input[type=file]').setInputFiles({name:'profile.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify(config))})
  await expect(page.getByText('設定を保存しました。')).toBeVisible()
  expect((await (await page.request.get('/api/configuration')).json()).detector_threshold).toBe(.41)
  await page.getByLabel('モデル',{exact:true}).selectOption('int8')
  await expect.poll(async () => (await (await page.request.get('/api/models')).json()).active).toBe('int8')
  const started = await (await page.request.post('/api/demo/start',{data:{scenario_id:'normal'}})).json()
  await page.getByRole('button',{name:'解析エンジン再起動',exact:true}).click()
  await expect.poll(async () => (await (await page.request.get('/api/inference/status')).json()).run_id).not.toBe(started.run_id)
  await page.getByRole('button',{name:'更新',exact:true}).click()
  await expect(page.getByText('SYNTHETIC SCENARIO TEST stopped',{exact:true})).toBeVisible()
})

test('benchmark button creates a new host measurement', async ({page}) => {
  test.setTimeout(45_000)
  await page.goto('/#models')
  await expect(page.getByRole('columnheader',{name:'FP32',exact:true})).toBeVisible()
  const previous = await (await page.request.get('/api/benchmarks')).json()
  await page.getByRole('button',{name:'ベンチマーク実行',exact:true}).click()
  await expect.poll(async () => {
    const current = await (await page.request.get('/api/benchmarks')).json()
    return current.state === 'complete' && current.items[0].id !== previous.items[0].id
  },{timeout:32_000}).toBe(true)
})
