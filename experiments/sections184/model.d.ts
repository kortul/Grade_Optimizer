export type XZ = [number, number]
export type Line = [XZ, XZ]
export type Span = [start:number,end:number,yStart:number,yEnd:number]
export interface Source {
  id:string
  label:string
  design:string
  frame:'svetloe-working-XZ-Y'
  unit:'m'
  revision:string
  publication:string
  file:string
}
export interface Profile {
  meta:Source
  L:number
  line:Line
  parts:Span[]
  walls:Span[]
}
export interface Result {
  known:number
  positive:number
  negative:number
  net:number
  min:[station:number,delta:number]|null
  max:[station:number,delta:number]|null
  zeros:number[]
  gaps:[number,number][]
  intervals:{start:number,end:number,positive:number,negative:number}[]
  pieces:[number,number,number,number,number,number][]
}
export interface Section {
  line:Line
  method:string
  a:Profile
  b:Profile|null
  r:Result
}
