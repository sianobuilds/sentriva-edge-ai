import type { Calibration, CalibrationPoint, Point } from '../types'

export const add = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1]]
export const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]]
export const scale = (p: Point, s: number): Point => [p[0] * s, p[1] * s]
export const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1]
export const norm = (p: Point) => Math.hypot(...p)
const cross = (a: Point, b: Point) => a[0] * b[1] - a[1] * b[0]
const turn = (a: Point, b: Point, c: Point) => cross(sub(b,a), sub(c,a))
const onSegment = (p: Point, a: Point, b: Point) => Math.abs(turn(a,b,p)) <= 1e-10 && dot(sub(p,a),sub(p,b)) <= 1e-10
export const normalized = (p: Point) => p.length === 2 && p.every(x => Number.isFinite(x) && x >= 0 && x <= 1)

export function segmentsIntersect(a: Point, b: Point, c: Point, d: Point) {
  const sign = (x: number) => x > 1e-10 ? 1 : x < -1e-10 ? -1 : 0
  return (sign(turn(a,b,c)) * sign(turn(a,b,d)) < 0 && sign(turn(c,d,a)) * sign(turn(c,d,b)) < 0) ||
    onSegment(a,c,d) || onSegment(b,c,d) || onSegment(c,a,b) || onSegment(d,a,b)
}

export function pointInPolygon(p: Point, vertices: Point[]) {
  let inside = false
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i], b = vertices[(i+1) % vertices.length]
    if (onSegment(p,a,b)) return true
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]) inside = !inside
  }
  return inside
}

export function validPolygon(vertices: Point[]) {
  if (vertices.length < 3 || vertices.length > 64 || !vertices.every(normalized)) return false
  let area = 0
  for (let i=0; i<vertices.length; i++) {
    const a=vertices[i], b=vertices[(i+1)%vertices.length]
    if (norm(sub(a,b)) < 1e-6) return false
    area += cross(a,b)
    for (let j=i+2; j<vertices.length; j++) {
      if ((i !== 0 || j+1 !== vertices.length) && segmentsIntersect(a,b,vertices[j],vertices[(j+1)%vertices.length])) return false
    }
  }
  return Math.abs(area) > 1e-6
}

export function crossing(p: Point, q: Point, a: Point, b: Point) {
  const direction = sub(q,p), line = sub(b,a), denom = cross(direction,line)
  if (Math.abs(denom) <= 1e-10) return null
  const t = cross(sub(a,p),line)/denom, u = cross(sub(a,p),direction)/denom
  // Accept a rounded endpoint once. The next segment still excludes t = 0.
  return t > 1e-8 && t <= 1 + 1e-10 && u >= -1e-10 && u <= 1 + 1e-10 ? Math.min(t,1) : null
}

function hull(points: Point[]) {
  const ordered = [...points].sort((a,b) => a[0]-b[0] || a[1]-b[1])
  const half = (values: Point[]) => {
    const edge: Point[] = []
    for (const p of values) {
      while (edge.length > 1 && turn(edge[edge.length-2],edge[edge.length-1],p) <= 0) edge.pop()
      edge.push(p)
    }
    return edge.slice(0,-1)
  }
  return [...half(ordered), ...half(ordered.reverse())]
}

function solve(rows: number[][]) {
  const size = 8
  for (let col=0; col<size; col++) {
    let pivot=col
    for (let row=col+1; row<size; row++) if (Math.abs(rows[row][col]) > Math.abs(rows[pivot][col])) pivot=row
    if (Math.abs(rows[pivot][col]) < 1e-11) return null
    ;[rows[col],rows[pivot]]=[rows[pivot],rows[col]]
    const divisor=rows[col][col]
    rows[col]=rows[col].map(value => value/divisor)
    for (let row=0; row<size; row++) if (row !== col) {
      const multiplier=rows[row][col]
      rows[row]=rows[row].map((value,k) => value-multiplier*rows[col][k])
    }
  }
  return rows.map(row => row[size])
}

const homogeneous = (row: number[], p: Point) => row[0]*p[0]+row[1]*p[1]+row[2]
function transform(h: number[][], point: Point): Point | null {
  const w=homogeneous(h[2],point)
  if (Math.abs(w)<1e-10) return null
  const projected: Point = [homogeneous(h[0],point)/w, homogeneous(h[1],point)/w]
  return projected.every(Number.isFinite) ? projected : null
}

function cofactors(h: number[][]) {
  return h.map((row,i) => row.map((_,j) => {
    const r=h.filter((_,k)=>k!==i).map(values=>values.filter((_,k)=>k!==j))
    return ((i+j)%2 ? -1:1)*(r[0][0]*r[1][1]-r[0][1]*r[1][0])
  }))
}

export interface Fit extends Calibration {
  project(point: Point): Point | null
  unproject(point: Point): Point | null
}

export function fitCalibration(points: CalibrationPoint[]): Fit {
  const invalid = (reason: string, rms: number|null=null): Fit => ({valid:false, reason, rms, project:()=>null, unproject:()=>null})
  if (points.length<4 || points.length>64) return invalid('AT_LEAST_FOUR_POINTS')
  if (points.some(p=>!normalized(p.image) || p.world.length!==2 || p.world.some(x=>!Number.isFinite(x) || Math.abs(x)>1000))) return invalid('INVALID_POINT')
  const boundary=hull(points.map(p=>p.image))
  if (Math.abs(boundary.reduce((area,p,i)=>area+cross(p,boundary[(i+1)%boundary.length]),0))<.0002) return invalid('DEGENERATE_POINTS')
  const normal=Array.from({length:8},()=>Array<number>(9).fill(0))
  for (const {image:[x,y],world:[u,v]} of points) {
    for (const row of [[x,y,1,0,0,0,-u*x,-u*y,u], [0,0,0,x,y,1,-v*x,-v*y,v]]) {
      for (let i=0;i<8;i++) for (let j=0;j<=8;j++) normal[i][j]+=row[i]*row[j]
    }
  }
  const h=solve(normal)
  if (!h || !h.every(Number.isFinite)) return invalid('DEGENERATE_POINTS')
  const matrix=[h.slice(0,3),h.slice(3,6),[h[6],h[7],1]]
  const co=cofactors(matrix)
  const determinant=co[0].reduce((sum,c,i)=>sum+c*matrix[0][i],0)
  if (Math.abs(determinant)<1e-10) return invalid('DEGENERATE_POINTS')
  if (boundary.some(p=>homogeneous(matrix[2],p)*homogeneous(matrix[2],boundary[0])<=1e-8)) return invalid('PROJECTION_HORIZON_IN_REGION')
  let residual=0
  for (const {image,world} of points) {
    const p=transform(matrix,image)
    if (!p) return invalid('PROJECTION_SINGULAR')
    residual+=norm(sub(p,world))**2
  }
  const rms=Math.sqrt(residual/points.length)
  if (rms>.35) return invalid('REPROJECTION_ERROR',rms)
  const inverse=co.map((row,i)=>row.map((_,j)=>co[j][i]/determinant))
  return {valid:true,rms,matrix,reason:'VALID',
    project:point=>pointInPolygon(point,boundary)?transform(matrix,point):null,
    unproject:point=>transform(inverse,point)}
}
