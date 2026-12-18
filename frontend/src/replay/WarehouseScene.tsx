import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import type { Frame, Config } from '../types'
import { useTranslation } from 'react-i18next'

type View = 'iso'|'top'|'cctv'|'track'
const point=(u:number,v:number):[number,number]=>[(u-.5)*24,(v-.5)*16]
const palette={person:0x45d6e8,forklift:0xf3b54a,zone:0x25c89b,risk:0xef5350}

function makePerson(){
 const g=new THREE.Group(),shirt=new THREE.Mesh(new THREE.CapsuleGeometry(.26,.7,4,8),new THREE.MeshStandardMaterial({color:palette.person,roughness:.78}));shirt.position.y=1.05;g.add(shirt)
 const head=new THREE.Mesh(new THREE.SphereGeometry(.22,12,8),new THREE.MeshStandardMaterial({color:0xd9b38c}));head.position.y=1.68;g.add(head)
 const helmet=new THREE.Mesh(new THREE.SphereGeometry(.25,12,6,0,Math.PI*2,0,Math.PI/2),new THREE.MeshStandardMaterial({color:0xf5c451}));helmet.position.y=1.78;g.add(helmet)
 for(const x of [-.13,.13]){const leg=new THREE.Mesh(new THREE.CapsuleGeometry(.085,.48,3,6),new THREE.MeshStandardMaterial({color:0x344b61}));leg.position.set(x,.36,0);g.add(leg)}return g
}
function makeForklift(){
 const g=new THREE.Group(), yellow=new THREE.MeshStandardMaterial({color:palette.forklift,roughness:.58}),dark=new THREE.MeshStandardMaterial({color:0x263443,roughness:.85}),glass=new THREE.MeshStandardMaterial({color:0x70c7db,transparent:true,opacity:.48})
 const box=(w:number,h:number,d:number,mat:THREE.Material,x:number,y:number,z:number)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);m.castShadow=true;g.add(m)}
 box(1.35,.55,2.1,yellow,0,.6,0);box(.92,.95,.95,yellow,0,1.33,-.38);box(.72,.65,.55,glass,0,1.43,.44);box(.12,1.9,.14,dark,-.47,1.25,1.03);box(.12,1.9,.14,dark,.47,1.25,1.03);box(1.25,.11,.13,dark,0,2.19,1.03);box(.12,.12,1.1,dark,-.37,.13,1.57);box(.12,.12,1.1,dark,.37,.13,1.57)
 for(const x of [-.68,.68])for(const z of [-.68,.66]){const wheel=new THREE.Mesh(new THREE.CylinderGeometry(.22,.22,.16,12),dark);wheel.rotation.z=Math.PI/2;wheel.position.set(x,.25,z);wheel.castShadow=true;g.add(wheel)}return g
}
function warehouse(scene:THREE.Scene){
 scene.background=new THREE.Color(0x07111c);scene.fog=new THREE.Fog(0x07111c,28,58)
 scene.add(new THREE.HemisphereLight(0xb7d8ec,0x293747,2.1));const sun=new THREE.DirectionalLight(0xd7efff,2.4);sun.position.set(-8,18,9);sun.castShadow=true;scene.add(sun)
 const floor=new THREE.Mesh(new THREE.PlaneGeometry(28,20),new THREE.MeshStandardMaterial({color:0x172635,roughness:.93}));floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;scene.add(floor)
 const grid=new THREE.GridHelper(28,28,0x365264,0x263b4d);grid.position.y=.012;scene.add(grid)
 // aisle lanes and loading area
 const mark=(w:number,h:number,x:number,z:number,color:number,opacity=.8)=>{const m=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial({color,transparent:true,opacity,side:THREE.DoubleSide}));m.rotation.x=-Math.PI/2;m.position.set(x,.025,z);scene.add(m)}
 for(const z of [-4.4,4.4])mark(26,.055,0,z,0xe9b54c,.78)
 mark(7,3,-8,7,0x25b88a,.16)
 // modular rack frames with visible shelf beams and pallet loads
 for(const x of [-11,-8.8,8.8,11])for(const z of [-6,-3,0,3,6]){
  const upright=new THREE.Mesh(new THREE.BoxGeometry(.16,3.5,.16),new THREE.MeshStandardMaterial({color:0x28627a,metalness:.35}));upright.position.set(x,1.75,z);upright.castShadow=true;scene.add(upright)
 }
 for(const x of [-9.9,9.9])for(const y of [.55,1.8,3.05])for(const z of [-4.5,1.5,7.2]){
  const beam=new THREE.Mesh(new THREE.BoxGeometry(2.4,.12,.16),new THREE.MeshStandardMaterial({color:0xdb8c39,metalness:.2}));beam.position.set(x,y,z);scene.add(beam)
  for(let i=0;i<2;i++){const pallet=new THREE.Mesh(new THREE.BoxGeometry(.93,.65,.95),new THREE.MeshStandardMaterial({color:i?0x566e7f:0x536e73}));pallet.position.set(x+(i?-.52:.52),y+.38,z);pallet.castShadow=true;scene.add(pallet)}
 }
 // CCTV mast and fixed camera body
 const pole=new THREE.Mesh(new THREE.CylinderGeometry(.09,.13,5.2,8),new THREE.MeshStandardMaterial({color:0x8294a4,metalness:.55}));pole.position.set(12,2.6,-8);scene.add(pole)
 const cam=new THREE.Mesh(new THREE.BoxGeometry(.7,.35,.55),new THREE.MeshStandardMaterial({color:0x4b7185,metalness:.4}));cam.position.set(11.7,5.1,-8);cam.rotation.y=-.4;scene.add(cam)
 const lens=new THREE.Mesh(new THREE.CylinderGeometry(.13,.13,.12,12),new THREE.MeshStandardMaterial({color:0x45d6e8,emissive:0x064554}));lens.rotation.x=Math.PI/2;lens.position.set(11.7,5.1,-8.31);scene.add(lens)
}

