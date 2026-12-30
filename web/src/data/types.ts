// Mirrors server/internal/world/model.go.

export type Health = 'ok' | 'starting' | 'degraded' | 'failing' | 'done' | 'terminating'

export interface Cluster { name: string; version: string; metrics: boolean; apiReady: boolean; checks?: { name: string; ok: boolean }[] }
export interface KNode {
  name: string; controlPlane: boolean; ready: boolean; cordoned: boolean; pressure?: string[]
  cpu: number; mem: number; cpuReq: number; memReq: number; cpuUse: number; memUse: number
  pods: number; maxPods: number; version: string; os: string; arch: string; zone?: string; created: number
}
export interface Namespace { name: string; terminating: boolean; actions?: boolean; created: number }
export interface Workload { kind: string; ns: string; name: string; desired: number; ready: number; schedule?: string; suspended?: boolean; created: number }
export interface Container { name: string; image: string; ready: boolean; state: string; restarts: number }
export interface Pod {
  ns: string; name: string; node: string; workload: string; status: string; health: Health; restarts: number; containers: Container[] | null
  cpuReq: number; memReq: number; cpuUse: number; memUse: number; ip?: string; claims?: string[]; configMaps?: string[]; secrets?: string[]; created: number
}
export interface Service { ns: string; name: string; type: string; clusterIP: string; external?: string[]; ports: string[]; pods: string[]; created: number }
export interface Ingress { ns: string; name: string; hosts: string[]; services: string[]; tls: boolean; url?: string; code?: number; frame?: string[]; created: number }
export interface Claim { ns: string; name: string; phase: string; class: string; bytes: number; created: number }
export interface KEvent { ns: string; kind: string; object: string; reason: string; message: string; count: number; last: number }

export interface Kinds {
  cluster: Cluster; nodes: KNode; namespaces: Namespace; workloads: Workload; pods: Pod
  services: Service; ingresses: Ingress; claims: Claim; events: KEvent
}
export type Kind = keyof Kinds
export interface Patch { full?: boolean; set?: { [K in Kind]?: Record<string, Kinds[K]> }; del?: { [K in Kind]?: string[] } }