export function WarehouseScene({frame,config,selectedTrack}:{frame:Frame|null;config:Config;selectedTrack?:number}){
 const {t}=useTranslation(), host=useRef<HTMLDivElement>(null), sceneRef=useRef<THREE.Scene>(), cameraRef=useRef<THREE.PerspectiveCamera>(), rendererRef=useRef<THREE.WebGLRenderer>(), dynamicRef=useRef<THREE.Group>(), [view,setView]=useState<View>('iso'),[track,setTrack]=useState<number|undefined>(selectedTrack)
 useEffect(()=>{if(!host.current)return;const scene=new THREE.Scene();warehouse(scene);const camera=new THREE.PerspectiveCamera(42,1,.1,100);camera.position.set(19,17,22);camera.lookAt(0,0,0)
  let renderer:THREE.WebGLRenderer;try{renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'})}catch{host.current.dataset.webgl='unavailable';return}
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.outputColorSpace=THREE.SRGBColorSpace;host.current.replaceChildren(renderer.domElement)
  const dynamic=new THREE.Group();scene.add(dynamic);sceneRef.current=scene;cameraRef.current=camera;rendererRef.current=renderer;dynamicRef.current=dynamic
  const resize=()=>{if(!host.current)return;const w=host.current.clientWidth,h=host.current.clientHeight;renderer.setSize(w,h,false);camera.aspect=w/Math.max(h,1);camera.updateProjectionMatrix()};const observer=new ResizeObserver(resize);observer.observe(host.current);resize()
  let raf=0;const render=()=>{const pulse=dynamic.getObjectByName('risk-pulse');if(pulse){const material=(pulse as THREE.Mesh).material as THREE.MeshBasicMaterial;material.opacity=pulse.userData.active?.09+.13*(.5+.5*Math.sin(performance.now()/210)):.035}renderer.render(scene,camera);raf=requestAnimationFrame(render)};render()
  return()=>{cancelAnimationFrame(raf);observer.disconnect();renderer.dispose();scene.traverse(o=>{const m=o as THREE.Mesh;if(m.geometry)m.geometry.dispose();const mats=Array.isArray(m.material)?m.material:[m.material];mats.forEach(x=>x?.dispose())});host.current?.replaceChildren();rendererRef.current=undefined}
 },[])
 useEffect(()=>{const camera=cameraRef.current;if(!camera)return;const poses:Record<View,[THREE.Vector3,THREE.Vector3]>={iso:[new THREE.Vector3(19,17,22),new THREE.Vector3(0,0,0)],top:[new THREE.Vector3(.01,30,.01),new THREE.Vector3(0,0,0)],cctv:[new THREE.Vector3(12,7,-10),new THREE.Vector3(0,0,2)],track:[new THREE.Vector3(7,8,11),new THREE.Vector3(0,0,0)]};const [p,target]=poses[view];if(view==='track'&&track!=null){const item=frame?.tracks.find(x=>x.track_id===track);if(item){const [x,z]=point(...item.image_position);target.set(x,0,z);p.set(x+6,6,z+8)}}camera.position.copy(p);camera.lookAt(target)
 },[view,track,frame])
 useEffect(()=>{const group=dynamicRef.current;if(!group)return;while(group.children.length){const child=group.children.pop()!;child.traverse(o=>{const mesh=o as THREE.Mesh;mesh.geometry?.dispose();const mats=Array.isArray(mesh.material)?mesh.material:[mesh.material];mats.forEach(m=>m?.dispose())})}
  if(!frame)return
  const addLine=(pts:Array<[number,number]>,color:number,opacity=1)=>{if(pts.length<2)return;const geo=new THREE.BufferGeometry().setFromPoints(pts.map(([x,z])=>new THREE.Vector3(x,.08,z)));const line=new THREE.Line(geo,new THREE.LineBasicMaterial({color,transparent:opacity<1,opacity}));group.add(line)}
  for(const zone of config.zones.filter(z=>z.enabled)){const color=zone.type==='PEDESTRIAN_ZONE'?0x28b98c:zone.type==='FORKLIFT_ZONE'?0xe7a540:0xb478dc;const pts=zone.vertices.map(p=>point(...p));addLine([...pts,pts[0]!],color,.9);if(pts.length>=3){const shape=new THREE.Shape(pts.map(([x,z],i)=>i===0?new THREE.Vector2(x,z):new THREE.Vector2(x,z)));const sgeo=new THREE.ShapeGeometry(shape);sgeo.rotateX(Math.PI/2);const mesh=new THREE.Mesh(sgeo,new THREE.MeshBasicMaterial({color,transparent:true,opacity:.12,side:THREE.DoubleSide,depthWrite:false}));mesh.position.y=.04;group.add(mesh)} }
  for(const line of config.lines.filter(x=>x.enabled)){for(const [points,color] of [[line.a,0x4cc8e6],[line.b,0xf4b847]] as const)addLine(points.map(p=>point(...p)),color)}
  const active=frame.pairs.some(p=>p.risk==='CRITICAL'||p.ttc!=null&&p.ttc<=config.collision.warning_time)||frame.active_events>0
  const pulse=new THREE.Mesh(new THREE.CircleGeometry(2.4,32),new THREE.MeshBasicMaterial({color:palette.risk,transparent:true,opacity:.035,side:THREE.DoubleSide,depthWrite:false}));pulse.name='risk-pulse';pulse.userData.active=active;pulse.rotation.x=-Math.PI/2
  const at=frame.pairs.find(p=>p.collision_image&&p.risk!=='NORMAL'&&p.risk!=='UNKNOWN')?.collision_image??frame.tracks[0]?.image_position??[.5,.5];const [px,pz]=point(...at);pulse.position.set(px,.055,pz);group.add(pulse)
  for(const item of frame.tracks){if(item.tracking_status==='OCCLUDED')continue;const [x,z]=point(...item.image_position),object=item.class_id===0?makePerson():makeForklift();object.position.set(x,0,z);object.rotation.y=Math.atan2(item.image_position[0]-.5,item.image_position[1]-.5);object.userData.trackId=item.track_id;group.add(object)
   const trail=item.trail.map(p=>point(...p));addLine(trail,item.class_id===0?palette.person:palette.forklift,.65)
   const ring=new THREE.Mesh(new THREE.RingGeometry(item.class_id===0?.85:1.35,item.class_id===0?1.0:1.5,40),new THREE.MeshBasicMaterial({color:item.class_id===0?palette.person:palette.forklift,transparent:true,opacity:.19,side:THREE.DoubleSide}));ring.rotation.x=-Math.PI/2;ring.position.set(x,.07,z);group.add(ring)
  }
  for(const pair of frame.pairs){const p=frame.tracks.find(x=>x.track_id===pair.person),f=frame.tracks.find(x=>x.track_id===pair.forklift);const color=pair.risk==='CRITICAL'?palette.risk:pair.risk==='WARNING'?0xe9a83c:0x40bfd1
   if(pair.person_future_image&&p){const [x,z]=point(...p.image_position),[fx,fz]=point(...pair.person_future_image);addLine([[x,z],[fx,fz]],color,.62);const from=new THREE.Vector3(x,.16,z),to=new THREE.Vector3(fx,.16,fz),delta=to.clone().sub(from);if(delta.length()>.2)group.add(new THREE.ArrowHelper(delta.normalize(),from,Math.min(1.1,delta.length()),color,.26,.14))}
   if(pair.forklift_future_image&&f){const [x,z]=point(...f.image_position),[fx,fz]=point(...pair.forklift_future_image);addLine([[x,z],[fx,fz]],color,.62);const from=new THREE.Vector3(x,.18,z),to=new THREE.Vector3(fx,.18,fz),delta=to.clone().sub(from);if(delta.length()>.2)group.add(new THREE.ArrowHelper(delta.normalize(),from,Math.min(1.3,delta.length()),color,.3,.16))}
   if(pair.collision_image&&pair.risk!=='NORMAL'&&pair.risk!=='UNKNOWN'){const [x,z]=point(...pair.collision_image);const marker=new THREE.Mesh(new THREE.OctahedronGeometry(.42),new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:.55}));marker.position.set(x,.58,z);group.add(marker)}
  }
 },[frame,config])
 const stats=frame?`${frame.tracks.filter(x=>x.class_id===0&&x.tracking_status!=='OCCLUDED').length} ${t('people')} · ${frame.tracks.filter(x=>x.class_id===1&&x.tracking_status!=='OCCLUDED').length} ${t('vehicles')} · ${t('timestamp')} ${frame.timestamp.toFixed(2)} s`:'—'
 return <section className="warehouse-shell" data-testid="warehouse-scene" data-frame-index={frame?.frame_index??-1} data-track-count={frame?.tracks.length??0}>
  <div ref={host} className="warehouse-canvas" aria-label={t('warehouseScene')}/>
  <div className="warehouse-hud"><div><span className="warehouse-live-dot"/> {t('syntheticMode')} · {t('algorithmValidation')}</div><small>{stats}</small></div>
  <div className="warehouse-toolbar" role="group" aria-label={t('cameraView')}>
   {(['iso','top','cctv','track'] as const).map(x=><button key={x} className={view===x?'chosen':''} onClick={()=>setView(x)}>{t(`view_${x}`)}</button>)}
   <select aria-label={t('trackedObject')} value={track??''} onChange={e=>setTrack(e.target.value?Number(e.target.value):undefined)}><option value="">{t('trackedObject')}</option>{frame?.tracks.map(x=><option key={x.track_id} value={x.track_id}>#{x.track_id} · {x.class_name}</option>)}</select>
  </div>
  {frame?.pairs.filter(p=>p.risk!=='NORMAL'&&p.risk!=='UNKNOWN').slice(0,1).map(pair=><div className={`warehouse-risk ${pair.risk.toLowerCase()}`} key={`${pair.person}:${pair.forklift}`}><b>{pair.risk}</b><span>#{pair.person} ↔ #{pair.forklift}</span><span>TTC {pair.ttc==null?'—':`${pair.ttc.toFixed(2)} s`}</span><span>CPA {pair.cpa_distance==null?'—':pair.cpa_distance.toFixed(3)} {pair.unit==='m'?'m':t('relative')}</span></div>)}
  {host.current?.dataset.webgl==='unavailable'&&<div className="warehouse-fallback">WebGL unavailable</div>}
 </section>
}
